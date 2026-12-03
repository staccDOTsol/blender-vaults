# BlenderVaults - Master Quantitative & Systems Architecture Blueprint

> **Contributor Attribution:** Strictly **ANON** (`ANON <anon@blendervaults.xyz>` - zero PII, personal names, emails, or local machine paths anywhere in code, docs, IDL, UI, or git commits)  
> **Target Event:** Solana *Perps and Prediction Markets* Hackathon (Dec 1–8, 2026) - **Single Flagship Unified Monorepo** dual-qualifying for the **$50K Main Track** (Judges: **Phoenix**, **World**, **Solflare**) + **$1K (+ up to $25K Backable) `$PREDICT` `pm-AMM` Spark Bounty**  
> **Core Stack:** Anchor v2 (`anchor-lang = "=2.0.0-rc.4"`, `anchor-spl = "=2.0.0-rc.4"`, `pinocchio = "0.11"`, `anchor-cli 1.0.2`), Solana Agave `3.1.10` (`cargo build-sbf --tools-version v1.57`), Token-2022, LiteSVM `0.18.0`, Lean `4.36.0` + `aeyakovenko/lean-svm` (`--certify` sBPF v3), Vite `6.1` + React `18.3` + Wallet Standard (Solflare-first) + `@solana/actions` Blinks.

---

## 1. Executive Synthesis & Longtail Wins Alignment

**BlenderVaults** coalesces and modernizes four foundational Solana DeFi primitives - `dboures/mango-blender`, `dboures/mango-blender-ui`, SPL `binary-oracle-pair`, and SPL `binary-option` - into one composable, machine-checked Anchor v2 + Token-2022 + Lean-SVM protocol that mechanically unifies **Perpetuals** and **Prediction Markets**:

1. **Strategy 1 - On-Chain Cash-and-Carry Funding Arbitrage (`StrategyKind::CashAndCarry`)**: Holds spot base collateral paired with an opposing $L\times$ leveraged short perp position ($f_{\text{spot}} = \frac{L}{L+1}$, $f_{\text{perp}} = \frac{1}{L+1}$) to harvest positive perp funding & basis carry with net delta $\Delta = 0$. Managed near-realtime via permissionless `crank_rebalance` with adaptive negative-funding de-risking OR **Funding-Regime Binary Hedge (`FUNDING_NEG`)** protection.
2. **Strategy 2 - Delta-Neutral Tokenized Leveraged Short × AMM LP (`StrategyKind::DeltaNeutralLp`)**: Issues a standalone, composable Token-2022 **Tokenized Leveraged Short** receipt mint (`bSHORT-Lx`, continuously rebalanced at target leverage $L$) and pairs it atomically against a simultaneous **CPMM ($w_b = 0.5$) or CLMM ($w_b(P) \in [0, 1]$)** AMM LP using the exact master split:
   $$f_{\text{LP}} = \frac{L}{L + w_b(P)}, \qquad f_{\text{perp}} = \frac{w_b(P)}{L + w_b(P)}$$
   yielding net directional delta $\Delta_{\text{net}} = 0$ while capturing $+EV$ from AMM LP fees and perp funding, shielded against CLMM breakout gamma/IL via **`OUT_OF_RANGE` Binary Option Hedges**.
3. **Primitive 3 - Unified Token-2022 Binary Oracle Pair, Binary Option & `pm-AMM` Hedge Engine (`blender_binary`)**: Coalesces SPL `binary-oracle-pair` and SPL `binary-option` into one bug-free Anchor v2 / Token-2022 program (explicitly closing every source-verified upstream exploit documented in `docs/prior-art.md`), upgrades settlement to **permissionless on-chain oracles** (`FundingRegime`, `PriceRangeBound`, `PriceAbove`), embeds a solvent **Paradigm Gaussian `pm-AMM` / CPMM** split+swap engine, and routes natively to **`$PREDICT` `pm-AMM`** (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`).
4. **Machine-Checked Formal Verification (`formal/`)**: **34 Lean `4.36.0` theorems** (**0 `sorry`**, strictly `[propext, Classical.choice, Quot.sound]`, zero Mathlib) verified via `Lean.collectAxioms`, bit-exact differential JSON vectors checked against `crates/blender-math`, plus a real certified **`aeyakovenko/lean-svm` sBPF v3 ELF64 binary** (`formal/artifacts/blender_kernel.cert.so`) executed live in LiteSVM `0.18` and surfaced in the in-app **Proof Explorer**.

### Architecture Mapping of All 15 Longtail YUGE Ws (`W1–W15`)

| ID | Longtail Win | Architectural Home | Owner(s) |
|---|---|---|---|
| **W1** | Native `$PREDICT` `pm-AMM` Gaussian-LVR routing for `FUNDING_POS`/`FUNDING_NEG` & `IN_RANGE`/`OUT_OF_RANGE` hedges | `blender-math/src/pm_amm.rs`, `blender-binary` (`ix 5/6/10`), `sdk/src/adapters/predict.ts`, `scripts/mainnet-demo.sh` | `program-binary-venue`, `sdk-keeper`, `ui-builder` |
| **W2** | 34-Theorem Lean 4 + `lean-svm` Certified sBPF v3 Proof Suite (0 `sorry`) + In-App Proof Explorer | `formal/BlenderFormal/*.lean`, `formal/AuditMain.lean`, `app/src/components/ProofExplorer.tsx` | `lean-verifier`, `ui-builder`, `verifier` |
| **W3** | Phoenix Perpetuals (`phoenix-rise`) Zero-Copy CPI Adapter + Flight Builder Codes + Hawkeye Margin Preview | `blender-vaults/src/adapters/phoenix.rs`, `sdk/src/adapters/phoenix.ts`, `app/src/components/QuantLab.tsx` | `program-vaults`, `sdk-keeper`, `ui-builder` |
| **W4** | Solflare-First Wallet Standard + Native Solana Actions / Blinks (`@solana/actions`) | `packages/actions/**` (`/api/actions/deposit`, `/short`, `/hedge`), `app/src/wallet/walletStandard.ts`, `app/src/components/BlinksHub.tsx` | `sdk-keeper`, `ui-builder` |
| **W5** | World-Style Token-2022 Complete-Set `split`/`merge` & `$CASH`/USDG Collateral + Permissionless Oracle Settlement | `blender-binary` (`ix 1/2/7`, `token_interface`), `app/src/components/BinaryDesk.tsx` | `program-binary-venue`, `ui-builder` |
| **W6** | Separate Composable Token-2022 Vault Share (`bVAULT`) + Standalone Tokenized Leveraged Short (`bSHORT-Lx`) | `blender-vaults` (`LeveragedShortPool` + `BlenderVault`), `app/src/components/ShortDesk.tsx` | `program-vaults`, `ui-builder` |
| **W7** | Token-2022 Showcase: On-Chain Metadata Pointer + TransferFee Pre/Post Balance-Delta Safety + TransferHook Passthrough | All 3 programs (`after - before` delta accounting, `freeze_authority = None`, Token-2022 Metadata Pointer init) | `program-vaults`, `program-binary-venue` |
| **W8** | Permissionless `crank_rebalance` Keeper Bounties + Jito Bundle Atomic Tip Execution | `blender-vaults` (`ix 3/7`), `packages/keeper/**` (`jito.ts`, `crank.ts`) | `program-vaults`, `sdk-keeper` |
| **W9** | Zero-Operator-Key Immutable Hard Risk Ceilings (`percolator-lean` No-Rug Non-Interference) | `BlenderVault.hard_max_*`, withdrawals NEVER pausable, `SvmTransitions.lean` T27 | `program-vaults`, `lean-verifier` |
| **W10** | Funding-Rate Prediction Tranche Markets (`FUNDING_POS` / `FUNDING_NEG` settled via cumulative funding oracle) | `blender-binary` (`OraclePredicate::FundingRegime`) + `blender-vaults` (`ix 8/9`) | `program-binary-venue`, `program-vaults`, `ui-builder` |
| **W11** | CLMM Gamma / Impermanent-Loss Range Binary Shield (`IN_RANGE` / `OUT_OF_RANGE`) | `blender-binary` (`OraclePredicate::PriceRangeBound`) + `blender-vaults` (`ix 8/9`) | `program-binary-venue`, `program-vaults`, `ui-builder` |
| **W12** | Anchor v2 (`=2.0.0-rc.4` + Pinocchio `#![no_std]` zero-copy Pod) + LiteSVM `0.18` CU & `.so` Benchmarks | `programs/**`, `tests/**`, `scripts/verify-all.sh` | `program-vaults`, `program-binary-venue`, `verifier` |
| **W13** | Zero-Wallet Instant Interactive Quant Simulator + 1-Click Switch to Live Mainnet/Localnet RPC | `app/src/sim/quantEngine.ts`, `app/src/App.tsx` | `ui-builder` |
| **W14** | Strict ANON OpSec + Automated PII Lint Gate + Reproducible Checksums | `scripts/check-anon-pii.sh`, `Cargo.toml`, `package.json` | `verifier`, all workers |
| **W15** | OrbitFlare / Helius Staked RPC Support + Reproducible Mainnet `$PREDICT` `pm-AMM` Traction Seeder | `packages/keeper/src/rpc.ts`, `scripts/mainnet-demo.sh` | `sdk-keeper`, `verifier` |

---

## 2. Exact Monorepo Workspace Layout & Canonical IDs

```text
blender-vaults/
├── Cargo.toml                           # Workspace root (exact Anchor v2 =2.0.0-rc.4 & LiteSVM 0.18 pins)
├── Anchor.toml                          # anchor_version = "1.0.2", canonical localnet/mainnet program IDs
├── .gitignore                           # target/, node_modules/, dist/, formal/.lake/, formal/build/, .env
├── README.md                            # ANON hackathon overview, benchmarks, Lean 4 receipt, demo runbook
├── docs/
│   ├── prior-art.md                     # (Existing) Source-level prior-art audit & toolchain pins
│   ├── ecosystem-research.md            # (Existing) Hackathon intel, live 2026 program IDs, 15 Longtail Ws
│   ├── formal-verification.md           # (Existing) 34-theorem Lean 4 + Lean-SVM spec
│   └── architecture.md                  # (This file) Master blueprint & worker contracts
├── crates/
│   └── blender-math/                    # Pure #![no_std] Rust fixed-point quant engine (bit-exact w/ Lean 4)
│       ├── Cargo.toml
│       ├── src/
│       │   ├── lib.rs                   # Constants, MathError, re-exports
│       │   ├── u256.rs                  # Zero-dep U256 mul_div_floor/ceil, ceil_div, isqrt_u128/u256
│       │   ├── shares.rs                # ERC-4626 virtual-shares (VIRTUAL_ASSETS=1, VIRTUAL_SHARES=1000)
│       │   ├── delta_neutral.rs         # BPS & WAD (10^9) f_LP / f_perp splits & equity allocation
│       │   ├── clmm.rs                  # Q64.64 sqrt_price, factored w_b(s), LP amounts/value/recenter
│       │   ├── perp.rs                  # Signed PnL, cumulative funding, margin ratio, net delta bps
│       │   ├── binary.rs                # Fixed 4-quadrant SPL binary-option netting & pair conservation
│       │   └── pm_amm.rs                # Solvent split+swap CPMM + Paradigm Gaussian pm-AMM (CDF/PDF/Newton)
│       └── tests/
│           ├── property_invariants.rs   # Unit + exhaustive/property invariant tests
│           └── lean_vector_parity.rs    # Asserts bit-exact match vs formal/artifacts/math-vectors.json
├── programs/
│   ├── blender-vaults/                  # Anchor v2: LeveragedShortPool (bSHORT-Lx) + BlenderVault (bVAULT)
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs                   # declare_id!, #[program] dispatch (#[discrim = 0..12])
│   │       ├── state.rs                 # Zero-copy Pod LeveragedShortPool (400B) & BlenderVault (800B)
│   │       ├── errors.rs                # VaultError (6000..6049)
│   │       ├── events.rs                # emit! events (qualified anchor_lang::prelude::Address)
│   │       ├── token_ext.rs             # TransferFee delta helpers + Token-2022 Metadata Pointer init
│   │       ├── adapters/
│   │       │   ├── mod.rs               # VenueKind dispatch + CPI builders
│   │       │   ├── blender_venue.rs     # Live Pinocchio CPI to blender_venue (ix 2..11)
│   │       │   ├── blender_binary.rs    # Live Pinocchio CPI to blender_binary (ix 5, 9)
│   │       │   ├── phoenix.rs           # Phoenix Perps (Etrn.../phDEV...) + Ember + Flight/Hawkeye wire spec
│   │       │   └── external_venues.rs   # Drift v2, Raydium CPMM, Orca Whirlpools raw CPI wire specs
│   │       └── instructions/
│   │           ├── mod.rs
│   │           ├── short_pool.rs        # ix 0..3: init/mint/burn/crank_rebalance LeveragedShortPool
│   │           ├── vault_lifecycle.rs   # ix 4..6: init_vault, deposit, withdraw (atomic pro-rata unwind)
│   │           ├── crank_rebalance.rs   # ix 7: permissionless CashAndCarry + DeltaNeutralLp engine
│   │           ├── binary_hedge.rs      # ix 8..9: buy_binary_hedge, redeem_binary_hedge
│   │           └── admin_fees.rs        # ix 10..12: update_vault_params (clamped!), pause, harvest_fees
│   ├── blender-binary/                  # Anchor v2: Unified SPL binary-oracle-pair + binary-option + pm-AMM
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs                   # declare_id!, #[program] dispatch (#[discrim = 0..10])
│   │       ├── state.rs                 # Zero-copy Pod BinaryMarket (496B), enums, helpers
│   │       ├── errors.rs                # BinaryError (6100..6139)
│   │       ├── events.rs                # emit! events (qualified anchor_lang::prelude::Address)
│   │       ├── oracle.rs                # VenueMarket & Pyth PriceUpdateV2 deterministic reader
│   │       ├── predict_adapter.rs       # $PREDICT pm-AMM (EvWE8L...) CPI wire encoder (ix 10)
│   │       └── instructions/
│   │           ├── mod.rs
│   │           ├── init_market.rs       # ix 0: init_binary_market (strict slot ordering, Token-2022 mints)
│   │           ├── split_merge.rs       # ix 1..2: split_mint, merge_burn (fixes SPL drain & slot overlap!)
│   │           ├── trade_binary.rs      # ix 3: trade_binary (fixes SPL Case 2 underflow, no delegate hack!)
│   │           ├── amm.rs               # ix 4..6: seed_binary_amm, buy_outcome_amm, sell_outcome_amm
│   │           ├── settle_redeem.rs     # ix 7..9: settle_from_oracle, decide_authority, redeem_settled
│   │           └── predict_route.rs     # ix 10: route_predict_pm_amm CPI
│   └── blender-venue/                   # Anchor v2: Deterministic Perp + CPMM/CLMM AMM + Oracle Clearinghouse
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs                   # declare_id!, #[program] dispatch (#[discrim = 0..12])
│           ├── state.rs                 # Zero-copy Pod VenueMarket (456B), PerpPosition (128B), LpPosition (168B)
│           ├── errors.rs                # VenueError (6200..6239)
│           ├── events.rs                # emit! events (qualified anchor_lang::prelude::Address)
│           └── instructions/
│               ├── mod.rs
│               ├── market_oracle.rs     # ix 0..2: init_venue_market, update_oracle_and_funding, accrue_funding
│               ├── perp.rs              # ix 3..6, 12: init/deposit/withdraw/modify/liquidate perp
│               └── amm_lp.rs            # ix 7..11: spot_swap, init/add/remove/recenter LP
├── formal/                              # Lean 4.36.0 + aeyakovenko/lean-svm (34 theorems, 0 sorry)
│   ├── lean-toolchain                   # leanprover/lean4:v4.36.0
│   ├── lakefile.toml                    # blender_formal + lean-svm rev f68a7176...
│   ├── BlenderFormal.lean
│   ├── AuditMain.lean                   # Lean.collectAxioms gate + proof-manifest.json + math-vectors.json
│   ├── BlenderFormal/
│   │   ├── MathCore.lean
│   │   ├── DeltaNeutral.lean            # T1–T5
│   │   ├── ClmmRebalance.lean           # T6–T9
│   │   ├── CashAndCarry.lean            # T10–T13
│   │   ├── VaultShares.lean             # T14–T18
│   │   ├── BinaryMarkets.lean           # T19–T25
│   │   ├── SvmTransitions.lean          # T26–T30
│   │   └── LeanSvmKernel.lean           # T31–T34 (real sBPF v3 ELF64 kernel)
│   └── artifacts/
│       ├── proof-manifest.json
│       ├── math-vectors.json
│       └── blender_kernel.cert.so
├── packages/
│   ├── sdk/                             # TypeScript zero-copy PDA/ix builder + decoders + external venue adapters
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── constants.ts             # Canonical Program IDs + live 2026 Solana protocol IDs
│   │       ├── pdas.ts                  # Exact PDA derivations matching all 3 programs
│   │       ├── math.ts                  # BigInt mirror of blender-math + Gaussian pm-AMM LVR model
│   │       ├── decoders.ts              # Zero-copy DataView decoders matching exact byte offsets
│   │       ├── instructions/
│   │       │   ├── venue.ts
│   │       │   ├── binary.ts
│   │       │   └── vaults.ts
│   │       └── adapters/
│   │           ├── predict.ts           # Real $PREDICT pm-AMM (EvWE8L...) mainnet/localnet client
│   │           └── phoenix.ts           # Phoenix Perps (Etrn.../phDEV...) PerpAssetMap + Flight + Hawkeye
│   ├── keeper/                          # Permissionless rebalance crank + Jito Bundle + OrbitFlare/Helius RPC
│   │   ├── package.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── rpc.ts                   # OrbitFlare / Helius / Mainnet / Localnet RPC switcher
│   │       ├── jito.ts                  # Atomic Jito tip instruction & bundle submitter
│   │       ├── crank.ts                 # Monitors delta/leverage/range/funding & submits crank_rebalance
│   │       └── seeder.ts                # Mainnet traction & telemetry seeder (including $PREDICT pm-AMM swaps)
│   └── actions/                         # Solana Actions & Blinks server (@solana/actions, Solflare-native)
│       ├── package.json
│       └── src/
│           ├── server.ts                # /actions.json + /api/actions/{deposit,short,hedge} + CORS
│           └── handlers.ts
├── app/                                 # Vite 6.1 + React 18.3 + Wallet Standard (Solflare-first) Web Terminal
│   ├── package.json
│   ├── vite.config.ts
│   ├── tsconfig.json
│   ├── index.html
│   └── src/
│       ├── main.tsx
│       ├── App.tsx
│       ├── styles/theme.css             # Upgraded mango-blender dark obsidian-indigo + amber quant design system
│       ├── wallet/walletStandard.ts     # @wallet-standard/app (Solflare/Phantom/Backpack) + Mainnet/Sim mode
│       ├── sim/quantEngine.ts           # Instant zero-wallet live quant simulator (BigInt/exact math mirror)
│       ├── generated/proof-manifest.json # Synced from formal/artifacts/proof-manifest.json
│       └── components/
│           ├── Header.tsx
│           ├── VaultsOverview.tsx       # CashAndCarry + DeltaNeutralLp vault cards + Deposit/Withdraw/Crank
│           ├── QuantLab.tsx             # Interactive P / L / [Pa,Pb] / r_f lab + lightweight-charts + Hawkeye
│           ├── ShortDesk.tsx            # Standalone composable Token-2022 bSHORT-Lx mint/burn/rebalance
│           ├── BinaryDesk.tsx           # Split/Merge + Matched Trade + Gaussian pm-AMM vs CPMM LVR + $PREDICT
│           ├── ProofExplorer.tsx        # Interactive 34-theorem Lean 4 / Lean-SVM inspector & SHA-256 receipt
│           └── BlinksHub.tsx            # Copyable & testable 1-click Solflare Blink action cards
├── tests/                               # Host-side Rust LiteSVM 0.18 integration & adversarial security suite
│   ├── Cargo.toml
│   └── tests/
│       ├── harness.rs                   # Shared LiteSVM 0.18 loader (all 3 Anchor .so + blender_kernel.cert.so)
│       ├── cash_and_carry_e2e.rs        # Deposit -> crank -> funding accrue -> basis shock -> binary hedge -> withdraw
│       ├── delta_neutral_lp_e2e.rs      # CPMM & CLMM deposit -> bSHORT-Lx + LP -> price move -> recenter -> IL hedge
│       ├── binary_markets_e2e.rs        # Split/merge, 4-quadrant trade, Gaussian pm-AMM, oracle settle, redeem
│       ├── security_regression.rs       # Reproduces & proves FIXED all mango-blender + SPL binary bugs + no-rug!
│       └── lean_kernel_litesvm.rs       # Loads formal/artifacts/blender_kernel.cert.so and executes all 4 ixs
└── scripts/
    ├── build-all.sh                     # cargo build-sbf --tools-version v1.57 for all 3 programs
    ├── verify-formal.sh                 # Lean 4 build + blender-audit + certified ELF repro + math parity
    ├── check-anon-pii.sh                # Hard CI lint failing on any PII/username/email leak
    ├── verify-all.sh                    # Runs build-all + cargo test + LiteSVM + verify-formal + app build + PII check
    └── mainnet-demo.sh                   # Reproducible mainnet deploy/seed + $PREDICT pm-AMM tx proof logger
```

### Canonical Program IDs (Verified 32-Byte Base58 - ANON Deterministic Defaults)

| Program | Canonical Program ID (`declare_id!` & `Anchor.toml`) | Notes |
|---|---|---|
| `blender_vaults` | `8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ` | Anchor v2 (`=2.0.0-rc.4`) |
| `blender_binary` | `55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen` | Anchor v2 (`=2.0.0-rc.4`) |
| `blender_venue` | `9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7` | Anchor v2 (`=2.0.0-rc.4`) |
| `blender_kernel` (`LeanSvmKernel`) | `2sLAGcn8JnD3gvkQUbcAw3JrjGUgfhXuJkgR9BzALxvS` | Certified `lean-svm` sBPF v3 `.so` |

> **Mainnet Note:** LiteSVM and localnet tests use the 4 canonical IDs above verbatim. For live Mainnet deployments, update `[programs.mainnet]` via `anchor keys sync` with freshly generated ANON keypairs (never committed to git).

### External Verified Solana Mainnet Protocol IDs (Constants in `blender-vaults`, `blender-binary`, `packages/sdk`)

| External Protocol | Verified Address | Usage in BlenderVaults |
|---|---|---|
| **Token-2022** | `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb` | Native mints (`bVAULT`, `bSHORT-Lx`, `PASS`/`FAIL`) & collateral |
| **SPL Token (Legacy)** | `TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA` | Universal `TokenInterface` backwards compatibility |
| **`$PREDICT` `pm-AMM` (Bounty)** | `EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV` | Mainnet/localnet prediction AMM CPI & SDK routing (`W1`) |
| **`$PREDICT` Mainnet `USDG` (T22)** | `2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH` | Mainnet Token-2022 collateral for `$PREDICT` `pm-AMM` |
| **Phoenix Perpetuals (Mainnet / Beta)** | `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` / `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf` | `VenueKind::PhoenixPerp` (`W3`, Judge: Phoenix) |
| **Phoenix Ember Margin** | `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy` | Phoenix Perps Token-2022 margin engine |
| **Phoenix Spot v1** | `PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY` | Atomic crankless spot leg adapter |
| **Drift Protocol v2** | `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH` | `VenueKind::DriftV2` funding-arb perp adapter |
| **Orca Whirlpools (CLMM)** | `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc` | `VenueKind::OrcaWhirlpool` CLMM LP adapter |
| **Raydium CPMM / CLMM** | `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` / `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK` | `VenueKind::RaydiumCpmm` CPMM/CLMM LP adapter |
| **World `prediCt` / `$CASH` (T22)** | `prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM` / `CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH` | Reference complete-set UX & `$CASH` Token-2022 compatibility (`W5`) |
| **Pyth Pull / Pyth Lazer** | `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` / `pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt` | Pull oracle verification (`PriceUpdateV2`) |
| **Jito Mainnet Tip Account** | `96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5` | Atomic MEV-safe rebalance bundle tips (`W8`) |

> **Explicit Non-Targets (2026 Sunsets / Quant Caveats):** Do NOT wire Adrena, Flash Trade, Switchboard (Solana), or Zeta L1 (sunset/pivoted). Do NOT wire Jupiter Perps (`PERPHj...`) as a Strategy 1 funding-harvest venue (JLP charges hourly borrow fees to shorts rather than paying two-sided P2P funding).

---

## 3. Verified Toolchain & Zero-Guesswork Anchor v2 (`2.0.0-rc.4`) Build Rules

### Mandatory Build Command
```bash
# ALWAYS pass --tools-version v1.57 (ships rustc 1.95.0 required by anchor-lang =2.0.0-rc.4).
# NEVER run bare `cargo build-sbf` (defaults to v1.52 / rustc 1.89 and fails MSRV!).
cargo build-sbf --tools-version v1.57 --manifest-path programs/blender-venue/Cargo.toml
cargo build-sbf --tools-version v1.57 --manifest-path programs/blender-binary/Cargo.toml
cargo build-sbf --tools-version v1.57 --manifest-path programs/blender-vaults/Cargo.toml
```

### Mandatory Anchor v2 (`=2.0.0-rc.4`) Coding Rules (All Program Workers MUST Follow)
1. **`#![cfg_attr(not(feature = "idl-build"), no_std)]`** in every program `lib.rs` (zero heap allocations on hot paths; use `extern crate alloc;` only if needed).
2. **No `<'info>` lifetimes**: `#[derive(Accounts)] pub struct Foo { ... }`; handlers take `ctx: &mut Context<Foo>`.
3. **Explicit 1-byte discriminators**: Every `#[program]` instruction MUST carry `#[discrim = N]` (`0, 1, 2, ...`) so cross-program Pinocchio CPIs and TypeScript SDK instruction encoders are 1-byte deterministic.
4. **Cross-architecture `bytemuck::Pod` safety (CRITICAL!)**: On macOS ARM64 host (`LiteSVM`), `align_of::<u128>() == 16`, whereas on SBF `.so`, `align_of::<u128>() == 8`. Therefore, **NO `#[account]` struct may contain a bare `u128` or `i128` field!** Store all 128-bit values as little-endian `[u8; 16]` with inline `get_*() -> u128/i128` and `set_*(v)` methods, order fields in non-increasing alignment (`[u8; 32]` -> `u64`/`i64` -> `[u8; 16]` -> `u32`/`i32` -> `u16` -> `u8` + explicit `_pad`), and assert exact byte size with `const _: () = assert!(core::mem::size_of::<MyAccount>() == N);`.
5. **Qualified `Address` in `emit!` structs (CRITICAL!)**: Every `#[event]` struct field storing an address MUST use the qualified path `anchor_lang::prelude::Address` (or `[u8; 32]`), never bare `Address`, so `anchor-lang 2.0.0-rc.4`'s 1-arg `emit!(...)` macro computes stack buffer size automatically.
6. **Universal Token-2022 + TransferFee Delta Accounting**: Use `Interface<TokenInterface>` + `anchor_spl::token::TokenCpiExt` (`transfer_checked`, `mint_to`, `burn`). On EVERY inbound token transfer into a vault or escrow, measure `actual_in = vault_after.amount.checked_sub(vault_before.amount)?` (calling `.reload()` or reading raw SPL token bytes at offset `64..72`) so Token-2022 `TransferFeeConfig` mints can NEVER cause share/escrow insolvency.
7. **Cross-Program CPIs without Borrow Conflicts**: When `blender_vaults` CPIs into `blender_venue` or `blender_binary` (or `blender_binary` CPIs into `$PREDICT`), pass CPI target state accounts as `UncheckedAccount` (verifying owner & PDA address explicitly before/after CPI!) and invoke via `pinocchio::cpi::invoke_signed_with_bounds::<N, _>` or `anchor_lang::cpi::unchecked_invoke_signed_fixed`.
8. **Dependency Pins**: Use the exact verified pins from `docs/prior-art.md` §7.2–7.3 (`anchor-lang = "=2.0.0-rc.4"`, `anchor-spl = "=2.0.0-rc.4"`, `pinocchio = "0.11"`, `pinocchio-system = "0.6.1"`, `pinocchio-token = "0.6"`, `pinocchio-token-2022 = "0.3"`, `solana-address = "2.7.0"`, `litesvm = "0.18.0"`, `solana-fee = "~4.3.0"`, Vite `6.1.1`, React `18.3.1`, `@wallet-standard/app ^1.1.0`, `lightweight-charts ^5.3.0`).

---

## 4. Quantitative Fixed-Point Mathematics Specification (`crates/blender-math` ↔ `formal/`)

Every function in `crates/blender-math` (`#![no_std]`, zero floats, overflow-checked `u128`/`i128`/`U256`) MUST agree **bit-for-bit** with `formal/BlenderFormal/*.lean` (verified automatically by `crates/blender-math/tests/lean_vector_parity.rs` reading `formal/artifacts/math-vectors.json`).

### 4.1 Canonical Precision & Immutable Protocol Ceilings

| Constant | Rust Type & Value | Meaning |
|---|---|---|
| `BPS` | `u64 = 10_000` | Basis points (`1 bps = 0.01%`) |
| `SPLIT_SCALE` (`WAD`) | `u64 = 1_000_000_000` | Capital allocation scale (`10^9`, guarantees `< 1 bps` net-delta rounding error for all $L \le 100\times$) |
| `Q64_ONE` | `u128 = 1u128 << 64` | Q64.64 fixed-point unity (`sqrt_price_x64`, `cum_funding_q64`, `price_raw_q64`) |
| `PRICE_PRECISION` | `u64 = 1_000_000` | Human oracle price scale (`1e6`, e.g., `$150.00 = 150_000_000`) |
| `VIRTUAL_ASSETS` | `u64 = 1` | ERC-4626 virtual asset offset (unconditional redeem solvency + universal zero-profit anti-inflation!) |
| `VIRTUAL_SHARES` | `u64 = 1_000` | ERC-4626 virtual share offset (`10^3`; with `share_decimals = min(quote_decimals + 3, 9)`, initial 6-dec USDC share price = exact `1.000000`) |
| `HARD_MAX_LEVERAGE_BPS` | `u32 = 200_000` | Absolute leverage ceiling (`20x`; minimum `10_000` = `1x`, default `30_000` = `3x`) |
| `HARD_MAX_REBALANCE_SLIPPAGE_BPS` | `u16 = 50` | Maximum NAV loss per single rebalance crank (`0.50%`) |
| `HARD_MAX_KEEPER_BOUNTY_BPS` | `u16 = 25` | Maximum permissionless keeper tip (`0.25%`) |
| `HARD_MAX_HEDGE_BUDGET_BPS` | `u16 = 1_000` | Maximum binary hedge allocation (`10.00%` of NAV) |
| `HARD_MAX_WITHDRAW_FEE_BPS` | `u16 = 100` | Maximum exit fee (`1.00%`) |
| `HARD_MAX_PERF_FEE_BPS` | `u16 = 2_000` | Maximum high-water-mark performance fee (`20.00%`) |
| `HARD_MAX_MGMT_FEE_BPS` | `u16 = 500` | Maximum annualized management fee (`5.00%`) |
| `MIN_MAINT_MARGIN_BPS` | `u16 = 500` | Minimum perp maintenance margin ratio (`5.00%`) |
| `SECONDS_PER_DAY` / `YEAR` | `u64 = 86_400` / `31_536_000` | Exact funding & management fee denominators |

### 4.2 Exact 256-Bit Primitives (`crates/blender-math/src/u256.rs`)
- `U256([u64; 4])` little-endian limb helper with zero external crates:
  - `mul_div_floor_u128(a: u128, b: u128, denom: u128) -> Result<u128>`
  - `mul_div_ceil_u128(a: u128, b: u128, denom: u128) -> Result<u128>`
  - `mul_div_floor_u64(a: u64, b: u64, denom: u64) -> Result<u64>`
  - `mul_div_ceil_u64(a: u64, b: u64, denom: u64) -> Result<u64>`
  - `ceil_div_u128(a: u128, denom: u128) -> Result<u128>` (`0` if `a == 0`, else `(a - 1) / denom + 1`)
  - `isqrt_u128(n: u128) -> u128` & `isqrt_u256(n: U256) -> u128` (exact integer Newton floor $\lfloor \sqrt{n} \rfloor$).

### 4.3 ERC-4626 Virtual-Shares Vault Accounting (`shares.rs` ↔ Lean T14–T18)
Let $A = \text{total\_assets\_quote}$, $S = \text{total\_shares}$, $\Delta_A = 1$, $\Delta_S = 1\_000$:
- **Deposit (round DOWN, favors vault):**
  $$\text{preview\_deposit}(x, A, S) = \left\lfloor \frac{x \cdot (S + \Delta_S)}{A + \Delta_A} \right\rfloor$$
- **Redeem (round DOWN, favors vault):**
  $$\text{preview\_redeem}(s, A, S) = \left\lfloor \frac{s \cdot (A + \Delta_A)}{S + \Delta_S} \right\rfloor$$
- **Withdraw (round UP, favors vault):**
  $$\text{preview\_withdraw}(x, A, S) = \left\lceil \frac{x \cdot (S + \Delta_S)}{A + \Delta_A} \right\rceil$$
- **Mint (round UP, favors vault):**
  $$\text{preview\_mint}(s, A, S) = \left\lceil \frac{s \cdot (A + \Delta_A)}{S + \Delta_S} \right\rceil$$
- **Proved Invariants**:
  1. `preview_redeem(preview_deposit(x, A, S), A + x, S + s) <= x` for ALL `x, A, S` (no free lunch, T14).
  2. `preview_redeem(s, A, S) <= A` unconditionally for ALL `s <= S` (never insolvent even at 99.99% drawdown, T15).
  3. Starting from `(0, 0)`, for ANY attacker deposit $a \ge 1$, ANY direct donation $D$, and ANY victim deposit $x$: `attacker_out <= a + D` unconditionally (zero-profit donation inflation immunity, T16).
  4. **Management + High-Water-Mark Performance Fee Crystallization**:
     - Management fee quote: $f_{\text{mgmt}} = \left\lfloor \frac{A \cdot \text{mgmt\_bps} \cdot \Delta t}{\text{BPS} \cdot 31\_536\_000} \right\rfloor$
     - Current NAV per share in Q64.64: $p_S = \left\lfloor \frac{(A + 1) \cdot 2^{64}}{S + 1000} \right\rfloor$. If $p_S > \text{hwm}$: gain quote $G = \left\lfloor \frac{(p_S - \text{hwm}) \cdot S}{2^{64}} \right\rfloor$, performance fee quote $f_{\text{perf}} = \left\lfloor \frac{G \cdot \text{perf\_bps}}{\text{BPS}} \right\rfloor$, update $\text{hwm} \leftarrow p_S$.
     - Fee shares minted to `fee_recipient` (non-dilutive to NAV): $s_{\text{fee}} = \text{preview\_deposit}(f_{\text{tot}}, A - f_{\text{tot}}, S)$ (requires $f_{\text{tot}} < A$).

### 4.4 Unified Master Delta-Neutral Split (`delta_neutral.rs` ↔ Lean T1–T5)
Given target perp leverage $L_{\text{bps}} \in [10\_000, 200\_000]$ and long-leg base weight $w_{b,\text{bps}} \in [0, 10\_000]$:
- **Cash-and-Carry (`StrategyKind::CashAndCarry`)** is the exact boundary case $w_{b,\text{bps}} = 10\_000$ ($100\%$ base spot): $f_{\text{spot}} = \frac{L}{L+1}$, $f_{\text{perp}} = \frac{1}{L+1}$.
- **Delta-Neutral CPMM LP** is the exact case $w_{b,\text{bps}} = 5\_000$ ($50\%$ base): $f_{\text{LP}} = \frac{2L}{2L+1}$, $f_{\text{perp}} = \frac{1}{2L+1}$.
- **Delta-Neutral CLMM LP** uses dynamic $w_{b,\text{bps}}(P) \in [0, 10\_000]$ from §4.5!
- **Display BPS Split** (`compute_delta_neutral_split_bps`):
  $$f_{\text{LP,bps}} = \left\lfloor \frac{L_{\text{bps}} \cdot 10\_000}{L_{\text{bps}} + w_{b,\text{bps}}} \right\rfloor, \qquad f_{\text{perp,bps}} = 10\_000 - f_{\text{LP,bps}}$$
- **Execution WAD Split (`SPLIT_SCALE = 10^9`, guarantees $< 1\text{ bps}$ net-delta error across all $L \le 100\times$!)**:
  $$f_{\text{LP,wad}} = \left\lfloor \frac{L_{\text{bps}} \cdot 10^9}{L_{\text{bps}} + w_{b,\text{bps}}} \right\rfloor, \qquad f_{\text{perp,wad}} = 10^9 - f_{\text{LP,wad}}$$
- **Exact Deployable Equity Split (`allocate_deployable_equity`)**:
  For deployable equity $E_{\text{dep}} = E - \left\lceil \frac{E \cdot \rho_{\text{bps}}}{\text{BPS}} \right\rceil$:
  $$E_{\text{LP}}^* = \left\lfloor \frac{E_{\text{dep}} \cdot f_{\text{LP,wad}}}{10^9} \right\rfloor, \qquad E_{\text{perp}}^* = E_{\text{dep}} - E_{\text{LP}}^*$$
  Exact conservation: $E_{\text{LP}}^* + E_{\text{perp}}^* = E_{\text{dep}}$ (zero dust leak), and target short base notional is matched directly to $N_{\text{short}}^* = \left\lfloor \frac{E_{\text{LP}}^* \cdot w_{b,\text{bps}}}{10\_000} \right\rfloor$ (driving actual post-rebalance delta error to $\le 1$ atomic unit!).

### 4.5 Exact Q64.64 CLMM & CPMM Valuation, Weight & Envelope Delta (`clmm.rs` ↔ Lean T6–T9)
Let raw atom price be $P_{\text{raw}} = \frac{\text{quote\_atoms}}{\text{base\_atoms}} = \frac{P_{e6} \cdot 10^{d_q}}{10^6 \cdot 10^{d_b}}$, and let $s = \lfloor \sqrt{P_{\text{raw}}} \cdot 2^{64} \rfloor$, $s_a = \lfloor \sqrt{P_{a,\text{raw}}} \cdot 2^{64} \rfloor$, $s_b = \lfloor \sqrt{P_{b,\text{raw}}} \cdot 2^{64} \rfloor$ (`u128`):
- **Price ↔ SqrtPrice conversions**:
  - `price_e6_to_price_raw_q64(price_e6, base_dec, quote_dec) -> u128` via `U256`: `(price_e6 << 64) * 10^quote_dec / (10^6 * 10^base_dec)`.
  - `price_e6_to_sqrt_x64(price_e6, base_dec, quote_dec) -> u128`: `isqrt_u256(price_raw_q64 << 64)`.
- **Factored Unsigned CLMM Base Weight `clmm_base_weight_bps(s, sa, sb) -> u64`** (zero signed subtraction, strictly immune to underflow!):
  - If $s \le s_a$: return `10_000` (100% base).
  - If $s \ge s_b$: return `0` (100% quote).
  - If $s_a < s < s_b$: let $A = s \cdot (s_b - s) > 0$ (`U256`) and $B = s_b \cdot (s - s_a) > 0$ (`U256`):
    $$w_{b,\text{bps}}(s; s_a, s_b) = \left\lfloor \frac{A \cdot 10\_000}{A + B} \right\rfloor$$
  - Note: For CPMM (`amm_mode == 0`), $w_{b,\text{bps}} \equiv 5\_000$ identically; at geometric midpoint $s = \sqrt{s_a s_b}$, $w_b = 5\_000$ for every symmetric range width!
- **Exact Token Reserves & Envelope Delta (`clmm_amounts_from_liquidity`)**:
  - For $s_a < s < s_b$ with liquidity $L_{\text{amm}}$:
    - Base atoms (= exact instantaneous LP delta $\frac{dV_{\text{LP}}}{dP}$!):
      $$x(s) = \left\lfloor \frac{L_{\text{amm}} \cdot (s_b - s) \cdot 2^{64}}{s \cdot s_b} \right\rfloor$$
    - Quote atoms:
      $$y(s) = \left\lfloor \frac{L_{\text{amm}} \cdot (s - s_a)}{2^{64}} \right\rfloor$$
  - For $s \le s_a$: $x = \left\lfloor \frac{L_{\text{amm}} \cdot (s_b - s_a) \cdot 2^{64}}{s_a \cdot s_b} \right\rfloor, \; y = 0$.
  - For $s \ge s_b$: $x = 0, \; y = \left\lfloor \frac{L_{\text{amm}} \cdot (s_b - s_a)}{2^{64}} \right\rfloor$.
  - Total LP value in quote: $V_{\text{LP}} = y + \left\lfloor \frac{x \cdot P_{\text{raw,q64}}}{2^{64}} \right\rfloor$.
- **CPMM Reserves & Value (`amm_mode == 0`)**:
  - $x = \left\lfloor \frac{L_{\text{amm}} \cdot 2^{64}}{s} \right\rfloor$, $y = \left\lfloor \frac{L_{\text{amm}} \cdot s}{2^{64}} \right\rfloor$, $V_{\text{LP}} = x \cdot P_{\text{raw}} + y \approx 2 L_{\text{amm}} \sqrt{P_{\text{raw}}}$, $\Delta_{\text{LP}} = x$.
- **Target Liquidity from Quote Budget (`clmm_liquidity_from_quote_budget`)**:
  - Given target LP value $V_{\text{LP}}^*$, target base quote-value is $V_x = \lfloor V_{\text{LP}}^* \cdot w_b / 10\_000 \rfloor$, target quote is $V_y = V_{\text{LP}}^* - V_x$; derive $L_{\text{amm}} = \min(L_x(V_x / P), L_y(V_y))$ (or exact $L_{\text{amm}} = \lfloor \frac{V_{\text{LP}}^* \cdot s_b \cdot 2^{64}}{s(s_b - s) + s_b(s - s_a)} \rfloor$ for in-range CLMM!).

### 4.6 Signed Perp Valuation, Cumulative Funding & Health (`perp.rs` ↔ Lean T10–T13)
- **Signed Convention**: `base_size > 0` = LONG base, `base_size < 0` = SHORT base. Opening/modifying $\Delta q$ at execution price $P_{\text{raw,q64}}$:
  - When increasing `|base_size|`: `quote_entry -= dq * P_raw_q64 / 2^64`.
  - When reducing `|base_size|` (opposite sign): realize pro-rata PnL into `margin_quote` and shrink `quote_entry` proportionally.
- **Unrealized Price PnL**: $\text{uPnL}_{\text{price}} = \text{quote\_entry} + \left\lfloor \frac{\text{base\_size} \cdot P_{\text{mark,q64}}}{2^{64}} \right\rfloor$.
- **Cumulative Funding Accrual** (positive rate = longs pay shorts):
  $$\Delta C_{\text{q64}} = \frac{P_{\text{raw,q64}} \cdot r_{\text{bps/day}} \cdot \Delta t}{10\_000 \cdot 86\_400}$$
  $$\text{funding\_pnl\_quote} = -\frac{\text{base\_size} \cdot (C_{\text{market}} - C_{\text{pos}})}{2^{64}}$$
  *(Short `base_size < 0` with $\Delta C > 0$ yields strictly positive funding payout!)*
- **Perp Equity & Margin Ratio**:
  $$E_{\text{perp}} = \max\left(0,\; \text{margin\_quote} + \text{uPnL}_{\text{price}} + \text{funding\_pnl\_quote}\right)$$
  $$m_{\text{bps}} = \begin{cases} \text{u32::MAX} & \text{if } |\text{base\_size}| = 0 \\ \left\lfloor \dfrac{E_{\text{perp}} \cdot 10\_000}{N_{\text{perp}}} \right\rfloor & \text{otherwise, where } N_{\text{perp}} = \left\lceil \dfrac{|\text{base\_size}| \cdot P_{\text{mark,q64}}}{2^{64}} \right\rceil \end{cases}$$
- **Net Vault Delta**:
  $$q_{\text{net}} = q_{\text{spot}} + x_{\text{LP}} + q_{\text{perp}}, \qquad D_{\text{quote}} = \frac{q_{\text{net}} \cdot P_{\text{raw,q64}}}{2^{64}}, \qquad \delta_{\text{bps}} = \left\lfloor \frac{|D_{\text{quote}}| \cdot 10\_000}{E} \right\rfloor$$

### 4.7 Binary Markets, Fixed 4-Quadrant Netting & Paradigm `pm-AMM` (`binary.rs`, `pm_amm.rs` ↔ Lean T19–T25)
1. **Complete-Set Pair Conservation (`split_mint` / `merge_burn`)**:
   - Strict slot separation: `clock.slot < mint_end_slot < decide_end_slot`.
   - `split_mint(n)`: locks exact `n * U`, mints `n` PASS + `n` FAIL.
   - `merge_burn(n)`: requires `user_pass >= n && user_fail >= n`, burns exact `n` PASS AND exact `n` FAIL (closing SPL `binary-oracle-pair` drain bug!), releases exact `n * U`.
2. **Fixed 4-Quadrant Netting (`binary_option_net_4quad`)**:
   - Requires `buy_price + sell_price == unit_collateral`, `0 < buy_price < unit_collateral`, `size > 0`.
   - In Case 2 (`n_b < n && n_s < n`):
     - If `n >= n_b + n_s`: `circulation += n - (n_b + n_s)`
     - Else (`n < n_b + n_s`): **`circulation -= (n_b + n_s) - n`** *(explicitly fixing SPL `binary-option/processor.rs:420-424` unsigned underflow panic!)*
   - All collateral products computed in `u128` checked math!
3. **Solvent Split+Swap CPMM & Paradigm Gaussian `pm-AMM` (`pm_amm.rs`)**:
   - All AMM inventory `(R_pass, R_fail)` is backed 1:1 by complete sets minted from `collateral_escrow` -> unconditional solvency invariant:
     $$\text{escrow\_balance} \ge \max(Y_{\text{circ}}, N_{\text{circ}}) \cdot U \quad \text{and} \quad \text{escrow\_balance} \ge |Y_{\text{circ}} - N_{\text{circ}}| \cdot U$$
   - **CPMM Curve (`amm_curve = 1`)**: Buying target outcome with $d$ collateral mints $d / U$ complete sets and swaps the opposite side into `(R_target, R_other)` with fee $\phi$: $\Delta_{\text{target}} = \lfloor \frac{R_{\text{target}} \cdot d_{\text{eff}}}{R_{\text{other}} + d_{\text{eff}}} \rfloor$, total out $= d/U + \Delta_{\text{target}}$.
   - **Paradigm Gaussian `pm-AMM` Curve (`amm_curve = 2`, aligning directly with `$PREDICT` `pm-AMM` Bounty `W1`!)**:
     - Dynamic liquidity scales with remaining time to expiry: $L(t) = \max\left(L_{\min},\; \left\lfloor L_0 \cdot \sqrt{\frac{\max(1, T - t)}{T_0}} \right\rfloor\right)$ - bounding near-expiry LVR uniformly per unit time!
     - Invariant: $F(x, y; L) = (y - x)\Phi\!\left(\frac{y - x}{L}\right) + L \phi\!\left(\frac{y - x}{L}\right) - y = 0$, where $\Phi(z)$ and $\phi(z)$ are deterministic Q64.64 integer rational polynomial approximations (zero floats, error $< 10^{-5}$ over $|z| \le 6$, clamped at tails).
     - Spot implied probability: $P_{\text{PASS}} = \Phi\!\left(\frac{R_{\text{fail}} - R_{\text{pass}}}{L(t)}\right) \in (0, 1)$.
     - Given input swap $\Delta_{\text{other}}$ of unwanted outcome tokens (from 1:1 split), solve $F(R_{\text{target}} - \Delta_{\text{target}}, R_{\text{other}} + \Delta_{\text{other}}; L(t)) = 0$ for $\Delta_{\text{target}}$ using 8-step bracketed integer Newton-Raphson (rounding DOWN in favor of pool solvency!).

---

## 5. Complete On-Chain Program Specifications (PDAs, Accounts, Instructions, Events, Errors)

### 5.1 Program 1: `blender_venue` (`9ENg28pf5XrzQb9syLZyb9VWmUT4widnNyR3aaCN43k7`)

#### PDA Seeds
- `VenueMarket`: `[b"venue_market", base_mint, quote_mint]`
- `base_vault`: `[b"venue_base_vault", venue_market]`
- `quote_vault`: `[b"venue_quote_vault", venue_market]`
- `perp_vault`: `[b"venue_perp_vault", venue_market]`
- `PerpPosition`: `[b"perp_pos", venue_market, owner]`
- `LpPosition`: `[b"lp_pos", venue_market, owner]`

#### Zero-Copy `#[account]` Pod Structs (Exact Verified Byte Sizes)

1. **`VenueMarket` (`456 B` payload, `464 B` w/ 8B Anchor v2 discriminator, align 8):**
   - `authority`, `base_mint`, `quote_mint`, `base_vault`, `quote_vault`, `perp_vault`, `base_token_program`, `quote_token_program`, `oracle_feed`: `Address` (9 × 32 = 288 B)
   - `oracle_price_e6: u64`, `mark_price_e6: u64`, `last_oracle_ts: i64`, `last_funding_ts: i64`, `funding_rate_bps_per_day: i64`, `long_oi_base: u64`, `short_oi_base: u64`, `amm_base_reserve: u64`, `amm_quote_reserve: u64` (9 × 8 = 72 B)
   - `sqrt_price_x64_le: [u8; 16]`, `cum_funding_q64_le: [u8; 16]`, `amm_liquidity_le: [u8; 16]`, `fee_growth_base_q64_le: [u8; 16]`, `fee_growth_quote_q64_le: [u8; 16]` (5 × 16 = 80 B)
   - `oracle_conf_bps: u16`, `maint_margin_bps: u16`, `init_margin_bps: u16`, `perp_taker_fee_bps: u16`, `amm_fee_bps: u16` (5 × 2 = 10 B)
   - `amm_kind: u8` (`0=CPMM, 1=CLMM`), `base_decimals: u8`, `quote_decimals: u8`, `bump: u8`, `_pad: [u8; 2]` (6 B)
2. **`PerpPosition` (`128 B` payload, `136 B` w/ discr, align 8):**
   - `venue_market`, `owner`: `Address` (64 B)
   - `margin_quote: i64`, `base_size: i64`, `realized_pnl_quote: i64` (24 B)
   - `quote_entry_le: [u8; 16]`, `last_cum_funding_q64_le: [u8; 16]` (32 B)
   - `bump: u8`, `_pad: [u8; 7]` (8 B)
3. **`LpPosition` (`168 B` payload, `176 B` w/ discr, align 8):**
   - `venue_market`, `owner`: `Address` (64 B)
   - `fee_owed_base: u64`, `fee_owed_quote: u64` (16 B)
   - `liquidity_le: [u8; 16]`, `sqrt_price_lower_x64_le: [u8; 16]`, `sqrt_price_upper_x64_le: [u8; 16]`, `last_fee_growth_base_le: [u8; 16]`, `last_fee_growth_quote_le: [u8; 16]` (80 B)
   - `bump: u8`, `_pad: [u8; 7]` (8 B)

#### Instructions (`#[discrim = N]`)

| Discrim | Name & Args | Core Semantics & Invariants |
|---:|---|---|
| `0` | `init_venue_market(oracle_price_e6, mark_price_e6, funding_rate_bps_per_day, maint_margin_bps, init_margin_bps, perp_taker_fee_bps, amm_fee_bps, amm_kind, initial_base_deposit, initial_quote_deposit)` | Creates `VenueMarket` + PDA vaults, seeds initial AMM liquidity & `sqrt_price_x64`, enforces `maint_margin_bps >= 500 && init_margin_bps > maint_margin_bps`. |
| `1` | `update_oracle_and_funding(oracle_price_e6, conf_bps, mark_price_e6, funding_rate_bps_per_day)` | Accrues `cum_funding_q64` over `dt`, updates oracle/mark/funding & `sqrt_price_x64` (signed by `authority` or verified Pyth `PriceUpdateV2`). |
| `2` | `accrue_funding()` | Permissionless accrual of `cum_funding_q64` over `now - last_funding_ts`. |
| `3` | `init_perp_position()` | Initializes `PerpPosition` PDA for `owner` (user or Vault PDA) with `last_cum_funding_q64 = market.cum_funding_q64`. |
| `4` | `deposit_perp_margin(amount: u64)` | Transfers quote to `perp_vault` (pre/post delta safe), adds `actual_in` to `margin_quote`. |
| `5` | `withdraw_perp_margin(amount: u64)` | Settles funding, checks `amount > 0` and post-withdrawal `margin_ratio_bps >= init_margin_bps` (or `base_size == 0`), transfers quote out. |
| `6` | `modify_perp_position(delta_base: i64, max_slippage_bps: u16)` | Settles funding, charges `perp_taker_fee_bps`, updates `base_size`, `quote_entry`, `long_oi_base`/`short_oi_base`, requires post-trade `margin_ratio_bps >= init_margin_bps` (unless strictly reducing `|base_size|`). |
| `7` | `spot_swap(amount_in: u64, base_to_quote: bool, min_amount_out: u64)` | Atomic spot swap against AMM pool (TransferFee delta safe), charges `amm_fee_bps`, updates `fee_growth_*_q64`, enforces `amount_out >= min_amount_out`. |
| `8` | `init_lp_position(sqrt_price_lower_x64: [u8; 16], sqrt_price_upper_x64: [u8; 16])` | Initializes `LpPosition` PDA (`[0, u128::MAX]` for CPMM, `0 < sa < sb` for CLMM). |
| `9` | `add_lp_liquidity(liquidity_delta: [u8; 16], max_base_in: u64, max_quote_in: u64)` | Computes exact `(base_in, quote_in)` from `clmm_amounts_from_liquidity` (round UP on deposit!), transfers in (delta safe), updates `liquidity` & `amm_liquidity`. |
| `10` | `remove_lp_liquidity(liquidity_delta: [u8; 16], min_base_out: u64, min_quote_out: u64)` | Removes `liquidity_delta` (round DOWN on withdraw!) + accrued LP fees back to `owner`, enforces slippage mins. |
| `11` | `recenter_lp_range(new_sqrt_lower: [u8; 16], new_sqrt_upper: [u8; 16])` | Requires `lp_pos.liquidity == 0` and `0 < sa < sb`; updates CLMM range bounds. |
| `12` | `liquidate_perp_position()` | Permissionless liquidation if `margin_ratio_bps < maint_margin_bps`, closing `base_size` to `0` and paying bounded liquidator reward. |

#### Events & Errors (`VenueError`, codes `6200–6229`)
- Events: `VenueOracleUpdatedEvent`, `PerpModifiedEvent`, `SpotSwapEvent`, `LpModifiedEvent`, `PerpLiquidatedEvent` (all addresses qualified `anchor_lang::prelude::Address`).
- Errors: `6200 Unauthorized`, `6201 InvalidPrice`, `6202 InvalidMarginConfig`, `6203 InsufficientMargin`, `6204 PositionHealthy`, `6205 SlippageExceeded`, `6206 InvalidRange`, `6207 LiquidityNonZero`, `6208 InsufficientLiquidity`, `6209 MathOverflow`, `6210 ZeroAmount`, `6211 AliasedAccounts`.

---

### 5.2 Program 2: `blender_binary` (`55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen`)

#### PDA Seeds
- `BinaryMarket`: `[b"binary_market", market_id.to_le_bytes()]`
- `collateral_escrow`: `[b"binary_escrow", binary_market]`
- `pass_mint`: `[b"binary_pass", binary_market]` (`FUNDING_POS` / `IN_RANGE` / `LONG`)
- `fail_mint`: `[b"binary_fail", binary_market]` (`FUNDING_NEG` / `OUT_OF_RANGE` / `SHORT`)
- `amm_pass_vault`: `[b"binary_amm_pass", binary_market]`
- `amm_fail_vault`: `[b"binary_amm_fail", binary_market]`

#### Zero-Copy `#[account]` Pod Struct

1. **`BinaryMarket` (`496 B` payload, `504 B` w/ 8B discr, align 8):**
   - `creator`, `decider`, `oracle_account`, `collateral_mint`, `collateral_escrow`, `pass_mint`, `fail_mint`, `amm_pass_vault`, `amm_fail_vault`, `token_program`, `external_pm_amm_pool`: `Address` (11 × 32 = 352 B)
   - `market_id: u64`, `unit_collateral: u64`, `circulation: u64`, `mint_end_slot: u64`, `decide_end_slot: u64`, `expiry_ts: i64`, `initial_expiry_span_secs: u64`, `threshold_i64: i64`, `upper_bound_u64: u64`, `amm_pass_reserve: u64`, `amm_fail_reserve: u64`, `amm_liquidity_l: u64`, `total_volume_quote: u64`, `total_fees_quote: u64` (14 × 8 = 112 B)
   - `snapshot_cum_funding_le: [u8; 16]` (16 B)
   - `amm_fee_bps: u16` (2 B)
   - `predicate_kind: u8` (`0=FundingRegime, 1=PriceRangeBound, 2=PriceAbove, 3=AuthorityDecider`), `decision: u8` (`0=Undecided, 1=Pass, 2=Fail`), `amm_curve: u8` (`0=None, 1=Cpmm, 2=GaussianPmAmm`), `collateral_decimals: u8`, `settled: u8`, `reentrancy_lock: u8`, `bump: u8`, `pass_mint_bump: u8`, `fail_mint_bump: u8`, `_pad: [u8; 5]` (14 B)

#### Instructions (`#[discrim = N]`)

| Discrim | Name & Args | Core Semantics & Closed Upstream Bugs |
|---:|---|---|
| `0` | `init_binary_market(market_id, predicate_kind, amm_curve, unit_collateral, mint_end_slot, decide_end_slot, expiry_ts, threshold_i64, upper_bound_u64, amm_fee_bps, external_pm_amm_pool)` | Enforces `clock.slot < mint_end_slot < decide_end_slot`, `unit_collateral > 0`, `amm_fee_bps <= 500`. Creates Token-2022 `pass_mint` & `fail_mint` (`freeze_authority = None`, `mint_authority = binary_market`). Snapshots `VenueMarket.cum_funding_q64` if `FundingRegime`. |
| `1` | `split_mint(pairs: u64)` | Modernized `binary-oracle-pair::Deposit`. Enforces `decision == 0`, `clock.slot < mint_end_slot` (**strict `<` closes frontrun overlap!**), transfers `pairs * unit_collateral` (delta safe), mints exact `pairs` PASS + `pairs` FAIL, `circulation += pairs`. |
| `2` | `merge_burn(pairs: u64)` | Modernized `binary-oracle-pair::Withdraw(Undecided)`. Enforces `decision == 0` and `(slot < mint_end_slot \|\| slot > decide_end_slot)`. Burns **exact `pairs` PASS AND exact `pairs` FAIL** (**closes SPL drain bug!**), `circulation -= pairs`, releases `pairs * unit_collateral`. |
| `3` | `trade_binary(size: u64, buy_price: u64, sell_price: u64)` | Modernized `binary-option::Trade`. Both `buyer` and `seller` sign (`buyer != seller`). Enforces `!settled`, `slot < mint_end_slot`, `size > 0`, `buy_price + sell_price == unit_collateral`. Runs fixed 4-quadrant netting (`(n_b + n_s) - n` in Case 2 - **closes SPL underflow panic!**) with `u128` checked math and **ZERO delegate-approval hacks**! |
| `4` | `seed_binary_amm(collateral_amount: u64, initial_prob_pass_bps: u16)` | Mints complete sets into `amm_pass_vault` / `amm_fail_vault`, initializes `amm_pass_reserve`, `amm_fail_reserve`, and Gaussian `amm_liquidity_l` (100% escrow-backed!). |
| `5` | `buy_outcome_amm(collateral_in: u64, buy_pass: bool, min_outcome_out: u64)` | 1-tx atomic Split+Swap against `BinaryAmm` (CPMM or Paradigm Gaussian `pm-AMM` with dynamic $L(t)$). Enforces `outcome_out >= min_outcome_out`, updates volume/fee telemetry, preserves `escrow >= circulation * unit_collateral`. |
| `6` | `sell_outcome_amm(outcome_in: u64, sell_pass: bool, min_collateral_out: u64)` | Swaps outcome tokens into `BinaryAmm` to form complete pairs, merges and releases collateral $\ge$ `min_collateral_out`. |
| `7` | `settle_from_oracle()` | Permissionless inside `mint_end_slot <= clock.slot <= decide_end_slot` (and `clock.unix_timestamp >= expiry_ts`). Deterministically evaluates `VenueMarket` / Pyth oracle (`FundingRegime`, `PriceRangeBound`, or `PriceAbove`) and irreversibly sets `decision = Pass \| Fail`, `settled = 1`. |
| `8` | `decide_authority(pass: bool)` | Only for `predicate_kind == 3`; signed by `decider` inside `[mint_end_slot, decide_end_slot]`. Irreversible. |
| `9` | `redeem_settled(amount: u64)` | **Holder-signed (or Vault-PDA CPI-signed)** - 100% secondary-transfer composable! Burns `amount` of winning mint (`pass_mint` if `Pass`, `fail_mint` if `Fail`), decrements `circulation -= amount`, pays exact `amount * unit_collateral`. Rejects losing mint or `Undecided`. |
| `10` | `route_predict_pm_amm(amount_in: u64, buy_yes: bool, min_out: u64)` | CPI wire adapter forwarding complete-set outcome swaps directly into **`$PREDICT` `pm-AMM`** (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`) for mainnet bounty routing (`W1`)! |

#### Events & Errors (`BinaryError`, codes `6100–6129`)
- Events: `BinaryMarketCreatedEvent`, `BinarySplitEvent`, `BinaryMergedEvent`, `BinaryTradedEvent`, `BinaryAmmSwapEvent`, `BinarySettledEvent`, `BinaryRedeemedEvent`.
- Errors: `6100 InvalidSlotWindow`, `6101 MintWindowClosed`, `6102 DecideWindowClosed`, `6103 AlreadySettled`, `6104 NotSettled`, `6105 UnauthorizedDecider`, `6106 InvalidPriceSum`, `6107 SelfTradeForbidden`, `6108 ZeroAmount`, `6109 InsufficientPairBalance`, `6110 WrongWinningMint`, `6111 SlippageExceeded`, `6112 AmmNotSeeded`, `6113 OracleNotReady`, `6114 InvalidPredicate`, `6115 MathOverflow`, `6116 ReentrancyDetected`, `6117 InvalidExternalProgram`, `6118 AliasedAccounts`.

---

### 5.3 Program 3: `blender_vaults` (`8gyrzcYivmXj4itFgTTbXbdnusVUQRQ6AyqhQvqo8XXQ`)

#### PDA Seeds
- `LeveragedShortPool`: `[b"short_pool", quote_mint, base_mint, pool_id.to_le_bytes()]`
- `short_share_mint` (`bSHORT-Lx`): `[b"short_mint", short_pool]`
- `short_quote_vault`: `[b"short_qvault", short_pool]`
- `BlenderVault`: `[b"vault", quote_mint, base_mint, vault_id.to_le_bytes()]`
- `share_mint` (`bVAULT`): `[b"vault_mint", vault]`
- `quote_vault`: `[b"vault_qvault", vault]`
- `base_vault`: `[b"vault_bvault", vault]`
- `short_receipt_vault`: `[b"vault_short_rcpt", vault]` (Vault's Token-2022 custody of `bSHORT-Lx`)
- `hedge_token_vault`: `[b"vault_hedge", vault, active_hedge_market]` (Vault's Token-2022 custody of `FUNDING_NEG` / `OUT_OF_RANGE`)

#### Zero-Copy `#[account]` Pod Structs

1. **`LeveragedShortPool` (`400 B` payload, `408 B` w/ 8B discr, align 8):**
   - `authority`, `venue_program`, `venue_market`, `perp_position`, `quote_mint`, `base_mint`, `short_share_mint`, `quote_vault`, `quote_token_program`, `share_token_program`: `Address` (10 × 32 = 320 B)
   - `pool_id: u64`, `total_shares: u64`, `last_nav_quote: u64`, `last_rebalance_ts: i64`, `cumulative_rebalances: u64` (5 × 8 = 40 B)
   - `target_leverage_bps: u32`, `hard_max_leverage_bps: u32`, `rebalance_drift_bps: u32`, `min_rebalance_interval_secs: u32`, `max_oracle_staleness_secs: u32`, `last_margin_ratio_bps: u32` (6 × 4 = 24 B)
   - `hard_max_slippage_bps: u16`, `hard_max_keeper_bounty_bps: u16`, `keeper_bounty_bps: u16`, `max_oracle_conf_bps: u16` (4 × 2 = 8 B)
   - `venue_kind: u8`, `quote_decimals: u8`, `base_decimals: u8`, `share_decimals: u8`, `reentrancy_lock: u8`, `deposits_paused: u8`, `bump: u8`, `mint_bump: u8` (8 B)

2. **`BlenderVault` (`800 B` payload, `808 B` w/ 8B discr, align 8):**
   - `authority`, `fee_recipient`, `venue_program`, `venue_market`, `spot_amm_program`, `quote_mint`, `base_mint`, `share_mint`, `quote_vault`, `base_vault`, `short_pool`, `short_receipt_vault`, `perp_position`, `lp_position`, `binary_program`, `active_hedge_market`, `hedge_token_vault`, `quote_token_program`, `base_token_program`, `share_token_program`: `Address` (20 × 32 = 640 B)
   - `vault_id: u64`, `total_shares: u64`, `last_nav_quote: u64`, `last_fee_ts: i64`, `last_rebalance_ts: i64`, `cumulative_yield_quote: i64`, `cumulative_rebalances: u64` (7 × 8 = 56 B)
   - `hwm_nav_per_share_q64_le: [u8; 16]` (16 B)
   - `hard_max_leverage_bps: u32`, `target_leverage_bps: u32`, `max_leverage_drift_bps: u32`, `funding_exit_bps_per_day: i32`, `funding_enter_bps_per_day: i32`, `max_oracle_staleness_secs: u32`, `min_rebalance_interval_secs: u32`, `last_margin_ratio_bps: u32` (8 × 4 = 32 B)
   - `hard_max_rebalance_slippage_bps: u16`, `hard_max_keeper_bounty_bps: u16`, `hard_max_hedge_budget_bps: u16`, `reserve_buffer_bps: u16`, `max_delta_drift_bps: u16`, `target_delta_tol_bps: u16`, `idle_drift_bps: u16`, `clmm_range_width_bps: u16`, `perf_fee_bps: u16`, `mgmt_fee_bps: u16`, `withdraw_fee_bps: u16`, `keeper_bounty_bps: u16`, `hedge_budget_bps: u16`, `max_oracle_conf_bps: u16`, `max_mark_deviation_bps: u16`, `last_wb_bps: u16`, `last_f_lp_bps: u16`, `last_f_perp_bps: u16`, `last_net_delta_bps: u16` (19 × 2 = 38 B)
   - `strategy_kind: u8` (`0=CashAndCarry, 1=DeltaNeutralLp`), `amm_mode: u8` (`0=CPMM, 1=CLMM`), `venue_kind: u8`, `funding_mode: u8` (`0=AlwaysActive, 1=DeRiskOnNegative, 2=BinaryHedged`), `quote_decimals: u8`, `base_decimals: u8`, `share_decimals: u8`, `reentrancy_lock: u8`, `deposits_paused: u8`, `is_derisked: u8`, `bump: u8`, `share_mint_bump: u8`, `_pad: [u8; 6]` (18 B)

#### Instructions (`#[discrim = N]`)

| Discrim | Name & Args | Core Semantics & Invariants |
|---:|---|---|
| `0` | `init_short_pool(pool_id, venue_kind, target_leverage_bps, hard_max_leverage_bps, rebalance_drift_bps, hard_max_slippage_bps, hard_max_keeper_bounty_bps, keeper_bounty_bps, min_rebalance_interval_secs, max_oracle_staleness_secs, max_oracle_conf_bps)` | Initializes `LeveragedShortPool` PDA + Token-2022 `bSHORT-Lx` mint (`freeze_authority = None`), `quote_vault`, and CPIs `blender_venue::init_perp_position`. Enforces all immutable caps (`hard_max_leverage_bps <= 200_000`, `hard_max_slippage_bps <= 50`, `hard_max_keeper_bounty_bps <= 25`). |
| `1` | `mint_short_receipt(quote_in: u64, min_shares_out: u64)` | Marks short pool NAV (fresh oracle), transfers `quote_in` (TransferFee delta safe), mints `bSHORT-Lx` via ERC-4626 `preview_deposit`, CPIs `deposit_perp_margin` + `modify_perp_position` to target `-L * E / P`. |
| `2` | `burn_short_receipt(shares_in: u64, min_quote_out: u64)` | Burns `bSHORT-Lx` shares, atomically unwinds pro-rata short perp + withdraws margin via CPI, transfers `quote_out >= min_quote_out`. Always enabled (never pausable). |
| `3` | `crank_rebalance_short()` | Permissionless rebalance of `LeveragedShortPool` when `\|L_act - L_target\| > rebalance_drift_bps`; verifies NAV conservation `E_post >= E_pre * (1 - max_slippage)`, pays bounded keeper bounty. |
| `4` | `init_vault(params: InitVaultParams)` | Initializes `BlenderVault` PDA + Token-2022 `bVAULT` mint (`freeze_authority = None`) + `quote_vault` + `base_vault` (+ binds `short_pool`/`short_receipt_vault`/`lp_position` for `DeltaNeutralLp`, or `perp_position` for `CashAndCarry`). Locks immutable `hard_max_*` ceilings forever. |
| `5` | `deposit(quote_in: u64, min_shares_out: u64)` | Requires `!deposits_paused`, validates oracle freshness/confidence, marks live NAV, transfers `quote_in` (TransferFee delta safe), mints `shares = preview_deposit(actual_in, nav, total_shares)`, requires `shares >= min_shares_out && shares > 0`. |
| `6` | `withdraw(shares_in: u64, min_quote_out: u64)` | **Never pausable (Zero-Operator-Key No-Rug T27)!** Marks live NAV, computes `quote_target = preview_redeem(shares_in, nav, total_shares)` minus `withdraw_fee_bps`. If `idle_quote < quote_target`, performs **atomic pro-rata unwind** (`shares_in / total_shares`) of Spot+Perp (`CashAndCarry`) or LP+`bSHORT-Lx` (`DeltaNeutralLp`) via venue CPI + internal short-pool burn - preserving vault delta-neutrality & health! Burns `shares_in`, transfers `quote_out >= min_quote_out`. |
| `7` | `crank_rebalance()` | **Permissionless On-Chain Strategy Engine.** Validates oracle staleness, confidence, mark-vs-oracle band, and cooldown (bypassable in emergency margin rescue). Accrues funding via venue CPI. Requires $\ge 1$ active trigger (delta drift, leverage drift, idle drift, CLMM range breach, or funding-regime flip). Executes exact WAD split (`allocate_deployable_equity`) for `CashAndCarry` (or de-risks on negative funding) / `DeltaNeutralLp` (recentering CLMM `[s_a, s_b]` if out of range, adjusting `bSHORT-Lx` internally + spot swap + LP add/remove via CPI). Enforces post-rebalance invariants (`E_post >= E_pre * (1 - max_slippage)`, `delta_bps_post <= target_delta_tol_bps`, `margin_ratio_bps >= min_health`), pays bounded keeper bounty, updates telemetry, emits `VaultRebalancedEvent`. |
| `8` | `buy_binary_hedge(collateral_amount: u64, min_hedge_tokens_out: u64)` | Enforces `collateral_amount <= nav * hedge_budget_bps / 10_000` (`<= hard_max_hedge_budget_bps`). CPIs `blender_binary::buy_outcome_amm` (`buy_pass = false`, acquiring `FUNDING_NEG` for `CashAndCarry` or `OUT_OF_RANGE` for `DeltaNeutralLp`) into `vault.hedge_token_vault`. |
| `9` | `redeem_binary_hedge()` | Permissionless CPI to `blender_binary::redeem_settled` once `active_hedge_market` settles; deposits winning payout into `vault.quote_vault`, compounding NAV for all `bVAULT` holders! |
| `10` | `update_vault_params(params: UpdateVaultParams)` | Signed by `authority` ONLY. Updates tunable params strictly clamped to immutable `hard_max_*` ceilings; cannot modify custody vaults, share mint, or withdraw user funds. |
| `11` | `set_deposits_paused(paused: u8)` | Signed by `authority`. Pauses/resumes `deposit` only - **cannot pause `withdraw` or `crank_rebalance`**! |
| `12` | `harvest_fees()` | Permissionless crystallization of accrued management + high-water-mark performance fees into `fee_recipient` shares. |

#### Events & Errors (`VaultError`, codes `6000–6049`)
- Events: `ShortPoolCreatedEvent`, `ShortReceiptMintedEvent`, `ShortReceiptBurnedEvent`, `ShortPoolRebalancedEvent`, `VaultCreatedEvent`, `VaultDepositedEvent`, `VaultWithdrawnEvent`, `VaultRebalancedEvent`, `BinaryHedgeAcquiredEvent`, `BinaryHedgeRedeemedEvent`, `FeesHarvestedEvent`.
- Errors: `6000 Unauthorized`, `6001 DepositsPaused`, `6002 ZeroAmount`, `6003 ZeroShares`, `6004 SlippageExceeded`, `6005 StaleOracle`, `6006 WideOracleConfidence`, `6007 MarkPriceDeviation`, `6008 RebalanceCooldown`, `6009 NoRebalanceNeeded`, `6010 RebalanceSlippageExceeded`, `6011 PostRebalanceDeltaTooHigh`, `6012 PostRebalanceMarginTooLow`, `6013 HardCeilingExceeded`, `6014 InvalidStrategyConfig`, `6015 InsolventVault`, `6016 HedgeBudgetExceeded`, `6017 ReentrancyDetected`, `6018 InvalidVenueProgram`, `6019 InvalidTokenProgram`, `6020 AliasedAccounts`, `6021 MathOverflow`.

---

## 6. Pluggable Real-Venue CPI Adapters (`VenueAdapter` Architecture)

To win **both** real-world Solana composability (Phoenix / World / `$PREDICT` `pm-AMM` / Drift / Orca / Raydium) and **100% live end-to-end multi-program CPI execution** in LiteSVM & Mainnet without Anchor-version dependency clashes:

1. **Live Default (`VenueKind::BlenderVenue = 0`)**: Full zero-copy Pinocchio CPI to `blender_venue` (perp margin, funding accrual, spot swap, CPMM/CLMM LP) + `blender_binary` (complete sets + Gaussian `pm-AMM` hedges). Every single instruction executes live on LiteSVM `0.18`, localnet, and mainnet.
2. **Phoenix Perpetuals Adapter (`VenueKind::PhoenixPerp = 1`, `W3`)**:
   - Raw Pinocchio wire-layout adapter targeting `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` (mainnet) / `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf` (beta) + Ember `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy`.
   - Zero-copy `PerpAssetMap` funding/mark reader in both Rust (`adapters/phoenix.rs`) and TypeScript (`sdk/src/adapters/phoenix.ts`), plus optional Flight builder-code attribution tag and Hawkeye pre-trade margin health calculator surfaced in the UI!
3. **`$PREDICT` `pm-AMM` Adapter (`W1` - Active $1K + $25K Backable Bounty!)**:
   - Rust CPI encoder (`blender-binary/src/predict_adapter.rs`, `ix 10`) + TypeScript SDK client (`packages/sdk/src/adapters/predict.ts`) targeting **`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`** and Mainnet USDG **`2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH`**, encoding exact Anchor discriminators (`sha256("global:<ix>")[..8]`) for `create_market`, `initialize_pool`, `buy_outcome_tokens`, `sell_outcome_tokens`, `swap`, `add_liquidity`, `remove_liquidity`, `resolve_market`, `redeem`.
   - Exercised live on Mainnet via `scripts/mainnet-demo.sh` (`seeder.ts`) to produce real verifiable mainnet transaction signatures, trades, volume, and fees on `$PREDICT` `pm-AMM`!
4. **Drift v2 (`2`), Raydium CPMM (`3`), Orca Whirlpools (`4`) Wire Adapters**:
   - Raw 8-byte Anchor discriminator CPI instruction builders in `blender-vaults/src/adapters/external_venues.rs` so upgrading any vault from `BlenderVenue` to external mainnet liquidity requires zero architectural rewrite and zero incompatible Anchor `0.29`/`0.30` crate dependencies.

---

## 7. Formal Verification Integration (`formal/` - 34 Theorems + Certified sBPF v3 ELF)

Full specification lives in `docs/formal-verification.md`. Summary of mandatory integration contracts:
1. **34 Machine-Checked Lean `4.36.0` Theorems (0 `sorry`, strictly `[propext, Classical.choice, Quot.sound]`)**:
   - `DeltaNeutral.lean` (`T1–T5`), `ClmmRebalance.lean` (`T6–T9`), `CashAndCarry.lean` (`T10–T13`), `VaultShares.lean` (`T14–T18`), `BinaryMarkets.lean` (`T19–T25` - closing SPL `binary-oracle-pair` drain/frontrun, SPL `binary-option` Case 2 underflow, plus `$PREDICT` `pm-AMM` solvency!), `SvmTransitions.lean` (`T26–T30` - including `percolator-lean`-style Zero-Operator-Key No-Rug Non-Interference `T27`!), and `LeanSvmKernel.lean` (`T31–T34` over `SvmState.mem`).
2. **Real Certified sBPF v3 Binary (`formal/artifacts/blender_kernel.cert.so`)**:
   - Compiled via `aeyakovenko/lean-svm` (`rev = f68a71760ee34ae2425d243d77af594bf718e8d4`) using `lake exe lean-svm build ... --certify` (passing `certifyLoweredProg`, `validateOptProgram`, `validateProgramRefinement`, and deterministic SHA-256 `cmp -s`).
   - Loaded and tested live in `tests/tests/lean_kernel_litesvm.rs` on LiteSVM `0.18` (all 4 instructions + adversarial wrong-owner/invalid-layout rejection).
3. **Cross-Layer Linkage**:
   - `lake exe blender-audit` enforces `Lean.collectAxioms` (exits nonzero on `sorryAx`/`ofReduceBool`/`trustCompiler`/custom axioms), writes `formal/artifacts/math-vectors.json` (consumed by `crates/blender-math/tests/lean_vector_parity.rs`), and writes `formal/artifacts/proof-manifest.json` (synced to `app/src/generated/proof-manifest.json` for the Proof Explorer tab).

---

## 8. Modernized UI Specification (`app/` - Upgraded `mango-blender-ui`)

Elevates `mango-blender-ui`'s iconic dark-indigo & amber identity (`#141026` / `#FF9C24`) into a razor-sharp, institutional 2026 Solana quant terminal:

### Design System Tokens (`app/src/styles/theme.css`)
- **Canvas & Surfaces:** Deep Obsidian-Indigo `#0B0818` canvas, `#141026` primary cards, `#1D1836` elevated panels, `1px solid #2E2750` crisp hairline borders, subtle radial ambient gradient (`rgba(255, 156, 36, 0.08)` top-right).
- **Semantic Accents:** Mango Amber `#FF9C24` (primary CTA / brand heritage), Delta-Neutral Emerald `#10E5A0` (`Δ = 0.00%`, healthy margin, positive yield), Leveraged-Short Crimson `#FF4D6D` (`bSHORT-Lx`, short exposure, danger zone), Prediction Violet `#9B6BFF` (`blender_binary`, `$PREDICT` `pm-AMM`), Verified-Lean Cyan `#38BDF8` (formal proof badges).
- **Typography:** `Inter` / `Space Grotesk` headings + `JetBrains Mono` with `font-variant-numeric: tabular-nums` on every price, NAV, delta, leverage, bps, and SHA-256 readout.

### Wallet, Mode & Zero-Friction Judge Experience (`W4`, `W13`)
- **Zero-Wallet Instant Simulator Mode (Default on Load):** Full dashboard, live quant sliders, charts, binary AMM trade simulations, and 34-theorem Proof Explorer work **immediately** on first load with zero wallet popups.
- **1-Click Mode Toggle (`Simulator` ↔ `Mainnet Live` ↔ `Localnet`):** Uses `@wallet-standard/app` (`^1.1.0`) auto-discovering **Solflare** (featured first with Solflare badge), Phantom, and Backpack - showing clean human-readable transaction previews (Token-2022 mint symbols, `min_shares_out`/`min_quote_out`, exact CUs).

### 6 Core Terminal Views
1. **Overview & Vaults (`VaultsOverview.tsx`)**: Portfolio KPI strip (Total TVL, Blended Delta-Neutral APR, Net Delta `0.00%`, Active Binary Hedges, Verified Proofs `34/34`), Strategy Cards for **Cash-and-Carry SOL/USDC** & **Delta-Neutral CLMM LP × 3x Short**, slide-over Deposit/Withdraw drawer (with ERC-4626 virtual-share protection pill, `MAX` button, slippage selector, live share/quote preview), and one-click permissionless **Crank Rebalance** button displaying estimated keeper bounty.
2. **Interactive Quant Lab (`QuantLab.tsx`)**: Real-time sliders for Spot Price $P$, Target Leverage $L \in [1\times, 10\times]$, CLMM Range $[P_a, P_b]$, Perp Funding Rate $r_f$, and AMM Fee APR - driving interactive `lightweight-charts 5` curves for dynamic $w_b(P)$, $f_{\text{LP}}(P) / f_{\text{perp}}(P)$, Hedged vs Unhedged LP PnL, Hawkeye-style Margin Health Gauge, and 30-day Yield Attribution breakdown (LP Fees + Funding − Rebalance Drag + Binary Hedge Payout).
3. **Tokenized Leveraged Short Desk (`ShortDesk.tsx`)**: Standalone mint/burn/crank desk for composable Token-2022 `bSHORT-SOL-3x` receipts showing live leverage band `[2.5x, 3.5x]`, cumulative funding earned, and margin ratio.
4. **Binary Markets & `$PREDICT` `pm-AMM` Hedge Desk (`BinaryDesk.tsx`)**: Live **Funding-Regime (`FUNDING_POS`/`FUNDING_NEG`)** and **CLMM Range (`IN_RANGE`/`OUT_OF_RANGE`)** markets with World-style `Split`/`Merge`, Fixed 4-Quadrant `Matched Trade`, 1-Click `Gaussian pm-AMM` Buy/Sell, live **Paradigm Gaussian `pm-AMM` vs CPMM Near-Expiry LVR Chart**, Permissionless `Oracle Settle` & `Redeem`, and Mainnet `$PREDICT` `pm-AMM` transaction links.
5. **Formal Verification & Lean-SVM Proof Explorer (`ProofExplorer.tsx`)**: Consumes `app/src/generated/proof-manifest.json` (with exact schema fallback) - shows `34/34 Theorems Proved`, `0 sorry`, `[propext, Classical.choice, Quot.sound]` badge, module filter pills, upstream prior-art exploit closure cards, and certified `blender_kernel.cert.so` sBPF v3 size + SHA-256 receipt.
6. **Solana Actions & Blinks Hub (`BlinksHub.tsx`)**: Live preview + copyable Solflare Blink URLs for `/api/actions/deposit`, `/api/actions/short`, and `/api/actions/hedge`.

---

## 9. Exact Non-Overlapping Parallel Worker Ownership & Execution Plan

Every worker owns **strictly disjoint file globs** so zero merge conflicts can occur.

| Worker | Owned Files / Directories (Exclusive Write Rights) | Strictly Forbidden Paths | Upstream Dependencies & Deliverables |
|---|---|---|---|
| **`program-vaults`** | `Cargo.toml`, `Anchor.toml`, `.gitignore`, `crates/blender-math/**`, `programs/blender-vaults/**` | `programs/blender-binary/`, `programs/blender-venue/`, `formal/`, `packages/`, `app/`, `tests/`, `scripts/` | **Milestone 1 (fast, ~3 min):** Land root `Cargo.toml`, `Anchor.toml`, `.gitignore`, and complete `#![no_std]` `crates/blender-math` (passing `cargo test -p blender-math`) -> post `@program-binary-venue` immediately! **Milestone 2:** Complete `programs/blender-vaults` (all 13 ixs, `LeveragedShortPool` + `BlenderVault`, Phoenix/Drift/Raydium/Orca wire adapters, `cargo build-sbf --tools-version v1.57` green). |
| **`program-binary-venue`** | `programs/blender-venue/**`, `programs/blender-binary/**` | `Cargo.toml`, `Anchor.toml`, `crates/blender-math/`, `programs/blender-vaults/`, `formal/`, `packages/`, `app/`, `tests/`, `scripts/` | Waits for `program-vaults` Milestone 1 (`Cargo.toml` + `crates/blender-math`), then builds complete `blender_venue` (13 ixs) + `blender_binary` (11 ixs including fixed SPL pair/option netting, Gaussian `pm-AMM`, and `$PREDICT` `pm-AMM` CPI adapter), both compiling cleanly with `cargo build-sbf --tools-version v1.57`. |
| **`lean-verifier`** | `formal/**` (`lean-toolchain`, `lakefile.toml`, `BlenderFormal.lean`, `AuditMain.lean`, `BlenderFormal/*.lean`, `formal/artifacts/*`) | `Cargo.toml`, `crates/`, `programs/`, `packages/`, `app/`, `tests/`, `scripts/` | **Starts IMMEDIATELY (zero deps!).** Implements all 34 zero-sorry Lean `4.36.0` theorems + `AuditMain.lean` (`Lean.collectAxioms` gate) + `LeanSvmKernel.lean`, runs `lake build BlenderFormal blender-audit`, generates `formal/artifacts/proof-manifest.json` & `math-vectors.json`, and compiles reproducible `formal/artifacts/blender_kernel.cert.so` via `lean-svm --certify`. |
| **`sdk-keeper`** | `packages/sdk/**`, `packages/keeper/**`, `packages/actions/**` | `crates/`, `programs/`, `formal/`, `app/`, `tests/`, `scripts/` | **Starts IMMEDIATELY** against frozen byte offsets, PDAs, and `#[discrim = N]` specs in §5. Builds zero-copy TS SDK, `$PREDICT` `pm-AMM` mainnet adapter, Phoenix Rise/Hawkeye adapter, permissionless Jito keeper crank + OrbitFlare/Helius RPC switcher, and `@solana/actions` Blinks server. Passes `tsc --noEmit` + unit tests. |
| **`ui-builder`** | `app/**` (including default `app/src/generated/proof-manifest.json` matching §7 schema) | `crates/`, `programs/`, `formal/`, `packages/`, `tests/`, `scripts/` | **Starts IMMEDIATELY** against §8 design tokens, SDK contract, and `proof-manifest.json` schema. Builds full 6-view upgraded `mango-blender-ui` terminal (Instant Quant Simulator + Solflare Wallet Standard Mainnet/Localnet mode + `lightweight-charts` + Binary/pm-AMM LVR Lab + Proof Explorer + Blinks Hub). Passes `tsc -b && vite build`. |
| **`verifier`** | `tests/**`, `scripts/**`, `README.md` (+ final copy-sync of `formal/artifacts/proof-manifest.json` -> `app/src/generated/proof-manifest.json` after `ui-builder` & `lean-verifier` finish) | `crates/`, `programs/`, `formal/`, `packages/`, `app/src/**` (except syncing `proof-manifest.json`) | Runs full end-to-end verification: `build-all.sh` (`--tools-version v1.57`), LiteSVM `0.18` multi-program E2E + security regression suite (reproducing every fixed `mango-blender`/SPL exploit + no-rug + `blender_kernel.cert.so`), `lean_vector_parity` bit-exact Rust↔Lean check, `verify-formal.sh`, `app` production build, `check-anon-pii.sh` zero-PII gate, and CU/bytecode telemetry report in `README.md`. |

---

## 10. Verification & Acceptance Gate Matrix (Definition of Done)

Before final hackathon submission, `scripts/verify-all.sh` MUST pass ALL 8 automated gates with exit code `0`:

1. **SBF Build Gate**: `cargo build-sbf --tools-version v1.57` succeeds with 0 warnings for `blender_venue`, `blender_binary`, and `blender_vaults`; logs exact `.so` byte sizes.
2. **Pure Math + Property Test Gate**: `cargo test -p blender-math` passes all unit, overflow, rounding, CLMM envelope-derivative, Gaussian `pm-AMM`, and `lean_vector_parity` (bit-exact vs `formal/artifacts/math-vectors.json`) tests.
3. **LiteSVM `0.18` Multi-Program E2E Gate**: Full live multi-program CPI lifecycle passes for:
   - `CashAndCarry` (deposit -> crank -> positive funding accrue -> NAV increase -> basis shock -> negative funding flip -> `FUNDING_NEG` binary hedge settle/redeem -> atomic withdraw),
   - `DeltaNeutralLp` (both CPMM & CLMM: deposit -> `bSHORT-Lx` mint + simultaneous LP -> price move -> dynamic $w_b(P)$ rebalance -> CLMM recenter -> `OUT_OF_RANGE` IL hedge settle/redeem -> atomic pro-rata withdraw),
   - `BinaryMarkets` (split/merge, all 4 netting quadrants including SPL Case 2 `n_b=6, n_s=6, n=10`, Gaussian `pm-AMM` swap, permissionless oracle settlement, holder-signed secondary-transfer redeem),
   - `LeanSvmKernel` (`formal/artifacts/blender_kernel.cert.so` executes all 4 instructions + rejects wrong owner/bad magic on LiteSVM `0.18`).
4. **Adversarial Security Regression Gate**: Explicitly asserts REJECTION of all 7 `mango-blender` bugs (unbound venue substitution, first-depositor inflation attack, zero-share mint, leveraged withdraw DoS), SPL `binary-oracle-pair` bugs (`0 PASS + X FAIL` drain, `slot == mint_end_slot` frontrun, `mint_end >= decide_end`), SPL `binary-option` bugs (Case 2 underflow, non-owner redeem), Token-2022 `TransferFeeConfig` inflation, aliased accounts, and operator-key rug/pause-withdraw attempts.
5. **Lean 4 & Lean-SVM Formal Gate**: `cd formal && lake build BlenderFormal blender-audit && lake exe blender-audit` exits `0` with `34/34` theorems, `0 sorry`, strictly `[propext, Classical.choice, Quot.sound]`, plus certified `blender_kernel.cert.so` reproducible SHA-256 match.
6. **TypeScript SDK, Keeper & Actions Gate**: `tsc --noEmit` and unit tests pass across `packages/sdk`, `packages/keeper`, and `packages/actions`.
7. **Frontend Build & Smoke Gate**: `app` passes `tsc -b && vite build` with zero errors, `proof-manifest.json` synced identically (`diff -q`), and renders cleanly with zero runtime console errors.
8. **Strict ANON OpSec Gate**: `scripts/check-anon-pii.sh` confirms zero personal names, local home paths, or non-ANON emails across all tracked files and git metadata.
