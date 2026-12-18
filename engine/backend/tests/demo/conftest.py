"""What the demo's tests share: a clean start, and the recorder under the block.

The demo keeps a little state in its own process (what its runner has passed, and the block on
outside hosts). No test starts with another's, and none leaves its own behind.
"""

from collections.abc import Iterator

import pytest

from core.config import get_settings
from demo import block, guard
from tests.demo.network import Recorder


@pytest.fixture(autouse=True)
def _a_clean_demo(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """No runner has passed anything, the block is off, and the Anthropic client's own
    environment names are not set, before and after each test."""
    for name in guard.OTHER_ENV:
        monkeypatch.delenv(name, raising=False)
    block.uninstall()
    guard.forget_runner()
    yield
    block.uninstall()
    guard.forget_runner()
    get_settings.cache_clear()


@pytest.fixture
def recorder(monkeypatch: pytest.MonkeyPatch, _a_clean_demo: None) -> Recorder:
    """A recorder where the real socket functions are. Switch the block on after asking for it,
    so the block is on top. The block comes off before the recorder does (`_a_clean_demo`)."""
    made = Recorder()
    made.install(monkeypatch)
    return made
