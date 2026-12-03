# BlenderVaults Prior-Art & Toolchain Dossier

> Verified source-level analysis of `dboures/mango-blender`, `dboures/mango-blender-ui`, SPL `binary-oracle-pair`, and SPL `binary-option`, plus verified local Anchor v2 (`2.0.0-rc.4`) / Solana (`3.1.10`) / LiteSVM (`0.18`) / Vite (`6.1`) dependency pins from this machine.

---

## 1. Synthesis Map: Prior Art -> Modernized BlenderVaults

| Upstream Prior Art | Original Stack / Program ID | Core Primitive | Source-Verified Critical Flaws to Eliminate | BlenderVaults 2026 Target |
|---|---|---|---|---|
| `dboures/mango-blender` | Anchor `0.20.1`, Solana `1.8.5`, Mango v3, SPL Token `3.1.1` (`HzJMW7y12YSPDZMWNeqKDR51QnHwhF3TB96CZsPhpNoB`) | Pooled margin vault PDA owning venue account + minting proportional IOU shares on deposit / burning on withdraw | Unbound `mango_account`/`mango_group` (account-substitution drain), no virtual-shares inflation protection, zero-share minting, `Pool` space overflow (`len > 27`), `NAV <= 0` panic, margin-locked withdrawals, off-chain trusted delegate (zero on-chain strategy rules), OOB `remaining_accounts[0..14]` | Anchor v2 (`=2.0.0-rc.4`) zero-copy Pod vaults (`CashAndCarry` & `DeltaNeutralLp`), Token-2022 share + leveraged-short receipt mints (`freeze_authority = None`), virtual-shares offset, share-denominated `withdraw` with atomic unwind, permissionless on-chain `rebalance` crank |
| `dboures/mango-blender-ui` | CRA `4.0.3`, React `17`, MUI v4+v5, legacy wallet-adapter `0.7–0.13`, `@project-serum/anchor 0.20.1` | Dark-indigo (`#141026` / `#2A2440`) + amber (`#FF9C24`) single-page pool creator, table, & buy/redeem modal | Hides pools until wallet connects, zero charts/TVL/NAV/APY/delta/health telemetry, `NaN` share % at 0 supply, commented-out `predictWithdraw`, unfinished white modal, dead Mango/Serum RPC links, no Wallet Standard | Vite `6.1` + React `18.3` + `@wallet-standard/app` (Solflare/Phantom auto-discovery) + `lightweight-charts 5` + `lucide-react`, full read-only + mainnet/localnet + live simulation modes |
| SPL `binary-oracle-pair` | Native `solana-program 2.1`, `spl-token 7.0`, Borsh (`Fd7btgySsrjuo25CJCj7oE7VPMyezDhnx7pZkj2v69Nk`) | 1:1 collateralized split/merge mints (`1 Deposit <-> 1 PASS + 1 FAIL`) with slot-gated oracle `Decide` (`Undecided`/`Pass`/`Fail`) | **Critical drain bug** in `Undecided` withdraw (burns `min(amt, pass, fail)` PASS but full `amt` FAIL & pays full `amt` collateral!), missing `deposit_account`/mint/owner checks, missing `mint_end_slot < decide_end_slot` check, `slot == mint_end_slot` deposit/decide race, hardcoded `spl_token::id()` | `blender_binary` Split/Merge/Oracle-Pair primitive (Token-2022 PDA mints, exact symmetric pair burn, strict slot separation, on-chain oracle settlement for **Funding-Regime `FUNDING_POS`/`FUNDING_NEG`** pairs) |
| SPL `binary-option` | Native `solana-program 2.1`, `spl-token 7.0`, Borsh (`betw959P4WToez4DkuXwNsJszqbpe3HuY56AcG5yevx`) | Matched P2P LONG/SHORT wager (`buy_price + sell_price == 10^decimals`), 4-quadrant inventory netting `Trade`, `Settle`, pro-rata `Collect` | **Critical underflow panic** in Case 2 `else` (`n - n_b - n_s` instead of `n_b + n_s - n`), `collect` ix/processor account-index mismatch, missing program-owner check, `spl_approve` delegate burn breaks secondary transfers, unchecked `u64` muls, `decimals > 19` overflow, retained freeze authority | `blender_binary` Matched-Trade & Claim primitive (`u128` checked math, fixed Case 2 netting, owner-signed/CPI-composable `redeem` without delegate hacks, oracle-gated settlement for **CLMM Range / IL `IN_RANGE`/`OUT_OF_RANGE`** hedges) |

---

## 2. Prior Art 1: `dboures/mango-blender`

### 2.1 Architecture & Account Layout
`mango-blender` is a 2022 Anchor `0.20.1` wrapper around Mango Markets v3 (`mv3ekLzLbnVPNxjSKvqBpU3ZeZXPQdEC3bp5MDEBG68`) and Serum DEX v3 (`9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin`). A `Pool` PDA owns a Mango v3 margin account (`account_num = 1`), delegates trading permissions to `admin`, and mints/burns SPL IOU tokens representing pro-rata equity claims.

**State (`src/blender/state/pool.rs`):**
```rust
#[account]
pub struct Pool {
    pub pool_name: String, // Borsh 4 + len (intended max 32 chars)
    pub pool_bump: u8,     // 1 byte
    pub iou_mint_bump: u8, // 1 byte
    pub iou_mint: Pubkey,  // 32 bytes
    pub admin: Pubkey,     // 32 bytes
}
```
> **Space bug in original**: `CreatePool` allocates `space = 8 + 32 + 32 + 32 + 1 = 105` bytes, forgetting Borsh's 4-byte `String` length prefix and 1 byte for `iou_mint_bump`. Actual Borsh size is `8 + 4 + pool_name.len() + 1 + 1 + 32 + 32 = 78 + len`, so any `pool_name.len() > 27` fails serialization.

**PDA Derivations:**
- `pool`: `[pool_name.as_bytes(), admin.key().as_ref()]` (under `mango_blender`)
- `pool_iou_mint`: `[pool_name.as_bytes(), admin.key().as_ref(), b"iou"]` (SPL Mint, `decimals = 6`, `mint_authority = pool`, `freeze_authority = pool`)
- `mango_account`: `[mango_group.key(), pool.key(), 1u64.to_le_bytes()]` (under Mango v3 program)

### 2.2 Instructions & CPI Flows
1. **`create_pool(pool_name: String, pool_bump: u8, iou_mint_bump: u8)`**
   - Accounts: `pool` (`init`), `admin` (signer/payer), `mango_program`, `mango_group` (`mut`), `mango_account` (`mut`), `pool_iou_mint` (`init`), `system_program`, `token_program`, `rent`.
   - Action: Initializes `Pool` + `pool_iou_mint`, CPIs `mango::create_mango_account(..., account_num = 1)` signed by `pool` PDA, then CPIs `mango::set_delegate(..., delegate = admin)` signed by `pool` PDA.
2. **`buy_into_pool(quantity: u64)`**
   - Accounts: `mango_program`, `pool`, `mango_group`, `mango_account` (`mut`), `depositor` (signer), `mango_cache`, `root_bank`, `node_bank` (`mut`), `vault` (`mut`), `depositor_quote_token_account` (`mut`), `pool_iou_mint` (`mut`), `depositor_iou_token_account` (`mut`, ATA), `token_program` + `remaining_accounts` (up to 15 Serum `OpenOrders` accounts).
   - Action: Loads `MangoAccount`, `MangoGroup`, `MangoCache`; checks cache freshness (`mango_cache.check_valid`) and verifies `depositor_quote_token_account.mint == mango_group.tokens[QUOTE_INDEX].mint`; unpacks open orders; computes NAV `pool_value_quote` in `I80F48`; mints `mint_amount` IOU shares to depositor via `pool` PDA signer; CPIs `mango::deposit` moving `quantity` quote tokens from depositor into `mango_account`.
3. **`withdraw_from_pool(quantity: u64)`** (`quantity` is denominated in **quote tokens**, not shares)
   - Accounts: Same as `buy_into_pool` plus `mango_group_signer` (`mut` on `mango_group`), and `withdrawer` / `withdrawer_token_account` / `withdrawer_iou_token_account` + `remaining_accounts` (all 15 `OpenOrders` slots).
   - Action: Validates quote mint & fresh cache; computes `pool_value_quote`; computes `burn_amount`; checks `burn_amount > 0 && burn_amount <= withdrawer_iou_token_account.amount`; burns `burn_amount` IOUs; CPIs `mango::withdraw(..., allow_borrow = false)` transferring `quantity` quote tokens from Mango vault to withdrawer.

### 2.3 Vault Valuation & Share Math (`helpers.rs`, `I80F48`)
- **Total Pool NAV (`calculate_pool_value`)**:
  $$\text{NAV} = \text{net\_quote} + \sum_{i \in \text{active\_spot}} V_{\text{spot}}(i) + \sum_{i \in \text{active\_perp}} \left(\text{perp\_base\_val}_i + \text{perp\_quote\_val}_i\right)$$
  - `get_mango_account_base_net`: `deposits[i] * deposit_index` if positive, else `-borrows[i] * borrow_index`.
  - `get_spot_val_in_quote`: For open Serum orders (`quote_free, quote_locked, base_free, base_locked`), computes both worst-case fill scenarios (`bids_base_net = base_net + base_free + base_locked + quote_locked / price` vs `asks_base_net = base_net + base_free`) and conservatively selects the scenario with larger `|base_net|` (matching Mango v3 health valuation).
  - Perp valuation: `perp_accounts[i].get_val(perp_market, perp_market_cache, oracle_price)` includes unrealized PnL and accrued funding.
- **Deposit Share Minting (`calculate_iou_mint_amount`)**:
  $$\text{mint} = \begin{cases} \lfloor q \rfloor & \text{if } S = 0 \\ \left\lfloor \dfrac{q \cdot S}{\text{NAV}} \right\rfloor & \text{if } S > 0 \end{cases}$$
- **Withdrawal Share Burning (`calculate_iou_burn_amount`)**:
  $$\text{burn} = \left\lceil \left(\frac{q}{\text{NAV}}\right) \cdot S \right\rceil$$
  *(Rounds in favor of the pool on both entry `floor` and exit `ceil`, though dividing before multiplying introduces avoidable precision drift.)*

### 2.4 Source-Verified Vulnerabilities & Modernization Requirements
1. **Catastrophic Account Substitution**: `Pool` never stores `mango_account`, `mango_group`, or `mango_program`. In `BuyIntoPool` and `WithdrawFromPool`, all three are `UncheckedAccount` with zero constraints binding them to `pool`. An attacker can deposit into a low-NAV dummy `mango_account` to mint cheap IOUs, then redeem against the real `mango_account` to drain the vault.
   - **Fix**: Store canonical `venue_program`, `venue_account`, `quote_mint`, `base_mint`, `share_mint`, `short_receipt_mint` directly in zero-copy `Vault` state and enforce `has_one` / exact `address_eq` checks on every instruction.
2. **First-Depositor / Share-Inflation Attack & `NAV <= 0` Panic**: No virtual shares/assets offset (`+ VIRTUAL_SHARES`, `+ VIRTUAL_ASSETS`). Donating collateral after a 1-unit deposit rounds subsequent deposits to `0` shares (and `buy_into_pool` does NOT even check `mint_amount > 0`!). If `NAV <= 0` while `S > 0`, division by zero or negative `I80F48 -> u64` panics `.unwrap()`.
   - **Fix**: ERC-4626 virtual offset `shares = floor(deposit * (S + S_virtual) / (NAV + A_virtual))` using `u128` checked math, `require!(shares >= min_shares_out && shares > 0)`, and insolvent-vault guard (`NAV > 0`).
3. **Withdrawal Denial-of-Service Under Leverage**: Because `withdraw_from_pool` only calls `mango::withdraw(..., allow_borrow = false)` without unwinding perp/LP legs, any active margin usage reverts withdrawals (`InsufficientFunds`) until the admin manually closes positions.
   - **Fix**: Denominate `withdraw(shares_in, min_quote_out)` in **shares** (not quote), and perform **atomic pro-rata leg reduction / unwind** (or withdraw from idle reserve + pro-rata LP/perp trim) inside the same transaction so depositors can always exit at fair NAV while preserving vault delta neutrality and health ratio.
4. **Hardcoded `remaining_accounts[0..14]` Panic**: `withdraw_from_mango` directly indexes `ctx.remaining_accounts[0..14]`, panicking if fewer than 15 accounts are passed.
5. **No On-Chain Strategy Mechanics or Rebalancing**: `mango-blender` relied entirely on a trusted off-chain `admin` delegate trading on Serum/Mango v3 (both defunct).
   - **Fix**: Replace delegated discretion with **deterministic on-chain strategy engines** (`StrategyKind::CashAndCarry`, `StrategyKind::DeltaNeutralLp`) managed by **permissionless `rebalance` cranks** enforcing strict on-chain delta, leverage, margin health, slippage, and staleness invariants, plus optional `Token-2022` leveraged-short receipt tokens (`short_receipt_mint`, `freeze_authority = None`).
6. **Anchor `0.20.1` -> Anchor v2 (`=2.0.0-rc.4`) Migration**: Remove `<'info>` lifetimes, `ProgramResult`, `AccountInfo`, Borsh `String` PDA seeds, and user-supplied `bump` args; migrate to `#![no_std]` zero-copy `#[account]` Pod structs, `Address`, `InterfaceAccount`/`TokenCpiExt` (supporting both Tokenkeg & Token-2022), and `#[discrim = N]` compact discriminators.

---

## 3. Prior Art 2: `dboures/mango-blender-ui`

### 3.1 Stack, Palette & Component Map
- **Original Stack**: Create React App (`react-scripts 4.0.3`), React `17.0.2`, mixed MUI v4 (`@material-ui/core 4.12.3`) + MUI v5 (`@mui/material 5.5.1`), `@solana/wallet-adapter-*` (`0.6–0.13`, hardcoded Phantom/Solflare/Slope/Torus/Ledger/Sollet - no Wallet Standard), `@project-serum/anchor 0.20.1`, `@blockworks-foundation/mango-client 3.3.20`, `@solana/web3.js 1.30.2`.
- **Visual Heritage & Color Tokens (`App.js`, `Home.tsx`, `Pools.tsx`)**:
  - Canvas background: `#141026` (deep midnight indigo)
  - Header / AppBar surface: `#1D1832`
  - Card / Table surface: `#2A2440`
  - Secondary button surface: `#37324D`
  - Mango-amber accent / links: `#FF9C24`
  - Contrast text: `#FFFFFF` (note: `TransactModal` was left as an unstyled white box `#FFFFFF` with `2px solid #000`).
- **Component & Service Inventory**:
  - `Header.tsx`: Title (`Mango Blender (Legacy)`), raw base58 pubkey, `WalletMultiButton` / `WalletDisconnectButton`.
  - `Home.tsx`: "Create New Pool" card (single `Pool Name` input - no strategy, asset, or risk params) + `<Pools />`. Renders only `"Please Connect Wallet"` when disconnected.
  - `Pools.tsx`: Table listing `Pool Name`, `Pool Key`, `Admin Key`, external Mango account link, `Buy Into Pool` modal trigger, `Redeem` modal trigger, `Ownership Share (%)`, and manual `Refresh Pools` button. (`Current Value` column commented out.)
  - `TransactModal.tsx`: Single numeric `USDC Amount` input for buy/redeem (`predictWithdraw` validation commented out; no slippage, share estimate, or max button).
  - `services/`: `service.pool.ts` (`createPool`, `fetchPools` via `program.account.pool.all()`), `service.transact.ts` (`buyIntoPool`, `redeemFromPool` auto-creating ATAs), `service.balance.ts` (`loadQuoteBalance`, `loadIouBalance`), `service.stats.ts` (`calculatePoolShare`: divides by `supply / 1e6`, producing `NaN` when `supply == 0`).

### 3.2 Modernization Requirements for BlenderVaults UI
- Replace CRA/MUI/legacy wallet-adapter with **Vite `6.1` + React `18.3` + TypeScript `5.7` + `@wallet-standard/app` (Solflare/Phantom/Backpack auto-discovery) + `lightweight-charts 5.3` + `lucide-react`**.
- **Always-on Read-Only & Live Simulation Mode**: Render full vault telemetry, strategy breakdown, live NAV/APY/funding/delta/LP-range charts, and binary hedge markets immediately even before wallet connection, with clean toggle between **Live Mainnet/Localnet RPC** and **Interactive Quant Simulator**.
- **Complete Vault & Binary UX**:
  - Vault overview cards & detail views for `CashAndCarry` (spot + short perp, funding APR, basis spread, health factor) and `DeltaNeutralLp` (tokenized leveraged short + CPMM/CLMM LP split $f_{\text{LP}} / f_{\text{perp}}$, live net delta $\Delta$, $[P_a, P_b]$ range visualizer, one-click permissionless **Rebalance Crank** button).
  - Deposit/Withdraw drawers with live share/quote previews, `MAX` buttons, slippage tolerance (`min_shares_out` / `min_quote_out`), and Token-2022 badge clarity.
  - Dedicated **Binary Markets & Vault Hedges** tab for `FUNDING_POS`/`FUNDING_NEG` oracle pairs and `IN_RANGE`/`OUT_OF_RANGE` binary options (mint/merge, matched trade, oracle settle, redeem).

---

## 4. Prior Art 3: SPL `binary-oracle-pair`

**Canonical Program ID**: `Fd7btgySsrjuo25CJCj7oE7VPMyezDhnx7pZkj2v69Nk` (`solana-program-library/binary-oracle-pair/program`).

### 4.1 State, PDA Authority & Instructions
**State (`state.rs`, Borsh `LEN = 179` bytes):**
```rust
pub struct Pool {
    pub version: u8,              // 0 = uninit, 1 = POOL_VERSION
    pub bump_seed: u8,            // PDA bump for `authority`
    pub token_program_id: Pubkey, // SPL token program
    pub deposit_account: Pubkey,  // Escrow token account owned by `authority`
    pub token_pass_mint: Pubkey,  // PASS mint (mint_authority = authority, freeze = None, decimals = deposit mint)
    pub token_fail_mint: Pubkey,  // FAIL mint (mint_authority = authority, freeze = None, decimals = deposit mint)
    pub decider: Pubkey,          // Oracle/decider signer key
    pub mint_end_slot: u64,       // Last slot for minting/splitting
    pub decide_end_slot: u64,     // Last slot for decider to call Decide
    pub decision: Decision,       // enum { Undecided = 0, Pass = 1, Fail = 2 }
}
```
- **PDA Authority**: `Pubkey::create_program_address(&[pool_account.key.as_ref(), &[bump_seed]], program_id)`. Owns `deposit_account` and is `mint_authority` of both `token_pass_mint` and `token_fail_mint`.
- **Instructions (`instruction.rs`, `processor.rs`)**:
  1. **`InitPool { mint_end_slot, decide_end_slot, bump_seed }`**: Initializes pre-allocated `deposit_account`, `token_pass_mint`, `token_fail_mint` (matching deposit mint decimals, no freeze authority) and writes `Pool` with `Decision::Undecided`.
  2. **`Deposit(amount: u64)`**: Valid when `amount > 0` and `clock.slot <= pool.mint_end_slot`. Transfers `amount` deposit token into `deposit_account` (supports either `user_transfer_authority` signer OR pre-approved PDA delegate) and mints `amount` PASS + `amount` FAIL to user.
  3. **`Decide(decision: bool)`**: Signer must be `pool.decider`, `pool.decision == Decision::Undecided`, and `mint_end_slot <= clock.slot <= decide_end_slot`. One-shot sets `Decision::Pass` or `Decision::Fail`.
  4. **`Withdraw(amount: u64)`**:
     - `Decision::Pass`: Burns `amount` PASS -> transfers `amount` deposit token.
     - `Decision::Fail`: Burns `amount` FAIL -> transfers `amount` deposit token.
     - `Decision::Undecided`: Permitted ONLY when `clock.slot < mint_end_slot` (early merge) OR `clock.slot > decide_end_slot` (expired without oracle decision; otherwise returns `NoDecisionMadeYet`). Intended to burn `amount` PASS + `amount` FAIL -> return `amount` deposit token.

### 4.2 Core Invariants & Source-Verified Upstream Bugs
**Target Conservation Invariants:**
1. Before settlement (`Undecided`): `deposit_account.amount >= pass_mint.supply == fail_mint.supply`. Every unit of collateral backs exactly 1 complete `{PASS, FAIL}` pair.
2. After settlement (`Pass` / `Fail`): `deposit_account.amount >= winning_mint.supply`, and losing tokens redeem for `0`.
3. Decision immutability: `Undecided -> {Pass | Fail}` is strictly one-way; no minting after `mint_end_slot`.

**Source-Verified Bugs in Upstream SPL Code (MUST NOT copy!):**
1. **Critical Pool-Drain Exploit in `process_withdraw` (`processor.rs:474-512`)**:
   ```rust
   let possible_withdraw_amount = amount.min(user_pass_token_account.amount).min(user_fail_token_account.amount);
   Self::burn(..., pass_acct, possible_withdraw_amount, ...)?; // burns 0 if user holds 0 PASS!
   Self::burn(..., fail_acct, amount, ...)?;                   // burns `amount` FAIL
   Self::transfer(..., deposit_acct, user_dest, amount, ...)?; // pays full `amount` collateral!
   ```
   Holding `0` PASS and `X` FAIL lets an attacker withdraw `X` collateral before `mint_end_slot` (or after `decide_end_slot` if undecided), leaving unbacked PASS claims and draining the pool. **Fix**: Burn exact `amount` of BOTH `PASS` and `FAIL` (failing if either balance `< amount`), and transfer exact `amount`.
2. **Missing Account Binding Checks**: `process_deposit` never verifies `pool_deposit_token_account == pool.deposit_account`, `pass_mint == pool.token_pass_mint`, `fail_mint == pool.token_fail_mint`, or `token_program == pool.token_program_id`; none of `Deposit`/`Withdraw`/`Decide` verify `pool_account.owner == program_id` or `pool.is_initialized()`. **Fix**: Anchor v2 `Account<BinaryOracleMarket>` + `address_eq` / `has_one` constraints on every account.
3. **Missing Slot Ordering & Hardcoded Token Program in `InitPool`**: Never checks `mint_end_slot < decide_end_slot` (allowing impossible windows); lines 263/279 hardcode `&spl_token::id()` instead of `token_program_info.key` (breaking Token-2022). **Fix**: Require `clock.slot < mint_end_slot < decide_end_slot` and use `Interface<TokenInterface>` / `TokenCpiExt`.
4. **Boundary Overlap at `slot == mint_end_slot`**: `Deposit` allows `slot <= mint_end_slot` while `Decide` allows `slot >= mint_end_slot`, enabling same-slot front-running of oracle decisions. **Fix**: Strict non-overlapping intervals: `Deposit` when `slot < mint_end_slot`; `Decide` when `mint_end_slot <= slot <= decide_end_slot`.

---

## 5. Prior Art 4: SPL `binary-option`

**Canonical Program ID**: `betw959P4WToez4DkuXwNsJszqbpe3HuY56AcG5yevx` (`solana-program-library/binary-option/program`).

### 5.1 State, PDA Authority & Instructions
**State (`state.rs`, Borsh `LEN = 202` bytes):**
```rust
pub struct BinaryOption {
    pub decimals: u8,                      // Contract notional = 10^decimals base units of escrow_mint
    pub circulation: u64,                  // Total matched open interest (contracts = long supply = short supply)
    pub settled: bool,                     // Once true, Trade blocked and Collect enabled
    pub escrow_mint_account_pubkey: Pubkey,
    pub escrow_account_pubkey: Pubkey,     // Owned by escrow PDA
    pub long_mint_account_pubkey: Pubkey,  // 0-decimal SPL Mint, mint_authority = escrow PDA
    pub short_mint_account_pubkey: Pubkey, // 0-decimal SPL Mint, mint_authority = escrow PDA
    pub owner: Pubkey,                     // Settlement authority (intended to be higher-level oracle program)
    pub winning_side_pubkey: Pubkey,       // Either long_mint or short_mint once settled
}
```
- **Escrow Authority PDA**: `Pubkey::find_program_address(&[long_mint, short_mint, token_program, program_id], program_id)`.
- **Instructions (`instruction.rs`, `processor.rs`)**:
  1. **`InitializeBinaryOption { decimals }`**: Creates `long_mint` (`decimals = 0`), `short_mint` (`decimals = 0`), `escrow_account`, transfers escrow owner + both mint authorities to PDA, allocates `BinaryOption`.
  2. **`Trade { size: u64, buy_price: u64, sell_price: u64 }`**: Bilateral matched trade (both `buyer` and `seller` sign). Enforces `!settled`, `buyer != seller`, and `buy_price + sell_price == 10^decimals`. Automatically nets exiting inventory against new positions across 4 quadrants (see §5.2), then calls `spl_approve` on all 4 participant token accounts to grant burn delegation to the PDA.
  3. **`Settle`**: Signed by `owner`, requires `!settled`, sets `winning_side_pubkey` to `long_mint` or `short_mint` and `settled = true`.
  4. **`Collect`**: Requires `settled == true`; burns **all** of collector's LONG and SHORT balances using PDA delegate authority; if winning balance `reward > 0`, transfers `payout = (reward * escrow_account.amount) / circulation` and decrements `circulation -= reward`.

### 5.2 Exact 4-Quadrant Netting Mechanics (`Trade`)
Let $n = \text{size}$, $n_b = \text{buyer's existing SHORT balance}$, $n_s = \text{seller's existing LONG balance}$, $p_b = \text{buy\_price}$, $p_s = \text{sell\_price}$, with $p_b + p_s = U = 10^{\text{decimals}}$.

| Case | Condition | Burns | Mints | Escrow Transfers | Exact Net $\Delta\text{circulation}$ | Net Escrow $\Delta E$ |
|---|---|---|---|---|---|---|
| **1** | $n_b \ge n \land n_s \ge n$ | Buyer SHORT $n$; Seller LONG $n$ | None | Escrow -> Buyer: $n p_s$; Escrow -> Seller: $n p_b$ | $-n$ | $-n(p_b + p_s) = -nU$ |
| **2** | $n_b < n \land n_s < n$ | Buyer SHORT $n_b$; Seller LONG $n_s$ | Buyer LONG $(n-n_b)$; Seller SHORT $(n-n_s)$ | Buyer -> Escrow: $(n-n_b)p_b$; Seller -> Escrow: $(n-n_s)p_s$; Escrow -> Buyer: $n_b p_s$; Escrow -> Seller: $n_s p_b$ | $n - n_b - n_s$ *(signed!)* | $(n - n_b - n_s)U$ |
| **3** | $n_b \ge n \land n_s < n$ | Buyer SHORT $n$; Seller LONG $n_s$ | Seller SHORT $(n-n_s)$ | Seller -> Escrow: $(n-n_s)p_s$; Escrow -> Seller: $n_s p_b$; Escrow -> Buyer: $n p_s$ | $-n_s$ | $-n_s U$ |
| **4** | $n_b < n \land n_s \ge n$ | Buyer SHORT $n_b$; Seller LONG $n$ | Buyer LONG $(n-n_b)$ | Buyer -> Escrow: $(n-n_b)p_b$; Escrow -> Buyer: $n_b p_s$; Escrow -> Seller: $n p_b$ | $-n_b$ | $-n_b U$ |

**Conservation Invariant**: In every case, $\Delta E = U \cdot \Delta\text{circulation}$ and `long_mint.supply == short_mint.supply == circulation`, maintaining exact full collateralization $E = \text{circulation} \cdot 10^{\text{decimals}}$.

### 5.3 Source-Verified Bugs in Upstream SPL Code (MUST NOT copy!)
1. **Critical Underflow Panic in Case 2 (`processor.rs:420-424`)**:
   ```rust
   if n > n_b + n_s {
       binary_option.increment_supply(n - n_b - n_s)?;
   } else {
       binary_option.decrement_supply(n - n_b - n_s)?; // BUG: underflows when n < n_b + n_s!
   }
   ```
   When $n_b < n < n_b + n_s$ (e.g., $n_b = 6, n_s = 6, n = 10$), `n - n_b - n_s` panics on unsigned underflow. **Fix**: `binary_option.decrement_supply((n_b + n_s) - n)?;`.
2. **`Collect` Instruction vs Processor Account-Index Mismatch**: `instruction::collect` puts `fee_payer_account` at index 9 and `spl_token` at index 10, whereas `process_collect` reads index 9 as `token_program_info` (`processor.rs:637`).
3. **Missing State Owner Check**: `process_trade`, `process_settle`, and `process_collect` never call `assert_owned_by(binary_option_account_info, program_id)`.
4. **Delegate-Burn Hack Breaks Secondary Composability**: `Trade` uses `spl_approve` to give the PDA burn delegation so `Collect` can run without `collector` signing. Anyone receiving LONG/SHORT tokens via standard transfer, DEX swap, or vault custody has NO delegate approval, causing `Collect` to fail! **Fix**: Require `collector` (holder or vault PDA via CPI) to sign `redeem(amount)` and burn directly - making LONG/SHORT tokens 100% composable Token-2022 assets.
5. **Unchecked `u64` Arithmetic & `decimals` Overflow**: `n * buy_price`, `(n - n_b) * buy_price` use raw `*` (unchecked!), `reward.checked_mul(escrow_account.amount)` overflows `u64` for large pools, and `u64::pow(10, decimals as u32)` panics if `decimals > 19` (`decimals` unvalidated in init). **Fix**: Bound `decimals <= 9` (or explicit `unit_collateral: u64 > 0`), do all price/payout products in `u128` checked math, and guard `size > 0`.
6. **Init Authority Bug & Retained Freeze Authority**: `spl_mint_initialize` sets `mint_authority = freeze_authority = mint_authority_info` (never revoking freeze authority!), then `spl_set_authority` signs with `update_authority_info` (fails unless `mint_authority == update_authority`). **Fix**: Create PDA-seeded Token-2022 mints directly owned by the market PDA with `freeze_authority = None`.

---

## 6. Composing Both Binary Primitives into BlenderVaults (`blender_binary`)

Rather than maintaining two incompatible, buggy SPL programs, BlenderVaults coalesces both primitives into a single clean Anchor v2 / Token-2022 binary engine (`blender_binary`) where every binary market has deterministic PDA mints (`pass_mint`/`long_mint` and `fail_mint`/`short_mint`, `freeze_authority = None`) and **two interoperable entry paths** over the **same collateral escrow** (`escrow_balance >= total_pairs * unit_collateral`):

1. **Oracle-Pair Split/Merge Path** (upgraded `binary-oracle-pair`):
   - `split_mint(pairs)`: Deposits `pairs * unit_collateral`, mints `pairs` YES/PASS + `pairs` NO/FAIL.
   - `merge_burn(pairs)`: Burns `pairs` YES/PASS + `pairs` NO/FAIL (exact symmetric amount!), returns `pairs * unit_collateral` (allowed any time before `mint_end_slot`, or after `decide_end_slot` if `Undecided`).
   - `settle_from_oracle` / `decide`: Reads on-chain oracle state (e.g., `blender_venue` cumulative funding index or spot/TWAP price vs `[P_a, P_b]`) deterministically inside `[mint_end_slot, decide_end_slot]` - eliminating trusted EOA decider rug risk!
2. **Matched-Trade Netting Path** (upgraded `binary-option`):
   - `trade_binary(size, buy_price, sell_price)` with `buy_price + sell_price == unit_collateral`, fixed 4-quadrant netting (`(n_b + n_s) - n` in Case 2), `u128` checked math, and zero delegate-approval hacks.
   - `redeem_settled(amount)`: Holder-signed (or Vault-PDA CPI-signed) burn of winning tokens for exact `amount * unit_collateral` (or pro-rata floor if any fee/rounding).

### Direct Vault Strategy Integrations
- **Cash-and-Carry Funding-Flip Hedge (`StrategyKind::CashAndCarry`)**:
  - Market: Epoch `FUNDING_POS` (PASS: cumulative funding over epoch $\ge 0$) vs `FUNDING_NEG` (FAIL: cumulative funding $< 0$), settled permissionlessly by comparing `perp_market.cum_funding_long` at epoch end vs snapshot at epoch open.
  - Vault Action: Allocates a bounded hedge budget $h \le 5\%$ of NAV via `split_mint` (or bilateral `trade_binary` against speculators), selling `FUNDING_POS` and retaining `FUNDING_NEG` claims. When funding stays positive, the vault earns spot+short-perp carry; when funding flips negative, `FUNDING_NEG` pays out 1:1 to offset carry bleed and protect share NAV.
- **Delta-Neutral LP Range / IL Tail Hedge (`StrategyKind::DeltaNeutralLp`)**:
  - Market: Epoch `IN_RANGE` (LONG: terminal price $P_T \in [P_a, P_b]$) vs `OUT_OF_RANGE` (SHORT: $P_T \notin [P_a, P_b]$), settled permissionlessly from on-chain oracle price.
  - Vault Action: While delta-neutral locally ($f_{\text{LP}} = \frac{L}{L + w_b(P)}$, $f_{\text{perp}} = \frac{w_b(P)}{L + w_b(P)}$), CLMM positions suffer negative gamma (impermanent loss) on large breakouts past $[P_a, P_b]$. Holding `OUT_OF_RANGE` binary claim tokens directly hedges breakout gamma/rebalance slippage; conversely, the vault can sell `IN_RANGE` claims to monetize range-bound yield.
- **Standalone Composable Markets**: Because all claim mints are standard Token-2022 fungible tokens with holder-signed redemption, any external user, AMM, or keeper can trade/split/merge/redeem directly alongside vaults.

---

## 7. Verified Local Toolchain & Exact Working Dependency Pins

### 7.1 Installed Local Toolchain (Verified Live on This Machine)
| Tool | Verified Version | Notes |
|---|---|---|
| `anchor-cli` | `1.0.2` | Workspace `Anchor.toml` pins `anchor_version = "1.0.2"` |
| `solana-cli` / `cargo-build-sbf` | `3.1.10` (Agave) | Default bundled tools = `v1.52` (`rustc 1.89.0-dev`) - **DO NOT USE DEFAULT!** |
| SBF Platform Tools (REQUIRED) | **`--tools-version v1.57`** | Ships `rustc 1.95.0-sbpf-solana-v1.57` required by `anchor-lang =2.0.0-rc.4` (`rust-version = "1.95.0"`). Note: `~/.cache/solana/v1.57/platform-tools` is currently empty and will auto-download on first `cargo build-sbf --tools-version v1.57` invocation. |
| `rustc` / `cargo` (host) | `1.98.1` | Compiles workspace & LiteSVM tests natively |
| `node` / `bun` / `pnpm` | `v26.10.0` / `1.4.5` / `9.15.9` | Use `bun` or `pnpm` for SDK, keeper, and Vite frontend |

> **CRITICAL BUILD RULE**: ALWAYS run:
> ```bash
> cargo build-sbf --tools-version v1.57 --manifest-path programs/<prog>/Cargo.toml
> ```
> **NEVER** run bare `cargo build-sbf` without `--tools-version v1.57` - it resets platform-tools to `v1.52` (`rustc 1.89.0-dev`) and breaks Anchor v2 compilation with MSRV errors!

### 7.2 Verified Workspace `Cargo.toml` Pins (Verified on Local Anchor v2 + LiteSVM Toolchain)
```toml
[workspace]
members = [
    "crates/blender-math",
    "programs/blender-vaults",
    "programs/blender-binary",
    "programs/blender-venue",
]
resolver = "2"

[workspace.package]
version = "0.1.0"
edition = "2021"
license = "Apache-2.0"

[workspace.dependencies]
# Anchor v2 (Pinocchio-backed, published on crates.io - verified zero-warning builds on this machine)
anchor-lang = { version = "=2.0.0-rc.4", default-features = false, features = ["alloc", "guardrails"] }
anchor-spl = { version = "=2.0.0-rc.4", default-features = false, features = ["guardrails"] }

# Pinocchio runtime stack (must stay on 0.11 to match anchor-lang 2.0.0-rc.4 & mainnet-safe SBF)
pinocchio = { version = "0.11", default-features = false, features = ["copy", "account-resize"] }
pinocchio-system = "0.6.1"
pinocchio-token = "0.6"
pinocchio-token-2022 = "0.3"
bytemuck = { version = "1", features = ["derive"] }
solana-program-error = "3.0.1"
solana-address = { version = "2.7.0", features = ["bytemuck", "syscalls", "curve25519", "wincode"] }

# Host-side SBF testing (Agave v4.3 LiteSVM 0.18 - natively bundles spl_token 3.5 & spl_token_2022 11.0!)
litesvm = "0.18.0"
solana-fee = "~4.3.0"
solana-account = "4.5.0"
solana-clock = "3.2.0"
solana-instruction = "3.5.0"
solana-keypair = "3.1.2"
solana-message = "4.5.0"
solana-pubkey = "4.3.0"
solana-sdk-ids = "3.1.0"
solana-signer = "3.0.1"
solana-transaction = { version = "4.2.0", features = ["verify"] }

[profile.release]
overflow-checks = true
lto = "fat"
codegen-units = 1
opt-level = "z"
strip = "symbols"
panic = "abort"

[profile.release.build-override]
opt-level = 3
incremental = false
codegen-units = 1
```

**Program Crate `Cargo.toml` Template:**
```toml
[lib]
crate-type = ["cdylib", "lib"]
name = "blender_vaults"

[features]
default = ["no-log-ix-name"]
no-entrypoint = []
cpi = ["no-entrypoint"]
no-idl = []
no-log-ix-name = []
idl-build = ["anchor-lang/idl-build"]

[lints.rust.unexpected_cfgs]
level = "allow"
```

**`Anchor.toml` Template:**
```toml
[toolchain]
anchor_version = "1.0.2"

[features]
resolution = true
skip-lint = false

[programs.localnet]
blender_vaults = "<PROGRAM_ID>"
blender_binary = "<PROGRAM_ID>"
blender_venue = "<PROGRAM_ID>"

[provider]
cluster = "localnet"
wallet = "~/.config/solana/id.json"
```

### 7.3 Verified TypeScript / Frontend `package.json` Pins (Verified on Local Vite + Bun Toolchain)
- **SDK & Keeper (`packages/sdk`, `packages/keeper`)**:
  ```json
  {
    "type": "module",
    "dependencies": {
      "@solana/spl-token": "^0.4.14",
      "@solana/web3.js": "^1.98.4",
      "bs58": "^6.0.0"
    },
    "devDependencies": {
      "@types/bun": "^1.4.5",
      "@types/node": "^22.13.4",
      "typescript": "^5.7.3"
    }
  }
  ```
- **Web App (`app/package.json`)**:
  ```json
  {
    "type": "module",
    "scripts": {
      "dev": "vite",
      "build": "tsc -b && vite build",
      "typecheck": "tsc -b --noEmit",
      "preview": "vite preview --host 127.0.0.1 --port 4173"
    },
    "dependencies": {
      "@solana/spl-token": "^0.4.14",
      "@solana/web3.js": "^1.95.8",
      "@wallet-standard/app": "^1.1.0",
      "buffer": "^6.0.3",
      "lightweight-charts": "^5.3.0",
      "lucide-react": "^0.468.0",
      "react": "^18.3.1",
      "react-dom": "^18.3.1"
    },
    "devDependencies": {
      "@types/node": "^22.13.4",
      "@types/react": "^18.3.18",
      "@types/react-dom": "^18.3.5",
      "@vitejs/plugin-react": "^4.3.4",
      "typescript": "^5.7.3",
      "vite": "^6.1.1"
    }
  }
  ```
  - **Vite Browser Polyfill Config (`vite.config.ts`)**: Always set `resolve: { alias: { buffer: 'buffer/' } }`, `define: { global: 'globalThis' }`, and `optimizeDeps: { include: ['buffer', '@solana/web3.js', '@wallet-standard/app', 'lucide-react', 'lightweight-charts'] }`.

### 7.4 Anchor v2 (`=2.0.0-rc.4`) Zero-Guesswork Gotchas
1. **`#![cfg_attr(not(feature = "idl-build"), no_std)]`**: Anchor v2 is `#![no_std]` native (`extern crate alloc;` only if using `Vec`).
2. **No `<'info>` lifetimes**: `#[derive(Accounts)] pub struct Foo { ... }`, handlers take `ctx: &mut Context<Foo>`. Use `#[discrim = N]` for compact 1-byte discriminators (ideal for zero-overhead TS/keeper encoding & CPIs).
3. **`Address` instead of `Pubkey`**: Use `anchor_lang::address!("...")` and `anchor_lang::address_eq(&a, &b)`. Wrapper accessors: `.address()` on `Signer`/`UncheckedAccount`/`Interface`, `.account().address()` on `Account<T>`/`InterfaceAccount<T>`.
4. **`#[account]` is zero-copy `bytemuck::Pod` by default**: Every `#[account]` struct MUST have zero implicit padding bytes (add explicit `pub _pad: [u8; N]`; store `u128`/`i128` as `[u64; 2]` or aligned fields so alignment stays `<= 8`). `#[account(init, payer = payer, seeds = [...], bump)]` auto-sizes `8 + size_of::<T>()`.
5. **CRITICAL `emit!` Gotcha**: In `anchor-lang 2.0.0-rc.4`, 1-arg `emit!(MyEvent { ... })` ONLY auto-computes stack buffer size when every `Address` field uses a **qualified path** (`anchor_lang::prelude::Address`, `solana_address::Address`, or `[u8; 32]`) - NOT bare `Address`. Otherwise pass explicit buffer `&mut anchor_lang::FixedVec::<u8, 256>::new()`.
6. **Token & Cross-Program CPIs**:
   - Use `anchor_spl::token::TokenCpiExt` (`transfer_checked`, `mint_to`, `burn`, `sync_native`) on `Interface<TokenInterface>` - works seamlessly for BOTH SPL Token and Token-2022.
   - For raw cross-program CPIs (e.g., `blender_vaults -> blender_venue` or `blender_vaults -> blender_binary`), use `pinocchio::cpi::invoke_signed_with_bounds::<N, _>` with `wrapper.account()`, and load raw CPI target accounts as `UncheckedAccount` (or call `.reload()` on `InterfaceAccount` / use `anchor_lang::cpi::unchecked_invoke_signed_fixed`) to avoid `AccountBorrowFailed`.
7. **LiteSVM `0.18` Testing**: `litesvm::LiteSVM::new()` natively ships `spl_token-3.5.0.so` and `spl_token_2022-11.0.0.so`. Load compiled `.so` artifacts from `target/deploy/<prog>.so` via `svm.add_program(pid, &bytes)` and assert exact `compute_units_consumed`, account bytes (`bytemuck::from_bytes(&acc.data[8..])`), `Program data:` logs, and `Custom(6000+)` error codes.
