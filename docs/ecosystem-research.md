# BlenderVaults - Solana Ecosystem, Hackathon & Longtail-Wins Research Dossier

> **Contributor Mode:** Strictly **ANON** (zero PII, zero personal names, emails, or local machine paths).  
> **Research Date:** December 2, 2026  
> **Target Event:** Solana *Perps and Prediction Markets* Hackathon (`hackathons.solana.com/hackathons/perps-and-prediction-markets`)

---

## 1. Hackathon Intelligence: Solana Perps & Prediction Markets

### 1.1 Event Parameters, Prize Pool & Rules

| Dimension | Verified Ground Truth (Dec 2, 2026) |
|---|---|
| **Official URL** | `https://hackathons.solana.com/hackathons/perps-and-prediction-markets` |
| **Tagline** | *"Long the future. $50K in prizes. One week to build perpetuals and prediction markets on Solana."* |
| **Timeline** | Opened **Dec 1, 2026** → Submissions close **Tue Dec 8, 2026, 4:00 PM ET** → Judging **Dec 8–15, 2026** |
| **Snapshot Activity** | 1,267 registered / 48 submissions (early sprint window - shipping a deep, live demo early creates huge visibility) |
| **Main Track Pool** | **$50,000** (Solana Foundation): 1st **$9,900** · 2nd **$9,000** · 3rd **$8,500** · 4th **$8,000** · 5th **$7,500** · 6th **$7,100** |
| **Sponsor Bounty** | **Best use of the pm-AMM by PREDICT (Spark)**: **$1,000 investment** + Spark team support to raise up to **$25,000 on Backable** (funded by `$PREDICT` treasury via MetaDAO futarchy proposal `predict-002`) |
| **Free Infra Perks** | **OrbitFlare** (7-day free Developer Plan low-latency RPC/WS/shreds) & **Helius** (1-month free Developer Plan: 10M credits, 50 RPS, staked connections) |
| **Eligibility Rule** | *"Individuals and teams, **one submission per team**. New projects and new features on existing projects are both welcome, as long as the work you submit was built during the hackathon. Open-source components are fine if you say so."* |

### 1.2 Main Track Judging Partners & What Each Judge Cares About

All three official Main Track judging partners listed on the hackathon page align directly with BlenderVaults' architecture:

1. **Phoenix (`phoenix.trade` / Ellipsis Labs)** - *Judging the main track*
   - Built Solana's flagship crankless on-chain CLOB (`PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY`) and **Phoenix Perpetuals** (`EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`, beta `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf`) with the **`phoenix-rise`** Rust CPI SDK (`Ellipsis-Labs/rise-public`).
   - **What impresses Phoenix judges:** Zero-copy on-chain CPI literacy (`phoenix-rise-accounts`, `PerpAssetMap` mark/funding reads), Flight builder-fee attribution, Hawkeye margin-view simulation, minimal CU/bytecode overhead, and genuine perp risk-engine / funding-rate composability.
2. **World (`world.xyz`)** - *Judging the main track*
   - Fully on-chain Solana prediction market & event-outcome perp platform (`prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM`) integrated inside Phantom, using Token-2022 complete-set YES/NO minting (`split`/`merge`), DFlow routing (`DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH`), and Bridge/Stripe `$CASH` Token-2022 collateral (`CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH`).
   - **What impresses World judges:** Clean Token-2022 complete-set outcome primitives, composability between prediction outcome tokens and perpetual derivatives, automated oracle-driven settlement (Chainlink Data Streams / Pyth), and mainstream consumer UX.
3. **Solflare (`solflare.com`)** - *Judging the main track*
   - Premier self-custody Solana wallet powering **Solflare Perps** (built on Phoenix!), native Token-2022 rendering, Solana Wallet Standard, and native **Solana Actions & Blinks** unfurling.
   - **What impresses Solflare judges:** Seamless Wallet Standard + Solflare connection, clear transaction previews (no blind signing), Token-2022 metadata rendered cleanly inside the wallet, and **1-click Solana Actions / Blinks** that let users deposit into vaults or mint binary hedges without friction.

### 1.3 Judging Criteria Breakdown

- **Main Track Core Question:** *"Could this be a real product that people will actually use?"*
  - Four pillars: **(1) Real user & problem**, **(2) Working end-to-end demo**, **(3) Reason it belongs on Solana** (atomic multi-venue CPI, sub-second rebalances, low-cost permissionless cranks), and **(4) Quality of execution**. Explicitly encourages: *"Pick one wedge and make it excellent."*
  - Target categories explicitly named by Solana Foundation: *Perpetuals* (margin & risk engines, liquidations & keepers), *Prediction markets* (new market designs, AMMs, resolution & oracles), *Trading* (routers, bots & agents), *Infrastructure* (risk dashboards, settlement), *Consumer* (markets inside apps people already use).
- **PREDICT Spark `pm-AMM` Bounty Criteria ($1K + up to $25K Backable support):**
  1. **Traction (highest weight):** Real on-chain mainnet metrics - active users, trades, volume, and fees executed through the `$PREDICT` `pm-AMM` (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`).
  2. **Why the pm-AMM:** Technical rigor proving why Paradigm's Gaussian invariant `(y - x)·Φ((y - x)/L) + L·ϕ((y - x)/L) - y = 0` solves unbounded near-expiry Loss-Versus-Rebalancing (LVR) compared to CPMM, LMSR, order books, or parimutuel pools.
  3. **Depth of integration & Product today:** `pm-AMM` must be a **core functional component** (not a mock/side tab), working end-to-end with a public repo and short demo.

---

## 2. "Modernize / Beautify (a la Anchor v2)" - 2026 Solana Engineering Stack

Verified local toolchain baseline: **`anchor-cli 1.0.2`**, **`solana-cli 3.1.10` (Agave)**, **`rustc 1.98.1`**.

### 2.1 What Anchor v2 (`2.0.0-rc.4` + `anchor-cli 1.0.2`) Patterns Actually Mean in Late 2026

Legacy 2022 `mango-blender` used Anchor `0.20–0.25`, legacy SPL Token (`anchor_spl::token`), `@project-serum/anchor`, Mango v3 monolithic accounts, and slow `solana-test-validator` Mocha tests. Modernizing **"a la Anchor v2"** pairs `anchor-cli 1.0.2` with **Anchor v2 Pinocchio-backed crates** (`anchor-lang = "=2.0.0-rc.4"`, `anchor-spl = "=2.0.0-rc.4"`, `pinocchio = "0.11"` - see `docs/prior-art.md` for exact verified local pins and `cargo build-sbf --tools-version v1.57`):

| Layer | Legacy 2022 Pattern | Modern 2026 Pattern (Anchor v2 / `anchor-cli 1.0.2` + Pinocchio) |
|---|---|---|
| **Anchor Rust & TS** | `anchor-lang 0.20–0.30`, `@coral-xyz/anchor` | `anchor-lang = "=2.0.0-rc.4"`, `anchor-spl = "=2.0.0-rc.4"`, `pinocchio = "0.11"` (Pinocchio-backed Anchor v2 runtime cutting bytecode size ~90% & CUs sharply), `anchor-cli 1.0.2`, **`@anchor-lang/core`** (replaces `@coral-xyz/anchor`), Solana 3.x decoupling, strict `#[access_control(...)]`, self-close guards |
| **Account Memory & CU Efficiency** | Heap-heavy `Account<'info, T>` Borsh deserialization on hot paths (~100–170 KB `.so`) | **`#![no_std]` + zero-copy `bytemuck::Pod` / `AccountLoader`** for hot vault/position/venue state; fixed-point `u128`/`i128` checked math (zero floats on-chain); optional `lean-svm` ultra-lean verified sBPF v3 companion micro-program for CU/size showcase |
| **Token Standard** | Legacy SPL Token (`Token`, `TokenAccount`, `Mint`) | Universal **`anchor_spl::token_interface::{TokenInterface, InterfaceAccount, Mint, TokenAccount, transfer_checked, mint_to, burn}`** supporting both legacy SPL & **Token-2022** (`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`) including **Metadata Pointer + On-Chain Metadata**, pre/post balance-delta **TransferFeeConfig** safety, and **Transfer Hook** `remaining_accounts` passthrough |
| **IDL & TypeScript Clients** | Runtime `@coral-xyz/anchor` `Program` class only | **Codama** (`@codama/nodes-from-anchor` + `@codama/renderers-js`) generating tree-shakable **`@solana/kit`** clients alongside `@anchor-lang/core` IDL compatibility |
| **Testing & Verification** | Slow `solana-test-validator` (`ts-mocha`) | Sub-second in-memory **LiteSVM** (`litesvm` / `anchor-litesvm` / `phoenix-rise-litesvm-test`) + **Mollusk** instruction-level CU/account-invariant benchmarks, plus property-based fuzzing |
| **Formal Verification** | Unit tests only (or none) | **Lean 4** machine-checked invariant proofs (0 `sorry`, 0 custom axioms) modeled directly on Solana's late-2026 frontier: **`aeyakovenko/lean-svm`** (direct Lean 4 LCNF → sBPF v3 ELF64) & **`aeyakovenko/percolator-lean`** (zero-operator-key non-interference proofs) |
| **Wallet & Distribution** | Legacy Wallet Adapter modals only | **Solana Wallet Standard** (Solflare + Phantom auto-discovery) + **Solana Actions & Blinks (`@solana/actions`)** natively rendered in Solflare |

---

## 3. Live Solana Protocol Matrix - Program IDs, SDKs & CPI Realities (Dec 2026)

### 3.1 Critical 2026 Sunset / Deprecation Warnings (Do NOT Build New CPIs Here)

- **Adrena Protocol:** Wound down / ceased active protocol functions.
- **Flash Trade:** Entered orderly wind-down phase in late 2025–2026.
- **Switchboard (Solana):** Officially sunset Solana operations; migrate to **Pyth Pull / Pyth Lazer** or **Chainlink Data Streams**.
- **Zeta Markets (`ZETAxsqBRek56DhiGXrn75yj2NHU3aYUnxvHXpkf3aD`):** Pivoted off Solana L1 to **Bullet** (ZK rollup appchain; `$ZEX` wound down).

### 3.2 Verified Live Solana Protocol Registry (Mainnet)

| Protocol | Category | Verified Program ID / Mint | Official SDK / Crate | Token-2022 | CPI & Strategy Suitability Reality |
|---|---|---|---|---|---|
| **Phoenix Perpetuals** *(Judge)* | Perps CLOB | Mainnet: `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih`<br>Beta: `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf`<br>GlobalCfg: `2zskx2iyCvb6Stg7RBZkt1f6MrF4dpYtMG3yMvKwqtUZ`<br>Ember Margin: `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy` | Rust: `phoenix-rise = "0.2"` (`--no-default-features --features cpi`), `phoenix-rise-accounts`, `phoenix-rise-ix`, `phoenix-rise-math`, `phoenix-rise-litesvm-test`<br>TS: `@ellipsis-labs/rise` | Yes (via Ember) | **Tier-1 Target for Strategy 1 & 2.** Exposes zero-copy on-chain `PerpAssetMap` (mark price + funding + risk), Pinocchio CPI helpers (`phoenix_rise_ix::cpi`), Flight builder fee codes, and Hawkeye on-chain margin views. |
| **Phoenix Spot v1** *(Judge)* | Spot CLOB | `PhoeNiXZ8ByJGLkxNfZRnkUfjvmuYqLR89jjFHGqdXY` | Rust: `phoenix-common`, `phoenix-sdk` | Partial | Crankless atomic spot fills in a single slot - ideal spot-leg venue for Strategy 1 Cash-and-Carry. |
| **Drift Protocol v2 & Drift Vaults** | Perps + Cross-Margin + Vaults | Core: `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`<br>Vaults: `vAuLTsYRvSfZRuRB3XgvkLpRGgY81MhBVXDirPuLCix` | Rust: `drift-cpi` / Drift Rust SDK<br>TS: `@drift-labs/sdk`, `@drift-labs/vaults-sdk` | Yes | **Tier-1 Target for Strategy 1 & 2.** Mature two-sided continuous hourly perp funding rates + cross-margin spot collateral + proven delegate-vault CPI pattern. Watch Anchor crate version pinning when pulling `drift-cpi` directly into Anchor v2 (`2.0.0-rc.4`) (prefer raw discriminator/wire adapter!). |
| **Jupiter Perps (JLP)** | Pool-Backed Perps | `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu` | `jup-perps-client` (IDL-based) | Yes | **CRITICAL QUANT REALITY:** Uses JLP pool **continuous hourly borrow fees** paid *by* both longs and shorts - **NO two-sided P2P funding payout to shorts**. Unsuitable as a Strategy 1 pure funding-harvest venue (only viable in Strategy 2 when AMM LP fee APY strictly exceeds hourly short borrow fee). |
| **Percolator / `percolator-lean`** | Sharded Perp Risk Engine | Open-source blueprint (`aeyakovenko/percolator`, `aeyakovenko/percolator-lean`) | Rust (`Kani` proofs) & Lean 4 (`lean-svm` sBPF v3) | Native | Reference architecture for zero-operator-key risk isolation, bounded account-local cranks, and formal verification benchmarks. |
| **Orca Whirlpools** | CLMM AMM | `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc` | Rust: `orca_whirlpools`, `orca_whirlpools_client` (Codama)<br>TS: `@orca-so/whirlpools` | Native | **Tier-1 Target for Strategy 2 (CLMM).** Codama-generated Rust CPI client, native Token-2022 support, concentrated range `[P_a, P_b]` with dynamic base weight `w_b(P)`. |
| **Raydium CLMM** | CLMM AMM | `CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK` | Rust: `raydium_clmm`, `solana_clmm_raydium` | Yes | Deep SOL/USDC CLMM liquidity; standard Anchor CPI layouts. |
| **Raydium CPMM** | CPMM AMM | `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` | Rust: `raydium_cpmm`, `anchor-raydium-cpmm` | Native | **Tier-1 Target for Strategy 2 (CPMM).** Clean constant-product `w_b = 0.5` LP math with native Token-2022 mint support (`init` / `deposit` / `withdraw` CPI). |
| **Meteora DLMM** | Bin-Array DLMM | `LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo` | Rust: `meteora-sol`, `carbon-meteora-dlmm-decoder` | Yes | Discrete-bin concentrated liquidity; dynamic base weight across active bins. |
| **`$PREDICT` `pm-AMM`** *(Bounty)* | Prediction Market AMM | Mainnet/Localnet: `EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`<br>Mainnet USDG (Token-2022): `2u1tszSeqZ3qBWF3uNGPFc8TzMk2tdiwknnRMWGWjGWH` | Anchor repo `EwanSpark/pmAMM` (`create_market`, `initialize_pool`, `buy_outcome_tokens`, `sell_outcome_tokens`, `swap`, `add_liquidity`, `remove_liquidity`, `initialize_vault`, `commit_yes/no`, `launch_vault_market`, `resolve_market`, `redeem`) | Native (`token_interface` + TransferFee-safe) | **ACTIVE $1K + $25K Backable BOUNTY TARGET!** Paradigm Gaussian invariant bounds near-expiry LVR proportionally to pool value; Commitment Vault bootstraps markets permissionlessly without a market maker. |
| **World (`world.xyz`)** *(Judge)* | Prediction Markets & Event Perps | `prediCt`: `prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM`<br>JanusFI MM: `JanusXpm3gsW3c9ErNoUgHppL8dGLvZKB7uekkJEYFP`<br>BisonFI MM: `2DNbzPochEcyCcWMbL4d9S3u9QqQEj5bbe6cSZFvKsbh`<br>`$CASH` (Token-2022): `CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH` | No public IDL (reverse-engineered Anchor discriminators in `chainstacklabs/world-xyz-research`); routed via DFlow | Native (Token-2022 + Permanent Delegate) | **Important CPI Reality:** `prediCt` is permissioned to World's operator key + JanusFI/BisonFI makers (no permissionless third-party CPI minting). BlenderVaults integrates by **(a)** supporting `$CASH`-compatible Token-2022 collateral & World-style `split`/`merge` UX, and **(b)** offering `blender_binary` as the **permissionless, on-chain-oracle-verified** complete-set primitive for DeFi vault hedges. |
| **DFlow / Kalshi CLP** | Prediction Router & Regulated Event SPLs | Router: `DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH` | DFlow Prediction Markets API; Jupiter Prediction API (`https://api.jup.ag/prediction/v1/`) | Yes | Hybrid RFQ + Concurrent Liquidity Programs (CLPs) tokenizing CFTC-regulated Kalshi event contracts as composable SPL tokens on Solana. |
| **PNP Protocol** | Prediction Markets | `pnp-core` (`PnpClient`: V2 Pythagorean AMM + V3 P2P Parimutuel) | npm: `pnp-core` | Partial | Complementary prediction market SDK for parimutuel/AI-oracle markets. |
| **Pyth Pull / Pyth Lazer** | Oracle | Receiver: `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`<br>Pyth Lazer/Pro: `pytd2yyk641x7ak7mkaasSJVXh6YYZnC7wTmtgAyxPt` | `pyth-solana-receiver-sdk` (`PriceUpdateV2`) | N/A | Standard pull-based high-frequency price & settlement feed on Mainnet and Mainnet. |
| **Chainlink Data Streams** | Oracle | Verifier: `Gt9S41PtjR58CbG9JhJ3J6vxesqrNAswbWYbLNTMZA3c`<br>AccessCtrl: `7mSn5MoBjyRLKoJShgkep8J17ueGG8rYioVAiSg5YWMF` | Chainlink Solana Verifier CPI | N/A | Sub-second pull-verified streams (used by World's CRE pipeline). |
| **Jito MEV Tips** | Atomic Bundles | Mainnet Tip Accounts (e.g., `96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5`, 8 rotating tip accounts) | System Program tip transfer in atomic Jito bundle | N/A | Protects vault rebalance cranks (spot/LP + perp leg) from front-running and partial-leg execution risk. |

### 3.3 Architectural CPI Reality: Pluggable `VenueAdapter` + Live On-Chain `blender_venue`

A classic hackathon trap is hardcoding a single mainnet-only venue whose mainnet liquidity is empty or whose CPI crate conflicts with Anchor v2 (`2.0.0-rc.4`). To win **both** architectural realism and 100% live end-to-end execution:

1. **Strategy 1 (`CashAndCarry`) & Strategy 2 (`DeltaNeutralLp`)** in `blender_vaults` MUST communicate through a clean, zero-copy **`VenueAdapter` abstraction** (enum/discriminator dispatch + explicit CPI wire specs):
   - **External Real-Venue Adapters (mainnet/mainnet-ready wire layouts):**
     - `VenueKind::PhoenixPerp` - exact `EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` / `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf` + Ember `EMBERpYNE6ehWmXymZZS2skiFmCa9V5dp14e1iduM5qy` zero-copy `PerpAssetMap` / instruction layouts (no Anchor-version-conflicting heavy crate dependency; raw instruction bytes + Pinocchio `invoke_signed` or `phoenix-rise-ix` `cpi` profile!).
     - `VenueKind::DriftV2` - exact `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH` Anchor discriminator CPI wire layout for funding-rate perp & spot collateral.
     - `VenueKind::RaydiumCpmm` / `VenueKind::OrcaWhirlpool` - exact `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C` and `whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc` LP deposit/withdraw CPI layouts.
     - `VenueKind::PredictPmAmm` - exact **`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`** Anchor CPI adapter (`buy_outcome_tokens`, `sell_outcome_tokens`, `swap`, `add_liquidity`, `remove_liquidity`, `redeem`) so `blender_binary` and vault hedges execute **real live mainnet transactions on `$PREDICT` `pm-AMM`**!
   - **Deterministic Self-Contained On-Chain Clearinghouse (`blender_venue`):**
     - A clean Anchor v2 (`2.0.0-rc.4`) on-chain **Perp Engine (funding accrual, mark/index oracle, cross-margin, liquidation checks) + CPMM/CLMM AMM Pool (real swaps, fee accrual, `w_b(P)` calculation) + Pyth-compatible Oracle** deployed alongside `blender_vaults` and `blender_binary`.
     - Guarantees that **every single instruction** - deposit, share mint, tokenized leveraged short mint (`bSHORT-Lx`), simultaneous LP deploy, funding accrual, price shock, permissionless `crank_rebalance` with keeper bounty, binary hedge split/settle, and redeem - executes **100% live via real multi-program CPIs** in LiteSVM, Localnet, and Mainnet!

---

## 4. Ranked Matrix of 15 Longtail YUGE Ws

Ranked by **(Hackathon Judge Impact × Technical Leverage × Feasibility within 6 Days)**:

| Rank | Longtail W | Core Mechanic / Deliverable | Judge / Bounty Alignment | Build Owner |
|---:|---|---|---|---|
| **W1** | **Dual-Bounty Sniper: Native `$PREDICT` `pm-AMM` Routing for Funding-Regime & LP-Range Binary Hedges** | Wire `blender_binary` outcome tokens (`FUNDING_POS`/`FUNDING_NEG`, `IN_RANGE`/`OUT_OF_RANGE`) directly into real mainnet **`$PREDICT` `pm-AMM`** (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`) pools via CPI & TS SDK. Demonstrate mathematically why Paradigm's Gaussian invariant `(y-x)Φ((y-x)/L)+Lϕ((y-x)/L)-y=0` prevents LP LVR wipeout as binary epoch expiry approaches, and seed real mainnet swaps/volume/fees. | **$1,000 + $25K Backable PREDICT Spark Bounty** + **$50K Main Track** (Prediction Markets) | `program-binary-venue`, `sdk-keeper`, `ui-builder` |
| **W2** | **Lean 4 + `lean-svm` Formal Verification Suite (0 `sorry`, 0 Custom Axioms) + In-App Proof Explorer** | Machine-check 15–20+ core invariants in Lean 4 (exact delta neutrality `w_b·f_LP - L·f_perp = 0`, `≤ 1 bps` fixed-point rounding bound, CLMM monotonicity, Cash-and-Carry solvency, virtual-share anti-inflation `redeem(deposit(x)) ≤ x`, binary split/merge conservation, and `lean-svm` SVM state-transition safety). Expose a **Proof Inspector** tab in the UI with theorem names, statements, and `lake build` verification receipts. | **Main Track (Execution Quality / Solana Frontier)** - directly echoes `aeyakovenko/lean-svm` & `percolator-lean` | `lean-researcher`, `lean-verifier`, `ui-builder` |
| **W3** | **Phoenix Perpetuals (`phoenix-rise`) Native CPI Adapter + Flight Builder Codes + Hawkeye Margin Preview** | Implement `VenueKind::PhoenixPerp` with real `Etrn...`/`phDEV...` & Ember `EMBERp...` account layouts, zero-copy `PerpAssetMap` funding/mark-price reader, optional Flight builder-fee attribution, and Hawkeye pre-trade margin simulation display in the UI. | **Main Track Judge: Phoenix / Ellipsis Labs** | `program-vaults`, `sdk-keeper`, `ui-builder` |
| **W4** | **Solflare-First UX + Native Solana Actions / Blinks (`@solana/actions`) for 1-Click Vault & Hedge Execution** | Ship live `/api/actions/deposit`, `/api/actions/short`, and `/api/actions/hedge` Solana Action endpoints (`ACTIONS_CORS_HEADERS`, `actions.json`) that unfurl directly inside **Solflare** and X/Dialect Blinks - enabling 1-click deposits into Cash-and-Carry / Delta-Neutral LP vaults or instant `FUNDING_POS`/`FUNDING_NEG` splits. | **Main Track Judge: Solflare** + Consumer Track | `ui-builder`, `sdk-keeper` |
| **W5** | **World (`world.xyz`) Complete-Set Ergonomics & `$CASH` Token-2022 Compatibility - Upgraded to Permissionless On-Chain Oracles** | Mirror World's intuitive Token-2022 1:1 `split`/`merge` complete-set UX and accept Token-2022 stablecoins (`$CASH`/`USDG`), while upgrading settlement from a single off-chain operator key to **permissionless on-chain oracle settlement** (Pyth Pull/Lazer + Chainlink Data Streams verifier + deterministic `blender_venue` cumulative funding oracle). | **Main Track Judge: World** | `program-binary-venue`, `ui-builder` |
| **W6** | **Composable Dual-Token Architecture: Separate Token-2022 Vault Share (`bVAULT`) + Standalone Tokenized Leveraged Short (`bSHORT-Lx`)** | Rather than trapping the leveraged short inside opaque vault state, issue the continuously rebalanced `L×` short perp leg as its **own composable Token-2022 receipt mint** (`bSHORT-SOL-3x`)! Traders can hold/compose `bSHORT-Lx` standalone, OR the Delta-Neutral LP BlenderVault atomically pairs `f_perp` in `bSHORT-Lx` with `f_LP` in AMM LP. | **Main Track (Perps + DeFi Composability)** - direct evolution of `mango-blender` | `program-vaults`, `quant-architect` |
| **W7** | **Flagship Token-2022 Extensions Showcase (Metadata Pointer + Transfer-Fee-Safe Accounting + Optional Transfer Hook Guard)** | Mint `bVAULT`, `bSHORT-Lx`, and `PASS`/`FAIL` binary tokens under Token-2022 (`token_interface`) with **on-chain Metadata Pointer + Token Metadata** (instant rich display in Solflare with zero Metaplex bloat), **pre/post balance-delta accounting** (immune to TransferFeeConfig insolvency), and an optional **Transfer Hook** solvency/compliance guard (`remaining_accounts` forwarding). | **Main Track (Solana-Native Modernization)** + Judge: Solflare | `program-vaults`, `program-binary-venue` |
| **W8** | **Permissionless Keeper Bounty Cranks + Jito MEV-Safe Atomic Rebalance (`crank_rebalance`)** | Zero privileged bot required: any external keeper can call `crank_rebalance` whenever `|net_delta| > delta_tolerance_bps` or `|L_actual - L_target| > leverage_drift_bps`, earning a deterministic bounded bps bounty from accrued yield/fees. Keeper CLI supports **Jito Bundle tips** (`96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5`) so LP + Perp rebalance legs land atomically without sandwich leakage. | **Main Track (Keepers / Liquidations / MEV Safety)** | `program-vaults`, `sdk-keeper` |
| **W9** | **Zero-Operator-Key Immutable Risk Guardrails (Inspired by `percolator-lean`)** | Enforce mathematically bounded vault risk ceilings on-chain (max leverage cap, min health factor, max rebalance slippage bps, max keeper bounty bps, immutable oracle settlement once finalized) with **zero admin withdrawal / rug paths** - explicitly audited in Lean 4 non-interference theorems. | **Main Track (Security & Trust Model)** - stands out sharply against centralized operator-key markets | `program-vaults`, `program-binary-venue`, `lean-verifier` |
| **W10** | **Funding-Rate Prediction Tranche Markets ("Pendle-meets-Polymarket for Perp Funding")** | Turn `blender_binary` into rolling 24h/7d binary markets on cumulative perp funding (`FUNDING_POS` vs `FUNDING_NEG`). Cash-and-Carry vault depositors can purchase `FUNDING_NEG` tokens to **hedge funding-flip tail risk into a synthetic fixed-rate floor**, while directional traders buy `FUNDING_POS` for pure funding-rate convexity - traded on `$PREDICT` `pm-AMM`! | **Main Track (Unifies BOTH Perps AND Prediction Markets in ONE mechanical loop!)** | `program-binary-venue`, `quant-architect`, `ui-builder` |
| **W11** | **CLMM Gamma / Impermanent-Loss Range Binary Shield (`IN_RANGE` / `OUT_OF_RANGE`)** | Delta-Neutral CLMM LP vaults face their sharpest failure mode when spot price exits `[P_a, P_b]` (where base weight snaps to `0` or `1` and gamma explodes). `blender_binary` issues `IN_RANGE` / `OUT_OF_RANGE` binary option claim tokens that auto-hedge tail exit risk for CLMM LPs and settle against on-chain price bounds. | **Main Track (Novel Perps × Prediction × AMM Primitive)** | `program-binary-venue`, `quant-architect` |
| **W12** | **Anchor v2 (`2.0.0-rc.4` + Pinocchio) + Codama `@solana/kit` SDK + Sub-Second LiteSVM/Mollusk Benchmark Suite** | `#![no_std]` zero-copy `bytemuck::Pod` state structs, `@anchor-lang/core` + Codama-generated `@solana/kit` client, and full LiteSVM (`0.18.0`) + Mollusk test harness printing exact **Compute Units (CUs)** and **`.so` binary sizes** per instruction - surfaced live in README and UI diagnostics. | **Main Track (Quality of Execution / Modern Solana Stack)** | `program-vaults`, `program-binary-venue`, `sdk-keeper`, `verifier` |
| **W13** | **Zero-Friction Live Quant Simulator + 1-Switch Mainnet Execution Playground** | Judges spend ~3 minutes per project. The landing dashboard opens **immediately interactive with zero wallet required**: drag Spot Price `P`, Target Leverage `L`, CLMM Bounds `[P_a, P_b]`, and Funding Rate `r` to watch live `f_LP`, `f_perp`, `net_delta = 0`, APY attribution (LP fees + funding − rebalance drag), and Gaussian `pm-AMM` vs CPMM LVR curves - then toggle **Mainnet Live Mode** with Solflare to execute real on-chain txs! | **Main Track (UX & "Working End-to-End Demo")** | `ui-builder` |
| **W14** | **Strict ANON OpSec + Verifiable Build Hygiene + Automated PII Lint Gate** | Enforce zero PII across git author/committer (`ANON <anon@blendervaults.xyz>`), `Cargo.toml`, `package.json`, IDL, UI, and docs; include a CI verification script checking for accidental username/email leaks and reproducible Anchor build checksums. | **User Non-Negotiable Directive + Clean Open-Source Credibility** | `verifier`, all workers |
| **W15** | **OrbitFlare / Helius Staked RPC Support + Automated Mainnet Traction & Telemetry Seeder** | First-class `.env` switching for **OrbitFlare** & **Helius** low-latency RPC/WebSocket streams, plus a reproducible mainnet demo-traffic & keeper script that opens real mainnet BlenderVaults, executes permissionless rebalances, and routes real binary hedge swaps through **`$PREDICT` `pm-AMM`** - generating verifiable Solscan transaction proofs for judges! | **PREDICT Spark Bounty (Highest-Weight Traction Criterion)** + Infra Sponsor Shoutout | `sdk-keeper`, `verifier` |

---

## 5. Packaging Decision: 1 Flagship Unified Monorepo vs. 2–3 ANON Entries

### 5.1 Official Hackathon Rule Check
The hackathon rules explicitly specify:
> **"Individuals and teams, one submission per team."**

### 5.2 Recommendation: **Option A - Single Flagship Unified Monorepo (`BlenderVaults`) Dual-Qualifying for Main Track + PREDICT Spark Bounty**

**Why Option A strictly dominates for a single ANON team:**
1. **100% Rule-Compliant:** Respects *"one submission per team"* while natively entering **both** the **$50,000 Main Track** (judged by Phoenix, World, Solflare) **and** the **$1,000 (+ $25K Backable) PREDICT Spark `pm-AMM` Bounty** (sponsor bounties stack on top of Main Track!).
2. **Unbeatable Narrative Wedge:** Most teams submit *either* a perp project *or* a prediction market project. **BlenderVaults unifies BOTH halves of the hackathon theme mechanically**:
   - *Perps half:* On-chain Cash-and-Carry Funding Arb Vault + Delta-Neutral Tokenized Leveraged Short (`bSHORT-Lx`) × AMM LP Vault.
   - *Prediction Markets half:* Modernized SPL `binary-oracle-pair` / `binary-option` Funding-Regime (`FUNDING_POS`/`FUNDING_NEG`) & LP-Range (`IN_RANGE`/`OUT_OF_RANGE`) Binary Hedges traded natively on **`$PREDICT` `pm-AMM`**!
   - *Verification moat:* All core math & accounting invariants machine-checked in **Lean 4 / `lean-svm`** (0 `sorry`).
3. **Concentrated Polish & Traction:** Under a 7-day sprint, pouring all UI craft, LiteSVM/Lean 4 proofs, Blinks, and mainnet transaction volume into **one flagship app** hits *"Pick one wedge and make it excellent"* far harder than splitting effort across 3 half-baked repos.

### 5.3 Modularity Escape Hatch (Option B - Clean Separability if Ever Split)
Architect the monorepo as **three cleanly decoupled Anchor programs** so each can also stand alone as an independent open-source primitive or separate spin-off if desired in future hackathons:
1. `programs/blender_vaults` - Tokenized Cash-and-Carry + Delta-Neutral Leveraged Short (`bSHORT-Lx`) × AMM LP Vault Engine.
2. `programs/blender_binary` - Anchor v2 (`2.0.0-rc.4`) / Token-2022 modernized SPL `binary-oracle-pair` + `binary-option` + `$PREDICT` `pm-AMM` Hedge Router.
3. `programs/blender_venue` - Deterministic on-chain Perp + CPMM/CLMM AMM + Oracle clearinghouse (plus pluggable wire adapters for Phoenix Rise, Drift v2, Orca, Raydium CPMM).

---

## 6. Key Actionable Handoff Notes

### For `@quant-architect`
- **Jupiter Perps caveat:** Do **not** model Jupiter Perps (`PERPHj...`) as a Strategy 1 funding-harvest venue (JLP charges hourly borrow fees to shorts rather than paying two-sided funding). Target **Phoenix Perps (`EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih` / `phDEVv4w6BcfkLrLNeXr8HhhgQxnxziVGXpGPcaadMf`)** and **Drift v2 (`dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`)** for Strategy 1 + `blender_venue` for live localnet/mainnet CPI execution.
- **PREDICT `pm-AMM` bounty hook:** Design `blender_binary` so its Funding-Regime (`FUNDING_POS`/`FUNDING_NEG`) and CLMM Range (`IN_RANGE`/`OUT_OF_RANGE`) binary markets share clean Token-2022 complete-set mint/merge semantics AND expose a direct CPI/SDK adapter to **`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`** (`buy_outcome_tokens`, `swap`, `add_liquidity`, `redeem`) plus optional on-chain Gaussian `pm-AMM` invariant pricing helper so the bounty integration is core and verifiable on mainnet.
- **Token-2022 TransferFee safety:** Follow `pm-AMM`'s exact pattern - compute actual received tokens via pre/post token-account balance deltas (`after - before`) inside `blender_vaults` and `blender_binary` so Token-2022 TransferFee mints never break share/escrow solvency.
- **Anchor v2 (`2.0.0-rc.4`) compatibility:** Use `@anchor-lang/core` (not `@coral-xyz/anchor`), `anchor_spl::token_interface::*`, and raw zero-copy / discriminator Pinocchio CPI adapters for external venues (avoid pulling old Anchor `0.29`/`0.30` external CPI crates that clash with `anchor-lang = "=2.0.0-rc.4"`).

### For `@lean-researcher`
- **Real Solana Lean 4 Prior Art Verified:**
  - `https://github.com/aeyakovenko/lean-svm` - Native zero-dependency Lean 4 LCNF → Solana sBPF v3 ELF64 compiler (strictly `[propext, Classical.choice, Quot.sound]`, 0 `sorry`, 1,867 theorems; beats `#![no_std]` Rust `-O3` on `.so` size).
  - `https://github.com/aeyakovenko/percolator-lean` - Formally verified cross-margin Solana perps DEX compiled with `lean-svm build --certify`, featuring **zero-operator-key non-interference proofs** (`UnusedFieldProofs`).
- **High-Impact Hackathon Theorems to Add:**
  1. **Zero-Operator-Key / No-Rug Non-Interference** (modeled after `percolator-lean` - proving no admin/keeper instruction can decrease user withdrawable entitlement or drain collateral vaults).
  2. **pm-AMM vs CPMM Solvency Invariant** (`collateral_reserve >= |yes_circulating - no_circulating|` and pro-rata redemption termination safety, directly reinforcing the `$PREDICT` `pm-AMM` bounty!).
  3. **Core Vault & Binary Math Theorems** (Delta-neutral split conservation & `≤ 1 bps` fixed-point rounding, CLMM `w_b(P)` monotonicity, Cash-and-Carry margin solvency across bounded basis shocks, ERC-4626 virtual-share anti-inflation, binary split/merge/settle conservation).
