"""How the demo's tests watch the network (PLAN-V39 T1-2).

A `Recorder` stands where Python's real socket functions are. The demo's block is switched on
after it, so the block sits on top and the recorder underneath. A call for an outside host that
the block lets through reaches the recorder, which writes it down in `left` and stops it (this is
a test: nothing really goes out). So `left == []` at the end of a test says nothing left the
demo, by any road that goes through Python's sockets.

`local` counts what reached it for this computer, to show the recorder really is in the path.
"""

import ipaddress
import socket
from typing import Any

import pytest

SOCKET_METHODS = ("connect", "connect_ex", "sendto")
LOOKUPS = ("getaddrinfo", "gethostbyname", "gethostbyname_ex", "gethostbyaddr")
# `sendmsg` (not on every system) and `getnameinfo` are given their address another way.


def this_computer(host: object) -> bool:
    """`localhost`, a loopback address, or no host at all (a listener). Written on its own here,
    not taken from the block, so the two can't share a mistake."""
    if host is None or host in ("", b""):
        return True
    if isinstance(host, bytes):
        host = host.decode("ascii", "replace")
    name = str(host).strip().lower().strip("[]").rstrip(".")
    if name == "localhost":
        return True
    try:
        address = ipaddress.ip_address(name)
    except ValueError:
        return False
    return address.is_loopback or address.is_unspecified


class Recorder:
    def __init__(self) -> None:
        self.left: list[tuple[str, str]] = []  # (how, host): what got past the block
        self.local = 0

    def _see(self, how: str, host: object) -> None:
        if this_computer(host):
            self.local += 1
            return
        self.left.append((how, str(host)))
        raise OSError(f"the test's recorder stopped a {how} for {host}: it got past the block")

    def install(self, monkeypatch: pytest.MonkeyPatch) -> None:
        for name in SOCKET_METHODS:
            monkeypatch.setattr(
                socket.socket, name, self._method(name, getattr(socket.socket, name))
            )
        for name in LOOKUPS:
            monkeypatch.setattr(socket, name, self._lookup(name, getattr(socket, name)))
        if hasattr(socket.socket, "sendmsg"):
            monkeypatch.setattr(socket.socket, "sendmsg", self._sendmsg(socket.socket.sendmsg))
        monkeypatch.setattr(socket, "getnameinfo", self._name_of(socket.getnameinfo))

    def _sendmsg(self, real: Any) -> Any:
        def sendmsg(sock: socket.socket, buffers: Any, *rest: Any) -> Any:
            address = rest[2] if len(rest) >= 3 else None  # (buffers, ancdata, flags, address)
            if address is not None and sock.family != getattr(socket, "AF_UNIX", None):
                self._see("sendmsg", address[0] if isinstance(address, tuple) else address)
            return real(sock, buffers, *rest)

        return sendmsg

    def _name_of(self, real: Any) -> Any:
        def getnameinfo(address: Any, flags: int) -> Any:
            if not flags & socket.NI_NUMERICHOST:  # with it, no name server is asked
                self._see("getnameinfo", address[0] if isinstance(address, tuple) else address)
            return real(address, flags)

        return getnameinfo

    def _method(self, name: str, real: Any) -> Any:
        def method(sock: socket.socket, *args: Any) -> Any:
            address = args[-1] if args else None
            if sock.family != getattr(socket, "AF_UNIX", None):
                host = address[0] if isinstance(address, tuple) and address else address
                self._see(name, host)
            return real(sock, *args)

        return method

    def _lookup(self, name: str, real: Any) -> Any:
        def lookup(host: Any, *args: Any, **named: Any) -> Any:
            self._see(name, host)
            return real(host, *args, **named)

        return lookup
