//! Vault lifecycle instructions (`#[discrim = 4..6]`):
//! - `init_vault(params: InitVaultParams)` — permissionless for ANY SPL/Token-2022 `(quote_mint, base_mint)`!
//! - `deposit(quote_in, min_shares_out)` — ERC-4626 virtual-shares (`VIRTUAL_ASSETS=1, VIRTUAL_SHARES=1000`), TransferFee delta safe!
//! - `withdraw(shares_in, min_quote_out)` — NEVER pausable (T27), atomic pro-rata unwind across LP, Spot, Perp & `bSHORT-Lx`!

#![allow(unused_variables)]

use anchor_lang::prelude::*;
use blender_math::{
    apply_withdraw_fee, compute_symmetric_clmm_range, mul_div_floor_u128, mul_div_floor_u64,
    nav_per_share_q64, preview_deposit, preview_redeem, BPS, HARD_MAX_HEDGE_BUDGET_BPS,
    HARD_MAX_KEEPER_BOUNTY_BPS, HARD_MAX_LEVERAGE_BPS, HARD_MAX_MGMT_FEE_BPS,
    HARD_MAX_PERF_FEE_BPS, HARD_MAX_REBALANCE_SLIPPAGE_BPS, HARD_MAX_WITHDRAW_FEE_BPS,
    MIN_LEVERAGE_BPS,
};

use crate::adapters::{
    blender_venue::{
        cpi_accrue_funding, cpi_init_lp_position, cpi_init_perp_position, cpi_modify_perp_position,
        cpi_remove_lp_liquidity, cpi_spot_swap, cpi_withdraw_perp_margin,
    },
    validate_venue_kind,
};
use crate::errors::{map_math_err, VaultError};
use crate::events::{VaultCreatedEvent, VaultDepositedEvent, VaultWithdrawnEvent};
use crate::instructions::{burn_leveraged_receipt_raw, mark_vault_nav};
use crate::state::{
    BinaryMarketView, BlenderVault, InitVaultParams, LeveragedShortPool, PerpPositionView,
    VenueMarketView, AMM_MODE_CLMM, AMM_MODE_CPMM, FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL,
    PERP_DIR_FLAT, STRATEGY_CASH_AND_CARRY, STRATEGY_DELTA_NEUTRAL_LP,
    STRATEGY_HYBRID_BORROW_LP_GAMMA, STRATEGY_REVERSE_CASH_AND_CARRY, VAULT_BVAULT_SEED,
    VAULT_HEDGE_SEED, VAULT_MINT_SEED, VAULT_QVAULT_SEED, VAULT_SEED, VAULT_SHORT_RCPT_SEED,
    VENUE_LP_POS_SEED, VENUE_PERP_POS_SEED,
};
use crate::token_ext::{
    create_pda_mint, create_pda_token_account, is_supported_token_program, read_mint_info,
    read_token_account, read_token_balance, token_burn, token_mint_to,
    token_transfer_checked_delta,
};

#[derive(Accounts)]
#[instruction(params: InitVaultParams)]
#[allow(unused_variables)]
pub struct InitVault {
    #[account(mut)]
    pub authority: Signer,
    /// CHECK: Recipient address for harvested fee shares.
    pub fee_recipient: UncheckedAccount,
    #[account(
        init,
        payer = authority,
        seeds = [VAULT_SEED, quote_mint.address().as_ref(), base_mint.address().as_ref(), &params.vault_id.to_le_bytes()],
        bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: PDA `bVAULT` Token-2022/SPL mint initialized inside handler (`freeze_authority = None`).
    #[account(mut)]
    pub share_mint: UncheckedAccount,
    /// CHECK: PDA quote token vault initialized inside handler.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: PDA base token vault initialized inside handler.
    #[account(mut)]
    pub base_vault: UncheckedAccount,
    /// CHECK: PDA custody account for `bSHORT-Lx` receipts (initialized if `short_share_mint` supplied or lazily).
    #[account(mut)]
    pub short_receipt_vault: UncheckedAccount,
    /// CHECK: PDA custody account for binary hedge tokens (initialized if `fail_mint` supplied or lazily).
    #[account(mut)]
    pub hedge_token_vault: UncheckedAccount,
    /// CHECK: Permissionless quote mint (SPL Token or Token-2022).
    pub quote_mint: UncheckedAccount,
    /// CHECK: Permissionless base mint (SPL Token or Token-2022).
    pub base_mint: UncheckedAccount,
    /// CHECK: Bound venue market account.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Optional `LeveragedShortPool` account (`Address::default()` if direct perp leg).
    pub short_pool: UncheckedAccount,
    /// CHECK: Venue `PerpPosition` PDA for vault.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Venue `LpPosition` PDA for vault.
    #[account(mut)]
    pub lp_position: UncheckedAccount,
    /// CHECK: Optional `BinaryMarket` account (`Address::default()` if no initial hedge market).
    pub active_hedge_market: UncheckedAccount,
    /// CHECK: Executable venue program.
    pub venue_program: UncheckedAccount,
    /// CHECK: Spot AMM program (typically equal to `venue_program`).
    pub spot_amm_program: UncheckedAccount,
    /// CHECK: Binary hedge market program.
    pub binary_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for quote mint.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for base mint.
    pub base_token_program: UncheckedAccount,
    /// CHECK: Pinned SPL Token or Token-2022 program for share mint.
    pub share_token_program: UncheckedAccount,
    pub system_program: Program<System>,
}

#[derive(Accounts)]
pub struct Deposit {
    pub depositor: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: Bound to `vault.share_mint`.
    #[account(mut)]
    pub share_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.base_vault`.
    pub base_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Depositor quote token account.
    #[account(mut)]
    pub depositor_quote_account: UncheckedAccount,
    /// CHECK: Depositor share token account.
    #[account(mut)]
    pub depositor_share_account: UncheckedAccount,
    /// CHECK: Bound to `vault.venue_market`.
    pub venue_market: UncheckedAccount,
    /// CHECK: Bound to `vault.perp_position`.
    pub perp_position: UncheckedAccount,
    /// CHECK: Bound to `vault.lp_position`.
    pub lp_position: UncheckedAccount,
    /// CHECK: Bound to `vault.short_pool`.
    pub short_pool: UncheckedAccount,
    /// CHECK: Bound to `vault.short_receipt_vault`.
    pub short_receipt_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `vault.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

#[derive(Accounts)]
pub struct Withdraw {
    pub withdrawer: Signer,
    #[account(
        mut,
        seeds = [VAULT_SEED, vault.quote_mint.as_ref(), vault.base_mint.as_ref(), &vault.vault_id.to_le_bytes()],
        bump = vault.bump
    )]
    pub vault: Account<BlenderVault>,
    /// CHECK: Bound to `vault.share_mint`.
    #[account(mut)]
    pub share_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_vault`.
    #[account(mut)]
    pub quote_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.base_vault`.
    #[account(mut)]
    pub base_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_mint`.
    pub quote_mint: UncheckedAccount,
    /// CHECK: Bound to `vault.base_mint`.
    pub base_mint: UncheckedAccount,
    /// CHECK: Withdrawer quote token account.
    #[account(mut)]
    pub withdrawer_quote_account: UncheckedAccount,
    /// CHECK: Withdrawer share token account.
    #[account(mut)]
    pub withdrawer_share_account: UncheckedAccount,
    /// CHECK: Bound to `vault.venue_market`.
    #[account(mut)]
    pub venue_market: UncheckedAccount,
    /// CHECK: Venue base vault.
    #[account(mut)]
    pub venue_base_vault: UncheckedAccount,
    /// CHECK: Venue quote vault.
    #[account(mut)]
    pub venue_quote_vault: UncheckedAccount,
    /// CHECK: Venue perp vault.
    #[account(mut)]
    pub venue_perp_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.perp_position`.
    #[account(mut)]
    pub perp_position: UncheckedAccount,
    /// CHECK: Bound to `vault.lp_position`.
    #[account(mut)]
    pub lp_position: UncheckedAccount,
    /// CHECK: Optional `LeveragedShortPool` (validated when `vault.uses_short_pool()`).
    #[account(mut)]
    pub short_pool: UncheckedAccount,
    /// CHECK: Optional `bSHORT-Lx` share mint.
    #[account(mut)]
    pub short_share_mint: UncheckedAccount,
    /// CHECK: Optional short pool quote vault.
    #[account(mut)]
    pub short_quote_vault: UncheckedAccount,
    /// CHECK: Optional short pool perp position.
    #[account(mut)]
    pub short_perp_position: UncheckedAccount,
    /// CHECK: Vault `bSHORT-Lx` custody vault.
    #[account(mut)]
    pub short_receipt_vault: UncheckedAccount,
    /// CHECK: Bound to `vault.venue_program`.
    pub venue_program: UncheckedAccount,
    /// CHECK: Bound to `vault.quote_token_program`.
    pub quote_token_program: UncheckedAccount,
    /// CHECK: Bound to `vault.base_token_program`.
    pub base_token_program: UncheckedAccount,
    /// CHECK: Bound to `vault.share_token_program`.
    pub share_token_program: UncheckedAccount,
}

pub fn handle_init_vault(ctx: &mut Context<InitVault>, params: InitVaultParams) -> Result<()> {
    // Validate immutable hard protocol risk ceilings (Lean T27 No-Rug invariants!)
    require!(
        params.strategy_kind <= STRATEGY_HYBRID_BORROW_LP_GAMMA,
        VaultError::InvalidStrategyConfig
    );
    require!(
        params.amm_mode == AMM_MODE_CPMM || params.amm_mode == AMM_MODE_CLMM,
        VaultError::InvalidStrategyConfig
    );
    validate_venue_kind(params.venue_kind)?;
    require!(
        params.funding_mode <= FUNDING_MODE_AUTO_FLIP_BIDIRECTIONAL,
        VaultError::InvalidStrategyConfig
    );
    require!(
        params.hard_max_leverage_bps >= MIN_LEVERAGE_BPS
            && params.hard_max_leverage_bps <= HARD_MAX_LEVERAGE_BPS,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.target_leverage_bps >= MIN_LEVERAGE_BPS
            && params.target_leverage_bps <= params.hard_max_leverage_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.hard_max_rebalance_slippage_bps <= HARD_MAX_REBALANCE_SLIPPAGE_BPS,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.hard_max_keeper_bounty_bps <= HARD_MAX_KEEPER_BOUNTY_BPS
            && params.keeper_bounty_bps <= params.hard_max_keeper_bounty_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.hard_max_hedge_budget_bps <= HARD_MAX_HEDGE_BUDGET_BPS
            && params.hedge_budget_bps <= params.hard_max_hedge_budget_bps,
        VaultError::HardCeilingExceeded
    );
    require!(
        params.perf_fee_bps <= HARD_MAX_PERF_FEE_BPS
            && params.mgmt_fee_bps <= HARD_MAX_MGMT_FEE_BPS
            && params.withdraw_fee_bps <= HARD_MAX_WITHDRAW_FEE_BPS,
        VaultError::HardCeilingExceeded
    );
    require!(
        u64::from(params.reserve_buffer_bps) < BPS
            && params.max_oracle_staleness_secs > 0
            && (params.amm_mode == AMM_MODE_CPMM || params.clmm_range_width_bps > 0),
        VaultError::InvalidStrategyConfig
    );
    require!(
        ctx.accounts.venue_program.executable(),
        VaultError::InvalidVenueProgram
    );
    require!(
        is_supported_token_program(ctx.accounts.quote_token_program.address())
            && is_supported_token_program(ctx.accounts.base_token_program.address())
            && is_supported_token_program(ctx.accounts.share_token_program.address()),
        VaultError::InvalidTokenProgram
    );

    let q_info = read_mint_info(
        ctx.accounts.quote_mint.account(),
        ctx.accounts.quote_token_program.address(),
    )?;
    let b_info = read_mint_info(
        ctx.accounts.base_mint.account(),
        ctx.accounts.base_token_program.address(),
    )?;

    let vm = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        ctx.accounts.venue_program.address(),
    )?;
    require!(
        anchor_lang::address_eq(&vm.quote_mint, ctx.accounts.quote_mint.address())
            && anchor_lang::address_eq(&vm.base_mint, ctx.accounts.base_mint.address()),
        VaultError::InvalidVenueProgram
    );

    let vault_key = *ctx.accounts.vault.account().address();

    // Verify canonical PDA addresses
    let (expected_share_mint, share_mint_bump) =
        Address::find_program_address(&[VAULT_MINT_SEED, vault_key.as_ref()], &crate::ID);
    require!(
        anchor_lang::address_eq(ctx.accounts.share_mint.address(), &expected_share_mint),
        VaultError::InvalidTokenProgram
    );
    let (expected_qvault, qvault_bump) =
        Address::find_program_address(&[VAULT_QVAULT_SEED, vault_key.as_ref()], &crate::ID);
    require!(
        anchor_lang::address_eq(ctx.accounts.quote_vault.address(), &expected_qvault),
        VaultError::InvalidTokenProgram
    );
    let (expected_bvault, bvault_bump) =
        Address::find_program_address(&[VAULT_BVAULT_SEED, vault_key.as_ref()], &crate::ID);
    require!(
        anchor_lang::address_eq(ctx.accounts.base_vault.address(), &expected_bvault),
        VaultError::InvalidTokenProgram
    );
    let (expected_short_rcpt, short_rcpt_bump) =
        Address::find_program_address(&[VAULT_SHORT_RCPT_SEED, vault_key.as_ref()], &crate::ID);
    require!(
        anchor_lang::address_eq(ctx.accounts.short_receipt_vault.address(), &expected_short_rcpt),
        VaultError::InvalidTokenProgram
    );
    let (expected_hedge_vault, hedge_vault_bump) = Address::find_program_address(
        &[
            VAULT_HEDGE_SEED,
            vault_key.as_ref(),
            ctx.accounts.active_hedge_market.address().as_ref(),
        ],
        &crate::ID,
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.hedge_token_vault.address(), &expected_hedge_vault),
        VaultError::InvalidTokenProgram
    );

    let share_decimals = q_info.decimals.saturating_add(3).min(9);

    // Create bVAULT share mint (with Token-2022 MetadataPointer if Token-2022, freeze_authority = None)
    let sm_bump_arr = [share_mint_bump];
    let sm_seeds: &[&[u8]] = &[VAULT_MINT_SEED, vault_key.as_ref(), &sm_bump_arr];
    create_pda_mint(
        ctx.accounts.authority.account(),
        ctx.accounts.share_mint.account(),
        ctx.accounts.share_token_program.address(),
        &vault_key,
        share_decimals,
        sm_seeds,
    )?;

    // Create quote_vault & base_vault PDAs
    let qv_bump_arr = [qvault_bump];
    let qv_seeds: &[&[u8]] = &[VAULT_QVAULT_SEED, vault_key.as_ref(), &qv_bump_arr];
    create_pda_token_account(
        ctx.accounts.authority.account(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.quote_token_program.address(),
        &vault_key,
        qv_seeds,
    )?;

    let bv_bump_arr = [bvault_bump];
    let bv_seeds: &[&[u8]] = &[VAULT_BVAULT_SEED, vault_key.as_ref(), &bv_bump_arr];
    create_pda_token_account(
        ctx.accounts.authority.account(),
        ctx.accounts.base_vault.account(),
        ctx.accounts.base_mint.account(),
        ctx.accounts.base_token_program.address(),
        &vault_key,
        bv_seeds,
    )?;

    // Optionally initialize `short_receipt_vault` if `short_pool` is bound and its mint is passed in `remaining_accounts`
    let short_pool_key = *ctx.accounts.short_pool.address();
    if short_pool_key != Address::default() && ctx.accounts.short_pool.owned_by(&crate::ID) {
        let sp_data = ctx.accounts.short_pool.try_borrow()?;
        require!(sp_data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
        let sp: &LeveragedShortPool = bytemuck::from_bytes(&sp_data[8..8 + 400]);
        require!(
            anchor_lang::address_eq(&sp.venue_market, ctx.accounts.venue_market.address())
                && anchor_lang::address_eq(&sp.quote_mint, ctx.accounts.quote_mint.address()),
            VaultError::InvalidVenueProgram
        );
        let sp_mint = sp.short_share_mint;
        let sp_tp = sp.share_token_program;
        drop(sp_data);

        if ctx.accounts.short_receipt_vault.data_len() == 0 {
            for rem in ctx.remaining_accounts() {
                if anchor_lang::address_eq(rem.address(), &sp_mint) {
                    let sr_bump_arr = [short_rcpt_bump];
                    let sr_seeds: &[&[u8]] =
                        &[VAULT_SHORT_RCPT_SEED, vault_key.as_ref(), &sr_bump_arr];
                    create_pda_token_account(
                        ctx.accounts.authority.account(),
                        ctx.accounts.short_receipt_vault.account(),
                        rem,
                        &sp_tp,
                        &vault_key,
                        sr_seeds,
                    )?;
                    break;
                }
            }
        }
    }

    // Optionally initialize `hedge_token_vault` if `active_hedge_market` is initialized and fail_mint is passed in `remaining_accounts`
    if ctx.accounts.hedge_token_vault.data_len() == 0
        && ctx.accounts.active_hedge_market.owned_by(ctx.accounts.binary_program.address())
    {
        if let Ok(bm) = BinaryMarketView::load(
            ctx.accounts.active_hedge_market.account(),
            ctx.accounts.binary_program.address(),
        ) {
            for rem in ctx.remaining_accounts() {
                if anchor_lang::address_eq(rem.address(), &bm.fail_mint) {
                    let hv_bump_arr = [hedge_vault_bump];
                    let hv_seeds: &[&[u8]] = &[
                        VAULT_HEDGE_SEED,
                        vault_key.as_ref(),
                        ctx.accounts.active_hedge_market.address().as_ref(),
                        &hv_bump_arr,
                    ];
                    create_pda_token_account(
                        ctx.accounts.authority.account(),
                        ctx.accounts.hedge_token_vault.account(),
                        rem,
                        &bm.token_program,
                        &vault_key,
                        hv_seeds,
                    )?;
                    break;
                }
            }
        }
    }

    // Prepare vault PDA signer seeds for venue position initialization CPIs
    let vault_id_le = params.vault_id.to_le_bytes();
    let vault_bump_arr = [ctx.bumps.vault];
    let vault_seeds: &[&[u8]] = &[
        VAULT_SEED,
        ctx.accounts.quote_mint.address().as_ref(),
        ctx.accounts.base_mint.address().as_ref(),
        &vault_id_le,
        &vault_bump_arr,
    ];
    let vault_signers = [vault_seeds];

    // Initialize Vault's PerpPosition PDA on blender_venue when canonical & uninitialized
    let (expected_perp_pos, _) = Address::find_program_address(
        &[
            VENUE_PERP_POS_SEED,
            ctx.accounts.venue_market.address().as_ref(),
            vault_key.as_ref(),
        ],
        ctx.accounts.venue_program.address(),
    );
    if anchor_lang::address_eq(ctx.accounts.perp_position.address(), &expected_perp_pos)
        && ctx.accounts.perp_position.data_len() == 0
    {
        cpi_init_perp_position(
            ctx.accounts.venue_program.address(),
            ctx.accounts.authority.account(),
            ctx.accounts.vault.to_cpi_handle(),
            ctx.accounts.venue_market.account(),
            ctx.accounts.perp_position.account(),
            ctx.accounts.system_program.account(),
            &vault_signers,
        )?;
    }

    // Initialize Vault's LpPosition PDA for DeltaNeutralLp / HybridBorrowLpGamma strategies
    let (expected_lp_pos, _) = Address::find_program_address(
        &[
            VENUE_LP_POS_SEED,
            ctx.accounts.venue_market.address().as_ref(),
            vault_key.as_ref(),
        ],
        ctx.accounts.venue_program.address(),
    );
    if (params.strategy_kind == STRATEGY_DELTA_NEUTRAL_LP
        || params.strategy_kind == STRATEGY_HYBRID_BORROW_LP_GAMMA)
        && anchor_lang::address_eq(ctx.accounts.lp_position.address(), &expected_lp_pos)
        && ctx.accounts.lp_position.data_len() == 0
    {
        let (sa, sb) = if params.amm_mode == AMM_MODE_CLMM {
            compute_symmetric_clmm_range(vm.sqrt_price_x64, params.clmm_range_width_bps)
                .map_err(map_math_err)?
        } else {
            (0u128, u128::MAX)
        };
        cpi_init_lp_position(
            ctx.accounts.venue_program.address(),
            ctx.accounts.authority.account(),
            ctx.accounts.vault.to_cpi_handle(),
            ctx.accounts.venue_market.account(),
            ctx.accounts.lp_position.account(),
            ctx.accounts.system_program.account(),
            sa,
            sb,
            &vault_signers,
        )?;
    }

    let clock = Clock::get()?;
    let init_hwm = nav_per_share_q64(0, 0).map_err(map_math_err)?;

    let v = &mut ctx.accounts.vault;
    v.authority = *ctx.accounts.authority.address();
    v.fee_recipient = *ctx.accounts.fee_recipient.address();
    v.venue_program = *ctx.accounts.venue_program.address();
    v.venue_market = *ctx.accounts.venue_market.address();
    v.spot_amm_program = *ctx.accounts.spot_amm_program.address();
    v.quote_mint = *ctx.accounts.quote_mint.address();
    v.base_mint = *ctx.accounts.base_mint.address();
    v.share_mint = expected_share_mint;
    v.quote_vault = expected_qvault;
    v.base_vault = expected_bvault;
    v.short_pool = short_pool_key;
    v.short_receipt_vault = expected_short_rcpt;
    v.perp_position = *ctx.accounts.perp_position.address();
    v.lp_position = *ctx.accounts.lp_position.address();
    v.binary_program = *ctx.accounts.binary_program.address();
    v.active_hedge_market = *ctx.accounts.active_hedge_market.address();
    v.hedge_token_vault = expected_hedge_vault;
    v.quote_token_program = *ctx.accounts.quote_token_program.address();
    v.base_token_program = *ctx.accounts.base_token_program.address();
    v.share_token_program = *ctx.accounts.share_token_program.address();

    v.vault_id = params.vault_id;
    v.total_shares = 0;
    v.last_nav_quote = 0;
    v.last_fee_ts = clock.unix_timestamp;
    v.last_rebalance_ts = 0;
    v.cumulative_yield_quote = 0;
    v.cumulative_rebalances = 0;
    v.set_hwm_nav_per_share_q64(init_hwm);

    v.hard_max_leverage_bps = params.hard_max_leverage_bps;
    v.target_leverage_bps = params.target_leverage_bps;
    v.max_leverage_drift_bps = params.max_leverage_drift_bps;
    v.funding_exit_bps_per_day = params.funding_exit_bps_per_day;
    v.funding_enter_bps_per_day = params.funding_enter_bps_per_day;
    v.max_oracle_staleness_secs = params.max_oracle_staleness_secs;
    v.min_rebalance_interval_secs = params.min_rebalance_interval_secs;
    v.last_margin_ratio_bps = u32::MAX;

    v.hard_max_rebalance_slippage_bps = params.hard_max_rebalance_slippage_bps;
    v.hard_max_keeper_bounty_bps = params.hard_max_keeper_bounty_bps;
    v.hard_max_hedge_budget_bps = params.hard_max_hedge_budget_bps;
    v.reserve_buffer_bps = params.reserve_buffer_bps;
    v.max_delta_drift_bps = params.max_delta_drift_bps;
    v.target_delta_tol_bps = params.target_delta_tol_bps;
    v.idle_drift_bps = params.idle_drift_bps;
    v.clmm_range_width_bps = params.clmm_range_width_bps;
    v.perf_fee_bps = params.perf_fee_bps;
    v.mgmt_fee_bps = params.mgmt_fee_bps;
    v.withdraw_fee_bps = params.withdraw_fee_bps;
    v.keeper_bounty_bps = params.keeper_bounty_bps;
    v.hedge_budget_bps = params.hedge_budget_bps;
    v.max_oracle_conf_bps = params.max_oracle_conf_bps;
    v.max_mark_deviation_bps = params.max_mark_deviation_bps;
    v.last_wb_bps = if params.strategy_kind == STRATEGY_CASH_AND_CARRY
        || params.strategy_kind == STRATEGY_REVERSE_CASH_AND_CARRY
    {
        10_000
    } else {
        5_000
    };
    v.last_f_lp_bps = 0;
    v.last_f_perp_bps = 0;
    v.last_net_delta_bps = 0;

    v.strategy_kind = params.strategy_kind;
    v.amm_mode = params.amm_mode;
    v.venue_kind = params.venue_kind;
    v.funding_mode = params.funding_mode;
    v.quote_decimals = q_info.decimals;
    v.base_decimals = b_info.decimals;
    v.share_decimals = share_decimals;
    v.reentrancy_lock = 0;
    v.deposits_paused = 0;
    v.is_derisked = 0;
    v.bump = ctx.bumps.vault;
    v.share_mint_bump = share_mint_bump;
    v._pad = [0, 0, 0, PERP_DIR_FLAT, 0, 0];

    emit!(VaultCreatedEvent {
        vault: vault_key,
        share_mint: expected_share_mint,
        venue_market: *ctx.accounts.venue_market.address(),
        vault_id: params.vault_id,
        strategy_kind: params.strategy_kind,
        amm_mode: params.amm_mode,
        target_leverage_bps: params.target_leverage_bps,
        hard_max_leverage_bps: params.hard_max_leverage_bps,
    });

    Ok(())
}

pub fn handle_deposit(
    ctx: &mut Context<Deposit>,
    quote_in: u64,
    min_shares_out: u64,
) -> Result<()> {
    require!(
        ctx.accounts.vault.reentrancy_lock == 0,
        VaultError::ReentrancyDetected
    );
    require!(
        ctx.accounts.vault.deposits_paused == 0,
        VaultError::DepositsPaused
    );
    require!(quote_in > 0, VaultError::ZeroAmount);

    // Strict account binding (closes mango-blender account-substitution vulnerability!)
    require!(
        anchor_lang::address_eq(ctx.accounts.share_mint.address(), &ctx.accounts.vault.share_mint)
            && anchor_lang::address_eq(ctx.accounts.quote_vault.address(), &ctx.accounts.vault.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.base_vault.address(), &ctx.accounts.vault.base_vault)
            && anchor_lang::address_eq(ctx.accounts.quote_mint.address(), &ctx.accounts.vault.quote_mint)
            && anchor_lang::address_eq(ctx.accounts.venue_market.address(), &ctx.accounts.vault.venue_market)
            && anchor_lang::address_eq(ctx.accounts.perp_position.address(), &ctx.accounts.vault.perp_position)
            && anchor_lang::address_eq(ctx.accounts.lp_position.address(), &ctx.accounts.vault.lp_position)
            && anchor_lang::address_eq(ctx.accounts.short_pool.address(), &ctx.accounts.vault.short_pool)
            && anchor_lang::address_eq(ctx.accounts.short_receipt_vault.address(), &ctx.accounts.vault.short_receipt_vault)
            && anchor_lang::address_eq(ctx.accounts.quote_token_program.address(), &ctx.accounts.vault.quote_token_program)
            && anchor_lang::address_eq(ctx.accounts.share_token_program.address(), &ctx.accounts.vault.share_token_program),
        VaultError::InvalidVenueProgram
    );

    ctx.accounts.vault.reentrancy_lock = 1;

    let clock = Clock::get()?;
    let vm = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        &ctx.accounts.vault.venue_program,
    )?;
    vm.validate_oracle(
        clock.unix_timestamp,
        ctx.accounts.vault.max_oracle_staleness_secs,
        ctx.accounts.vault.max_oracle_conf_bps,
        Some(ctx.accounts.vault.max_mark_deviation_bps),
    )?;

    let vault_key = *ctx.accounts.vault.account().address();
    let rem = ctx.remaining_accounts();
    let (sp_pp_opt, sp_qv_opt) = if rem.len() >= 2 {
        (Some(&rem[0]), Some(&rem[1]))
    } else {
        (None, None)
    };
    let snap = mark_vault_nav(
        &ctx.accounts.vault,
        &vault_key,
        ctx.accounts.quote_vault.account(),
        ctx.accounts.base_vault.account(),
        &vm,
        ctx.accounts.perp_position.account(),
        ctx.accounts.lp_position.account(),
        ctx.accounts.short_pool.account(),
        ctx.accounts.short_receipt_vault.account(),
        sp_pp_opt,
        sp_qv_opt,
        clock.unix_timestamp,
    )?;

    // Transfer quote into quote_vault measuring exact received delta (Token-2022 TransferFee safe!)
    let dep_view = *ctx.accounts.depositor.account();
    let actual_in = token_transfer_checked_delta(
        ctx.accounts.quote_token_program.address(),
        ctx.accounts.depositor_quote_account.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.quote_vault.account(),
        CpiHandle::readonly(&dep_view),
        quote_in,
        ctx.accounts.vault.quote_decimals,
        &[],
    )?;
    require!(actual_in > 0, VaultError::ZeroAmount);

    // ERC-4626 virtual-shares mint calculation (T14-T16: universal zero-profit anti-inflation!)
    let shares_out = preview_deposit(actual_in, snap.nav_quote, ctx.accounts.vault.total_shares)
        .map_err(map_math_err)?;
    require!(shares_out > 0, VaultError::ZeroShares);
    require!(shares_out >= min_shares_out, VaultError::SlippageExceeded);

    let vault_id_le = ctx.accounts.vault.vault_id.to_le_bytes();
    let vault_bump_arr = [ctx.accounts.vault.bump];
    let vault_seeds: &[&[u8]] = &[
        VAULT_SEED,
        ctx.accounts.vault.quote_mint.as_ref(),
        ctx.accounts.vault.base_mint.as_ref(),
        &vault_id_le,
        &vault_bump_arr,
    ];
    let vault_signers = [vault_seeds];

    token_mint_to(
        ctx.accounts.share_token_program.address(),
        ctx.accounts.share_mint.account(),
        ctx.accounts.depositor_share_account.account(),
        ctx.accounts.vault.to_cpi_handle(),
        shares_out,
        &vault_signers,
    )?;

    let nav_after = snap
        .nav_quote
        .checked_add(actual_in)
        .ok_or(VaultError::MathOverflow)?;
    ctx.accounts.vault.total_shares = ctx
        .accounts
        .vault
        .total_shares
        .checked_add(shares_out)
        .ok_or(VaultError::MathOverflow)?;
    ctx.accounts.vault.last_nav_quote = nav_after;
    ctx.accounts.vault.reentrancy_lock = 0;

    emit!(VaultDepositedEvent {
        vault: vault_key,
        depositor: *ctx.accounts.depositor.address(),
        quote_in: actual_in,
        shares_minted: shares_out,
        nav_after,
    });

    Ok(())
}

pub fn handle_withdraw(
    ctx: &mut Context<Withdraw>,
    shares_in: u64,
    min_quote_out: u64,
) -> Result<()> {
    // CRITICAL (Lean T27 No-Rug): Withdrawals are NEVER pausable!
    require!(
        ctx.accounts.vault.reentrancy_lock == 0,
        VaultError::ReentrancyDetected
    );
    require!(shares_in > 0, VaultError::ZeroAmount);
    require!(
        shares_in <= ctx.accounts.vault.total_shares,
        VaultError::ZeroShares
    );

    // Strict account binding
    require!(
        anchor_lang::address_eq(ctx.accounts.share_mint.address(), &ctx.accounts.vault.share_mint)
            && anchor_lang::address_eq(ctx.accounts.quote_vault.address(), &ctx.accounts.vault.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.base_vault.address(), &ctx.accounts.vault.base_vault)
            && anchor_lang::address_eq(ctx.accounts.quote_mint.address(), &ctx.accounts.vault.quote_mint)
            && anchor_lang::address_eq(ctx.accounts.base_mint.address(), &ctx.accounts.vault.base_mint)
            && anchor_lang::address_eq(ctx.accounts.venue_market.address(), &ctx.accounts.vault.venue_market)
            && anchor_lang::address_eq(ctx.accounts.perp_position.address(), &ctx.accounts.vault.perp_position)
            && anchor_lang::address_eq(ctx.accounts.lp_position.address(), &ctx.accounts.vault.lp_position)
            && anchor_lang::address_eq(ctx.accounts.venue_program.address(), &ctx.accounts.vault.venue_program)
            && anchor_lang::address_eq(ctx.accounts.quote_token_program.address(), &ctx.accounts.vault.quote_token_program)
            && anchor_lang::address_eq(ctx.accounts.base_token_program.address(), &ctx.accounts.vault.base_token_program)
            && anchor_lang::address_eq(ctx.accounts.share_token_program.address(), &ctx.accounts.vault.share_token_program),
        VaultError::InvalidVenueProgram
    );

    let holder_acct = read_token_account(
        ctx.accounts.withdrawer_share_account.account(),
        ctx.accounts.share_token_program.address(),
        &ctx.accounts.vault.share_mint,
        Some(ctx.accounts.withdrawer.address()),
    )?;
    require!(holder_acct.amount >= shares_in, VaultError::ZeroShares);

    ctx.accounts.vault.reentrancy_lock = 1;

    let clock = Clock::get()?;
    let vm_pre = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        ctx.accounts.venue_program.address(),
    )?;
    vm_pre.validate_oracle(
        clock.unix_timestamp,
        ctx.accounts.vault.max_oracle_staleness_secs,
        ctx.accounts.vault.max_oracle_conf_bps,
        None,
    )?;
    require!(
        anchor_lang::address_eq(ctx.accounts.venue_base_vault.address(), &vm_pre.base_vault)
            && anchor_lang::address_eq(ctx.accounts.venue_quote_vault.address(), &vm_pre.quote_vault)
            && anchor_lang::address_eq(ctx.accounts.venue_perp_vault.address(), &vm_pre.perp_vault),
        VaultError::InvalidVenueProgram
    );

    cpi_accrue_funding(
        ctx.accounts.venue_program.address(),
        ctx.accounts.venue_market.account(),
    )?;
    let vm = VenueMarketView::load(
        ctx.accounts.venue_market.account(),
        ctx.accounts.venue_program.address(),
    )?;

    let vault_key = *ctx.accounts.vault.account().address();
    let vault_handle = ctx.accounts.vault.to_cpi_handle();
    let total_shares = ctx.accounts.vault.total_shares;
    let uses_short_pool = ctx.accounts.vault.uses_short_pool();

    let (sp_pp_opt, sp_qv_opt) = if uses_short_pool {
        (
            Some(ctx.accounts.short_perp_position.account()),
            Some(ctx.accounts.short_quote_vault.account()),
        )
    } else {
        (None, None)
    };

    let snap = mark_vault_nav(
        &ctx.accounts.vault,
        &vault_key,
        ctx.accounts.quote_vault.account(),
        ctx.accounts.base_vault.account(),
        &vm,
        ctx.accounts.perp_position.account(),
        ctx.accounts.lp_position.account(),
        ctx.accounts.short_pool.account(),
        ctx.accounts.short_receipt_vault.account(),
        sp_pp_opt,
        sp_qv_opt,
        clock.unix_timestamp,
    )?;
    require!(snap.nav_quote > 0, VaultError::InsolventVault);

    let gross_quote = preview_redeem(shares_in, snap.nav_quote, total_shares).map_err(map_math_err)?;
    let (target_net_quote, fee_quote) = if shares_in == total_shares {
        (gross_quote, 0u64)
    } else {
        apply_withdraw_fee(gross_quote, ctx.accounts.vault.withdraw_fee_bps).map_err(map_math_err)?
    };

    let vault_id_le = ctx.accounts.vault.vault_id.to_le_bytes();
    let vault_bump_arr = [ctx.accounts.vault.bump];
    let vault_seeds: &[&[u8]] = &[
        VAULT_SEED,
        ctx.accounts.vault.quote_mint.as_ref(),
        ctx.accounts.vault.base_mint.as_ref(),
        &vault_id_le,
        &vault_bump_arr,
    ];
    let vault_signers = [vault_seeds];

    // Atomic pro-rata unwind if idle quote < target_net_quote (closes mango-blender leverage-lock DoS!)
    if snap.idle_quote < target_net_quote {
        // 1. Pro-rata LP unwind
        if snap.lp_liquidity > 0 {
            let remove_liq = if shares_in == total_shares {
                snap.lp_liquidity
            } else {
                mul_div_floor_u128(
                    snap.lp_liquidity,
                    u128::from(shares_in),
                    u128::from(total_shares),
                )
                .map_err(map_math_err)?
            };
            if remove_liq > 0 {
                cpi_remove_lp_liquidity(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.lp_position.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    remove_liq,
                    0,
                    0,
                    &vault_signers,
                )?;
            }
        }

        // 2. Pro-rata composable bSHORT-Lx receipt unwind
        if uses_short_pool && snap.short_receipt_shares > 0 {
            require!(
                anchor_lang::address_eq(ctx.accounts.short_pool.address(), &ctx.accounts.vault.short_pool)
                    && anchor_lang::address_eq(ctx.accounts.short_receipt_vault.address(), &ctx.accounts.vault.short_receipt_vault)
                    && ctx.accounts.short_pool.owned_by(&crate::ID),
                VaultError::InvalidVenueProgram
            );
            let burn_short_shares = if shares_in == total_shares {
                snap.short_receipt_shares
            } else {
                mul_div_floor_u64(snap.short_receipt_shares, shares_in, total_shares)
                    .map_err(map_math_err)?
            };
            if burn_short_shares > 0 {
                // Copy state, drop borrow before CPI, then write updated state back!
                let sp_addr = *ctx.accounts.short_pool.address();
                let mut sp_copy: LeveragedShortPool = {
                    let data = ctx.accounts.short_pool.try_borrow()?;
                    require!(data.len() >= 8 + 400, VaultError::InvalidVenueProgram);
                    *bytemuck::from_bytes::<LeveragedShortPool>(&data[8..8 + 400])
                };
                let sp_view = *ctx.accounts.short_pool.account();
                let _ = burn_leveraged_receipt_raw(
                    &mut sp_copy,
                    CpiHandle::readonly(&sp_view),
                    &sp_addr,
                    vault_handle,
                    &vault_key,
                    &vault_signers,
                    ctx.accounts.short_share_mint.account(),
                    ctx.accounts.short_quote_vault.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.short_receipt_vault.account(),
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.short_perp_position.account(),
                    ctx.accounts.venue_perp_vault.account(),
                    ctx.accounts.venue_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    ctx.accounts.share_token_program.account(),
                    burn_short_shares,
                    0,
                    false,
                    false,
                )?;
                let mut sp_mut = *ctx.accounts.short_pool.account();
                let mut data = sp_mut.try_borrow_mut()?;
                *bytemuck::from_bytes_mut::<LeveragedShortPool>(&mut data[8..8 + 400]) = sp_copy;
            }
        }

        // 3. Pro-rata direct perp unwind + margin withdrawal
        if snap.perp_base != 0 || snap.perp_equity_quote > 0 {
            if snap.perp_base != 0 {
                let close_i128 = if shares_in == total_shares {
                    -(snap.perp_base as i128)
                } else {
                    -((snap.perp_base as i128)
                        .checked_mul(shares_in as i128)
                        .ok_or(VaultError::MathOverflow)?
                        / (total_shares as i128))
                };
                let delta_base = i64::try_from(close_i128).map_err(|_| VaultError::MathOverflow)?;
                if delta_base != 0 {
                    cpi_modify_perp_position(
                        ctx.accounts.venue_program.address(),
                        vault_handle,
                        ctx.accounts.venue_market.account(),
                        ctx.accounts.perp_position.account(),
                        delta_base,
                        ctx.accounts.vault.hard_max_rebalance_slippage_bps,
                        &vault_signers,
                    )?;
                }
            }
            let pp_mid = PerpPositionView::load_optional(
                ctx.accounts.perp_position.account(),
                ctx.accounts.venue_program.address(),
                ctx.accounts.venue_market.address(),
                &vault_key,
            )?;
            if let Some(pp) = pp_mid {
                let proj_cf = vm.projected_cum_funding_q64(clock.unix_timestamp)?;
                let eq_mid = blender_math::perp_equity_quote(
                    pp.margin_quote,
                    pp.base_size,
                    pp.quote_entry,
                    snap.mark_price_raw_q64,
                    proj_cf,
                    pp.last_cum_funding_q64,
                )
                .map_err(map_math_err)?;
                let pull_margin = if shares_in == total_shares {
                    eq_mid
                } else {
                    mul_div_floor_u64(eq_mid, shares_in, total_shares).map_err(map_math_err)?
                };
                if pull_margin > 0 {
                    cpi_withdraw_perp_margin(
                        ctx.accounts.venue_program.address(),
                        vault_handle,
                        ctx.accounts.venue_market.account(),
                        ctx.accounts.perp_position.account(),
                        ctx.accounts.venue_perp_vault.account(),
                        ctx.accounts.quote_vault.account(),
                        ctx.accounts.quote_mint.account(),
                        ctx.accounts.quote_token_program.account(),
                        pull_margin,
                        &vault_signers,
                    )?;
                }
            }
        }

        // 4. Pro-rata spot base liquidation into quote
        let base_now = read_token_balance(ctx.accounts.base_vault.account())?;
        let quote_now = read_token_balance(ctx.accounts.quote_vault.account())?;
        if quote_now < target_net_quote && base_now > 0 {
            let base_to_sell = if shares_in == total_shares {
                base_now
            } else {
                // Sell either pro-rata share of original spot + all newly unwound LP base
                let released_from_lp = base_now.saturating_sub(snap.spot_base);
                let pro_rata_spot = mul_div_floor_u64(snap.spot_base, shares_in, total_shares)
                    .map_err(map_math_err)?;
                released_from_lp
                    .saturating_add(pro_rata_spot)
                    .min(base_now)
            };
            if base_to_sell > 0 {
                cpi_spot_swap(
                    ctx.accounts.venue_program.address(),
                    vault_handle,
                    ctx.accounts.venue_market.account(),
                    ctx.accounts.venue_base_vault.account(),
                    ctx.accounts.venue_quote_vault.account(),
                    ctx.accounts.base_vault.account(),
                    ctx.accounts.quote_vault.account(),
                    ctx.accounts.base_mint.account(),
                    ctx.accounts.quote_mint.account(),
                    ctx.accounts.base_token_program.account(),
                    ctx.accounts.quote_token_program.account(),
                    base_to_sell,
                    true,
                    0,
                    &vault_signers,
                )?;
            }
        }
    }

    let available_quote = read_token_balance(ctx.accounts.quote_vault.account())?;
    let quote_to_send = target_net_quote.min(available_quote);
    require!(quote_to_send >= min_quote_out, VaultError::SlippageExceeded);

    // Burn user shares
    let w_view = *ctx.accounts.withdrawer.account();
    token_burn(
        ctx.accounts.share_token_program.address(),
        ctx.accounts.withdrawer_share_account.account(),
        ctx.accounts.share_mint.account(),
        CpiHandle::readonly(&w_view),
        shares_in,
        &[],
    )?;

    // Transfer quote out (TransferFee delta verified!)
    let actual_out = token_transfer_checked_delta(
        ctx.accounts.quote_token_program.address(),
        ctx.accounts.quote_vault.account(),
        ctx.accounts.quote_mint.account(),
        ctx.accounts.withdrawer_quote_account.account(),
        vault_handle,
        quote_to_send,
        ctx.accounts.vault.quote_decimals,
        &vault_signers,
    )?;
    require!(actual_out >= min_quote_out, VaultError::SlippageExceeded);

    let nav_after = snap.nav_quote.saturating_sub(quote_to_send);
    ctx.accounts.vault.total_shares = total_shares
        .checked_sub(shares_in)
        .ok_or(VaultError::MathOverflow)?;
    ctx.accounts.vault.last_nav_quote = nav_after;
    ctx.accounts.vault.reentrancy_lock = 0;

    emit!(VaultWithdrawnEvent {
        vault: vault_key,
        withdrawer: *ctx.accounts.withdrawer.address(),
        shares_burned: shares_in,
        quote_out: actual_out,
        fee_quote,
        nav_after,
    });

    Ok(())
}
