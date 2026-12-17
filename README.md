<a href="https://fullstacc.fun"><img src="https://fullstacc.fun/hero.svg" alt="FullStacc Radio — Night Shift 24/7. Listen live." width="100%"></a>

▶ **[Listen live — FullStacc Radio 24/7](https://fullstacc.fun)** · [Embed the player](https://fullstacc.fun/embed) · [Stream URL](https://fullstacc.fun/stream)

---

# BlenderVaults

> **Contributor Attribution:** Strictly **ANON** (`ANON <anon@blendervaults.xyz>`)  
> **Target Track:** Solana *Perps & Prediction Markets* Hackathon - **$50K Main Track** (Phoenix · World · Solflare) + **$1K (+ up to $25K Backable) `$PREDICT` `pm-AMM` Spark Bounty**  
> **Core Stack:** Anchor v2 (`anchor-lang = "=2.0.0-rc.4"`, `anchor-spl = "=2.0.0-rc.4"`, `pinocchio = "0.11"`), Solana Agave `3.1.10` (`--tools-version v1.57`), Token-2022, LiteSVM `0.18.0`, Lean `4.36.0` + `aeyakovenko/lean-svm` (`--certify` sBPF v3), Vite `6.1` + React `18.3` + Wallet Standard (Solflare-first) + `@solana/actions` Blinks.

**BlenderVaults** coalesces and modernizes four foundational Solana DeFi primitives - `dboures/mango-blender`, `dboures/mango-blender-ui`, SPL `binary-oracle-pair`, and SPL `binary-option` - into one **100% permissionless (any SPL / Token-2022 mint pair)**, machine-checked Anchor v2 + Token-2022 + Lean-SVM protocol that mechanically unifies **Perpetuals**, **Lending Banks**, and **Prediction Markets**:

1. **Bidirectional Cash-and-Carry Funding Arbitrage (`CashAndCarry` & `ReverseCashAndCarry`)**: Pairs spot base collateral with an opposing $L\times$ short perp ($f_{\text{spot}} = \frac{L}{L+1}$, $f_{\text{perp}} = \frac{1}{L+1}$) on positive funding, or borrowed base + levered long perp (`bLONG-Lx`) on negative funding (`AutoFlipBidirectional`), guarded by permissionless `crank_rebalance` and **`FUNDING_NEG` Binary Hedges**.
2. **Delta-Neutral Tokenized Leveraged Short (`bSHORT-Lx`) & Long (`bLONG-Lx`) × AMM LP (`DeltaNeutralLp` & `HybridBorrowLpGamma`)**: Issues standalone composable Token-2022 **Tokenized Leveraged Perp** receipts (`bSHORT-Lx` & `bLONG-Lx`) paired atomically against simultaneous **CPMM ($w_b = 0.5$) or CLMM ($w_b(P) \in [0,1]$)** LP using the exact master split:
   $$f_{\text{LP}} = \frac{L}{L + w_b(P)}, \qquad f_{\text{perp}} = \frac{w_b(P)}{L + w_b(P)}$$
   (and extending via Borrow-Base + Perp Gamma to $f_{\text{LP}} > 100\%$ across permissionless `VenueBank`, **Marginfi v2 / Project 0 `p0`**, **Jupiter Lend v2**, **Kamino v2**, **DefiTuna**, and **Loopscale**), shielding CLMM breakout gamma/IL with **`OUT_OF_RANGE` Binary Option Hedges**.
3. **Unified Token-2022 Binary Oracle Pair, Binary Option & Gaussian `pm-AMM` Engine (`blender_binary`)**: Coalesces SPL `binary-oracle-pair` and SPL `binary-option` into one bug-free Anchor v2 / Token-2022 program (explicitly closing every source-verified upstream drain, frontrun, and underflow bug), upgrades settlement to permissionless on-chain oracles (`FundingRegime`, `PriceRangeBound`, `PriceAbove`), embeds Paradigm's Gaussian `pm-AMM` invariant, and routes natively to **`$PREDICT` `pm-AMM`** (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`).
4. **Machine-Checked Formal Verification (`formal/`)**: **38/38 catalog Lean `4.36.0` theorems** (**340 total `BlenderFormal.*` kernel theorems**, **0 `sorry`**, strictly `[propext, Classical.choice, Quot.sound]`, audited via `Lean.collectAxioms`) + bit-exact Rust & TypeScript ↔ Lean differential vector parity (32/32) + a real certified **`aeyakovenko/lean-svm` sBPF v3 ELF64 binary** (`formal/artifacts/blender_kernel.cert.so`, `3,200 bytes`, `71–100 CU`) executed live on LiteSVM `0.18`.

---

## Architecture Overview

```mermaid
flowchart LR
    U["User / Solflare Wallet / Blinks<br/>/deposit /short /long /hedge"] -->|Any SPL / Token-2022 Mint| V["blender_vaults<br/>bVAULT + bSHORT-Lx + bLONG-Lx<br/>8gyrzc...8XXQ"]
    K["Permissionless Keeper<br/>+ Jito Bundle Tip"] -->|crank_rebalance| V
    V -->|Zero-Copy Pinocchio CPI<br/>Perp / Spot / CPMM & CLMM LP / Banks| VN["blender_venue<br/>Perp + AMM + Permissionless Banks<br/>9ENg28...43k7"]
    V -->|Eco-Wide Wire Adapters| EXT["Phoenix Perps · Marginfi v2 / p0<br/>Kamino v2 · Jupiter Lend v2 · DefiTuna<br/>Loopscale · Orca · Raydium · Pacifica"]
    V -->|Binary Hedge CPI<br/>FUNDING_NEG / OUT_OF_RANGE| B["blender_binary<br/>Split/Merge + 4-Quad Netting<br/>+ Gaussian pm-AMM<br/>55U6wi...Kwen"]
    B -->|CPI / SDK Route| P["$PREDICT pm-AMM<br/>EvWE8L...75yV"]
    VN -.->|Permissionless Oracle Read| B
    L["Lean 4.36.0 + lean-svm<br/>38 Catalog / 340 Kernel Theorems<br/>0 sorry"] -->|math-vectors.json<br/>32/32 Bit-Exact Parity| M["crates/blender-math (#![no_std])<br/>+ packages/sdk BigInt Mirror"]
    L -->|--certify sBPF v3| ELF["blender_kernel.cert.so<br/>3,200 B · 2sLAGc...LxvS"]
    L -->|proof-manifest.json| UI["7-View Quant Terminal<br/>Instant Sim + Proof Explorer"]
```

### Live Solana Mainnet Programs

| Program | Solana Mainnet Program ID | Deploy Tx Signature | Runtime / Language |
|---|---|---|---|
| `blender_vaults` | [`8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ`](https://solscan.io/account/8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ) | [`3kB6XN9dndQ9jMKUxGJVpKQhWcfQzVHZVN5rsgpXtWdghWQENnNLwCxyo6szYBwUtDWEWUjVQfD3AA2BJAvyEaXo`](https://solscan.io/tx/3kB6XN9dndQ9jMKUxGJVpKQhWcfQzVHZVN5rsgpXtWdghWQENnNLwCxyo6szYBwUtDWEWUjVQfD3AA2BJAvyEaXo) | Anchor v2 (`=2.0.0-rc.4`) + Pinocchio `#![no_std]` |
| `blender_venue` | [`9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7`](https://solscan.io/account/9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7) | [`2kxnCqVNA3atq8MUuei4Uwf9TP3HTB84GC4Vhxg2fDyFGhcJHTYshpTkU7F5qpRJHajVsmeMZx9QRphHaunFvGvf`](https://solscan.io/tx/2kxnCqVNA3atq8MUuei4Uwf9TP3HTB84GC4Vhxg2fDyFGhcJHTYshpTkU7F5qpRJHajVsmeMZx9QRphHaunFvGvf) | Anchor v2 (`=2.0.0-rc.4`) + Pinocchio `#![no_std]` |
| `blender_binary` | [`55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen`](https://solscan.io/account/55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen) | [`2cnCAi7HYoLycNwgHwakvtgWGXXM6tbbA8k5ccpGVyAMktD3UiWuqwvfzFKvTpofWQduUauWB8QJjQ87v4bLpu4A`](https://solscan.io/tx/2cnCAi7HYoLycNwgHwakvtgWGXXM6tbbA8k5ccpGVyAMktD3UiWuqwvfzFKvTpofWQduUauWB8QJjQ87v4bLpu4A) | Anchor v2 (`=2.0.0-rc.4`) + Pinocchio `#![no_std]` |
| `blender_kernel` | `2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS` | Certified local artifact (`3,200 B`) | Certified `aeyakovenko/lean-svm` sBPF v3 ELF64 |

### Live Initialized Mainnet Accounts (`toroSOL` / `USDC`)

Base mint: `toroSOL` (`Gmd2K22WVRjhMH7eFfAWNa2y782zKSgHcgd8Gd457Mzt`, Token-2022 with 200 bps `TransferFeeConfig`) | Quote mint: `USDC` (`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, SPL Token).

| Account | Mainnet PDA | Owner Program | Init Tx Signature |
|---|---|---|---|
| `VenueMarket` (`toroSOL/USDC` CLMM + Perp) | [`FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi`](https://solscan.io/account/FwX2X3iFyk41A6PwQAYnBfMCf313j4YbptgWWUbiyERi) | `blender_venue` (`9ENg28...43k7`) | [`DW9xfrhemeB7v5uRQLe7BHikayzHAzMp6pj5B9pkiF2kZp6HucxhyCMTq5G79ZfQhFQRWzcQ7kg59tF4trqqT9t`](https://solscan.io/tx/DW9xfrhemeB7v5uRQLe7BHikayzHAzMp6pj5B9pkiF2kZp6HucxhyCMTq5G79ZfQhFQRWzcQ7kg59tF4trqqT9t) |
| `VenueBank` (`toroSOL` T22 Lending Bank) | [`DeNZ5P3ohEDJ4YjRKEMfTPYtDLVVF2BSyLrAYGQu3xuh`](https://solscan.io/account/DeNZ5P3ohEDJ4YjRKEMfTPYtDLVVF2BSyLrAYGQu3xuh) | `blender_venue` (`9ENg28...43k7`) | [`3J6NhQak32Ft7PsYzVYryw72gU3pM6A4kw7VpKv6ReTSeSu8diZSB25mmNYAZye8oCzQoeQLVaasALBXfMt2haPt`](https://solscan.io/tx/3J6NhQak32Ft7PsYzVYryw72gU3pM6A4kw7VpKv6ReTSeSu8diZSB25mmNYAZye8oCzQoeQLVaasALBXfMt2haPt) |
| `ShortPool` (`bSHORT-3x` `toroSOL/USDC`, id=1) | [`GnsbrqxuWD2bgAow7DYxJAdnbEBFANmt2jjKBK7zWDJP`](https://solscan.io/account/GnsbrqxuWD2bgAow7DYxJAdnbEBFANmt2jjKBK7zWDJP) | `blender_vaults` (`8gyrzc...8XXQ`) | [`4vfN9RQCHSCLtcX9ZhLw4fwiuMR5BeL6bvT5UsKGBrY53vmwF2aWDZ7p5grKpXNKU39Ysx71KnnMbosZocytJQ1q`](https://solscan.io/tx/4vfN9RQCHSCLtcX9ZhLw4fwiuMR5BeL6bvT5UsKGBrY53vmwF2aWDZ7p5grKpXNKU39Ysx71KnnMbosZocytJQ1q) |
| `BinaryMarket` (`FundingRegime` Gaussian `pm-AMM`, id=1) | [`HnmDxSe9Bmn1cw6LkEhPa46w3avycMMVxjRVjLqCsdDJ`](https://solscan.io/account/HnmDxSe9Bmn1cw6LkEhPa46w3avycMMVxjRVjLqCsdDJ) | `blender_binary` (`55U6wi...Kwen`) | [`2JSLHMM4dXCyn9xz5bpuVMhB6ReZTFMGFz1VzuE8Y3Eg43rPj4XqCQidnKRXDY7tfpZhZcSYf1hHqQrmnTMGKFyf`](https://solscan.io/tx/2JSLHMM4dXCyn9xz5bpuVMhB6ReZTFMGFz1VzuE8Y3Eg43rPj4XqCQidnKRXDY7tfpZhZcSYf1hHqQrmnTMGKFyf) |
| `BlenderVault` (`toroSOL/USDC` DN CLMM LP x 3x Short, id=1) | [`DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon`](https://solscan.io/account/DjZvjPiaZKgmfmgZoypAME6xJKPware2RTb1d62bxFon) | `blender_vaults` (`8gyrzc...8XXQ`) | [`Pf8tTabWNFV5edp7Da5a7KTijgvhVFQeh8aRZVD6u3d6n5x7KYzzppWtigxAdxT1NX7XKv1XTKL52k2SWizSkPp`](https://solscan.io/tx/Pf8tTabWNFV5edp7Da5a7KTijgvhVFQeh8aRZVD6u3d6n5x7KYzzppWtigxAdxT1NX7XKv1XTKL52k2SWizSkPp) |

Derived Token-2022 share & outcome mints: `bVAULT` share mint `6gVze9WAr9e5qY8NQ2eZdw2BiGvLN7h3dFgJR7ZezkL6`, `bSHORT-3x` receipt mint `85uVh4QS9aC3vwhbTaXE8K36QKaV64CRQctzkarysRTe`, `PASS` mint `2avHXujwvH1kTCnBddGEJFSpVC6zNZW6XPaYu8JyGFzh`, `FAIL` mint `9MMAxrt4x3qmubioJU9eboSDb1gdvJMKBmtj2z64miqX`.

---

## 15 Longtail Wins (`W1–W15`) Verification Scorecard

| ID | Capability | Primary Implementation | Verified Status |
|---|---|---|---|
| **W1** | Native `$PREDICT` `pm-AMM` Gaussian-LVR routing (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`) | `crates/blender-math/src/pm_amm.rs`, `programs/blender-binary`, `packages/sdk/src/adapters/predict.ts`, `scripts/mainnet-demo.sh` | **PASS** (Mainnet executable + T22 USDG + LiteSVM Gaussian `pm-AMM` swaps) |
| **W2** | Lean `4.36.0` + `lean-svm` Certified sBPF v3 Proof Suite (0 `sorry`) + In-App Proof Explorer | `formal/BlenderFormal/*.lean`, `formal/AuditMain.lean`, `app/src/components/ProofExplorer.tsx` | **PASS** (`38/38` catalog / `340` kernel theorems, `0 sorry`, `3,200 B` reproducible ELF) |
| **W3** | Phoenix Perpetuals (`phoenix-rise`) Zero-Copy CPI Adapter + Flight Builder Codes + Hawkeye Margin Preview | `programs/blender-vaults/src/adapters/phoenix.rs`, `packages/sdk/src/adapters/phoenix.ts`, `app/src/components/QuantLab.tsx` | **PASS** (Zero-copy decoder + SDK tests + UI Hawkeye gauge) |
| **W4** | Solflare-First Wallet Standard + Native `@solana/actions` Blinks (`/api/actions/{deposit,short,long,hedge}`) | `packages/actions/**`, `app/src/wallet/walletStandard.ts`, `app/src/components/BlinksHub.tsx` | **PASS** (`6/6` Blinks v2.2 HTTP/CORS/tx tests + UI Blinks Hub) |
| **W5** | World-Style Token-2022 Complete-Set `split`/`merge` & `$CASH`/`USDG` Collateral + Permissionless Oracle Settlement | `programs/blender-binary`, `app/src/components/BinaryDesk.tsx` | **PASS** (LiteSVM `e2e_binary_markets` + secondary-transfer redeem) |
| **W6** | Separate Composable Token-2022 Vault Share (`bVAULT`) + Bidirectional Levered Perp Tokens (`bSHORT-Lx` & `bLONG-Lx`) | `programs/blender-vaults` (`ix 0..3`, `13..16`), `app/src/components/ShortDesk.tsx` | **PASS** (LiteSVM live mint/crank/burn for BOTH `bSHORT-3x` & `bLONG-3x`) |
| **W7** | Token-2022 Showcase: On-Chain `MetadataPointer` + `TransferFeeConfig` Pre/Post Delta Safety + `TransferHook` Sizing | All 3 Anchor v2 programs (`after - before` balance deltas, `freeze_authority = None`) | **PASS** (Live LiteSVM 200 bps `TransferFeeConfig` inflation regression test) |
| **W8** | Permissionless `crank_rebalance` Keeper Bounties + Jito Bundle Atomic Tip Execution | `programs/blender-vaults` (`ix 3/7/16`), `packages/keeper/**` | **PASS** (Live LiteSVM keeper bounty payouts + `7/7` keeper tests) |
| **W9** | Zero-Operator-Key Immutable Hard Risk Ceilings (`percolator-lean` No-Rug Non-Interference) | `BlenderVault.hard_max_*`, never-pausable `withdraw`, `SvmTransitions.lean` T27 | **PASS** (Lean T27 + LiteSVM pause-withdraw & ceiling rejection regressions) |
| **W10** | Funding-Rate Prediction Tranche Markets (`FUNDING_POS` / `FUNDING_NEG` settled via cumulative funding oracle) | `programs/blender-binary` (`FundingRegime`), `programs/blender-vaults` (`ix 8/9`) | **PASS** (LiteSVM `e2e_cash_and_carry` full buy -> oracle settle -> redeem NAV compound) |
| **W11** | CLMM Gamma / Impermanent-Loss Range Binary Shield (`IN_RANGE` / `OUT_OF_RANGE`) | `programs/blender-binary` (`PriceRangeBound`), `programs/blender-vaults` (`ix 8/9`) | **PASS** (LiteSVM `e2e_delta_neutral_lp` $180 breakout settle + redeem + CLMM recenter) |
| **W12** | Anchor v2 (`=2.0.0-rc.4` + Pinocchio `#![no_std]` zero-copy Pod) + LiteSVM `0.18` CU & `.so` Benchmarks | `programs/**`, `tests/**`, `scripts/verify-all.sh` | **PASS** (`0` warnings, `764,528 B` total 3 programs, `11/11` LiteSVM suites) |
| **W13** | Zero-Wallet Instant Interactive 7-View Quant Terminal + Permissionless Any-Mint Launcher + 1-Click RPC Switch | `app/src/sim/quantEngine.ts`, `app/src/components/EcoRouter.tsx`, `app/src/App.tsx` | **PASS** (Headless Chrome CDP verified all 7 views at `1440x900`, `0` console errors) |
| **W14** | Strict ANON OpSec + Automated PII Lint Gate + Reproducible Checksums | `scripts/check-anon-pii.sh`, `Cargo.toml`, `package.json` | **PASS** (`146` repo files audited: `0` PII / path / email leaks) |
| **W15** | OrbitFlare / Helius Staked RPC Support + Permissionless Lending Banks (`VenueBank` + Marginfi v2 / Project 0 `p0`) + Mainnet Seeder | `programs/blender-venue` (`ix 13..18`), `packages/sdk/src/adapters/eco-router.ts`, `scripts/mainnet-demo.sh` | **PASS** (LiteSVM `VenueBank` lifecycle + `mainnet-demo.sh --dry-run` 11-step plan) |

---

## Verified SBF Bytecode & LiteSVM `0.18` Compute-Unit Telemetry

All artifacts and Compute Unit measurements below were recorded directly from `./scripts/verify-all.sh` (exit code `0`).

### Compiled On-Chain Artifacts

| Artifact | Program ID | Size (bytes) | SHA-256 | Toolchain |
|---|---|---:|---|---|
| `target/deploy/blender_venue.so` | `9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7` | `239,768` | `fd7b9ede1d8f7ad035c925457d6d43510c0179d9f9842f735965ea0ccc0ee4b4` | `cargo build-sbf --tools-version v1.57` (0 warnings) |
| `target/deploy/blender_binary.so` | `55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen` | `219,456` | `29f1af935cb55cf868703c16d11151c6bfce1abaf28220174e97477ec26f83ec` | `cargo build-sbf --tools-version v1.57` (0 warnings) |
| `target/deploy/blender_vaults.so` | `8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ` | `305,304` | `e3d7424a21ce491a900881560b4923a1527bb27749921e5ac789316e0b7ccd01` | `cargo build-sbf --tools-version v1.57` (0 warnings) |
| `formal/artifacts/blender_kernel.cert.so` | `2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS` | `3,200` | `c282294a659bfaea1c5cfe63760f9086c9f88474de04bdbddbded4fdf555c99a` | `lean-svm --certify` (sBPF v3, bit-for-bit reproducible) |

### Measured LiteSVM `0.18` Instruction Compute Units (CUs)

| Program | Instruction | Measured CUs | Notes |
|---|---|---:|---|
| `blender_vaults` | `init_vault` | `64,839` | Zero-copy Pod init + Token-2022 `MetadataPointer` mint + PDA vaults + venue CPIs |
| `blender_vaults` | `deposit` | `15,461` | Live NAV mark + ERC-4626 virtual shares + T22 `TransferFee` delta accounting |
| `blender_vaults` | `withdraw` (`CashAndCarry`) | `90,023` | Never-pausable atomic pro-rata spot + short perp unwind in 1 tx |
| `blender_vaults` | `withdraw` (`DeltaNeutralLp` CLMM) | `208,919` | Never-pausable atomic pro-rata CLMM LP + `bSHORT-Lx` unwind in 1 tx |
| `blender_vaults` | `crank_rebalance` (`CashAndCarry`) | `95,955` | Permissionless WAD split + spot swap + perp margin/short CPI + keeper bounty |
| `blender_vaults` | `crank_rebalance` (`DeltaNeutralLp` CPMM) | `165,932` | Permissionless $w_b=5000$ split + CPMM LP + `bSHORT-Lx` CPI + keeper bounty |
| `blender_vaults` | `crank_rebalance` (`DeltaNeutralLp` CLMM) | `343,268` | Dynamic Q64.64 $w_b(P)$ + CLMM LP + `bSHORT-Lx` sync + recenter |
| `blender_vaults` | `buy_binary_hedge` / `redeem_binary_hedge` | `93,447` / `35,494` | Live CPI to `blender_binary` Gaussian `pm-AMM` + NAV-compounding redeem |
| `blender_vaults` | `mint_short_receipt` (`bSHORT-Lx`) | `54,073` | Standalone composable Token-2022 3× leveraged short receipt |
| `blender_vaults` | `mint` / `crank` / `burn` (`bLONG-Lx`) | `53,803` / `56,971` / `51,679` | Standalone composable Token-2022 3× leveraged long receipt (`ix 13..16`) |
| `blender_binary` | `init_binary_market` | `34,608` | Strict `slot < mint_end < decide_end` + T22 PASS/FAIL mints (`freeze=None`) |
| `blender_binary` | `split_mint` / `merge_burn` | `39,645` / `39,151` | Exact 1:1 complete-set lock & symmetric PASS+FAIL burn |
| `blender_binary` | `trade_binary` (Case 2b `n_b=6,n_s=6,n=10`) | `99,754` | Fixed 4-quadrant netting closing SPL underflow panic, zero delegate lock |
| `blender_binary` | `buy_outcome_amm` (Gaussian `pm-AMM`) | `69,008` | Solvent split+swap with time-decaying dynamic $L(t)$ |
| `blender_binary` | `settle_from_oracle` / `redeem_settled` | `3,076` / `28,457` | Permissionless on-chain oracle settle + holder-signed secondary-transfer redeem |
| `blender_venue` | `init_bank` / `deposit_bank` / `borrow_bank` | `8,155` / `19,301` / `20,261` | Permissionless any-mint SPL/Token-2022 lending banks (`ix 13..18`) |
| `blender_kernel` | `ComputeDeltaSplit` / `DepositShares` / `RedeemShares` / `BinaryMintPair` | `88` / `99` / `100` / `71` | Certified `aeyakovenko/lean-svm` sBPF v3 ELF64 (`3,200 B`, `0` heap allocs) |

---

## Formal Verification Summary (Lean `4.36.0` + `aeyakovenko/lean-svm`)

All **38 catalog theorems** (**340 total `BlenderFormal.*` kernel theorems**) compile cleanly under `leanprover/lean4:v4.36.0` with **zero Mathlib**, **0 `sorry`**, **0 `admit`**, **0 `bv_decide`**, **0 `native_decide`**, and **0 custom axioms** - strictly within `[propext, Classical.choice, Quot.sound]` as verified automatically by `lake exe blender-audit` (`Lean.collectAxioms`).

| Module | Theorems | Scope | Upstream Exploits / Invariants Closed |
|---|---|---|---|
| `BlenderFormal.DeltaNeutral` | `T1–T5` | Exact conservation, zero net delta, bounds, monotonicity, BPS & WAD (`10^9`) `< 1 bps` rounding up to $100\times$ | Eliminates leverage-amplified rounding drift |
| `BlenderFormal.ClmmRebalance` | `T6–T9` | Factored unsigned Q64.64 $w_b(s)$ bounds, strict monotonicity, rebalance convergence, bounded fee equity conservation | Eliminates signed underflow & runaway rebalance fee bleed |
| `BlenderFormal.CashAndCarry` | `T10–T13` | Spot-price invariance, bounded basis-shock solvency, maintenance margin safety, positive-funding NAV monotonicity | Proves liquidation immunity across bounded basis shocks |
| `BlenderFormal.VaultShares` | `T14–T18` | `VIRTUAL_ASSETS=1, VIRTUAL_SHARES=1000` no-free-lunch, unconditional redeem solvency, universal anti-inflation, round-up, `bSHORT-Lx` bounds | Closes `mango-blender` first-depositor inflation & drawdown insolvency |
| `BlenderFormal.BinaryMarkets` | `T19–T25` | Pair conservation, symmetric merge, strict slot disjointness, 4-quadrant netting, zero-sum redemption, Gaussian `pm-AMM` solvency | Closes SPL `binary-oracle-pair` drain/frontrun & SPL `binary-option` Case 2 underflow |
| `BlenderFormal.SvmTransitions` | `T26–T30` | Signer/owner/discriminator gates, **Zero-Operator-Key No-Rug Non-Interference (`T27`)**, PDA/CPI pinning, reentrancy/aliasing, overflow abort | Closes `mango-blender` unbound venue substitution & operator rug paths |
| `BlenderFormal.LeanSvmKernel` | `T31–T34` | Direct `SvmState.mem` proofs on executable `SolanaM` code compiled to `blender_kernel.cert.so` (`3,200 B`) | Proves memory-level safety of certified sBPF v3 ELF64 binary |
| `BlenderFormal.EcoLeverage` | `T35–T38` | Reverse Cash-and-Carry (borrowed base + `bLONG-Lx`) exact delta & negative-funding NAV monotonicity, Hybrid Borrow-Base + Perp Gamma ($f_{\text{LP}} > 100\%$), Multi-Venue Split-Delta conservation ($\sum \Delta_i = \Delta_{\text{target}}$) | Machine-checks eco-wide bidirectional & cross-venue DN capital efficiency |

**Cross-Language Bit-Exact Parity:** `formal/artifacts/math-vectors.json` exports **32 deterministic Lean-evaluated vectors** verified bit-for-bit against BOTH Rust `crates/blender-math` (`8/8` passing) AND TypeScript `@blender-vaults/sdk` (`19/19` passing).

---

## Closed Upstream Security Regressions (All Verified in LiteSVM `0.18`)

| Source Prior Art | Original Vulnerability | BlenderVaults Fix & Regression Test |
|---|---|---|
| `mango-blender` | Unbound `mango_account`/`mango_group` substitution drain | Canonical `venue_program` / `venue_market` / custody vaults stored in zero-copy Pod `BlenderVault` + strict `address_eq` |
| `mango-blender` | First-depositor donation share-inflation attack & `0`-share mint | ERC-4626 virtual offset (`VIRTUAL_ASSETS = 1`, `VIRTUAL_SHARES = 1000`) + `require!(shares > 0)` (Proved in T16) |
| `mango-blender` | Margin-locked withdrawal DoS under leverage | Share-denominated `withdraw` performs atomic pro-rata spot/LP + perp/`bSHORT-Lx` unwind in 1 tx |
| `mango-blender` | Admin/operator rug or pause-withdrawal freeze | Immutable `hard_max_*` ceilings; `set_deposits_paused` pauses **deposits only** - `withdraw` is NEVER pausable (Proved in T27) |
| `mango-blender` | Stale / wide-confidence oracle manipulation | Hard `max_oracle_staleness_secs`, `max_oracle_conf_bps`, and `max_mark_deviation_bps` guards |
| SPL `binary-oracle-pair` | `Undecided` asymmetric burn drain (`0 PASS + X FAIL` drains `X`) | `merge_burn` strictly burns `pairs` of BOTH `PASS` and `FAIL` (Proved in T20) |
| SPL `binary-oracle-pair` | `slot == mint_end_slot` deposit/decide frontrun & `mint_end >= decide_end` | Strict `clock.slot < mint_end_slot < decide_end_slot`; `split_mint` requires `< mint_end_slot` (Proved in T21) |
| SPL `binary-option` | Case 2 `n - n_b - n_s` unsigned underflow panic (e.g. `n_b=6, n_s=6, n=10`) | Checked branch `(n_b + n_s) - n` in `u128` checked math across all 4 quadrants (Proved in T23) |
| SPL `binary-option` | `spl_approve` delegate burn breaks secondary transfers | Holder-signed (or Vault-PDA CPI-signed) `redeem_settled`, 100% Token-2022 secondary-transfer composable |
| Token-2022 Mints | `TransferFeeConfig` gross-vs-net share/escrow inflation | Universal pre/post token balance delta (`after - before`) accounting on every inbound transfer |

---

## One-Command Reproduction Guide

### Prerequisites
- Solana CLI `3.1.10+` (`cargo-build-sbf` - scripts pin `--tools-version v1.57`)
- Anchor CLI `1.0.2`, Rust `1.95+` (verified on `rustc 1.98.1`)
- Lean `4.36.0` (`elan` + `lake`)
- Node `22+` / `bun` or `pnpm`

### Run All 8 Verification Gates (Single Command)

```bash
./scripts/verify-all.sh
```

Individual gates:

```bash
# Gate 1: Build all 3 Anchor v2 SBF programs (--tools-version v1.57, 0 warnings)
./scripts/build-all.sh

# Gate 2: Pure #![no_std] fixed-point quant math + Lean parity vectors (8/8)
cargo test -p blender-math

# Gate 3 & 4: LiteSVM 0.18 Multi-Program E2E + Security Regressions + Certified Lean-SVM Kernel (11/11)
cargo test --manifest-path tests/Cargo.toml -- --nocapture

# Gate 5: Lean 4.36.0 (38/38 catalog, 340 kernel, 0 sorry) + lean-svm --certify reproducibility + manifest sync
./scripts/verify-formal.sh

# Gate 6: TypeScript SDK (19/19), Keeper (7/7), Actions/Blinks (6/6)
for pkg in packages/sdk packages/keeper packages/actions; do (cd "$pkg" && bun run typecheck && bun test); done

# Gate 7: Frontend production build (7 views, 0 errors)
cd app && bun run build

# Gate 8: Strict ANON OpSec & PII Lint Gate
./scripts/check-anon-pii.sh
```

### Run the Web Quant Terminal, Blinks Server & Mainnet `$PREDICT` Seeder & Initializer

```bash
# Interactive 7-view Quant Terminal (works immediately with zero wallet in Simulator mode)
cd app && bun install && bun run dev

# Solana Actions & Blinks server (Solflare-native /api/actions/{deposit,short,long,hedge})
cd packages/actions && bun install && bun run start

# Inspect or initialize live Solana Mainnet state (toroSOL/USDC across all 3 programs)
bun run scripts/mainnet-init.ts --dry-run

# Reproducible Mainnet Demo & $PREDICT pm-AMM Traction Runner (OrbitFlare / Helius / Mainnet)
./scripts/mainnet-demo.sh --dry-run
```

---

## Repository Structure

```text
blender-vaults/
├── crates/blender-math/         # Pure #![no_std] fixed-point quant engine (bit-exact with Lean 4)
├── programs/
│   ├── blender-venue/           # Anchor v2 deterministic Perp + CPMM/CLMM AMM + Permissionless Banks (ix 0..18)
│   ├── blender-binary/          # Anchor v2 Token-2022 Binary Oracle Pair + Binary Option + Gaussian pm-AMM (ix 0..10)
│   └── blender-vaults/          # Anchor v2 CashAndCarry/Reverse/DeltaNeutral/Hybrid Vaults + bSHORT-Lx & bLONG-Lx (ix 0..16)
├── formal/                      # Lean 4.36.0 (38 catalog / 340 kernel zero-sorry theorems) + lean-svm certified sBPF v3 ELF
├── packages/
│   ├── sdk/                     # Zero-copy TypeScript SDK + $PREDICT pm-AMM + Phoenix Rise + Marginfi v2 / Eco-Router
│   ├── keeper/                  # Permissionless rebalance crank + Jito tips + OrbitFlare/Helius RPC + Mainnet Seeder
│   └── actions/                 # @solana/actions v2.2 Solflare-native Blinks server (/deposit, /short, /long, /hedge)
├── app/                         # Vite 6.1 + React 18.3 + Wallet Standard 7-view Quant Terminal
├── tests/                       # LiteSVM 0.18 multi-program E2E, security regressions, Lean-SVM & vector parity
├── scripts/                     # build-all.sh, verify-formal.sh, verify-all.sh, check-anon-pii.sh, mainnet-init.ts, mainnet-demo.sh
└── docs/                        # architecture.md, formal-verification.md, ecosystem-research.md, prior-art.md, solana-dn-leverage-map.md
```

---

## License & Attribution

Licensed under **Apache-2.0**. Authored strictly under **ANON** (`ANON <anon@blendervaults.xyz>`).
