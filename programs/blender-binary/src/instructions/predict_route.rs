use anchor_lang::prelude::*;

use crate::errors::BinaryError;
use crate::predict_adapter::{invoke_predict_buy_outcome, PREDICT_PM_AMM_PROGRAM_ID};
use crate::state::BinaryMarket;

#[derive(Accounts)]
pub struct RoutePredictPmAmm {
    #[account(mut)]
    pub trader: Signer,

    #[account(
        mut,
        seeds = [b"binary_market", &binary_market.market_id.to_le_bytes()],
        bump = binary_market.bump
    )]
    pub binary_market: Account<BinaryMarket>,

    #[account(mut)]
    pub external_pm_amm_pool: UncheckedAccount,

    pub predict_program: UncheckedAccount,
}

/// Raw Pinocchio CPI adapter forwarding complete-set outcome swaps directly into
/// `$PREDICT` `pm-AMM` (`EvWE8LGzzyZRDASKLnLBy9qZRuL8iaJYiPf2mRZh75yV`).
pub fn handle_route_predict_pm_amm(
    ctx: &mut Context<RoutePredictPmAmm>,
    amount_in: u64,
    buy_yes: bool,
    min_out: u64,
) -> Result<()> {
    require!(amount_in > 0, BinaryError::ZeroAmount);
    require!(
        anchor_lang::address_eq(
            ctx.accounts.predict_program.address(),
            &PREDICT_PM_AMM_PROGRAM_ID
        ),
        BinaryError::InvalidExternalProgram
    );

    let zero_addr = Address::new_from_array([0u8; 32]);
    let configured_pool = ctx.accounts.binary_market.external_pm_amm_pool;
    require!(
        !anchor_lang::address_eq(&configured_pool, &zero_addr)
            && anchor_lang::address_eq(ctx.accounts.external_pm_amm_pool.address(), &configured_pool),
        BinaryError::InvalidExternalProgram
    );

    ctx.accounts.binary_market.acquire_lock()?;

    let predict_view = *ctx.accounts.predict_program.account();
    let res = invoke_predict_buy_outcome(
        &predict_view,
        ctx.remaining_accounts(),
        amount_in,
        buy_yes,
        min_out,
    );

    let mkt = &mut ctx.accounts.binary_market;
    mkt.release_lock();
    res?;

    mkt.total_volume_quote = mkt.total_volume_quote.saturating_add(amount_in);
    Ok(())
}
