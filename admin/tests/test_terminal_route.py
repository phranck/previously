"""Who gets a shell, and who is refused one.

Tested over a real socket, speaking the handshake by hand, because what is
worth knowing is what the service answers a browser rather than what its
methods return. A shell is the widest thing this tool hands out, so every
refusal here is a test of its own.
"""

import base64
import http.server
import socket
import threading
import time

import pytest

from conftest import settings_for
from previously import server, terminal, websocket
from previously.password import Attempts, Password, Sessions

#: What a browser puts in Sec-WebSocket-Key, which is sixteen random bytes.
KEY = base64.b64encode(b"0123456789abcdef").decode("ascii")


@pytest.fixture
def service(tmp_path, readable_config, terminal_helper):
    """A running service, and a session it would accept anywhere else.

    Carried into the tests so they can offer it here and watch it make no
    difference: this route is the one place in the service where what decides
    is sshd rather than anything of ours. Its terminals come from the run's
    one helper, which the service does not close.
    """
    server.Handler.terminal_helper = terminal_helper
    server.Handler.settings = settings_for(tmp_path)
    server.Handler.password = Password(tmp_path / "password")
    server.Handler.sessions = Sessions()
    server.Handler.attempts = Attempts()
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    yield httpd.server_address, server.Handler.sessions.open()
    httpd.shutdown()
    httpd.server_close()


#: Where `ask` says a request comes from when it is not told: the service's own
#: page, which is what a browser names on every handshake it sends from it.
OWN_PAGE = object()


def ask(address, protocols=None, upgrade=True, key=KEY, origin=OWN_PAGE, host=None):
    """Asks for a terminal, the way a browser does.

    @param address - Where the service is.
    @param protocols - What to offer to speak, or None to offer nothing.
    @param upgrade - Whether to ask for an upgrade at all.
    @param key - What to put in Sec-WebSocket-Key.
    @param origin - What to put in Origin, None to send none, and by default
      the service's own page.
    @param host - What to put in Host, by default the address it is sent to.
      A browser sends the name it was given, whatever address that name led
      to, which is what lets a test stand in for a name pointed at the Pi.
    @returns tuple of (the status line, the open socket).
    """
    connection = socket.create_connection(address, timeout=5)
    lines = ["GET /api/terminal HTTP/1.1", "Host: %s" % (host or "%s:%d" % address)]
    if origin is OWN_PAGE:
        origin = "http://%s:%d" % address
    if origin is not None:
        lines.append("Origin: " + origin)
    if upgrade:
        lines += ["Upgrade: websocket", "Connection: Upgrade",
                  "Sec-WebSocket-Version: 13"]
        if key:
            lines.append("Sec-WebSocket-Key: " + key)
    if protocols:
        lines.append("Sec-WebSocket-Protocol: " + ", ".join(protocols))
    connection.sendall(("\r\n".join(lines) + "\r\n\r\n").encode("ascii"))
    status = b""
    while b"\r\n" not in status:
        piece = connection.recv(1)
        if not piece:
            break
        status += piece
    return status.decode("ascii", "replace").strip(), connection


def rest_of_the_headers(connection):
    """Reads to the end of the headers and returns them as one string."""
    text = b""
    while b"\r\n\r\n" not in text:
        piece = connection.recv(1)
        if not piece:
            break
        text += piece
    return text.decode("ascii", "replace")


def test_a_request_that_is_not_an_upgrade_is_not_a_terminal(service):
    address, session = service

    status, connection = ask(address, [websocket.PROTOCOL, session], upgrade=False)
    connection.close()

    assert "400" in status


def test_a_request_offering_another_protocol_is_refused(service):
    """The first protocol says what this is; anything else is not a browser
    of ours and does not get as far as the session."""
    address, session = service

    status, connection = ask(address, ["chat", session])
    connection.close()

    assert "400" in status


def test_a_request_without_a_key_is_refused(service):
    address, session = service

    status, connection = ask(address, [websocket.PROTOCOL, session], key=None)
    connection.close()

    assert "400" in status


@pytest.mark.parametrize("protocols, upgrade, key", [
    ([websocket.PROTOCOL], False, KEY),
    (["chat"], True, KEY),
    ([websocket.PROTOCOL], True, None),
])
def test_a_refused_handshake_ends_the_connection(service, protocols, upgrade, key):
    """A browser whose handshake is refused fails the WebSocket and asks for
    nothing more on that connection, as RFC 6455 section 4.1 has it. Kept
    open, the connection is read for a next request until the browser's close
    arrives, as a reset where the answer was left unread, and http.server
    prints that as a traceback."""
    address, _ = service

    status, connection = ask(address, protocols, upgrade=upgrade, key=key)
    headers = rest_of_the_headers(connection)

    assert "400" in status
    assert "Connection: close" in headers
    assert ended_by_the_service(connection)


@pytest.mark.parametrize("origin", ["http://somewhere.else", None])
def test_a_handshake_from_anywhere_but_this_page_is_refused(service, origin):
    """A page on another site, open in a browser on the home network, would
    otherwise reach the Pi's login prompt. A browser names the page on every
    handshake, so one that names another page or none at all is not ours."""
    address, _ = service

    status, connection = ask(address, [websocket.PROTOCOL], origin=origin)
    headers = rest_of_the_headers(connection)

    assert "403" in status
    assert "Connection: close" in headers
    assert ended_by_the_service(connection)


def test_a_page_under_a_name_pointed_at_the_pi_is_refused(service):
    """DNS rebinding: a page on another site points its own name at the Pi's
    address, and the browser then names that page in Origin and that name in
    Host. The two match, so it is the name in Host that gives it away."""
    address, _ = service
    rebound = "evil.example:%d" % address[1]

    status, connection = ask(address, [websocket.PROTOCOL],
                             origin="http://" + rebound, host=rebound)
    headers = rest_of_the_headers(connection)

    assert "403" in status
    assert "Connection: close" in headers
    assert ended_by_the_service(connection)


def test_a_page_on_another_port_is_refused(service):
    """Another port is another page, whatever else it shares with this one."""
    address, _ = service

    status, connection = ask(address, [websocket.PROTOCOL],
                             origin="http://%s:%d" % (address[0], address[1] + 1))
    connection.close()

    assert "403" in status


def test_a_second_session_refused_ends_its_connection(service):
    address, _ = service

    _, first = ask(address, [websocket.PROTOCOL])
    rest_of_the_headers(first)
    status, second = ask(address, [websocket.PROTOCOL])
    headers = rest_of_the_headers(second)
    ended = ended_by_the_service(second)
    first.close()

    assert "409" in status
    assert "Connection: close" in headers
    assert ended


def ended_by_the_service(connection, seconds=3):
    """Reads what is left of an answer until the service closes its end.

    @returns bool, False where the connection was still open after that long.
    """
    connection.settimeout(seconds)
    try:
        while connection.recv(1024):
            pass
    except OSError:
        return False
    finally:
        connection.close()
    return True


def test_the_handshake_needs_no_password(service):
    """What is behind this socket is the machine's own SSH server, so whoever
    connects proves who they are to that rather than to this service."""
    address, _ = service

    status, connection = ask(address, [websocket.PROTOCOL])
    headers = rest_of_the_headers(connection)
    connection.close()

    # Written out by hand rather than through send_response, and HTTP/1.1,
    # because a browser refuses a handshake answered in anything older.
    assert status == "HTTP/1.1 101 Switching Protocols"
    assert websocket.accepts(KEY) in headers
    assert "Sec-WebSocket-Protocol: " + websocket.PROTOCOL in headers


def test_a_browser_that_says_nothing_is_given_up_on(service, monkeypatch):
    """Otherwise connecting and saying nothing holds the one session there is,
    which needs no password and no shell to do."""
    monkeypatch.setattr(terminal, "FIRST_WORD_SECONDS", 1)
    address, _ = service

    _, connection = ask(address, [websocket.PROTOCOL])
    rest_of_the_headers(connection)
    connection.settimeout(6)
    ended = b""
    try:
        while True:
            piece = connection.recv(64)
            if not piece:
                break
            ended += piece
    except OSError:
        pass
    connection.close()

    # A close frame, or the socket simply gone. Either way the session is not
    # being held any more.
    assert ended == b"" or ended[0] & 0x0F == websocket.CLOSE


@pytest.mark.parametrize("first", [
    b'{"login": "-oProxyCommand=something"}',
    b'{"login": "root; rm -rf /"}',
    b'{"login": ""}',
    b'{"nothing": "of use"}',
    b"not json at all",
])
def test_a_first_word_that_is_not_a_login_name_opens_nothing(service, first):
    """The name becomes an argument to the SSH client, so one beginning with a
    dash would be read as an option rather than as a person."""
    address, _ = service

    _, connection = ask(address, [websocket.PROTOCOL])
    rest_of_the_headers(connection)
    connection.sendall(said(first))
    connection.settimeout(6)
    try:
        answer = connection.recv(64)
    except OSError:
        answer = b""
    connection.close()

    assert answer == b"" or answer[0] & 0x0F == websocket.CLOSE


def test_one_session_at_a_time(service):
    """A second browser would get a second session the first cannot see."""
    address, _ = service

    first_status, first = ask(address, [websocket.PROTOCOL])
    rest_of_the_headers(first)
    second_status, second = ask(address, [websocket.PROTOCOL])
    first.close()
    second.close()

    assert "101" in first_status
    assert "409" in second_status


def test_the_next_browser_gets_a_session_once_the_first_has_gone(service):
    """The lock is released when the session ends, or the tool hands out one
    session and never another."""
    address, _ = service

    _, first = ask(address, [websocket.PROTOCOL])
    rest_of_the_headers(first)
    first.close()

    status = "not asked"
    deadline = time.monotonic() + terminal.GOODBYE_SECONDS + 8
    while time.monotonic() < deadline:
        status, second = ask(address, [websocket.PROTOCOL])
        second.close()
        if "101" in status:
            break
        time.sleep(0.2)

    assert "101" in status


def said(data, opcode=websocket.TEXT):
    """What the browser sends, which is always a masked frame."""
    key = b"\x01\x02\x03\x04"
    head = bytes([0x80 | opcode, 0x80 | len(data)]) + key
    return head + bytes(byte ^ key[index % 4] for index, byte in enumerate(data))
