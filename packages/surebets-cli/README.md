# surebets-cli

`surebets`: the SUREBET site and the **blender_binary** Solana program (`55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen`) from the command line.

```
npm install -g surebets-cli     # then: surebets <command>
npx surebets-cli <command>      # without installing
```

Node 20 or newer. The CLI bundles `surebets-sdk` (same repository and version); its only runtime dependency is `@solana/web3.js` v1.

## Commands

Read-only:

| Command | What it does |
|---|---|
| `surebets feed [--kind atomic\|race] [--limit n]` | live surebets from `https://surebets.fun/api/surebets` |
| `surebets leaderboard [--period today\|week\|all] [--wallet <pubkey>]` | lock leaderboard |
| `surebets markets` | every blender_binary market read from chain (getProgramAccounts): pool price, reserves, L, fees, depth, LP supply |
| `surebets pool <market\|id> [--sizes 1,10,100]` | one market in detail, with exact swap quotes |
| `surebets verify-program [--file <path.so>] [--sha256 <hex> --length <n>] [--program-id <pubkey>]` | hashes the deployed ProgramData and compares it with a local build, a given hash, or the known release (default) |

Transactions (built, simulated with `sigVerify: false`, printed as an unsigned v0 transaction in base64):

| Command | What it does |
|---|---|
| `surebets earn deposit <market\|id> --owner <pubkey> --amount <decimal>` | `split_mint` + `deposit_liquidity`, creating missing PASS/FAIL/LP token accounts |
| `surebets earn withdraw <market\|id> --owner <pubkey> --shares <n> \| --all [--no-merge]` | `withdraw_liquidity` + `merge_burn` while merging is open |
| `surebets lock --owner <pubkey> --surebet-id <id> \| --opportunity <hex> --notional <decimal> [--legs <file>] [--min-profit <decimal>]` | `begin_lock` + legs + `record_lock` (+ profit guard) |

Common options: `--slippage-bps <n>` (Earn, default 200), `--cu-price <microLamports>`, `--base usdc|cash` and `--kind atomic|race` (lock), `--json` (machine-readable output), `--rpc <url>` (default `$SOLANA_RPC_URL`, else `https://api.mainnet-beta.solana.com`), `--api <url>`.

A legs file for `lock` is JSON: `{"instructions": [{"programId": "...", "keys": [{"pubkey": "...", "isSigner": false, "isWritable": true}], "data": "<base64>"}]}`. The user (`--owner`) must be the only signer, as the site's indexer requires. Without legs, `record_lock` sees no balance rise and the simulation fails with `LockNoProfit (6142)`, which the CLI explains.

## Sending

Nothing is sent unless you pass **both** `--keypair <path>` and `--send`. Then the CLI:

1. refuses unless the simulation passed and the keypair is the `--owner` the transaction was built for;
2. refuses unless stdin is an interactive terminal;
3. prints a summary (action, amounts, signer, RPC host) and reads a typed confirmation: only the word `send` proceeds;
4. rebuilds with a fresh blockhash, signs, simulates again with signature verification, sends, and polls until confirmed.

The keypair file is the Solana CLI format (a JSON array of 64 bytes). The secret is never printed. Every other connection the CLI opens is read-only: its fetch refuses any JSON-RPC method outside a read allowlist, `sendTransaction` included. HTTP 429 and 503 are retried with exponential backoff (Retry-After honoured). RPC URLs are shown as host only, so API keys in paths or queries do not leak into output.

## Examples (mainnet, 4 Dec 2026)

```
$ surebets verify-program
program            55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen
programdata        GR9762qCcujzRHrHLLYUnDP3N2hD7vxoorLUwRfuHayE
last deploy slot   477507020
upgrade authority  331nEBz4i3XjyaUHVyHnpw9xBoW7D6P1qMPnUPd76Mth
on-chain bytes     457704 (read at slot 477516840 from https://api.mainnet-beta.solana.com)
expected           211be0b67a759d1cc40b76dd8b297400638ea97026bc5d814bfad997668edf65 (457704 bytes, release blender-binary-v2@61b2563)
sha256 on chain    211be0b67a759d1cc40b76dd8b297400638ea97026bc5d814bfad997668edf65 (first 457704 bytes)
zero padding       yes
trimmed sha256     13839a9b69776d2e5321d007003229525381acf5c46bda9ddd8111cbaf764862 (trailing zeros removed, the solana-verify convention)
MATCH: the deployed program is byte-identical to the expected build.

$ surebets markets
blender_binary 55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen: 1 market(s) at slot 477516857 (https://api.mainnet-beta.solana.com)
ID  MARKET      VER  KIND            STATUS   PRICE  RESERVES P/F  L  FEE   DEPTH 2PT   LP SUPPLY  EXPIRES
--  ----------  ---  --------------  ------  ------  ------------  -  ----  ----------  ---------  ----------------
 1  HnmD..sdDJ  v1   funding_regime  closed  0.5000  2/2           2  30bp  $1.00 USDC          -  2026-12-10 01:34

$ surebets feed
surebets.fun feed: 0 open, 0 atomic; sources: scanner fresh (0, 16s ago); window 60s
No surebets right now (last one seen 10m 23s ago).
```

`verify-program` exits 1 on a mismatch, so it can gate scripts. Exit codes: 0 ok, 1 failed (or mismatch, or failed simulation), 2 usage error.

## License

Apache-2.0
