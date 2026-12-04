use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount, TokenInterface};
use blender_math::can_decide_at_slot;
use blender_math::world::{
    haircut_payout, required_split_reserve, side_payout, world_settle_path_open, WorldSettlePath,
};

use crate::errors::{map_math_err, BinaryError};
use crate::events::{
    BinaryPayoutRecordedEvent, BinaryRedeemedEvent, BinarySettledEvent, DecideWindowExtendedEvent,
};
use crate::oracle::evaluate_oracle_predicate;
use crate::state::{
    read_market_ext, BinaryMarket, DECISION_FAIL, DECISION_PASS, DECISION_SPLIT,
    DEFAULT_MAX_EXTENSION_SLOTS, MAX_DECIDE_EXTENSIONS, PREDICATE_AUTHORITY_DECIDER,
    PREDICATE_WORLD_BACKED, PREDICATE_WORLD_MARKET, VOID_PAYOUT_BPS,
};
use crate::token_util::{burn_direct, transfer_out_signed};
use crate::token_util::raw_mint_supply;
use crate::world_cpi::{world_final_yes_bps, world_market_closed};

/// `source` in `BinaryPayoutRecordedEvent`.
pub const PAYOUT_SOURCE_DECIDER: u8 = 0;
pub const PAYOUT_SOURCE_WORLD_READER: u8 = 1;
pub const PAYOUT_SOURCE_VOID: u8 = 2;
pub const PAYOUT_SOURCE_WORLD_REDEEM: u8 = 3;

#[derive(Accounts)]
pub struct SettleFromOracle {
    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    pub oracle_account: UncheckedAccount,
}

/// Permissionless deterministic oracle settlement (`FundingRegime`, `PriceRangeBound`, `PriceAbove`).
/// Strictly disjoint from mint window (`mint_end_slot <= clock.slot <= decide_end_slot`)
/// and requires `clock.unix_timestamp >= expiry_ts`.
pub fn handle_settle_from_oracle(ctx: &mut Context<SettleFromOracle>) -> Result<()> {
    ctx.accounts.binary_market.acquire_lock()?;

    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    let kind = ctx.accounts.binary_market.predicate_kind;
    require!(
        kind < PREDICATE_AUTHORITY_DECIDER || kind == PREDICATE_WORLD_MARKET,
        BinaryError::InvalidPredicate
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.oracle_account.address(),
            &ctx.accounts.binary_market.oracle_account
        ),
        BinaryError::OracleNotReady
    );

    let clock = Clock::get()?;
    if kind == PREDICATE_WORLD_MARKET {
        // b2: World's final scalar value; no upper slot bound (World may resolve after
        // decide_end_slot), trading must have stopped.
        require!(
            clock.slot >= ctx.accounts.binary_market.mint_end_slot,
            BinaryError::DecideWindowClosed
        );
        let bps = world_final_yes_bps(ctx.accounts.oracle_account.account())?;
        let market_addr = *ctx.accounts.binary_market.address();
        let mkt = &mut ctx.accounts.binary_market;
        mkt.record_payout(bps);
        let decision = mkt.decision;
        mkt.release_lock();
        emit!(BinaryPayoutRecordedEvent {
            binary_market: market_addr,
            decision,
            payout_pass_bps: bps,
            source: PAYOUT_SOURCE_WORLD_READER,
            slot: clock.slot,
        });
        return Ok(());
    }
    require!(
        can_decide_at_slot(
            clock.slot,
            ctx.accounts.binary_market.mint_end_slot,
            ctx.accounts.binary_market.decide_end_slot,
        ),
        BinaryError::DecideWindowClosed
    );
    require!(
        clock.unix_timestamp >= ctx.accounts.binary_market.expiry_ts,
        BinaryError::OracleNotReady
    );

    let pass = evaluate_oracle_predicate(
        &ctx.accounts.binary_market,
        ctx.accounts.oracle_account.account(),
    )?;
    let decision = if pass { DECISION_PASS } else { DECISION_FAIL };

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.decision = decision;
    mkt.settled = 1;
    mkt.release_lock();

    emit!(BinarySettledEvent {
        binary_market: market_addr,
        decision,
        slot: clock.slot,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct DecideAuthority {
    pub decider: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,
}

/// Authority settlement for `predicate_kind == 3` inside `[mint_end_slot, decide_end_slot]`.
pub fn handle_decide_authority(ctx: &mut Context<DecideAuthority>, pass: bool) -> Result<()> {
    ctx.accounts.binary_market.acquire_lock()?;

    require!(
        ctx.accounts.binary_market.predicate_kind == PREDICATE_AUTHORITY_DECIDER,
        BinaryError::InvalidPredicate
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.decider.address(),
            &ctx.accounts.binary_market.decider
        ),
        BinaryError::UnauthorizedDecider
    );
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );

    let clock = Clock::get()?;
    require!(
        can_decide_at_slot(
            clock.slot,
            ctx.accounts.binary_market.mint_end_slot,
            ctx.accounts.binary_market.decide_end_slot,
        ),
        BinaryError::DecideWindowClosed
    );

    let decision = if pass { DECISION_PASS } else { DECISION_FAIL };
    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.record_payout(if pass { 10_000 } else { 0 });
    mkt.release_lock();

    emit!(BinarySettledEvent {
        binary_market: market_addr,
        decision,
        slot: clock.slot,
        timestamp: clock.unix_timestamp,
    });

    Ok(())
}

#[derive(Accounts)]
pub struct RedeemSettled {
    pub holder: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(address = binary_market.collateral_mint)]
    pub collateral_mint: InterfaceAccount<Mint>,

    #[account(mut, address = binary_market.collateral_escrow)]
    pub collateral_escrow: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub winning_mint: InterfaceAccount<Mint>,

    #[account(mut)]
    pub holder_winning_account: InterfaceAccount<TokenAccount>,

    #[account(mut)]
    pub holder_collateral_account: InterfaceAccount<TokenAccount>,

    #[account(address = binary_market.token_program)]
    pub token_program: Interface<TokenInterface>,
}

/// Holder-signed (or Vault-PDA CPI-signed) redemption of outcome tokens after settlement.
/// PASS/FAIL decisions pay the winning mint `unit` per token; `DECISION_SPLIT` pays PASS
/// `payout_pass_bps` and FAIL `10000 - payout_pass_bps` of `unit` (floor) per token.
pub fn handle_redeem_settled(ctx: &mut Context<RedeemSettled>, amount: u64) -> Result<()> {
    require!(amount > 0, BinaryError::ZeroAmount);
    ctx.accounts.binary_market.acquire_lock()?;

    let decision = ctx.accounts.binary_market.decision;
    require!(
        ctx.accounts.binary_market.settled != 0
            && (decision == DECISION_PASS || decision == DECISION_FAIL || decision == DECISION_SPLIT),
        BinaryError::NotSettled
    );

    let mint_addr = *ctx.accounts.winning_mint.address();
    let is_pass = anchor_lang::address_eq(&mint_addr, &ctx.accounts.binary_market.pass_mint);
    require!(
        is_pass || anchor_lang::address_eq(&mint_addr, &ctx.accounts.binary_market.fail_mint),
        BinaryError::WrongWinningMint
    );
    let side_bps = ctx
        .accounts
        .binary_market
        .side_payout_bps(is_pass)
        .ok_or(BinaryError::NotSettled)?;
    // Zero-value side: nothing to redeem (same as the v1 losing-mint rejection).
    require!(side_bps > 0, BinaryError::WrongWinningMint);
    let expected_winning_mint = mint_addr;

    let tp = ctx.accounts.token_program.address();
    let holder_addr = *ctx.accounts.holder.address();
    require!(
        anchor_lang::address_eq(
            ctx.accounts.holder_winning_account.mint(),
            &expected_winning_mint
        ) && anchor_lang::address_eq(ctx.accounts.holder_winning_account.owner(), &holder_addr)
            && ctx.accounts.holder_winning_account.account().owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        anchor_lang::address_eq(
            ctx.accounts.holder_collateral_account.mint(),
            ctx.accounts.collateral_mint.address()
        ) && anchor_lang::address_eq(
            ctx.accounts.holder_collateral_account.owner(),
            &holder_addr
        ) && ctx
            .accounts
            .holder_collateral_account
            .account()
            .owned_by(tp),
        BinaryError::UnauthorizedDecider
    );
    require!(
        !anchor_lang::address_eq(
            ctx.accounts.holder_collateral_account.address(),
            ctx.accounts.collateral_escrow.address()
        ),
        BinaryError::AliasedAccounts
    );
    require!(
        ctx.accounts.holder_winning_account.amount() >= amount,
        BinaryError::InsufficientPairBalance
    );

    let unit_coll = ctx.accounts.binary_market.unit_collateral;
    let mut payout = side_payout(amount, unit_coll, side_bps).map_err(map_math_err)?;
    if ctx.accounts.binary_market.predicate_kind == PREDICATE_WORLD_BACKED {
        // The CASH escrow of a World-backed market is filled by `settle_world`; a fallback
        // settlement (decider or void) may find it short or empty (frozen, never redeemed).
        // Pay pro rata against every outstanding PASS/FAIL claim, never first come first
        // served; holders can always `unwrap_world` instead. Remaining account 0: the other
        // outcome mint.
        let rem = ctx.remaining_accounts();
        let other = if is_pass {
            ctx.accounts.binary_market.fail_mint
        } else {
            ctx.accounts.binary_market.pass_mint
        };
        require!(
            !rem.is_empty() && anchor_lang::address_eq(rem[0].address(), &other),
            BinaryError::WorldAccountMismatch
        );
        let other_supply = raw_mint_supply(&rem[0], &ctx.accounts.binary_market.token_program)?;
        let this_supply = ctx.accounts.winning_mint.supply();
        let (pass_supply, fail_supply) = if is_pass {
            (this_supply, other_supply)
        } else {
            (other_supply, this_supply)
        };
        let pass_bps = ctx
            .accounts
            .binary_market
            .side_payout_bps(true)
            .ok_or(BinaryError::NotSettled)?;
        let required = required_split_reserve(pass_supply, fail_supply, unit_coll, pass_bps)
            .map_err(map_math_err)?;
        payout = haircut_payout(payout, ctx.accounts.collateral_escrow.amount(), required)
            .map_err(map_math_err)?;
        require!(payout > 0, BinaryError::BackingViolation);
    }
    require!(
        ctx.accounts.collateral_escrow.amount() >= payout,
        BinaryError::MathOverflow
    );

    // `circulation` counts complete sets: winners retire one set each; under SPLIT only the
    // PASS leg is counted so that a full redemption ends at zero.
    let new_circ = if decision != DECISION_SPLIT || is_pass {
        ctx.accounts.binary_market.circulation.saturating_sub(amount)
    } else {
        ctx.accounts.binary_market.circulation
    };

    // Burn directly signed by holder / Vault PDA.
    burn_direct(
        &ctx.accounts.token_program,
        &mut ctx.accounts.holder_winning_account,
        &mut ctx.accounts.winning_mint,
        ctx.accounts.holder.to_cpi_handle(),
        amount,
    )?;

    let market_id_bytes = ctx.accounts.binary_market.market_id.to_le_bytes();
    let bump = [ctx.accounts.binary_market.bump];
    let seeds: [&[u8]; 3] = [b"binary_market", market_id_bytes.as_ref(), &bump];
    let signer_seeds: [&[&[u8]]; 1] = [&seeds];

    transfer_out_signed(
        &ctx.accounts.token_program,
        &mut ctx.accounts.collateral_escrow,
        &ctx.accounts.collateral_mint,
        &mut ctx.accounts.holder_collateral_account,
        ctx.accounts.binary_market.to_cpi_handle(),
        &signer_seeds,
        payout,
    )?;

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.circulation = new_circ;
    mkt.release_lock();

    emit!(BinaryRedeemedEvent {
        binary_market: market_addr,
        holder: holder_addr,
        amount_burned: amount,
        payout_collateral: payout,
        remaining_circulation: new_circ,
    });

    Ok(())
}

// ------------------------------------------------------------------ split / void ----

#[derive(Accounts)]
pub struct DecideAuthoritySplit {
    pub decider: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,
}

/// Scalar decision by the stored decider (`DECISION_SPLIT`, `payout_pass_bps`).
/// * `PREDICATE_AUTHORITY_DECIDER`: inside `[mint_end_slot, decide_end_slot]`.
/// * `PREDICATE_WORLD_BACKED` time-limited fallback: inside
///   `[ext.world_fallback_slot, decide_end_slot]` if `settle_world` has not settled it, for any
///   reason; the World `Market` is not read. Remaining account 0: the market's `MarketExt`.
///   Redemptions then pay pro rata from the CASH escrow, and `unwrap_world` stays open.
pub fn handle_decide_authority_split(
    ctx: &mut Context<DecideAuthoritySplit>,
    payout_pass_bps: u16,
) -> Result<()> {
    require!(payout_pass_bps <= 10_000, BinaryError::InvalidPayout);
    let rem = ctx.remaining_accounts();
    ctx.accounts.binary_market.acquire_lock()?;
    require!(
        anchor_lang::address_eq(
            ctx.accounts.decider.address(),
            &ctx.accounts.binary_market.decider
        ),
        BinaryError::UnauthorizedDecider
    );
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    let clock = Clock::get()?;
    match ctx.accounts.binary_market.predicate_kind {
        PREDICATE_AUTHORITY_DECIDER => {
            require!(
                can_decide_at_slot(
                    clock.slot,
                    ctx.accounts.binary_market.mint_end_slot,
                    ctx.accounts.binary_market.decide_end_slot,
                ),
                BinaryError::DecideWindowClosed
            );
        }
        PREDICATE_WORLD_BACKED => {
            require!(!rem.is_empty(), BinaryError::ExtRequired);
            let ext = read_market_ext(&rem[0], ctx.accounts.binary_market.address())?;
            require!(
                world_settle_path_open(
                    WorldSettlePath::DeciderSplit,
                    clock.slot,
                    ext.world_fallback_slot,
                    ctx.accounts.binary_market.decide_end_slot,
                    false,
                ),
                BinaryError::WorldFallbackNotOpen
            );
        }
        _ => return Err(BinaryError::InvalidPredicate.into()),
    }

    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.record_payout(payout_pass_bps);
    let decision = mkt.decision;
    mkt.release_lock();
    emit!(BinaryPayoutRecordedEvent {
        binary_market: market_addr,
        decision,
        payout_pass_bps,
        source: PAYOUT_SOURCE_DECIDER,
        slot: clock.slot,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct VoidMarket {
    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,
}

/// Permissionless void after `decide_end_slot` with no decision: both sides pay 5000 bps
/// (each complete set still redeems for one unit). Kind 4 needs `[world_market]` that is not
/// determined (a determined one settles through `settle_from_oracle`); kind 5 needs
/// `[market_ext]` and the World fallback open (`slot >= world_fallback_slot`, which
/// `init_world_market` places before `decide_end_slot`); the World `Market` is not read.
pub fn handle_void_market(ctx: &mut Context<VoidMarket>) -> Result<()> {
    let rem = ctx.remaining_accounts();
    ctx.accounts.binary_market.acquire_lock()?;
    require!(
        !ctx.accounts.binary_market.is_settled(),
        BinaryError::AlreadySettled
    );
    let clock = Clock::get()?;
    require!(
        clock.slot > ctx.accounts.binary_market.decide_end_slot,
        BinaryError::VoidNotAllowed
    );
    match ctx.accounts.binary_market.predicate_kind {
        PREDICATE_WORLD_MARKET => {
            require!(!rem.is_empty(), BinaryError::ExtRequired);
            require!(
                anchor_lang::address_eq(rem[0].address(), &ctx.accounts.binary_market.oracle_account),
                BinaryError::WorldAccountMismatch
            );
            if !world_market_closed(&rem[0]) {
                require!(
                    world_final_yes_bps(&rem[0]).is_err(),
                    BinaryError::VoidNotAllowed
                );
            }
        }
        PREDICATE_WORLD_BACKED => {
            require!(!rem.is_empty(), BinaryError::ExtRequired);
            let ext = read_market_ext(&rem[0], ctx.accounts.binary_market.address())?;
            require!(
                world_settle_path_open(
                    WorldSettlePath::Void,
                    clock.slot,
                    ext.world_fallback_slot,
                    ctx.accounts.binary_market.decide_end_slot,
                    false,
                ),
                BinaryError::WorldFallbackNotOpen
            );
        }
        _ => {}
    }
    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.record_payout(VOID_PAYOUT_BPS);
    let decision = mkt.decision;
    mkt.release_lock();
    emit!(BinaryPayoutRecordedEvent {
        binary_market: market_addr,
        decision,
        payout_pass_bps: VOID_PAYOUT_BPS,
        source: PAYOUT_SOURCE_VOID,
        slot: clock.slot,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct ExtendDecideWindow {
    pub decider: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,
}

/// Guarded extension of `decide_end_slot` by the decider of a `PREDICATE_AUTHORITY_DECIDER`
/// market: only while undecided and before the current window ends (an expired window stays
/// expired, so the merge and void fallbacks cannot be revoked), forward only, at most
/// `DEFAULT_MAX_EXTENSION_SLOTS` per call and `MAX_DECIDE_EXTENSIONS` per market.
pub fn handle_extend_decide_window(
    ctx: &mut Context<ExtendDecideWindow>,
    new_decide_end_slot: u64,
) -> Result<()> {
    ctx.accounts.binary_market.acquire_lock()?;
    let mkt = &ctx.accounts.binary_market;
    require!(
        mkt.predicate_kind == PREDICATE_AUTHORITY_DECIDER,
        BinaryError::InvalidPredicate
    );
    require!(
        anchor_lang::address_eq(ctx.accounts.decider.address(), &mkt.decider),
        BinaryError::UnauthorizedDecider
    );
    require!(!mkt.is_settled(), BinaryError::AlreadySettled);
    let clock = Clock::get()?;
    let old = mkt.decide_end_slot;
    require!(
        clock.slot <= old
            && new_decide_end_slot > old
            && new_decide_end_slot - old <= DEFAULT_MAX_EXTENSION_SLOTS
            && mkt.extensions_used() < MAX_DECIDE_EXTENSIONS,
        BinaryError::WindowExtensionDenied
    );
    let market_addr = *ctx.accounts.binary_market.address();
    let mkt = &mut ctx.accounts.binary_market;
    mkt.decide_end_slot = new_decide_end_slot;
    let used = mkt.extensions_used() + 1;
    mkt.set_extensions_used(used);
    mkt.release_lock();
    emit!(DecideWindowExtendedEvent {
        binary_market: market_addr,
        old_decide_end_slot: old,
        new_decide_end_slot,
        extensions_used: used,
    });
    Ok(())
}
