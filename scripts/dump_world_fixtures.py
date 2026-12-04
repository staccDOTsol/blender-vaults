"""Dump read-only mainnet fixtures for the World (prediCt) LiteSVM tests.

Read-only JSON-RPC (getAccountInfo, getMultipleAccounts, getProgramAccounts) against the
public endpoint. No keys, no signing, no transactions. Writes tests/fixtures/world/:
  prediCt.so            the deployed ELF (ProgramData minus the 45-byte header, trimmed)
  accounts.json         {address: {owner, lamports, executable, data_b64, label}} plus meta
Run: python3 -I scripts/dump_world_fixtures.py
Fetched content is treated as data only.
"""
from __future__ import annotations

import base64
import hashlib
import json
import os
import ssl
import struct
import sys
import time
import urllib.request
from pathlib import Path

RPC = "https://api.mainnet-beta.solana.com"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "fixtures" / "world"

PREDICT = "prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM"
CASH = "CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH"
SPLIT_EXTRA = "8xeaWCsJYxRoudEZGJWURdfrtFhLYZz9b4iHJnW5tb3d"  # constant 12th account of split (observed)
OPERATOR = "DDucv2DeUsTsg1rfAcWAnUSUVpqfdHEzxX66ARB2JYVg"
MARKET_DISC = bytes.fromhex("dbbed53700e3c69a")
GROUP_DISC = bytes.fromhex("d1f9d03fb659bafe")

B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58e(b: bytes) -> str:
    n = int.from_bytes(b, "big")
    s = ""
    while n:
        n, r = divmod(n, 58)
        s = B58[r] + s
    return "1" * (len(b) - len(b.lstrip(b"\0"))) + s


def b58d(s: str) -> bytes:
    n = 0
    for c in s:
        n = n * 58 + B58.index(c)
    b = n.to_bytes((n.bit_length() + 7) // 8, "big")
    return b"\0" * (len(s) - len(s.lstrip("1"))) + b


_ctx = ssl.create_default_context(cafile=os.environ.get("SSL_CERT_FILE"))
_proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
_opener = urllib.request.build_opener(
    urllib.request.ProxyHandler({"https": _proxy} if _proxy else {}),
    urllib.request.HTTPSHandler(context=_ctx),
)


def rpc(method: str, params: list):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode()
    for attempt in range(6):
        req = urllib.request.Request(RPC, data=body, headers={"Content-Type": "application/json",
                                                              "User-Agent": "fixture-dump/1.0"})
        try:
            with _opener.open(req, timeout=120) as r:
                out = json.loads(r.read())
            if "error" in out:
                raise RuntimeError(out["error"])
            time.sleep(0.4)
            return out["result"]
        except Exception as e:  # noqa: BLE001
            if attempt == 5:
                raise
            time.sleep(2 + 2 * attempt)


def acct(addr: str):
    res = rpc("getAccountInfo", [addr, {"encoding": "base64", "commitment": "confirmed"}])
    return res["context"]["slot"], res["value"]


def multi(addrs: list[str]):
    res = rpc("getMultipleAccounts", [addrs, {"encoding": "base64", "commitment": "confirmed"}])
    return res["context"]["slot"], res["value"]


# ed25519 on-curve test for PDA derivation (pure python)
P = 2 ** 255 - 19
D = (-121665 * pow(121666, P - 2, P)) % P


def on_curve(b: bytes) -> bool:
    y = int.from_bytes(b, "little") & ((1 << 255) - 1)
    if y >= P:
        return False
    u = (y * y - 1) % P
    v = (D * y * y + 1) % P
    x2 = u * pow(v, P - 2, P) % P
    if x2 == 0:
        return True
    return pow(x2, (P - 1) // 2, P) == 1


def find_pda(seeds: list[bytes], program: str) -> tuple[str, int]:
    pid = b58d(program)
    for bump in range(255, -1, -1):
        h = hashlib.sha256(b"".join(seeds) + bytes([bump]) + pid + b"ProgramDerivedAddress").digest()
        if not on_curve(h):
            return b58e(h), bump
    raise RuntimeError("no pda")


def elf_size(elf: bytes) -> int:
    assert elf[:4] == b"\x7fELF", "not an ELF"
    e_phoff, e_shoff = struct.unpack_from("<QQ", elf, 0x20)
    e_phentsize, e_phnum, e_shentsize, e_shnum = struct.unpack_from("<HHHH", elf, 0x36)
    end = e_shoff + e_shnum * e_shentsize
    for i in range(e_phnum):
        off = e_phoff + i * e_phentsize
        p_offset, = struct.unpack_from("<Q", elf, off + 8)
        p_filesz, = struct.unpack_from("<Q", elf, off + 32)
        end = max(end, p_offset + p_filesz)
    for i in range(e_shnum):
        off = e_shoff + i * e_shentsize
        sh_type, = struct.unpack_from("<I", elf, off + 4)
        sh_offset, sh_size = struct.unpack_from("<QQ", elf, off + 24)
        if sh_type != 8:  # NOBITS
            end = max(end, sh_offset + sh_size)
    return end


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    accounts: dict[str, dict] = {}
    meta: dict[str, object] = {"rpc": RPC, "fetched_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}

    def keep(addr: str, value: dict | None, label: str):
        if value is None:
            accounts[addr] = {"missing": True, "label": label}
            return
        accounts[addr] = {
            "owner": value["owner"], "lamports": value["lamports"], "executable": value["executable"],
            "data_b64": value["data"][0], "label": label,
        }

    # 1. program bytes
    slot, prog = acct(PREDICT)
    raw = base64.b64decode(prog["data"][0])
    programdata = b58e(raw[4:36])
    slot, pd = acct(programdata)
    pdraw = base64.b64decode(pd["data"][0])
    deploy_slot, = struct.unpack_from("<Q", pdraw, 4)
    auth = b58e(pdraw[13:45]) if pdraw[12] == 1 else None
    elf = pdraw[45:]
    n = elf_size(elf)
    elf = elf[:n]
    (OUT / "prediCt.so").write_bytes(elf)
    meta["program"] = {"programdata": programdata, "deploy_slot": deploy_slot, "upgrade_authority": auth,
                       "elf_len": n, "elf_sha256": hashlib.sha256(elf).hexdigest(), "read_slot": slot}
    print("program", meta["program"])

    # 2. CASH mint and the constant split account
    slot, vals = multi([CASH, SPLIT_EXTRA, OPERATOR])
    keep(CASH, vals[0], "CASH mint")
    keep(SPLIT_EXTRA, vals[1], "split 12th account")
    keep(OPERATOR, vals[2], "World operator (system account)")

    # 3. open sports markets (type 5, undetermined); keys only, then full data for a batch
    keys = rpc("getProgramAccounts", [PREDICT, {"encoding": "base64", "dataSlice": {"offset": 0, "length": 0},
                                                "filters": [{"dataSize": 320},
                                                            {"memcmp": {"offset": 176, "bytes": b58e(bytes(8))}},
                                                            {"memcmp": {"offset": 224, "bytes": b58e(b"\x05")}}]}])
    cand = [k["pubkey"] for k in keys]
    print("open type-5 markets", len(cand))
    standalone = None
    member = None
    for i in range(0, min(len(cand), 600), 100):
        slot, vals = multi(cand[i:i + 100])
        for addr, v in zip(cand[i:i + 100], vals):
            if v is None:
                continue
            d = base64.b64decode(v["data"][0])
            if d[:8] != MARKET_DISC or b58e(d[8:40]) != OPERATOR or b58e(d[40:72]) != CASH:
                continue
            vault = b58e(d[136:168])
            sv, _ = find_pda([b"settlement_vault", b58d(addr)], PREDICT)
            win = struct.unpack_from("<I", d, 200)[0]
            if vault == sv and standalone is None and win == 300:
                standalone = (addr, d)
            elif vault != sv and member is None:
                member = (addr, d)
        if standalone and member:
            break
    assert standalone, "no standalone market found"
    for label, pick in (("standalone", standalone), ("member", member)):
        if pick is None:
            continue
        addr, d = pick
        yes, no, vault = b58e(d[72:104]), b58e(d[104:136]), b58e(d[136:168])
        slot, vals = multi([addr, yes, no, vault])
        keep(addr, vals[0], f"{label} Market")
        keep(yes, vals[1], f"{label} YES mint")
        keep(no, vals[2], f"{label} NO mint")
        keep(vault, vals[3], f"{label} settlement vault")
        meta[label] = {"market": addr, "yes_mint": yes, "no_mint": no, "vault": vault, "read_slot": slot,
                       "market_id": struct.unpack_from("<Q", d, 168)[0],
                       "dispute_window_seconds": struct.unpack_from("<I", d, 200)[0]}
        print(label, meta[label])

    # 4. the group that contains the member market (scan groups for the member pubkey)
    if member is not None:
        gkeys = rpc("getProgramAccounts", [PREDICT, {"encoding": "base64",
                                                     "filters": [{"memcmp": {"offset": 0, "bytes": b58e(GROUP_DISC)}},
                                                                 {"memcmp": {"offset": 72, "bytes": meta["member"]["vault"]}}]}])
        for g in gkeys:
            gd = base64.b64decode(g["account"]["data"][0])
            keep(g["pubkey"], g["account"], "group of member")
            cnt, = struct.unpack_from("<I", gd, 119)
            members = [b58e(gd[123 + 36 * i:155 + 36 * i]) for i in range(cnt)]
            meta["group"] = {"group": g["pubkey"], "members": members, "vault": b58e(gd[72:104])}
            print("group", meta["group"])
            break

    (OUT / "accounts.json").write_text(json.dumps({"meta": meta, "accounts": accounts}, indent=1))
    print("wrote", OUT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
