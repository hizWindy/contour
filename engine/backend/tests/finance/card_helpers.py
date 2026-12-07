"""What Card coding's tests share: a made-up account list, a made-up bank file, and one way to
load each. Every shop, account and person is made up; no real bank's layout is copied."""

from typing import Any

import httpx

from tests.finance.helpers import API

CARD = f"{API}/card"
TICK = ["finance.card_coding"]

# A made-up chart of accounts, in the two layouts.
XERO_ACCOUNTS = (
    "*Code,*Name,*Type,*Tax Code,Description\n"
    "6-1200,Travel,Expense,GST on Expenses,Taxis and flights\n"
    "6-1300,Client meals,Expense,GST on Expenses,\n"
    "6-1310,Staff meals,Expense,GST on Expenses,\n"
    "6-1400,Tools and materials,Expense,GST on Expenses,\n"
    "6-1900,Software,Expense,GST on Expenses,\n"
)
MYOB_ACCOUNTS = (
    "Account Number,Account Name,Header,Balance,Account Type,Inactive Account\n"
    "6-0000,Expenses,H,$0.00,Expense,N\n"
    "6-1200,Travel,D,$0.00,Expense,N\n"
    "6-1300,Client meals,D,$0.00,Expense,N\n"
    "6-1310,Staff meals,D,$0.00,Expense,N\n"
    "6-1400,Tools and materials,D,$0.00,Expense,Y\n"
)

# A made-up November statement: a spend is above zero, the refund below. The second column
# holds a whole (made-up) card number, as some banks write it.
STATEMENT = (
    "Date,Card Number,Narrative,Amount\n"
    "03/11/2026,4111 1111 1111 1234,SAMPLE TAXI MELBOURNE,27.40\n"
    "04/11/2026,4111 1111 1111 1234,NORTHWIND CAFE CARLTON,18.00\n"
    "05/11/2026,4111 1111 1111 5678,SAMPLE HARDWARE 0042,240.15\n"
    "06/11/2026,4111 1111 1111 5678,SAMPLE HARDWARE 0042 REFUND,-40.15\n"
    "09/11/2026,4111 1111 1111 1234,=SAMPLE SOFTWARE PTY LTD,99.00\n"
)
LINES = 5

# Whole (made-up) card numbers written the odd ways the T3-6 review found kept whole: dots,
# spaced dashes, slashes, underscores, and 20 digits in a row. Each with its last 4 digits.
ODD_CARDS = (
    ("4000.1111.2222.3333", "3333"),
    ("4000 - 1111 - 2222 - 4444", "4444"),
    ("4000/1111/2222/7777", "7777"),
    ("4000_1111_2222_8888", "8888"),
    ("40001111222255556666", "6666"),
)
# One line a form, in the description and in the card holder's column.
ODD_STATEMENT = "Date,Card Number,Narrative,Amount\n" + "".join(
    f"{day:02d}/11/2026,{card},SAMPLE SHOP {card} MELBOURNE,{day}.00\n"
    for day, (card, _) in enumerate(ODD_CARDS, start=10)
)


def odd_left(text: str) -> list[str]:
    """Which of the odd card numbers are still whole in this text, or still have their first
    digits in it."""
    return [card for card, _ in ODD_CARDS if card in text or card[:9] in text]


def csv_file(text: str | bytes, name: str = "file.csv") -> dict[str, Any]:
    data = text if isinstance(text, bytes) else text.encode()
    return {"file": (name, data, "text/csv")}


async def load_accounts(browser: httpx.AsyncClient, text: str = XERO_ACCOUNTS) -> dict[str, Any]:
    answer = await browser.post(f"{CARD}/accounts/load", files=csv_file(text))
    assert answer.status_code == 200, answer.text
    done: dict[str, Any] = answer.json()
    return done


async def preview(
    browser: httpx.AsyncClient, text: str | bytes = STATEMENT, **fields: str
) -> httpx.Response:
    return await browser.post(f"{CARD}/statements/preview", files=csv_file(text), data=fields)


async def load(
    browser: httpx.AsyncClient, text: str | bytes = STATEMENT, **fields: str
) -> httpx.Response:
    return await browser.post(f"{CARD}/statements/load", files=csv_file(text), data=fields)


async def loaded(
    browser: httpx.AsyncClient, text: str | bytes = STATEMENT, **fields: str
) -> dict[str, Any]:
    answer = await load(browser, text, **fields)
    assert answer.status_code == 201, answer.text
    done: dict[str, Any] = answer.json()
    return done


async def lines(browser: httpx.AsyncClient, **query: Any) -> dict[str, Any]:
    answer = await browser.get(f"{CARD}/lines", params=query)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


async def by_words(browser: httpx.AsyncClient, words: str) -> dict[str, Any]:
    """The one line whose description has these words."""
    found = (await lines(browser, q=words))["items"]
    assert len(found) == 1, [item["description"] for item in found]
    line: dict[str, Any] = found[0]
    return line


async def code(browser: httpx.AsyncClient, line: dict[str, Any], account: str) -> httpx.Response:
    return await browser.patch(
        f"{CARD}/lines/{line['id']}", json={"version": line["version"], "account_code": account}
    )
