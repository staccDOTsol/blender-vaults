//! World-backed vault (design doc option b4, build item 6): PASS/FAIL issued 1:1 against
//! World YES/NO held in the market PDA's associated token accounts.
//!
//! Verified against the deployed `prediCt` ELF in LiteSVM (`tests/tests/world_predict_verify.rs`):
//! * `split` needs `WORLD_SPLIT_EXTRA` as a signer: a DFlow-side PDA, so on mainnet only
//!   DFlow-orchestrated transactions can mint new World sets. `split_mint_world` therefore
//!   requires that signer and is unusable by ordinary callers; `wrap_world` (deposit World
//!   tokens bought elsewhere) is the practical way in.
//! * `merge`, `merge_group_member`, `redeem_outcome[_group_member]`, the user-settings pair and
//!   the auto-redeem opt-out all work with the market PDA as the signing user.
//!
//! Units: `unit_collateral` raw World tokens (and raw CASH) back one PASS or FAIL (decimals 0).

use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
#[allow(unused_imports)]
use anchor_spl::{associated_token, mint, token};
use blender_math::world::{
    self as w, required_split_reserve, world_fallback_slot, world_unwrap_needs_market,
    MergeAccounts, MergeGroupMemberAccounts, RedeemOutcomeAccounts,
    RedeemOutcomeGroupMemberAccounts, SplitAccounts,
};
use blender_math::can_mint_at_slot;
use blender_math::world::side_payout;

use crate::errors::{map_math_err, BinaryError};
use crate::events::{BinaryPayoutRecordedEvent, WorldVaultEvent};
use crate::instructions::settle_redeem::PAYOUT_SOURCE_WORLD_REDEEM;
use crate::instructions::v2::write_ext_params;
use crate::state::{
    BinaryMarket, MarketExt, MarketExtParams, AMM_CURVE_GAUSSIAN_PM_AMM, DECISION_UNDECIDED,
    EXT_SEED, LP_MINT_SEED, PREDICATE_WORLD_BACKED, WORLD_KIND_GROUP_MEMBER,
    WORLD_KIND_STANDALONE,
};
use crate::token_util::{burn_direct, mint_to_signed, transfer_in_delta, transfer_out_signed};
use crate::world_cpi::{
    cpi_init_user_settings, cpi_merge, cpi_merge_group_member, cpi_redeem,
    cpi_redeem_group_member, cpi_split, read_world_market, require_world_open, MarketSeeds,
    PREDICT_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, WORLD_CASH_MINT, WORLD_EVENT_AUTHORITY,
    WORLD_SPLIT_EXTRA,
};

#[inline]
fn raw_amount(units: u64, unit: u64) -> Result<u64> {
    units
        .checked_mul(unit)
        .ok_or_else(|| BinaryError::MathOverflow.into())
}

fn require_world_backed(mkt: &BinaryMarket) -> Result<()> {
    require!(
        mkt.predicate_kind == PREDICATE_WORLD_BACKED && mkt.has_ext(),
        BinaryError::WrongPredicateKind
    );
    require!(!mkt.is_settled(), BinaryError::AlreadySettled);
    Ok(())
}

// ------------------------------------------------------------------------ init ----

#[derive(Accounts)]
#[instruction(params: InitWorldMarketParams)]
pub struct InitWorldMarket {
    #[account(mut)]
    pub creator: Signer,

    /// CHECK: fallback decider, used only if the World market account disappears.
    pub decider: UncheckedAccount,

    #[account(address = WORLD_CASH_MINT)]
    pub collateral_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = creator,
        seeds = [b"binary_market", &params.market_id.to_le_bytes()],
        bump
    )]
    pub binary_market: Account<BinaryMarket>,

    /// Market PDA's CASH ATA (created by the client beforehand): the collateral escrow, and
    /// where a forced World push would land.
    #[account(
        associated_token::mint = collateral_mint,
        associated_token::authority = binary_market,
        associated_token::token_program = token_program
    )]
    pub cash_escrow: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 0,
        mint::authority = binary_market,
        mint::token_program = token_program,
        seeds = [b"binary_pass", binary_market.address().as_ref()],
        bump
    )]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 0,
        mint::authority = binary_market,
        mint::token_program = token_program,
        seeds = [b"binary_fail", binary_market.address().as_ref()],
        bump
    )]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(
        init,
        payer = creator,
        token::mint = pass_mint,
        token::authority = binary_market,
        token::token_program = token_program,
        seeds = [b"binary_amm_pass", binary_market.address().as_ref()],
        bump
    )]
    pub amm_pass_vault: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = creator,
        token::mint = fail_mint,
        token::authority = binary_market,
        token::token_program = token_program,
        seeds = [b"binary_amm_fail", binary_market.address().as_ref()],
        bump
    )]
    pub amm_fail_vault: InterfaceAccount<TokenAccount>,

    #[account(
        init,
        payer = creator,
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump
    )]
    pub ext: Account<MarketExt>,

    #[account(
        init,
        payer = creator,
        mint::decimals = 0,
        mint::authority = binary_market,
        mint::token_program = token_program,
        seeds = [LP_MINT_SEED, binary_market.address().as_ref()],
        bump
    )]
    pub lp_mint: InterfaceAccount<Mint>,

    /// CHECK: validated as a live, undetermined World market of World's operator.
    pub world_market: UncheckedAccount,

    /// CHECK: the market's World group for group members; the system program otherwise.
    pub world_group: UncheckedAccount,

    pub world_yes_mint: InterfaceAccount<Mint>,
    pub world_no_mint: InterfaceAccount<Mint>,

    #[account(
        associated_token::mint = world_yes_mint,
        associated_token::authority = binary_market,
        associated_token::token_program = token_program
    )]
    pub yes_escrow: InterfaceAccount<TokenAccount>,

    #[account(
        associated_token::mint = world_no_mint,
        associated_token::authority = binary_market,
        associated_token::token_program = token_program
    )]
    pub no_escrow: InterfaceAccount<TokenAccount>,

    #[account(address = TOKEN_2022_PROGRAM_ID)]
    pub token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct InitWorldMarketParams {
    pub market_id: u64,
    pub unit_collateral: u64,
    pub mint_end_slot: u64,
    /// Must be after `expected_resolution_slot + fallback_grace_slots`: the decider fallback
    /// window is `[world_fallback_slot, decide_end_slot]`, void comes after it.
    pub decide_end_slot: u64,
    pub expiry_ts: i64,
    pub amm_fee_bps: u16,
    /// Slot by which World is expected to have resolved the market (>= `mint_end_slot`).
    pub expected_resolution_slot: u64,
    /// Grace after that, `MIN_WORLD_FALLBACK_GRACE_SLOTS..=MAX_WORLD_FALLBACK_GRACE_SLOTS`.
    pub fallback_grace_slots: u64,
    pub ext: MarketExtParams,
}

/// Creates a World-backed binary market (kind 5) with its `MarketExt` and LP mint, linked to
/// one World market (standalone or group member). Escrows are the market PDA's ATAs.
pub fn handle_init_world_market(
    ctx: &mut Context<InitWorldMarket>,
    params: InitWorldMarketParams,
) -> Result<()> {
    require!(params.unit_collateral > 0, BinaryError::ZeroAmount);
    require!(params.amm_fee_bps <= 500, BinaryError::InvalidPredicate);
    require!(
        params.ext.protocol_fee_share_bps <= crate::instructions::v2::MAX_PROTOCOL_FEE_SHARE_BPS
            && (params.ext.bump_slots == 0 || params.ext.order_ttl_slots > 0),
        BinaryError::InvalidPredicate
    );
    let clock = Clock::get()?;
    blender_math::validate_slot_window(clock.slot, params.mint_end_slot, params.decide_end_slot)
        .map_err(map_math_err)?;
    let fallback_slot = world_fallback_slot(
        params.mint_end_slot,
        params.decide_end_slot,
        params.expected_resolution_slot,
        params.fallback_grace_slots,
    )
    .map_err(|_| BinaryError::InvalidSlotWindow)?;

    let wm = require_world_open(ctx.accounts.world_market.account())?;
    require!(
        wm.settlement_mint == w::WORLD_CASH_MINT
            && wm.yes_mint == ctx.accounts.world_yes_mint.address().to_bytes()
            && wm.no_mint == ctx.accounts.world_no_mint.address().to_bytes(),
        BinaryError::WorldAccountMismatch
    );
    let market_bytes = ctx.accounts.world_market.address().to_bytes();
    let group_view = ctx.accounts.world_group.account();
    let (kind, group) = if group_view.owned_by(&PREDICT_PROGRAM_ID) {
        let data = group_view.try_borrow()?;
        let gvault = w::group_contains_member(&data, &market_bytes)
            .map_err(|_| BinaryError::WorldAccountMismatch)?;
        require!(gvault == wm.vault, BinaryError::WorldAccountMismatch);
        (WORLD_KIND_GROUP_MEMBER, *group_view.address())
    } else {
        // A standalone market settles from its own vault PDA; a group member passed without
        // its group would later fail every merge and redeem, so refuse it here.
        let (own_vault, _) = anchor_lang::cpi::find_program_address(
            &[b"settlement_vault", market_bytes.as_ref()],
            &PREDICT_PROGRAM_ID,
        );
        require!(
            own_vault.to_bytes() == wm.vault,
            BinaryError::WorldAccountMismatch
        );
        (WORLD_KIND_STANDALONE, Address::default())
    };

    let initial_span = if params.expiry_ts > clock.unix_timestamp {
        (params.expiry_ts - clock.unix_timestamp) as u64
    } else {
        1
    };
    let a = &ctx.accounts;
    let (market_addr, creator, decider) = (*a.binary_market.address(), *a.creator.address(), *a.decider.address());
    let world_market = *a.world_market.address();
    let (cash_escrow, pass_mint, fail_mint) = (*a.cash_escrow.address(), *a.pass_mint.address(), *a.fail_mint.address());
    let (amm_pass, amm_fail) = (*a.amm_pass_vault.address(), *a.amm_fail_vault.address());
    let (yes_mint, no_mint) = (*a.world_yes_mint.address(), *a.world_no_mint.address());
    let (yes_escrow, no_escrow) = (*a.yes_escrow.address(), *a.no_escrow.address());
    let (lp_mint, tp, coll) = (*a.lp_mint.address(), *a.token_program.address(), *a.collateral_mint.address());
    let decimals = a.collateral_mint.decimals();
    let bumps = (
        ctx.bumps.binary_market,
        ctx.bumps.pass_mint,
        ctx.bumps.fail_mint,
        ctx.bumps.ext,
        ctx.bumps.lp_mint,
    );

    let mkt = &mut ctx.accounts.binary_market;
    mkt.creator = creator;
    mkt.decider = decider;
    mkt.oracle_account = world_market;
    mkt.collateral_mint = coll;
    mkt.collateral_escrow = cash_escrow;
    mkt.pass_mint = pass_mint;
    mkt.fail_mint = fail_mint;
    mkt.amm_pass_vault = amm_pass;
    mkt.amm_fail_vault = amm_fail;
    mkt.token_program = tp;
    mkt.external_pm_amm_pool = Address::default();
    mkt.market_id = params.market_id;
    mkt.unit_collateral = params.unit_collateral;
    mkt.circulation = 0;
    mkt.mint_end_slot = params.mint_end_slot;
    mkt.decide_end_slot = params.decide_end_slot;
    mkt.expiry_ts = params.expiry_ts;
    mkt.initial_expiry_span_secs = initial_span;
    mkt.threshold_i64 = 0;
    mkt.upper_bound_u64 = 0;
    mkt.amm_pass_reserve = 0;
    mkt.amm_fail_reserve = 0;
    mkt.amm_liquidity_l = 0;
    mkt.total_volume_quote = 0;
    mkt.total_fees_quote = 0;
    mkt.set_snapshot_cum_funding(0);
    mkt.amm_fee_bps = params.amm_fee_bps;
    mkt.predicate_kind = PREDICATE_WORLD_BACKED;
    mkt.decision = DECISION_UNDECIDED;
    mkt.amm_curve = AMM_CURVE_GAUSSIAN_PM_AMM;
    mkt.collateral_decimals = decimals;
    mkt.settled = 0;
    mkt.reentrancy_lock = 0;
    mkt.bump = bumps.0;
    mkt.pass_mint_bump = bumps.1;
    mkt.fail_mint_bump = bumps.2;
    mkt._pad = [0u8; 5];
    mkt.set_has_ext();

    let ext = &mut ctx.accounts.ext;
    ext.market = market_addr;
    ext.lp_mint = lp_mint;
    write_ext_params(ext, &params.ext);
    ext.world_market = world_market;
    ext.world_group = group;
    ext.world_vault = Address::new_from_array(wm.vault);
    ext.world_yes_mint = yes_mint;
    ext.world_no_mint = no_mint;
    ext.yes_escrow = yes_escrow;
    ext.no_escrow = no_escrow;
    ext.world_kind = kind;
    ext.world_fallback_slot = fallback_slot;
    ext.bump = bumps.3;
    ext.lp_mint_bump = bumps.4;
    Ok(())
}

#[derive(Accounts)]
pub struct InitWorldSettings {
    #[account(mut)]
    pub payer: Signer,

    #[account(
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    /// CHECK: `prediCt`.
    #[account(address = PREDICT_PROGRAM_ID)]
    pub world_program: UncheckedAccount,

    /// CHECK: `prediCt` PDA `["user_settings", binary_market]`.
    #[account(
        mut,
        seeds = [w::USER_SETTINGS_SEED, binary_market.address().as_ref()],
        seeds::program = PREDICT_PROGRAM_ID,
        bump
    )]
    pub user_settings: UncheckedAccount,

    pub system_program: Program<System>,
}

/// Market PDA creates its World `UserSettings` and opts out of auto-redemption, so World's
/// operator cannot force-redeem the escrow (`redeem_outcome_for_user` fails with
/// `AutoRedeemDisabled`, verified). Idempotent; anyone may pay the rent.
pub fn handle_init_world_settings(ctx: &mut Context<InitWorldSettings>) -> Result<()> {
    require!(
        ctx.accounts.binary_market.predicate_kind == PREDICATE_WORLD_BACKED,
        BinaryError::WrongPredicateKind
    );
    let seeds = MarketSeeds::new(
        ctx.accounts.binary_market.market_id,
        ctx.accounts.binary_market.bump,
    );
    cpi_init_user_settings(
        ctx.accounts.world_program.account(),
        ctx.accounts.binary_market.account(),
        ctx.accounts.payer.account(),
        ctx.accounts.user_settings.account(),
        ctx.accounts.system_program.account(),
        &seeds,
    )
}

// ------------------------------------------------------------- shared accounts ----

/// Accounts shared by `split_mint_world`, `merge_burn_world` and `settle_world`.
#[derive(Accounts)]
pub struct WorldSets {
    pub user: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    #[account(address = binary_market.collateral_mint)]
    pub collateral_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.collateral_escrow)]
    pub cash_escrow: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub user_cash: InterfaceAccount<TokenAccount>,

    #[account(mut, address = binary_market.pass_mint)]
    pub pass_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.fail_mint)]
    pub fail_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub user_pass: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub user_fail: InterfaceAccount<TokenAccount>,

    #[account(address = TOKEN_2022_PROGRAM_ID)]
    pub token_program: Interface<TokenInterface>,

    /// CHECK: `prediCt`.
    #[account(address = PREDICT_PROGRAM_ID)]
    pub world_program: UncheckedAccount,

    /// CHECK: linked World market.
    #[account(mut, address = ext.world_market)]
    pub world_market: UncheckedAccount,

    /// CHECK: linked World group (system program for standalone markets).
    #[account(address = ext.world_group)]
    pub world_group: UncheckedAccount,

    #[account(mut, address = ext.world_yes_mint)]
    pub world_yes_mint: InterfaceAccount<Mint>,

    #[account(mut, address = ext.world_no_mint)]
    pub world_no_mint: InterfaceAccount<Mint>,

    /// CHECK: World settlement vault (the group vault for members).
    #[account(mut, address = ext.world_vault)]
    pub world_vault: UncheckedAccount,

    #[account(mut, address = ext.yes_escrow)]
    pub yes_escrow: InterfaceAccount<TokenAccount>,

    #[account(mut, address = ext.no_escrow)]
    pub no_escrow: InterfaceAccount<TokenAccount>,

    /// CHECK: `split`: `WORLD_SPLIT_EXTRA`, which must sign. `merge_burn_world` and
    /// `settle_world`: World's event authority.
    pub world_extra: UncheckedAccount,
}

fn validate_user_world_accounts(ctx: &Context<WorldSets>) -> Result<()> {
    let a = &ctx.accounts;
    require!(
        anchor_lang::address_eq(a.user_cash.mint(), a.collateral_mint.address())
            && anchor_lang::address_eq(a.user_pass.mint(), a.pass_mint.address())
            && anchor_lang::address_eq(a.user_fail.mint(), a.fail_mint.address()),
        BinaryError::WrongWinningMint
    );
    require!(
        !anchor_lang::address_eq(a.user_cash.address(), a.cash_escrow.address())
            && !anchor_lang::address_eq(a.user_pass.address(), &a.binary_market.amm_pass_vault)
            && !anchor_lang::address_eq(a.user_fail.address(), &a.binary_market.amm_fail_vault),
        BinaryError::AliasedAccounts
    );
    Ok(())
}

/// Backing invariant while the World market is open: escrowed World tokens cover every
/// outstanding PASS / FAIL at `unit_collateral` raw each.
fn check_backing(ctx: &mut Context<WorldSets>) -> Result<()> {
    ctx.accounts.yes_escrow.revalidate_after_cpi()?;
    ctx.accounts.no_escrow.revalidate_after_cpi()?;
    ctx.accounts.pass_mint.revalidate_after_cpi()?;
    ctx.accounts.fail_mint.revalidate_after_cpi()?;
    let unit = ctx.accounts.binary_market.unit_collateral;
    let need_yes = (ctx.accounts.pass_mint.supply() as u128) * unit as u128;
    let need_no = (ctx.accounts.fail_mint.supply() as u128) * unit as u128;
    require!(
        ctx.accounts.yes_escrow.amount() as u128 >= need_yes
            && ctx.accounts.no_escrow.amount() as u128 >= need_no,
        BinaryError::BackingViolation
    );
    Ok(())
}

// ------------------------------------------------------------------ split/merge ----

/// CASH in, World `split` (market PDA signs, DFlow's split authority must co-sign), PASS and
/// FAIL out 1:1 with the World sets now held in escrow.
pub fn handle_split_mint_world(ctx: &mut Context<WorldSets>, pairs: u64) -> Result<()> {
    require!(pairs > 0, BinaryError::ZeroAmount);
    validate_user_world_accounts(ctx)?;
    require_world_backed(&ctx.accounts.binary_market)?;
    let clock = Clock::get()?;
    require!(
        can_mint_at_slot(clock.slot, ctx.accounts.binary_market.mint_end_slot),
        BinaryError::MintWindowClosed
    );
    require_world_open(ctx.accounts.world_market.account())?;
    require!(
        anchor_lang::address_eq(ctx.accounts.world_extra.address(), &WORLD_SPLIT_EXTRA)
            && ctx.accounts.world_extra.account().is_signer(),
        BinaryError::Unauthorized
    );
    let unit = ctx.accounts.binary_market.unit_collateral;
    let amount = raw_amount(pairs, unit)?;
    ctx.accounts.binary_market.acquire_lock()?;

    let got = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_cash,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.cash_escrow,
        ctx.accounts.user.to_cpi_handle(),
        amount,
    )?;
    require!(got == amount, BinaryError::MathOverflow);
    let (yes0, no0) = (ctx.accounts.yes_escrow.amount(), ctx.accounts.no_escrow.amount());

    let seeds = MarketSeeds::new(ctx.accounts.binary_market.market_id, ctx.accounts.binary_market.bump);
    {
        let a = &ctx.accounts;
        cpi_split(
            a.world_program.account(),
            SplitAccounts {
                user: a.binary_market.account(),
                market: a.world_market.account(),
                settlement_mint: a.collateral_mint.account(),
                yes_mint: a.world_yes_mint.account(),
                no_mint: a.world_no_mint.account(),
                user_cash: a.cash_escrow.account(),
                vault: a.world_vault.account(),
                user_yes: a.yes_escrow.account(),
                user_no: a.no_escrow.account(),
                settlement_token_program: a.token_program.account(),
                outcome_token_program: a.token_program.account(),
                extra: a.world_extra.account(),
            },
            amount,
            &seeds,
        )?;
    }
    ctx.accounts.yes_escrow.revalidate_after_cpi()?;
    ctx.accounts.no_escrow.revalidate_after_cpi()?;
    ctx.accounts.cash_escrow.revalidate_after_cpi()?;
    require!(
        ctx.accounts.yes_escrow.amount() == yes0 + amount
            && ctx.accounts.no_escrow.amount() == no0 + amount,
        BinaryError::BackingViolation
    );

    let id = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let s: [&[u8]; 3] = [b"binary_market", id.as_ref(), &bump];
    let signer: [&[&[u8]]; 1] = [&s];
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.pass_mint,
        &mut ctx.accounts.user_pass,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        pairs,
    )?;
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.fail_mint,
        &mut ctx.accounts.user_fail,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        pairs,
    )?;
    ctx.accounts.binary_market.circulation = ctx
        .accounts
        .binary_market
        .circulation
        .checked_add(pairs)
        .ok_or(BinaryError::MathOverflow)?;
    check_backing(ctx)?;
    ctx.accounts.binary_market.release_lock();
    emit!(WorldVaultEvent {
        binary_market: *ctx.accounts.binary_market.address(),
        user: *ctx.accounts.user.address(),
        op: 0,
        is_yes: 2,
        amount: pairs,
        world_raw: amount,
    });
    Ok(())
}

/// Burn PASS + FAIL pairs, World `merge` (or `merge_group_member`) of the backing sets,
/// CASH out. Works until World determines the market (World refuses merges after that).
pub fn handle_merge_burn_world(ctx: &mut Context<WorldSets>, pairs: u64) -> Result<()> {
    require!(pairs > 0, BinaryError::ZeroAmount);
    validate_user_world_accounts(ctx)?;
    require_world_backed(&ctx.accounts.binary_market)?;
    require!(
        anchor_lang::address_eq(ctx.accounts.user_pass.owner(), ctx.accounts.user.address())
            && anchor_lang::address_eq(ctx.accounts.user_fail.owner(), ctx.accounts.user.address()),
        BinaryError::UnauthorizedDecider
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.world_extra.address(), &WORLD_EVENT_AUTHORITY),
        BinaryError::WorldAccountMismatch
    );
    let unit = ctx.accounts.binary_market.unit_collateral;
    let amount = raw_amount(pairs, unit)?;
    ctx.accounts.binary_market.acquire_lock()?;

    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_pass,
        &mut ctx.accounts.pass_mint,
        ctx.accounts.user.to_cpi_handle(),
        pairs,
    )?;
    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_fail,
        &mut ctx.accounts.fail_mint,
        ctx.accounts.user.to_cpi_handle(),
        pairs,
    )?;
    let cash0 = ctx.accounts.cash_escrow.amount();
    let seeds = MarketSeeds::new(ctx.accounts.binary_market.market_id, ctx.accounts.binary_market.bump);
    {
        let a = &ctx.accounts;
        if a.ext.world_kind == WORLD_KIND_GROUP_MEMBER {
            cpi_merge_group_member(
                a.world_program.account(),
                MergeGroupMemberAccounts {
                    user: a.binary_market.account(),
                    group: a.world_group.account(),
                    market: a.world_market.account(),
                    settlement_mint: a.collateral_mint.account(),
                    yes_mint: a.world_yes_mint.account(),
                    no_mint: a.world_no_mint.account(),
                    user_cash: a.cash_escrow.account(),
                    group_vault: a.world_vault.account(),
                    user_yes: a.yes_escrow.account(),
                    user_no: a.no_escrow.account(),
                    settlement_token_program: a.token_program.account(),
                    outcome_token_program: a.token_program.account(),
                },
                amount,
                &seeds,
            )?;
        } else {
            cpi_merge(
                a.world_program.account(),
                MergeAccounts {
                    user: a.binary_market.account(),
                    market: a.world_market.account(),
                    settlement_mint: a.collateral_mint.account(),
                    yes_mint: a.world_yes_mint.account(),
                    no_mint: a.world_no_mint.account(),
                    user_cash: a.cash_escrow.account(),
                    vault: a.world_vault.account(),
                    user_yes: a.yes_escrow.account(),
                    user_no: a.no_escrow.account(),
                    settlement_token_program: a.token_program.account(),
                    outcome_token_program: a.token_program.account(),
                },
                amount,
                &seeds,
            )?;
        }
    }
    ctx.accounts.cash_escrow.revalidate_after_cpi()?;
    require!(
        ctx.accounts.cash_escrow.amount() == cash0 + amount,
        BinaryError::BackingViolation
    );
    let id = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let s: [&[u8]; 3] = [b"binary_market", id.as_ref(), &bump];
    let signer: [&[&[u8]]; 1] = [&s];
    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.cash_escrow,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.user_cash,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        amount,
    )?;
    ctx.accounts.binary_market.circulation =
        ctx.accounts.binary_market.circulation.saturating_sub(pairs);
    check_backing(ctx)?;
    ctx.accounts.binary_market.release_lock();
    emit!(WorldVaultEvent {
        binary_market: *ctx.accounts.binary_market.address(),
        user: *ctx.accounts.user.address(),
        op: 1,
        is_yes: 2,
        amount: pairs,
        world_raw: amount,
    });
    Ok(())
}

// ----------------------------------------------------------------- wrap/unwrap ----

#[derive(Accounts)]
pub struct WrapWorld {
    pub user: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(
        seeds = [EXT_SEED, binary_market.address().as_ref()],
        bump = ext.bump
    )]
    pub ext: Account<MarketExt>,

    /// CHECK: linked World market (must be undetermined).
    #[account(address = ext.world_market)]
    pub world_market: UncheckedAccount,

    /// World YES mint (`is_yes`) or NO mint.
    pub world_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub user_world: InterfaceAccount<TokenAccount>,

    /// `ext.yes_escrow` or `ext.no_escrow`.
    #[account(mut)]
    pub escrow: InterfaceAccount<TokenAccount>,

    /// PASS mint (`is_yes`) or FAIL mint.
    #[account(mut)]
    pub outcome_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub user_outcome: InterfaceAccount<TokenAccount>,

    #[account(address = TOKEN_2022_PROGRAM_ID)]
    pub token_program: Interface<TokenInterface>,
}

/// Shared checks for `wrap_world` / `unwrap_world`. Before `world_fallback_slot` both need an
/// unsettled vault and a live, undetermined World market. From that slot on wrapping is closed
/// and unwrapping needs neither: PASS/FAIL holders can always take the escrowed World tokens
/// back (World `Market` not read), settled or not, whatever happened on World's side.
fn validate_wrap(ctx: &Context<WrapWorld>, is_yes: bool, unwrap: bool) -> Result<()> {
    let a = &ctx.accounts;
    let (wmint, escrow, omint) = if is_yes {
        (&a.ext.world_yes_mint, &a.ext.yes_escrow, &a.binary_market.pass_mint)
    } else {
        (&a.ext.world_no_mint, &a.ext.no_escrow, &a.binary_market.fail_mint)
    };
    require!(
        anchor_lang::address_eq(a.world_mint.address(), wmint)
            && anchor_lang::address_eq(a.escrow.address(), escrow)
            && anchor_lang::address_eq(a.outcome_mint.address(), omint)
            && anchor_lang::address_eq(a.user_world.mint(), wmint)
            && anchor_lang::address_eq(a.user_outcome.mint(), omint),
        BinaryError::WorldAccountMismatch
    );
    require!(
        !anchor_lang::address_eq(a.user_world.address(), escrow),
        BinaryError::AliasedAccounts
    );
    require!(
        a.binary_market.predicate_kind == PREDICATE_WORLD_BACKED && a.binary_market.has_ext(),
        BinaryError::WrongPredicateKind
    );
    let slot = Clock::get()?.slot;
    if !world_unwrap_needs_market(slot, a.ext.world_fallback_slot) {
        require!(unwrap, BinaryError::MintWindowClosed);
        return Ok(());
    }
    require_world_backed(&a.binary_market)?;
    let wm = read_world_market(a.world_market.account())?;
    require!(wm.determined_at_slot == 0, BinaryError::WorldResolving);
    Ok(())
}

/// `amount` PASS (`is_yes`) or FAIL for `amount * unit` raw World YES or NO.
pub fn handle_wrap_world(ctx: &mut Context<WrapWorld>, amount: u64, is_yes: bool) -> Result<()> {
    require!(amount > 0, BinaryError::ZeroAmount);
    validate_wrap(ctx, is_yes, false)?;
    let raw = raw_amount(amount, ctx.accounts.binary_market.unit_collateral)?;
    ctx.accounts.binary_market.acquire_lock()?;
    let got = transfer_in_delta(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_world,
        &ctx.accounts.world_mint,
        &mut ctx.accounts.escrow,
        ctx.accounts.user.to_cpi_handle(),
        raw,
    )?;
    require!(got == raw, BinaryError::BackingViolation);
    let id = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let s: [&[u8]; 3] = [b"binary_market", id.as_ref(), &bump];
    let signer: [&[&[u8]]; 1] = [&s];
    mint_to_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.outcome_mint,
        &mut ctx.accounts.user_outcome,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        amount,
    )?;
    ctx.accounts.outcome_mint.revalidate_after_cpi()?;
    ctx.accounts.escrow.revalidate_after_cpi()?;
    require!(
        ctx.accounts.escrow.amount() as u128
            >= ctx.accounts.outcome_mint.supply() as u128
                * ctx.accounts.binary_market.unit_collateral as u128,
        BinaryError::BackingViolation
    );
    ctx.accounts.binary_market.release_lock();
    emit!(WorldVaultEvent {
        binary_market: *ctx.accounts.binary_market.address(),
        user: *ctx.accounts.user.address(),
        op: 2,
        is_yes: u8::from(is_yes),
        amount,
        world_raw: raw,
    });
    Ok(())
}

/// Burns `amount` PASS (`is_yes`) or FAIL and returns `amount * unit` raw World YES or NO.
pub fn handle_unwrap_world(ctx: &mut Context<WrapWorld>, amount: u64, is_yes: bool) -> Result<()> {
    require!(amount > 0, BinaryError::ZeroAmount);
    validate_wrap(ctx, is_yes, true)?;
    require!(
        anchor_lang::address_eq(ctx.accounts.user_outcome.owner(), ctx.accounts.user.address()),
        BinaryError::UnauthorizedDecider
    );
    let raw = raw_amount(amount, ctx.accounts.binary_market.unit_collateral)?;
    ctx.accounts.binary_market.acquire_lock()?;
    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.user_outcome,
        &mut ctx.accounts.outcome_mint,
        ctx.accounts.user.to_cpi_handle(),
        amount,
    )?;
    let id = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let s: [&[u8]; 3] = [b"binary_market", id.as_ref(), &bump];
    let signer: [&[&[u8]]; 1] = [&s];
    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.escrow,
        &ctx.accounts.world_mint,
        &mut ctx.accounts.user_world,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer,
        raw,
    )?;
    ctx.accounts.binary_market.release_lock();
    emit!(WorldVaultEvent {
        binary_market: *ctx.accounts.binary_market.address(),
        user: *ctx.accounts.user.address(),
        op: 3,
        is_yes: u8::from(is_yes),
        amount,
        world_raw: raw,
    });
    Ok(())
}

// ----------------------------------------------------------------------- settle ----

/// Permissionless once World has determined the market, and the only settlement path before
/// `world_fallback_slot` (after it, it stays open until the decider / void fallback settles
/// first; whichever settles first wins). The market PDA redeems its escrowed
/// YES and NO (skipping a zero-value side, which World refuses with `OutcomeIsWorthless`),
/// checks the CASH received against the value read from the `Market` account (the
/// `PREDICATE_WORLD_MARKET` reader as a consistency check), requires the CASH escrow to cover
/// every outstanding PASS and FAIL, then records PASS / FAIL / SPLIT.
/// Accounts: `WorldSets` with `user` any signer (the cranker), `world_extra` = World's event
/// authority; `user_cash` / `user_pass` / `user_fail` are not touched (pass the escrow and the
/// AMM vaults or any matching accounts).
pub fn handle_settle_world(ctx: &mut Context<WorldSets>) -> Result<()> {
    require_world_backed(&ctx.accounts.binary_market)?;
    require!(
        anchor_lang::address_eq(ctx.accounts.world_extra.address(), &WORLD_EVENT_AUTHORITY),
        BinaryError::WorldAccountMismatch
    );
    let wm = read_world_market(ctx.accounts.world_market.account())?;
    let yes_bps = wm
        .final_yes_bps()
        .map_err(|_| BinaryError::InvalidPayout)?
        .ok_or(BinaryError::WorldNotDetermined)?;
    ctx.accounts.binary_market.acquire_lock()?;

    let yes_bal = ctx.accounts.yes_escrow.amount();
    let no_bal = ctx.accounts.no_escrow.amount();
    let cash0 = ctx.accounts.cash_escrow.amount();
    let seeds = MarketSeeds::new(ctx.accounts.binary_market.market_id, ctx.accounts.binary_market.bump);
    let group = ctx.accounts.ext.world_kind == WORLD_KIND_GROUP_MEMBER;
    for (is_yes, bal, side_bps) in [(true, yes_bal, yes_bps), (false, no_bal, 10_000 - yes_bps)] {
        if bal == 0 || side_bps == 0 {
            continue;
        }
        let a = &ctx.accounts;
        let (mint, escrow) = if is_yes {
            (a.world_yes_mint.account(), a.yes_escrow.account())
        } else {
            (a.world_no_mint.account(), a.no_escrow.account())
        };
        if group {
            cpi_redeem_group_member(
                a.world_program.account(),
                RedeemOutcomeGroupMemberAccounts {
                    user: a.binary_market.account(),
                    group: a.world_group.account(),
                    market: a.world_market.account(),
                    settlement_mint: a.collateral_mint.account(),
                    mint,
                    user_outcome: escrow,
                    user_cash: a.cash_escrow.account(),
                    group_vault: a.world_vault.account(),
                    settlement_token_program: a.token_program.account(),
                    outcome_token_program: a.token_program.account(),
                    event_authority: a.world_extra.account(),
                    program: a.world_program.account(),
                },
                bal,
                &seeds,
            )?;
        } else {
            cpi_redeem(
                a.world_program.account(),
                RedeemOutcomeAccounts {
                    user: a.binary_market.account(),
                    market: a.world_market.account(),
                    settlement_mint: a.collateral_mint.account(),
                    mint,
                    user_outcome: escrow,
                    user_cash: a.cash_escrow.account(),
                    vault: a.world_vault.account(),
                    settlement_token_program: a.token_program.account(),
                    outcome_token_program: a.token_program.account(),
                    event_authority: a.world_extra.account(),
                    program: a.world_program.account(),
                },
                bal,
                &seeds,
            )?;
        }
    }
    ctx.accounts.cash_escrow.revalidate_after_cpi()?;
    let received = ctx.accounts.cash_escrow.amount().saturating_sub(cash0);
    // Consistency: World paid at least the value it posted (floor per side, 1 raw slack each).
    let expected = side_payout(yes_bal, 1, yes_bps)
        .and_then(|a| side_payout(no_bal, 1, 10_000 - yes_bps).map(|b| a + b))
        .map_err(map_math_err)?;
    require!(received + 2 >= expected, BinaryError::BackingViolation);

    let unit = ctx.accounts.binary_market.unit_collateral;
    let need = required_split_reserve(
        ctx.accounts.pass_mint.supply(),
        ctx.accounts.fail_mint.supply(),
        unit,
        yes_bps,
    )
    .map_err(map_math_err)?;
    require!(
        ctx.accounts.cash_escrow.amount() >= need,
        BinaryError::BackingViolation
    );

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.record_payout(yes_bps);
    let decision = mkt.decision;
    mkt.release_lock();
    let clock = Clock::get()?;
    emit!(BinaryPayoutRecordedEvent {
        binary_market: market_addr,
        decision,
        payout_pass_bps: yes_bps,
        source: PAYOUT_SOURCE_WORLD_REDEEM,
        slot: clock.slot,
    });
    Ok(())
}
