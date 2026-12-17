#!/usr/bin/env python3
"""Optional Linux BlueZ HFP (0x111F) RFCOMM listener for AT+BVRA assistant triggers.

Registers an HFP Audio Gateway profile (0000111f-0000-1000-8000-00805f9b34fb)
with Voice Recognition (0x0004) only and never opens SCO audio. Intended for
users who disable hfp_ag in WirePlumber to keep A2DP Stereo + a separate mic.
"""

import array
import json
import os
import re
import select
import signal
import socket
import struct
import sys
import time

PROFILE_PATH = "/org/cortana/HfpRfcommAg"
UUID_HFP_HF = "0000111e-0000-1000-8000-00805f9b34fb"
UUID_HFP_AG = "0000111f-0000-1000-8000-00805f9b34fb"
PROFILE_IFACE = "org.bluez.Profile1"
PROFILE_MGR_IFACE = "org.bluez.ProfileManager1"
BLUEZ_DEST = "org.bluez"
BLUEZ_PATH = "/org/bluez"

MSG_METHOD_CALL = 1
MSG_METHOD_RETURN = 2
MSG_ERROR = 3
MSG_SIGNAL = 4

HDR_PATH = 1
HDR_INTERFACE = 2
HDR_MEMBER = 3
HDR_ERROR_NAME = 4
HDR_REPLY_SERIAL = 5
HDR_DESTINATION = 6
HDR_SENDER = 7
HDR_SIGNATURE = 8
HDR_UNIX_FDS = 9


def _align(buf, n):
    rem = len(buf) % n
    if rem:
        buf.extend(b"\x00" * (n - rem))


def _align_pos(pos, n):
    rem = pos % n
    return pos + (n - rem) if rem else pos


def _type_align(sig):
    if not sig:
        return 1
    c = sig[0]
    if c in ("y", "g"):
        return 1
    if c in ("n", "q"):
        return 2
    if c in ("b", "i", "u", "h", "s", "o", "a"):
        return 4
    if c in ("x", "t", "d", "(", "{"):
        return 8
    return 1


class DbusWriter:
    def __init__(self):
        self.buf = bytearray()

    def byte(self, val):
        self.buf.append(val & 0xFF)

    def bool(self, val):
        _align(self.buf, 4)
        self.buf.extend(struct.pack("<I", 1 if val else 0))

    def uint16(self, val):
        _align(self.buf, 2)
        self.buf.extend(struct.pack("<H", val & 0xFFFF))

    def uint32(self, val):
        _align(self.buf, 4)
        self.buf.extend(struct.pack("<I", val & 0xFFFFFFFF))

    def string(self, val):
        raw = val.encode("utf-8")
        self.uint32(len(raw))
        self.buf.extend(raw)
        self.buf.append(0)

    def object_path(self, val):
        self.string(val)

    def signature(self, val):
        raw = val.encode("ascii")
        self.byte(len(raw))
        self.buf.extend(raw)
        self.buf.append(0)

    def variant(self, sig, write_fn):
        self.signature(sig)
        write_fn(self)

    def array(self, elem_sig, items, write_item_fn):
        _align(self.buf, 4)
        len_pos = len(self.buf)
        self.buf.extend(b"\x00\x00\x00\x00")
        _align(self.buf, _type_align(elem_sig))
        start = len(self.buf)
        for item in items:
            write_item_fn(self, item)
        byte_len = len(self.buf) - start
        struct.pack_into("<I", self.buf, len_pos, byte_len)

    def dict_sv(self, mapping):
        def write_entry(w, kv):
            k, (sig, val) = kv
            _align(w.buf, 8)
            w.string(k)
            if sig == "s":
                w.variant("s", lambda x: x.string(val))
            elif sig == "q":
                w.variant("q", lambda x: x.uint16(val))
            elif sig == "b":
                w.variant("b", lambda x: x.bool(val))
            elif sig == "u":
                w.variant("u", lambda x: x.uint32(val))
            else:
                raise ValueError(f"Unsupported dict variant sig: {sig}")

        self.array("{sv}", list(mapping.items()), write_entry)


class DbusReader:
    def __init__(self, data, fds=()):
        self.data = data
        self.fds = list(fds)
        self.pos = 0

    def byte(self):
        val = self.data[self.pos]
        self.pos += 1
        return val

    def bool(self):
        return bool(self.uint32())

    def uint16(self):
        self.pos = _align_pos(self.pos, 2)
        val = struct.unpack_from("<H", self.data, self.pos)[0]
        self.pos += 2
        return val

    def int16(self):
        self.pos = _align_pos(self.pos, 2)
        val = struct.unpack_from("<h", self.data, self.pos)[0]
        self.pos += 2
        return val

    def uint32(self):
        self.pos = _align_pos(self.pos, 4)
        val = struct.unpack_from("<I", self.data, self.pos)[0]
        self.pos += 4
        return val

    def int32(self):
        self.pos = _align_pos(self.pos, 4)
        val = struct.unpack_from("<i", self.data, self.pos)[0]
        self.pos += 4
        return val

    def uint64(self):
        self.pos = _align_pos(self.pos, 8)
        val = struct.unpack_from("<Q", self.data, self.pos)[0]
        self.pos += 8
        return val

    def int64(self):
        self.pos = _align_pos(self.pos, 8)
        val = struct.unpack_from("<q", self.data, self.pos)[0]
        self.pos += 8
        return val

    def double(self):
        self.pos = _align_pos(self.pos, 8)
        val = struct.unpack_from("<d", self.data, self.pos)[0]
        self.pos += 8
        return val

    def unix_fd(self):
        idx = self.uint32()
        return self.fds[idx] if 0 <= idx < len(self.fds) else -1

    def string(self):
        n = self.uint32()
        raw = self.data[self.pos:self.pos + n]
        self.pos += n + 1
        return raw.decode("utf-8", errors="replace")

    def object_path(self):
        return self.string()

    def signature(self):
        n = self.byte()
        raw = self.data[self.pos:self.pos + n]
        self.pos += n + 1
        return raw.decode("ascii", errors="replace")

    def _split_sig(self, sig):
        parts = []
        i = 0
        while i < len(sig):
            c = sig[i]
            if c == "a":
                sub, nxt = self._read_one_sig(sig, i + 1)
                parts.append("a" + sub)
                i = nxt
            elif c in ("(", "{"):
                close = ")" if c == "(" else "}"
                depth = 1
                j = i + 1
                while j < len(sig) and depth > 0:
                    if sig[j] == c:
                        depth += 1
                    elif sig[j] == close:
                        depth -= 1
                    j += 1
                parts.append(sig[i:j])
                i = j
            else:
                parts.append(c)
                i += 1
        return parts

    def _read_one_sig(self, sig, idx):
        parts = self._split_sig(sig[idx:])
        if not parts:
            return "", idx
        return parts[0], idx + len(parts[0])

    def read_type(self, sig):
        c = sig[0]
        if c == "y":
            return self.byte()
        if c == "b":
            return self.bool()
        if c == "n":
            return self.int16()
        if c == "q":
            return self.uint16()
        if c == "i":
            return self.int32()
        if c == "u":
            return self.uint32()
        if c == "x":
            return self.int64()
        if c == "t":
            return self.uint64()
        if c == "d":
            return self.double()
        if c == "h":
            return self.unix_fd()
        if c in ("s", "o"):
            return self.string()
        if c == "g":
            return self.signature()
        if c == "v":
            vsig = self.signature()
            return self.read_type(vsig)
        if c == "a":
            elem_sig = sig[1:]
            byte_len = self.uint32()
            self.pos = _align_pos(self.pos, _type_align(elem_sig))
            end = self.pos + byte_len
            if elem_sig.startswith("{") and elem_sig.endswith("}"):
                inner = self._split_sig(elem_sig[1:-1])
                result = {}
                while self.pos < end:
                    self.pos = _align_pos(self.pos, 8)
                    k = self.read_type(inner[0])
                    v = self.read_type(inner[1])
                    result[k] = v
                return result
            items = []
            while self.pos < end:
                items.append(self.read_type(elem_sig))
            return items
        if c == "(":
            self.pos = _align_pos(self.pos, 8)
            return tuple(self.read_type(part) for part in self._split_sig(sig[1:-1]))
        if c == "{":
            self.pos = _align_pos(self.pos, 8)
            parts = self._split_sig(sig[1:-1])
            return (self.read_type(parts[0]), self.read_type(parts[1]))
        raise ValueError(f"Unsupported D-Bus type: {sig}")

    def read_signature(self, sig):
        return [self.read_type(part) for part in self._split_sig(sig)]


def encode_message(msg_type, serial, fields, body=b"", body_sig=""):
    hdr_fields = list(fields)
    if body_sig:
        hdr_fields.append((HDR_SIGNATURE, ("g", body_sig)))

    w = DbusWriter()
    w.byte(ord("l"))
    w.byte(msg_type)
    w.byte(0)
    w.byte(1)
    w.uint32(len(body))
    w.uint32(serial)

    def write_field(writer, item):
        code, (sig, val) = item
        _align(writer.buf, 8)
        writer.byte(code)
        writer.signature(sig)
        if sig in ("s", "o"):
            writer.string(val)
        elif sig == "g":
            writer.signature(val)
        elif sig == "u":
            writer.uint32(val)
        else:
            raise ValueError(f"Unsupported header field sig: {sig}")

    w.array("(yv)", hdr_fields, write_field)
    _align(w.buf, 8)
    w.buf.extend(body)
    return bytes(w.buf)


def decode_message(data, fds=()):
    if len(data) < 16 or data[0] != ord("l"):
        raise ValueError("Invalid little-endian D-Bus message")
    msg_type, flags, version = data[1], data[2], data[3]
    body_len, serial = struct.unpack_from("<II", data, 4)
    r = DbusReader(data, fds=fds)
    r.pos = 12
    raw_fields = r.read_type("a(yv)")
    fields = dict(raw_fields)
    body_start = _align_pos(r.pos, 8)
    sig = fields.get(HDR_SIGNATURE, "")
    body_reader = DbusReader(data[body_start:body_start + body_len], fds=fds)
    args = body_reader.read_signature(sig) if sig else []
    return {
        "type": msg_type,
        "flags": flags,
        "version": version,
        "serial": serial,
        "fields": fields,
        "args": args,
        "fds": list(fds),
    }


def system_bus_socket_path():
    addr = os.environ.get("DBUS_SYSTEM_BUS_ADDRESS", "unix:path=/run/dbus/system_bus_socket")
    for part in addr.split(";"):
        if part.startswith("unix:"):
            for kv in part[5:].split(","):
                if kv.startswith("path="):
                    return kv[5:]
    return "/run/dbus/system_bus_socket"


class DbusConn:
    def __init__(self, sock):
        self.sock = sock
        self.rx_buf = bytearray()
        self.pending_fds = []
        self.next_serial = 1
        self.queued = []

    @classmethod
    def connect_system(cls):
        path = system_bus_socket_path()
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(5.0)
        sock.connect(path)
        conn = cls(sock)
        conn._authenticate()
        sock.settimeout(None)
        return conn

    def _authenticate(self):
        uid_hex = str(os.getuid()).encode("ascii").hex()
        self.sock.sendall(f"\x00AUTH EXTERNAL {uid_hex}\r\n".encode("ascii"))
        line = self._read_auth_line()
        if not line.startswith("OK "):
            raise RuntimeError(f"D-Bus auth failed: {line}")
        self.sock.sendall(b"NEGOTIATE_UNIX_FD\r\n")
        fd_line = self._read_auth_line()
        if not fd_line.startswith("AGREE_UNIX_FD"):
            raise RuntimeError(f"D-Bus unix fd negotiation failed: {fd_line}")
        self.sock.sendall(b"BEGIN\r\n")

    def _read_auth_line(self):
        while b"\r\n" not in self.rx_buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise RuntimeError("D-Bus connection closed during auth")
            self.rx_buf.extend(chunk)
        idx = self.rx_buf.index(b"\r\n")
        line = bytes(self.rx_buf[:idx]).decode("ascii", errors="replace")
        del self.rx_buf[:idx + 2]
        return line

    def _recv_into_buffer(self):
        data, ancdata, _flags, _addr = self.sock.recvmsg(65536, socket.CMSG_SPACE(64 * 4))
        for cmsg_level, cmsg_type, cmsg_data in ancdata:
            if cmsg_level == socket.SOL_SOCKET and cmsg_type == socket.SCM_RIGHTS:
                arr = array.array("i")
                usable = len(cmsg_data) - (len(cmsg_data) % arr.itemsize)
                arr.frombytes(cmsg_data[:usable])
                self.pending_fds.extend(arr)
        if not data:
            raise EOFError("D-Bus socket closed")
        self.rx_buf.extend(data)

    def _try_pop_message(self):
        if len(self.rx_buf) < 16:
            return None
        body_len = struct.unpack_from("<I", self.rx_buf, 4)[0]
        fields_len = struct.unpack_from("<I", self.rx_buf, 12)[0]
        header_end = _align_pos(16 + fields_len, 8)
        total_len = header_end + body_len
        if len(self.rx_buf) < total_len:
            return None
        raw = bytes(self.rx_buf[:total_len])
        del self.rx_buf[:total_len]
        # Peek UNIX_FDS count from header before full decode so FDs align per message.
        r = DbusReader(raw)
        r.pos = 12
        fields = dict(r.read_type("a(yv)"))
        fd_count = int(fields.get(HDR_UNIX_FDS, 0) or 0)
        msg_fds = []
        if fd_count > 0:
            msg_fds = self.pending_fds[:fd_count]
            del self.pending_fds[:fd_count]
        return decode_message(raw, fds=msg_fds)

    def drain_queued(self):
        if not self.queued:
            return []
        msgs = list(self.queued)
        self.queued.clear()
        return msgs

    def drain_available(self):
        msgs = self.drain_queued()
        self._recv_into_buffer()
        while True:
            msg = self._try_pop_message()
            if msg is None:
                break
            msgs.append(msg)
        return msgs

    def send_method_call(self, dest, path, iface, member, body=b"", body_sig=""):
        serial = self.next_serial
        self.next_serial += 1
        fields = [
            (HDR_PATH, ("o", path)),
            (HDR_DESTINATION, ("s", dest)),
            (HDR_INTERFACE, ("s", iface)),
            (HDR_MEMBER, ("s", member)),
        ]
        self.sock.sendall(encode_message(MSG_METHOD_CALL, serial, fields, body=body, body_sig=body_sig))
        return serial

    def send_reply(self, reply_serial, dest=""):
        serial = self.next_serial
        self.next_serial += 1
        fields = [(HDR_REPLY_SERIAL, ("u", reply_serial))]
        if dest:
            fields.append((HDR_DESTINATION, ("s", dest)))
        self.sock.sendall(encode_message(MSG_METHOD_RETURN, serial, fields))

    def call(self, dest, path, iface, member, body=b"", body_sig="", timeout=3.0):
        serial = self.send_method_call(dest, path, iface, member, body=body, body_sig=body_sig)
        deadline = time.monotonic() + timeout
        while True:
            for idx, msg in enumerate(self.queued):
                if msg["type"] in (MSG_METHOD_RETURN, MSG_ERROR) and msg["fields"].get(HDR_REPLY_SERIAL) == serial:
                    del self.queued[idx]
                    return msg
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"D-Bus call {iface}.{member} timed out")
            rlist, _, _ = select.select([self.sock], [], [], remaining)
            if not rlist:
                raise TimeoutError(f"D-Bus call {iface}.{member} timed out")
            self._recv_into_buffer()
            while True:
                msg = self._try_pop_message()
                if msg is None:
                    break
                if msg["type"] in (MSG_METHOD_RETURN, MSG_ERROR) and msg["fields"].get(HDR_REPLY_SERIAL) == serial:
                    return msg
                self.queued.append(msg)

    def close(self):
        for fd in self.pending_fds:
            try:
                os.close(fd)
            except OSError:
                pass
        self.pending_fds.clear()
        try:
            self.sock.close()
        except OSError:
            pass


def emit(payload):
    sys.stdout.write(json.dumps(payload, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def handle_at_line(line, state):
    """Process one AT command line; return (reply_bytes, ready_changed, trigger_action)."""
    trimmed = line.strip()
    if not trimmed:
        return b"", False, None
    upper = trimmed.upper()
    if upper.startswith("AT+BRSF="):
        changed = not state.get("ready", False)
        state["ready"] = True
        return b"\r\n+BRSF: 4\r\n\r\nOK\r\n", changed, None
    if upper.startswith("AT+CIND=?"):
        return (
            b'\r\n+CIND: ("service",(0-1)),("call",(0-1)),("callsetup",(0-3)),'
            b'("callheld",(0-2)),("signal",(0-5)),("roam",(0-1)),("battchg",(0-5))\r\n\r\nOK\r\n',
            False,
            None,
        )
    if upper.startswith("AT+CIND?"):
        return b"\r\n+CIND: 1,0,0,0,5,0,5\r\n\r\nOK\r\n", False, None
    if upper.startswith("AT+CHLD=?"):
        return b"\r\n+CHLD: (0,1,2,3,4)\r\n\r\nOK\r\n", False, None
    if upper.startswith("AT+BIND=?"):
        return b"\r\n+BIND: (1,2)\r\n\r\nOK\r\n", False, None
    if upper.startswith("AT+BIND?"):
        return b"\r\n+BIND: 1,1\r\n+BIND: 2,1\r\n\r\nOK\r\n", False, None
    if re.match(r"^AT\+BVRA=1(?:,.*)?$", upper):
        return b"\r\nOK\r\n", False, "start"
    if upper == "AT+BVRA=0":
        return b"\r\nOK\r\n", False, "stop"
    if upper.startswith("AT"):
        return b"\r\nOK\r\n", False, None
    return b"", False, None


def register_hfp_profile(conn):
    w = DbusWriter()
    w.object_path(PROFILE_PATH)
    w.string(UUID_HFP_AG)
    w.dict_sv({
        "Name": ("s", "Cortana Hands-Free Assistant"),
        "Version": ("q", 0x0107),
        "Features": ("q", 0x0004),
        "AutoConnect": ("b", True),
        "RequireAuthentication": ("b", True),
    })
    reply = conn.call(BLUEZ_DEST, BLUEZ_PATH, PROFILE_MGR_IFACE, "RegisterProfile", body=bytes(w.buf), body_sig="osa{sv}")
    if reply["type"] == MSG_ERROR:
        err = reply["fields"].get(HDR_ERROR_NAME, "org.bluez.Error.Failed")
        return None, err
    return reply["fields"].get(HDR_SENDER), ""


def discover_connected_hfp_devices(conn):
    reply = conn.call(BLUEZ_DEST, "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects", timeout=2.0)
    if reply["type"] != MSG_METHOD_RETURN or not reply["args"]:
        return []
    objects = reply["args"][0]
    if not isinstance(objects, dict):
        return []
    paths = []
    for path, ifaces in objects.items():
        if not isinstance(ifaces, dict):
            continue
        dev = ifaces.get("org.bluez.Device1")
        if not isinstance(dev, dict) or not dev.get("Connected") or not dev.get("Paired"):
            continue
        uuids = dev.get("UUIDs") or []
        if any(str(u).lower() == UUID_HFP_HF for u in uuids):
            paths.append(path)
    return sorted(paths)


def unregister_hfp_profile(conn):
    w = DbusWriter()
    w.object_path(PROFILE_PATH)
    try:
        conn.call(BLUEZ_DEST, BLUEZ_PATH, PROFILE_MGR_IFACE, "UnregisterProfile", body=bytes(w.buf), body_sig="o", timeout=1.5)
    except Exception:
        pass


def fetch_device_alias(conn, device_path):
    w = DbusWriter()
    w.string("org.bluez.Device1")
    w.string("Alias")
    try:
        reply = conn.call(BLUEZ_DEST, device_path, "org.freedesktop.DBus.Properties", "Get", body=bytes(w.buf), body_sig="ss", timeout=1.0)
        if reply["type"] == MSG_METHOD_RETURN and reply["args"]:
            alias = str(reply["args"][0] or "").strip()
            if alias:
                return alias
    except Exception:
        pass
    return "Bluetooth Headset"


class LinuxHfpMonitor:
    def __init__(self, conn=None):
        self.conn = conn
        self.registered = False
        self.state_name = "waiting"
        self.error_text = ""
        self.clients = {}  # fd -> dict(path, name, ready, buf)
        self.last_status = ""
        self.stopping = False
        self.next_register_at = 0.0
        self.next_connect_at = 0.0
        self.connect_cooldown = {}  # device_path -> monotonic timestamp

    def emit_status(self):
        names = sorted(
            {c["name"] for c in self.clients.values() if c["ready"]},
            key=str.lower,
        )
        state = "connected" if names else self.state_name
        payload = {"type": "status", "devices": names, "state": state}
        if self.error_text and state == "unavailable":
            payload["error"] = self.error_text
        encoded = json.dumps(payload, separators=(",", ":"))
        if encoded != self.last_status:
            self.last_status = encoded
            sys.stdout.write(encoded + "\n")
            sys.stdout.flush()

    def close_client(self, fd):
        client = self.clients.pop(fd, None)
        if client is not None:
            try:
                os.close(fd)
            except OSError:
                pass

    def close_all_clients(self):
        for fd in list(self.clients.keys()):
            self.close_client(fd)

    def ensure_registered(self):
        if self.registered or time.monotonic() < self.next_register_at:
            return
        try:
            if self.conn is None:
                self.conn = DbusConn.connect_system()
                self.conn.call("org.freedesktop.DBus", "/org/freedesktop/DBus", "org.freedesktop.DBus", "Hello")
            self.bluez_owner, err = register_hfp_profile(self.conn)
            if self.bluez_owner:
                self.registered = True
                self.state_name = "waiting"
                self.error_text = ""
                self.next_connect_at = 0.0
            elif err in ("org.bluez.Error.AlreadyExists", "org.bluez.Error.NotPermitted"):
                self.state_name = "in-use"
                self.error_text = ""
                self.next_register_at = time.monotonic() + 5.0
            else:
                self.state_name = "unavailable"
                self.error_text = f"BlueZ profile registration failed ({err})."
                self.next_register_at = time.monotonic() + 5.0
        except Exception as exc:
            if self.conn is not None:
                self.conn.close()
                self.conn = None
            self.registered = False
            self.state_name = "unavailable"
            self.error_text = f"BlueZ D-Bus unavailable ({exc})."
            self.next_register_at = time.monotonic() + 5.0
        self.emit_status()

    def connect_connected_headsets(self):
        if not self.registered or self.conn is None:
            return
        now = time.monotonic()
        if now < self.next_connect_at:
            return
        self.next_connect_at = now + 5.0
        active_paths = {c["path"] for c in self.clients.values()}
        try:
            devices = discover_connected_hfp_devices(self.conn)
        except Exception:
            return
        for device_path in devices:
            if device_path in active_paths:
                continue
            if now < self.connect_cooldown.get(device_path, 0.0):
                continue
            self.connect_cooldown[device_path] = now + 15.0
            w = DbusWriter()
            w.string(UUID_HFP_HF)
            try:
                self.conn.send_method_call(
                    BLUEZ_DEST,
                    device_path,
                    "org.bluez.Device1",
                    "ConnectProfile",
                    body=bytes(w.buf),
                    body_sig="s",
                )
            except OSError:
                break

    def handle_dbus_message(self, msg):
        if msg["type"] != MSG_METHOD_CALL:
            return
        iface = msg["fields"].get(HDR_INTERFACE, "")
        member = msg["fields"].get(HDR_MEMBER, "")
        path = msg["fields"].get(HDR_PATH, "")
        sender = msg["fields"].get(HDR_SENDER, "")
        serial = msg["serial"]
        if not self.registered or sender != self.bluez_owner or path != PROFILE_PATH or iface != PROFILE_IFACE:
            for fd in msg["fds"]:
                os.close(fd)
            return

        if member == "NewConnection":
            device_path = msg["args"][0] if len(msg["args"]) > 0 else ""
            fd = msg["args"][1] if len(msg["args"]) > 1 else -1
            self.conn.send_reply(serial, dest=sender)
            for extra_fd in msg["fds"]:
                if extra_fd != fd and extra_fd >= 0:
                    try:
                        os.close(extra_fd)
                    except OSError:
                        pass
            if fd >= 0 and fd in msg["fds"]:
                for existing_fd, client in list(self.clients.items()):
                    if client["path"] == device_path:
                        self.close_client(existing_fd)
                os.set_blocking(fd, False)
                alias = fetch_device_alias(self.conn, device_path)
                self.clients[fd] = {"path": device_path, "name": alias, "ready": False, "buf": ""}
                self.emit_status()
        elif member == "RequestDisconnection":
            device_path = msg["args"][0] if len(msg["args"]) > 0 else ""
            self.conn.send_reply(serial, dest=sender)
            for fd, client in list(self.clients.items()):
                if client["path"] == device_path:
                    self.close_client(fd)
            self.emit_status()
        elif member == "Release":
            self.conn.send_reply(serial, dest=sender)
            self.close_all_clients()
            self.registered = False
            self.state_name = "waiting"
            self.next_register_at = time.monotonic() + 2.0
            self.emit_status()

    def handle_rfcomm_read(self, fd):
        client = self.clients.get(fd)
        if not client:
            return
        try:
            chunk = os.read(fd, 1024)
        except BlockingIOError:
            return
        except OSError:
            chunk = b""
        if not chunk:
            self.close_client(fd)
            self.emit_status()
            return
        client["buf"] += chunk.decode("ascii", errors="ignore")
        if len(client["buf"]) > 4096:
            self.close_client(fd)
            return
        while True:
            match = re.search(r"[\r\n]", client["buf"])
            if not match:
                break
            idx = match.start()
            line = client["buf"][:idx]
            client["buf"] = client["buf"][idx + 1:]
            reply, ready_changed, action = handle_at_line(line, client)
            if reply:
                try:
                    os.write(fd, reply)
                except OSError:
                    self.close_client(fd)
                    self.emit_status()
                    return
            if ready_changed:
                self.emit_status()
            if action:
                emit({"type": "trigger", "action": action, "device": client["name"]})

    def run(self, watch_stdin=True):
        stdin_fd = sys.stdin.fileno() if watch_stdin else -1
        while not self.stopping:
            self.ensure_registered()
            if self.conn is not None:
                for msg in self.conn.drain_queued():
                    self.handle_dbus_message(msg)
            self.connect_connected_headsets()
            if self.conn is not None:
                for msg in self.conn.drain_queued():
                    self.handle_dbus_message(msg)
            rlist = list(self.clients.keys())
            if self.conn is not None:
                rlist.append(self.conn.sock)
            if stdin_fd >= 0:
                rlist.append(stdin_fd)
            timeout = 1.0
            if not self.registered and self.next_register_at > 0:
                timeout = max(0.1, min(1.0, self.next_register_at - time.monotonic()))
            elif self.registered and self.next_connect_at > 0:
                timeout = max(0.1, min(1.0, self.next_connect_at - time.monotonic()))
            try:
                readable, _, _ = select.select(rlist, [], [], timeout)
            except InterruptedError:
                continue
            for item in readable:
                if item == stdin_fd:
                    try:
                        data = os.read(stdin_fd, 64)
                    except OSError:
                        data = b""
                    if not data:
                        self.stopping = True
                        break
                elif self.conn is not None and item is self.conn.sock:
                    try:
                        for msg in self.conn.drain_available():
                            self.handle_dbus_message(msg)
                    except Exception:
                        self.close_all_clients()
                        self.conn.close()
                        self.conn = None
                        self.registered = False
                        self.state_name = "unavailable"
                        self.next_register_at = time.monotonic() + 2.0
                        self.emit_status()
                elif isinstance(item, int) and item in self.clients:
                    self.handle_rfcomm_read(item)

        self.close_all_clients()
        if self.conn is not None:
            if self.registered:
                unregister_hfp_profile(self.conn)
            self.conn.close()
            self.conn = None


def self_check():
    w = DbusWriter()
    w.object_path(PROFILE_PATH)
    w.string(UUID_HFP_AG)
    w.dict_sv({"Name": ("s", "Cortana Hands-Free Assistant"), "Version": ("q", 0x0107), "Features": ("q", 0x0004), "AutoConnect": ("b", True)})
    raw = encode_message(
        MSG_METHOD_CALL,
        42,
        [
            (HDR_PATH, ("o", BLUEZ_PATH)),
            (HDR_DESTINATION, ("s", BLUEZ_DEST)),
            (HDR_INTERFACE, ("s", PROFILE_MGR_IFACE)),
            (HDR_MEMBER, ("s", "RegisterProfile")),
        ],
        body=bytes(w.buf),
        body_sig="osa{sv}",
    )
    decoded = decode_message(raw)
    assert decoded["serial"] == 42
    assert decoded["args"][0] == PROFILE_PATH
    assert decoded["args"][1] == UUID_HFP_AG
    assert "Role" not in decoded["args"][2]
    assert decoded["args"][2]["Features"] == 0x0004
    assert decoded["args"][2]["AutoConnect"] is True

    # Verify nested a{oa{sa{sv}}} GetManagedObjects decoding (Connected + UUIDs).
    gmo_w = DbusWriter()
    def write_uuid_array(writer, uuids):
        writer.array("s", uuids, lambda x, u: x.string(u))
    def write_props(writer, props):
        def write_prop(pw, kv):
            k, (sig, val) = kv
            _align(pw.buf, 8)
            pw.string(k)
            if sig == "b":
                pw.variant("b", lambda x: x.bool(val))
            elif sig == "as":
                pw.variant("as", lambda x: write_uuid_array(x, val))
        writer.array("{sv}", list(props.items()), write_prop)
    def write_ifaces(writer, ifaces):
        def write_iface(iw, kv):
            iface_name, props = kv
            _align(iw.buf, 8)
            iw.string(iface_name)
            write_props(iw, props)
        writer.array("{sa{sv}}", list(ifaces.items()), write_iface)
    def write_objs(writer, objs):
        def write_obj(ow, kv):
            path, ifaces = kv
            _align(ow.buf, 8)
            ow.object_path(path)
            write_ifaces(ow, ifaces)
        writer.array("{oa{sa{sv}}}", list(objs.items()), write_obj)

    write_objs(gmo_w, {
        "/org/bluez/hci0/dev_00_11_22_33_44_55": {
            "org.bluez.Device1": {
                "Connected": ("b", True),
                "UUIDs": ("as", [UUID_HFP_HF]),
            }
        }
    })
    gmo_msg = encode_message(
        MSG_METHOD_RETURN,
        9,
        [(HDR_REPLY_SERIAL, ("u", 1))],
        body=bytes(gmo_w.buf),
        body_sig="a{oa{sa{sv}}}",
    )
    gmo_decoded = decode_message(gmo_msg)
    objs = gmo_decoded["args"][0]
    dev_props = objs["/org/bluez/hci0/dev_00_11_22_33_44_55"]["org.bluez.Device1"]
    assert dev_props["Connected"] is True
    assert dev_props["UUIDs"] == [UUID_HFP_HF]

    nc_w = DbusWriter()
    nc_w.object_path("/org/bluez/hci0/dev_00_11_22_33_44_55")
    nc_w.uint32(0)
    nc_w.dict_sv({"Version": ("q", 0x0107)})
    nc_raw = encode_message(
        MSG_METHOD_CALL,
        7,
        [
            (HDR_PATH, ("o", PROFILE_PATH)),
            (HDR_INTERFACE, ("s", PROFILE_IFACE)),
            (HDR_MEMBER, ("s", "NewConnection")),
            (HDR_UNIX_FDS, ("u", 1)),
        ],
        body=bytes(nc_w.buf),
        body_sig="oha{sv}",
    )
    nc_decoded = decode_message(nc_raw, fds=[99])
    assert nc_decoded["args"][0] == "/org/bluez/hci0/dev_00_11_22_33_44_55"
    assert nc_decoded["args"][1] == 99

    st = {"ready": False}
    reply, changed, action = handle_at_line("AT+BRSF=871", st)
    assert b"+BRSF: 4" in reply and changed and action is None
    reply, changed, action = handle_at_line("AT+BVRA=1", st)
    assert b"OK" in reply and not changed and action == "start"
    reply, changed, action = handle_at_line("AT+BVRA=1,2", st)
    assert b"OK" in reply and action == "start"
    reply, changed, action = handle_at_line("AT+BVRA=0", st)
    assert b"OK" in reply and action == "stop"
    print("CortanaLinuxHfpRfcomm check OK")


def main():
    if "--check" in sys.argv[1:]:
        self_check()
        return 0
    monitor = LinuxHfpMonitor()

    def stop_handler(_signum, _frame):
        monitor.stopping = True

    signal.signal(signal.SIGTERM, stop_handler)
    signal.signal(signal.SIGINT, stop_handler)
    monitor.run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
