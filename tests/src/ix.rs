//! Exact Rust instruction builders for `blender_venue`, `blender_binary`, `blender_vaults`,
//! and certified `blender_kernel.cert.so`, matching `docs/architecture.md` §5 and
//! `packages/sdk/src/instructions/{venue,binary,vaults}.ts` byte-for-byte.

use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;

use crate::{
    pda_bank_position, pda_binary_amm_fail, pda_binary_amm_pass, pda_binary_escrow,
    pda_binary_fail_mint, pda_binary_market, pda_binary_pass_mint, pda_long_mint, pda_long_pool,
    pda_long_qvault, pda_lp_position, pda_perp_position, pda_short_mint, pda_short_pool,
    pda_short_qvault, pda_vault, pda_vault_bvault, pda_vault_hedge, pda_vault_mint,
    pda_vault_qvault, pda_vault_short_rcpt, pda_venue_bank, pda_venue_bank_vault,
    pda_venue_base_vault, pda_venue_market, pda_venue_perp_vault, pda_venue_quote_vault,
    BLENDER_BINARY_ID, BLENDER_KERNEL_ID, BLENDER_VAULTS_ID, BLENDER_VENUE_ID, PREDICT_PM_AMM_ID,
    SYSTEM_PROGRAM_ID,
};

// ============================================================================
// Program 1: blender_venue (#[discrim = 0..12])
// ============================================================================

#[allow(clippy::too_many_arguments)]
pub fn ix_venue_init_market(
    authority: Pubkey,
    base_mint: Pubkey,
    quote_mint: Pubkey,
    authority_base_ata: Pubkey,
    authority_quote_ata: Pubkey,
    oracle_feed: Pubkey,
    base_token_program: Pubkey,
    quote_token_program: Pubkey,
    oracle_price_e6: u64,
    mark_price_e6: u64,
    funding_rate_bps_per_day: i64,
    maint_margin_bps: u16,
    init_margin_bps: u16,
    perp_taker_fee_bps: u16,
    amm_fee_bps: u16,
    amm_kind: u8,
    initial_base_deposit: u64,
    initial_quote_deposit: u64,
) -> Instruction {
    let (venue_market, _) = pda_venue_market(&base_mint, &quote_mint);
    let (base_vault, _) = pda_venue_base_vault(&venue_market);
    let (quote_vault, _) = pda_venue_quote_vault(&venue_market);
    let (perp_vault, _) = pda_venue_perp_vault(&venue_market);

    let mut data = Vec::with_capacity(64);
    data.push(0u8);
    data.extend_from_slice(&oracle_price_e6.to_le_bytes());
    data.extend_from_slice(&mark_price_e6.to_le_bytes());
    data.extend_from_slice(&funding_rate_bps_per_day.to_le_bytes());
    data.extend_from_slice(&maint_margin_bps.to_le_bytes());
    data.extend_from_slice(&init_margin_bps.to_le_bytes());
    data.extend_from_slice(&perp_taker_fee_bps.to_le_bytes());
    data.extend_from_slice(&amm_fee_bps.to_le_bytes());
    data.push(amm_kind);
    data.extend_from_slice(&initial_base_deposit.to_le_bytes());
    data.extend_from_slice(&initial_quote_deposit.to_le_bytes());

    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new(authority, true),
            AccountMeta::new(venue_market, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(base_vault, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new(perp_vault, false),
            AccountMeta::new(authority_base_ata, false),
            AccountMeta::new(authority_quote_ata, false),
            AccountMeta::new_readonly(oracle_feed, false),
            AccountMeta::new_readonly(base_token_program, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

pub fn ix_venue_update_oracle_and_funding(
    authority: Pubkey,
    venue_market: Pubkey,
    oracle_price_e6: u64,
    conf_bps: u16,
    mark_price_e6: u64,
    funding_rate_bps_per_day: i64,
) -> Instruction {
    let mut data = Vec::with_capacity(32);
    data.push(1u8);
    data.extend_from_slice(&oracle_price_e6.to_le_bytes());
    data.extend_from_slice(&conf_bps.to_le_bytes());
    data.extend_from_slice(&mark_price_e6.to_le_bytes());
    data.extend_from_slice(&funding_rate_bps_per_day.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new_readonly(authority, true),
            AccountMeta::new(venue_market, false),
        ],
        data,
    }
}

pub fn ix_venue_accrue_funding(venue_market: Pubkey) -> Instruction {
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![AccountMeta::new(venue_market, false)],
        data: vec![2u8],
    }
}

pub fn ix_venue_init_perp_position(
    payer: Pubkey,
    owner: Pubkey,
    venue_market: Pubkey,
) -> Instruction {
    let (perp_pos, _) = pda_perp_position(&venue_market, &owner);
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new(payer, true),
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new_readonly(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data: vec![3u8],
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_venue_deposit_perp_margin(
    owner: Pubkey,
    venue_market: Pubkey,
    perp_vault: Pubkey,
    owner_quote_account: Pubkey,
    quote_mint: Pubkey,
    quote_token_program: Pubkey,
    amount: u64,
) -> Instruction {
    let (perp_pos, _) = pda_perp_position(&venue_market, &owner);
    let mut data = Vec::with_capacity(9);
    data.push(4u8);
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(perp_vault, false),
            AccountMeta::new(owner_quote_account, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_venue_withdraw_perp_margin(
    owner: Pubkey,
    venue_market: Pubkey,
    perp_vault: Pubkey,
    owner_quote_account: Pubkey,
    quote_mint: Pubkey,
    quote_token_program: Pubkey,
    amount: u64,
) -> Instruction {
    let (perp_pos, _) = pda_perp_position(&venue_market, &owner);
    let mut data = Vec::with_capacity(9);
    data.push(5u8);
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(perp_vault, false),
            AccountMeta::new(owner_quote_account, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data,
    }
}

pub fn ix_venue_modify_perp_position(
    owner: Pubkey,
    venue_market: Pubkey,
    delta_base: i64,
    max_slippage_bps: u16,
) -> Instruction {
    let (perp_pos, _) = pda_perp_position(&venue_market, &owner);
    let mut data = Vec::with_capacity(11);
    data.push(6u8);
    data.extend_from_slice(&delta_base.to_le_bytes());
    data.extend_from_slice(&max_slippage_bps.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_venue_spot_swap(
    trader: Pubkey,
    venue_market: Pubkey,
    base_vault: Pubkey,
    quote_vault: Pubkey,
    trader_base_account: Pubkey,
    trader_quote_account: Pubkey,
    base_mint: Pubkey,
    quote_mint: Pubkey,
    base_token_program: Pubkey,
    quote_token_program: Pubkey,
    amount_in: u64,
    base_to_quote: bool,
    min_amount_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(18);
    data.push(7u8);
    data.extend_from_slice(&amount_in.to_le_bytes());
    data.push(u8::from(base_to_quote));
    data.extend_from_slice(&min_amount_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new_readonly(trader, true),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(base_vault, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new(trader_base_account, false),
            AccountMeta::new(trader_quote_account, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(base_token_program, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data,
    }
}

pub fn ix_venue_init_lp_position(
    payer: Pubkey,
    owner: Pubkey,
    venue_market: Pubkey,
    sqrt_price_lower_x64: u128,
    sqrt_price_upper_x64: u128,
) -> Instruction {
    let (lp_pos, _) = pda_lp_position(&venue_market, &owner);
    let mut data = Vec::with_capacity(33);
    data.push(8u8);
    data.extend_from_slice(&sqrt_price_lower_x64.to_le_bytes());
    data.extend_from_slice(&sqrt_price_upper_x64.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new(payer, true),
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new_readonly(venue_market, false),
            AccountMeta::new(lp_pos, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

// ============================================================================
// Program 2: blender_binary (#[discrim = 0..10])
// ============================================================================

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_init_market(
    creator: Pubkey,
    decider: Pubkey,
    oracle_account: Pubkey,
    collateral_mint: Pubkey,
    token_program: Pubkey,
    market_id: u64,
    predicate_kind: u8,
    amm_curve: u8,
    unit_collateral: u64,
    mint_end_slot: u64,
    decide_end_slot: u64,
    expiry_ts: i64,
    threshold_i64: i64,
    upper_bound_u64: u64,
    amm_fee_bps: u16,
    external_pm_amm_pool: Pubkey,
) -> Instruction {
    let (binary_market, _) = pda_binary_market(market_id);
    let (collateral_escrow, _) = pda_binary_escrow(&binary_market);
    let (pass_mint, _) = pda_binary_pass_mint(&binary_market);
    let (fail_mint, _) = pda_binary_fail_mint(&binary_market);
    let (amm_pass_vault, _) = pda_binary_amm_pass(&binary_market);
    let (amm_fail_vault, _) = pda_binary_amm_fail(&binary_market);

    let mut data = Vec::with_capacity(110);
    data.push(0u8);
    data.extend_from_slice(&market_id.to_le_bytes());
    data.push(predicate_kind);
    data.push(amm_curve);
    data.extend_from_slice(&unit_collateral.to_le_bytes());
    data.extend_from_slice(&mint_end_slot.to_le_bytes());
    data.extend_from_slice(&decide_end_slot.to_le_bytes());
    data.extend_from_slice(&expiry_ts.to_le_bytes());
    data.extend_from_slice(&threshold_i64.to_le_bytes());
    data.extend_from_slice(&upper_bound_u64.to_le_bytes());
    data.extend_from_slice(&amm_fee_bps.to_le_bytes());
    data.extend_from_slice(external_pm_amm_pool.as_ref());

    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new(creator, true),
            AccountMeta::new_readonly(decider, false),
            AccountMeta::new_readonly(oracle_account, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(binary_market, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(amm_pass_vault, false),
            AccountMeta::new(amm_fail_vault, false),
            AccountMeta::new_readonly(token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_split_mint(
    user: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
    user_collateral_account: Pubkey,
    user_pass_account: Pubkey,
    user_fail_account: Pubkey,
    token_program: Pubkey,
    pairs: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(1u8);
    data.extend_from_slice(&pairs.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(user, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(user_collateral_account, false),
            AccountMeta::new(user_pass_account, false),
            AccountMeta::new(user_fail_account, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_merge_burn(
    user: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
    user_collateral_account: Pubkey,
    user_pass_account: Pubkey,
    user_fail_account: Pubkey,
    token_program: Pubkey,
    pairs: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(2u8);
    data.extend_from_slice(&pairs.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(user, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(user_collateral_account, false),
            AccountMeta::new(user_pass_account, false),
            AccountMeta::new(user_fail_account, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_trade(
    buyer: Pubkey,
    seller: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
    buyer_collateral: Pubkey,
    seller_collateral: Pubkey,
    buyer_pass: Pubkey,
    buyer_fail: Pubkey,
    seller_pass: Pubkey,
    seller_fail: Pubkey,
    token_program: Pubkey,
    size: u64,
    buy_price: u64,
    sell_price: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(25);
    data.push(3u8);
    data.extend_from_slice(&size.to_le_bytes());
    data.extend_from_slice(&buy_price.to_le_bytes());
    data.extend_from_slice(&sell_price.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(buyer, true),
            AccountMeta::new_readonly(seller, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(buyer_collateral, false),
            AccountMeta::new(seller_collateral, false),
            AccountMeta::new(buyer_pass, false),
            AccountMeta::new(buyer_fail, false),
            AccountMeta::new(seller_pass, false),
            AccountMeta::new(seller_fail, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_seed_amm(
    provider: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
    amm_pass_vault: Pubkey,
    amm_fail_vault: Pubkey,
    provider_collateral: Pubkey,
    token_program: Pubkey,
    collateral_amount: u64,
    initial_prob_pass_bps: u16,
) -> Instruction {
    let mut data = Vec::with_capacity(11);
    data.push(4u8);
    data.extend_from_slice(&collateral_amount.to_le_bytes());
    data.extend_from_slice(&initial_prob_pass_bps.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(provider, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(amm_pass_vault, false),
            AccountMeta::new(amm_fail_vault, false),
            AccountMeta::new(provider_collateral, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_buy_outcome_amm(
    trader: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
    amm_pass_vault: Pubkey,
    amm_fail_vault: Pubkey,
    trader_collateral: Pubkey,
    trader_outcome: Pubkey,
    token_program: Pubkey,
    collateral_in: u64,
    buy_pass: bool,
    min_outcome_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(18);
    data.push(5u8);
    data.extend_from_slice(&collateral_in.to_le_bytes());
    data.push(u8::from(buy_pass));
    data.extend_from_slice(&min_outcome_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(trader, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(amm_pass_vault, false),
            AccountMeta::new(amm_fail_vault, false),
            AccountMeta::new(trader_collateral, false),
            AccountMeta::new(trader_outcome, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_sell_outcome_amm(
    trader: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
    amm_pass_vault: Pubkey,
    amm_fail_vault: Pubkey,
    trader_collateral: Pubkey,
    trader_outcome: Pubkey,
    token_program: Pubkey,
    outcome_in: u64,
    sell_pass: bool,
    min_collateral_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(18);
    data.push(6u8);
    data.extend_from_slice(&outcome_in.to_le_bytes());
    data.push(u8::from(sell_pass));
    data.extend_from_slice(&min_collateral_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(trader, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(pass_mint, false),
            AccountMeta::new(fail_mint, false),
            AccountMeta::new(amm_pass_vault, false),
            AccountMeta::new(amm_fail_vault, false),
            AccountMeta::new(trader_collateral, false),
            AccountMeta::new(trader_outcome, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

pub fn ix_binary_settle_from_oracle(
    binary_market: Pubkey,
    oracle_account: Pubkey,
) -> Instruction {
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(oracle_account, false),
        ],
        data: vec![7u8],
    }
}

pub fn ix_binary_decide_authority(
    decider: Pubkey,
    binary_market: Pubkey,
    pass: bool,
) -> Instruction {
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(decider, true),
            AccountMeta::new(binary_market, false),
        ],
        data: vec![8u8, u8::from(pass)],
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_binary_redeem_settled(
    holder: Pubkey,
    binary_market: Pubkey,
    collateral_mint: Pubkey,
    collateral_escrow: Pubkey,
    winning_mint: Pubkey,
    holder_winning_account: Pubkey,
    holder_collateral_account: Pubkey,
    token_program: Pubkey,
    amount: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(9u8);
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new_readonly(holder, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new_readonly(collateral_mint, false),
            AccountMeta::new(collateral_escrow, false),
            AccountMeta::new(winning_mint, false),
            AccountMeta::new(holder_winning_account, false),
            AccountMeta::new(holder_collateral_account, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}

pub fn ix_binary_route_predict(
    trader: Pubkey,
    binary_market: Pubkey,
    external_pm_amm_pool: Pubkey,
    amount_in: u64,
    buy_yes: bool,
    min_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(18);
    data.push(10u8);
    data.extend_from_slice(&amount_in.to_le_bytes());
    data.push(u8::from(buy_yes));
    data.extend_from_slice(&min_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: vec![
            AccountMeta::new(trader, true),
            AccountMeta::new(binary_market, false),
            AccountMeta::new(external_pm_amm_pool, false),
            AccountMeta::new_readonly(PREDICT_PM_AMM_ID, false),
        ],
        data,
    }
}

// ============================================================================
// Program 3: blender_vaults (#[discrim = 0..12])
// ============================================================================

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_init_short_pool(
    authority: Pubkey,
    venue_market: Pubkey,
    quote_mint: Pubkey,
    base_mint: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    pool_id: u64,
    venue_kind: u8,
    target_leverage_bps: u32,
    hard_max_leverage_bps: u32,
    rebalance_drift_bps: u32,
    hard_max_slippage_bps: u16,
    hard_max_keeper_bounty_bps: u16,
    keeper_bounty_bps: u16,
    min_rebalance_interval_secs: u32,
    max_oracle_staleness_secs: u32,
    max_oracle_conf_bps: u16,
) -> Instruction {
    let (short_pool, _) = pda_short_pool(&quote_mint, &base_mint, pool_id);
    let (short_mint, _) = pda_short_mint(&short_pool);
    let (short_qvault, _) = pda_short_qvault(&short_pool);
    let (perp_pos, _) = pda_perp_position(&venue_market, &short_pool);

    let mut data = Vec::with_capacity(48);
    data.push(0u8);
    data.extend_from_slice(&pool_id.to_le_bytes());
    data.push(venue_kind);
    data.extend_from_slice(&target_leverage_bps.to_le_bytes());
    data.extend_from_slice(&hard_max_leverage_bps.to_le_bytes());
    data.extend_from_slice(&rebalance_drift_bps.to_le_bytes());
    data.extend_from_slice(&hard_max_slippage_bps.to_le_bytes());
    data.extend_from_slice(&hard_max_keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&min_rebalance_interval_secs.to_le_bytes());
    data.extend_from_slice(&max_oracle_staleness_secs.to_le_bytes());
    data.extend_from_slice(&max_oracle_conf_bps.to_le_bytes());

    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new(authority, true),
            AccountMeta::new(short_pool, false),
            AccountMeta::new(short_mint, false),
            AccountMeta::new(short_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_mint_short_receipt(
    depositor: Pubkey,
    short_pool: Pubkey,
    short_mint: Pubkey,
    short_qvault: Pubkey,
    quote_mint: Pubkey,
    depositor_quote: Pubkey,
    depositor_short_share: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    venue_perp_vault: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    quote_in: u64,
    min_shares_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(1u8);
    data.extend_from_slice(&quote_in.to_le_bytes());
    data.extend_from_slice(&min_shares_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(depositor, true),
            AccountMeta::new(short_pool, false),
            AccountMeta::new(short_mint, false),
            AccountMeta::new(short_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(depositor_quote, false),
            AccountMeta::new(depositor_short_share, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_burn_short_receipt(
    withdrawer: Pubkey,
    short_pool: Pubkey,
    short_mint: Pubkey,
    short_qvault: Pubkey,
    quote_mint: Pubkey,
    withdrawer_quote: Pubkey,
    withdrawer_short_share: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    venue_perp_vault: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    shares_in: u64,
    min_quote_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(2u8);
    data.extend_from_slice(&shares_in.to_le_bytes());
    data.extend_from_slice(&min_quote_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(withdrawer, true),
            AccountMeta::new(short_pool, false),
            AccountMeta::new(short_mint, false),
            AccountMeta::new(short_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(withdrawer_quote, false),
            AccountMeta::new(withdrawer_short_share, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_crank_rebalance_short(
    keeper: Pubkey,
    keeper_quote: Pubkey,
    short_pool: Pubkey,
    short_qvault: Pubkey,
    quote_mint: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    venue_perp_vault: Pubkey,
    quote_token_program: Pubkey,
) -> Instruction {
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(keeper, true),
            AccountMeta::new(keeper_quote, false),
            AccountMeta::new(short_pool, false),
            AccountMeta::new(short_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data: vec![3u8],
    }
}

#[derive(Clone, Copy, Debug)]
pub struct InitVaultParamsWire {
    pub vault_id: u64,
    pub strategy_kind: u8,
    pub amm_mode: u8,
    pub venue_kind: u8,
    pub funding_mode: u8,
    pub hard_max_leverage_bps: u32,
    pub target_leverage_bps: u32,
    pub max_leverage_drift_bps: u32,
    pub funding_exit_bps_per_day: i32,
    pub funding_enter_bps_per_day: i32,
    pub max_oracle_staleness_secs: u32,
    pub min_rebalance_interval_secs: u32,
    pub hard_max_rebalance_slippage_bps: u16,
    pub hard_max_keeper_bounty_bps: u16,
    pub hard_max_hedge_budget_bps: u16,
    pub reserve_buffer_bps: u16,
    pub max_delta_drift_bps: u16,
    pub target_delta_tol_bps: u16,
    pub idle_drift_bps: u16,
    pub clmm_range_width_bps: u16,
    pub perf_fee_bps: u16,
    pub mgmt_fee_bps: u16,
    pub withdraw_fee_bps: u16,
    pub keeper_bounty_bps: u16,
    pub hedge_budget_bps: u16,
    pub max_oracle_conf_bps: u16,
    pub max_mark_deviation_bps: u16,
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_init_vault(
    authority: Pubkey,
    fee_recipient: Pubkey,
    venue_market: Pubkey,
    quote_mint: Pubkey,
    base_mint: Pubkey,
    short_pool: Pubkey,
    active_hedge_market: Pubkey,
    quote_token_program: Pubkey,
    base_token_program: Pubkey,
    share_token_program: Pubkey,
    p: InitVaultParamsWire,
) -> Instruction {
    let (vault, _) = pda_vault(&quote_mint, &base_mint, p.vault_id);
    let (share_mint, _) = pda_vault_mint(&vault);
    let (quote_vault, _) = pda_vault_qvault(&vault);
    let (base_vault, _) = pda_vault_bvault(&vault);
    let (short_rcpt, _) = pda_vault_short_rcpt(&vault);
    let (hedge_vault, _) = pda_vault_hedge(&vault, &active_hedge_market);
    let (perp_pos, _) = pda_perp_position(&venue_market, &vault);
    let (lp_pos, _) = pda_lp_position(&venue_market, &vault);
    let (short_mint, _) = pda_short_mint(&short_pool);
    let (hedge_fail_mint, _) = pda_binary_fail_mint(&active_hedge_market);

    let mut data = Vec::with_capacity(80);
    data.push(4u8);
    data.extend_from_slice(&p.vault_id.to_le_bytes());
    data.push(p.strategy_kind);
    data.push(p.amm_mode);
    data.push(p.venue_kind);
    data.push(p.funding_mode);
    data.extend_from_slice(&p.hard_max_leverage_bps.to_le_bytes());
    data.extend_from_slice(&p.target_leverage_bps.to_le_bytes());
    data.extend_from_slice(&p.max_leverage_drift_bps.to_le_bytes());
    data.extend_from_slice(&p.funding_exit_bps_per_day.to_le_bytes());
    data.extend_from_slice(&p.funding_enter_bps_per_day.to_le_bytes());
    data.extend_from_slice(&p.max_oracle_staleness_secs.to_le_bytes());
    data.extend_from_slice(&p.min_rebalance_interval_secs.to_le_bytes());
    data.extend_from_slice(&p.hard_max_rebalance_slippage_bps.to_le_bytes());
    data.extend_from_slice(&p.hard_max_keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&p.hard_max_hedge_budget_bps.to_le_bytes());
    data.extend_from_slice(&p.reserve_buffer_bps.to_le_bytes());
    data.extend_from_slice(&p.max_delta_drift_bps.to_le_bytes());
    data.extend_from_slice(&p.target_delta_tol_bps.to_le_bytes());
    data.extend_from_slice(&p.idle_drift_bps.to_le_bytes());
    data.extend_from_slice(&p.clmm_range_width_bps.to_le_bytes());
    data.extend_from_slice(&p.perf_fee_bps.to_le_bytes());
    data.extend_from_slice(&p.mgmt_fee_bps.to_le_bytes());
    data.extend_from_slice(&p.withdraw_fee_bps.to_le_bytes());
    data.extend_from_slice(&p.keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&p.hedge_budget_bps.to_le_bytes());
    data.extend_from_slice(&p.max_oracle_conf_bps.to_le_bytes());
    data.extend_from_slice(&p.max_mark_deviation_bps.to_le_bytes());

    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new(authority, true),
            AccountMeta::new_readonly(fee_recipient, false),
            AccountMeta::new(vault, false),
            AccountMeta::new(share_mint, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new(base_vault, false),
            AccountMeta::new(short_rcpt, false),
            AccountMeta::new(hedge_vault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new_readonly(short_pool, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(lp_pos, false),
            AccountMeta::new_readonly(active_hedge_market, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(BLENDER_BINARY_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(base_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
            // Optional remaining accounts so init_vault eagerly initializes short_receipt_vault & hedge_token_vault
            AccountMeta::new_readonly(short_mint, false),
            AccountMeta::new_readonly(hedge_fail_mint, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_deposit(
    depositor: Pubkey,
    vault: Pubkey,
    share_mint: Pubkey,
    quote_vault: Pubkey,
    base_vault: Pubkey,
    quote_mint: Pubkey,
    depositor_quote: Pubkey,
    depositor_share: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    lp_pos: Pubkey,
    short_pool: Pubkey,
    short_rcpt: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    quote_in: u64,
    min_shares_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(5u8);
    data.extend_from_slice(&quote_in.to_le_bytes());
    data.extend_from_slice(&min_shares_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(depositor, true),
            AccountMeta::new(vault, false),
            AccountMeta::new(share_mint, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new_readonly(base_vault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(depositor_quote, false),
            AccountMeta::new(depositor_share, false),
            AccountMeta::new_readonly(venue_market, false),
            AccountMeta::new_readonly(perp_pos, false),
            AccountMeta::new_readonly(lp_pos, false),
            AccountMeta::new_readonly(short_pool, false),
            AccountMeta::new_readonly(short_rcpt, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_withdraw(
    withdrawer: Pubkey,
    vault: Pubkey,
    share_mint: Pubkey,
    quote_vault: Pubkey,
    base_vault: Pubkey,
    quote_mint: Pubkey,
    base_mint: Pubkey,
    withdrawer_quote: Pubkey,
    withdrawer_share: Pubkey,
    venue_market: Pubkey,
    venue_base_vault: Pubkey,
    venue_quote_vault: Pubkey,
    venue_perp_vault: Pubkey,
    perp_pos: Pubkey,
    lp_pos: Pubkey,
    short_pool: Pubkey,
    short_mint: Pubkey,
    short_qvault: Pubkey,
    short_perp_pos: Pubkey,
    short_rcpt: Pubkey,
    quote_token_program: Pubkey,
    base_token_program: Pubkey,
    share_token_program: Pubkey,
    shares_in: u64,
    min_quote_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(6u8);
    data.extend_from_slice(&shares_in.to_le_bytes());
    data.extend_from_slice(&min_quote_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(withdrawer, true),
            AccountMeta::new(vault, false),
            AccountMeta::new(share_mint, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new(base_vault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new(withdrawer_quote, false),
            AccountMeta::new(withdrawer_share, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(venue_base_vault, false),
            AccountMeta::new(venue_quote_vault, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(lp_pos, false),
            AccountMeta::new(short_pool, false),
            AccountMeta::new(short_mint, false),
            AccountMeta::new(short_qvault, false),
            AccountMeta::new(short_perp_pos, false),
            AccountMeta::new(short_rcpt, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(base_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_crank_rebalance(
    keeper: Pubkey,
    keeper_quote: Pubkey,
    vault: Pubkey,
    quote_vault: Pubkey,
    base_vault: Pubkey,
    quote_mint: Pubkey,
    base_mint: Pubkey,
    venue_market: Pubkey,
    venue_base_vault: Pubkey,
    venue_quote_vault: Pubkey,
    venue_perp_vault: Pubkey,
    perp_pos: Pubkey,
    lp_pos: Pubkey,
    short_pool: Pubkey,
    short_mint: Pubkey,
    short_qvault: Pubkey,
    short_perp_pos: Pubkey,
    short_rcpt: Pubkey,
    quote_token_program: Pubkey,
    base_token_program: Pubkey,
    share_token_program: Pubkey,
) -> Instruction {
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(keeper, true),
            AccountMeta::new(keeper_quote, false),
            AccountMeta::new(vault, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new(base_vault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(venue_base_vault, false),
            AccountMeta::new(venue_quote_vault, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(lp_pos, false),
            AccountMeta::new(short_pool, false),
            AccountMeta::new(short_mint, false),
            AccountMeta::new(short_qvault, false),
            AccountMeta::new(short_perp_pos, false),
            AccountMeta::new(short_rcpt, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(base_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data: vec![7u8],
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_buy_binary_hedge(
    caller: Pubkey,
    vault: Pubkey,
    quote_vault: Pubkey,
    quote_mint: Pubkey,
    hedge_token_vault: Pubkey,
    binary_market: Pubkey,
    binary_escrow: Pubkey,
    binary_pass_mint: Pubkey,
    binary_fail_mint: Pubkey,
    binary_amm_pass: Pubkey,
    binary_amm_fail: Pubkey,
    quote_token_program: Pubkey,
    collateral_amount: u64,
    min_hedge_tokens_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(8u8);
    data.extend_from_slice(&collateral_amount.to_le_bytes());
    data.extend_from_slice(&min_hedge_tokens_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(caller, true),
            AccountMeta::new(vault, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(hedge_token_vault, false),
            AccountMeta::new(binary_market, false),
            AccountMeta::new(binary_escrow, false),
            AccountMeta::new(binary_pass_mint, false),
            AccountMeta::new(binary_fail_mint, false),
            AccountMeta::new(binary_amm_pass, false),
            AccountMeta::new(binary_amm_fail, false),
            AccountMeta::new_readonly(BLENDER_BINARY_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_redeem_binary_hedge(
    caller: Pubkey,
    vault: Pubkey,
    quote_vault: Pubkey,
    quote_mint: Pubkey,
    hedge_token_vault: Pubkey,
    binary_market: Pubkey,
    binary_escrow: Pubkey,
    binary_winning_mint: Pubkey,
    quote_token_program: Pubkey,
) -> Instruction {
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(caller, true),
            AccountMeta::new(vault, false),
            AccountMeta::new(quote_vault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(hedge_token_vault, false),
            AccountMeta::new(binary_market, false),
            AccountMeta::new(binary_escrow, false),
            AccountMeta::new(binary_winning_mint, false),
            AccountMeta::new_readonly(BLENDER_BINARY_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data: vec![9u8],
    }
}

#[derive(Clone, Copy, Debug)]
pub struct UpdateVaultParamsWire {
    pub target_leverage_bps: u32,
    pub max_leverage_drift_bps: u32,
    pub reserve_buffer_bps: u16,
    pub max_delta_drift_bps: u16,
    pub target_delta_tol_bps: u16,
    pub idle_drift_bps: u16,
    pub clmm_range_width_bps: u16,
    pub keeper_bounty_bps: u16,
    pub hedge_budget_bps: u16,
    pub funding_mode: u8,
    pub funding_exit_bps_per_day: i32,
    pub funding_enter_bps_per_day: i32,
}

pub fn ix_vaults_update_params(
    authority: Pubkey,
    vault: Pubkey,
    p: UpdateVaultParamsWire,
) -> Instruction {
    let mut data = Vec::with_capacity(40);
    data.push(10u8);
    data.extend_from_slice(&p.target_leverage_bps.to_le_bytes());
    data.extend_from_slice(&p.max_leverage_drift_bps.to_le_bytes());
    data.extend_from_slice(&p.reserve_buffer_bps.to_le_bytes());
    data.extend_from_slice(&p.max_delta_drift_bps.to_le_bytes());
    data.extend_from_slice(&p.target_delta_tol_bps.to_le_bytes());
    data.extend_from_slice(&p.idle_drift_bps.to_le_bytes());
    data.extend_from_slice(&p.clmm_range_width_bps.to_le_bytes());
    data.extend_from_slice(&p.keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&p.hedge_budget_bps.to_le_bytes());
    data.push(p.funding_mode);
    data.extend_from_slice(&p.funding_exit_bps_per_day.to_le_bytes());
    data.extend_from_slice(&p.funding_enter_bps_per_day.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(authority, true),
            AccountMeta::new(vault, false),
        ],
        data,
    }
}

pub fn ix_vaults_set_deposits_paused(
    authority: Pubkey,
    vault: Pubkey,
    paused: bool,
) -> Instruction {
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(authority, true),
            AccountMeta::new(vault, false),
        ],
        data: vec![11u8, u8::from(paused)],
    }
}

pub fn ix_vaults_harvest_fees(
    caller: Pubkey,
    vault: Pubkey,
    share_mint: Pubkey,
    fee_recipient_share_account: Pubkey,
    share_token_program: Pubkey,
) -> Instruction {
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(caller, true),
            AccountMeta::new(vault, false),
            AccountMeta::new(share_mint, false),
            AccountMeta::new(fee_recipient_share_account, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data: vec![12u8],
    }
}

// ============================================================================
// Certified Lean-SVM Kernel (#[discrim = 0..3])
// ============================================================================

pub fn ix_kernel_compute_delta_split(state_acc: Pubkey, l_bps: u64, wb_bps: u64) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(0u8);
    data.extend_from_slice(&l_bps.to_le_bytes());
    data.extend_from_slice(&wb_bps.to_le_bytes());
    Instruction {
        program_id: BLENDER_KERNEL_ID,
        accounts: vec![AccountMeta::new(state_acc, false)],
        data,
    }
}

pub fn ix_kernel_deposit_shares(state_acc: Pubkey, assets: u64) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(1u8);
    data.extend_from_slice(&assets.to_le_bytes());
    Instruction {
        program_id: BLENDER_KERNEL_ID,
        accounts: vec![AccountMeta::new(state_acc, false)],
        data,
    }
}

pub fn ix_kernel_redeem_shares(state_acc: Pubkey, shares: u64) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(2u8);
    data.extend_from_slice(&shares.to_le_bytes());
    Instruction {
        program_id: BLENDER_KERNEL_ID,
        accounts: vec![AccountMeta::new(state_acc, false)],
        data,
    }
}

pub fn ix_kernel_binary_mint_pair(state_acc: Pubkey, amount: u64) -> Instruction {
    let mut data = Vec::with_capacity(9);
    data.push(3u8);
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: BLENDER_KERNEL_ID,
        accounts: vec![AccountMeta::new(state_acc, false)],
        data,
    }
}

// ============================================================================
// Additive: Tokenized Levered LONG Pool (`bLONG-Lx`, #[discrim = 13..16])
// ============================================================================

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_init_long_pool(
    authority: Pubkey,
    venue_market: Pubkey,
    quote_mint: Pubkey,
    base_mint: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    pool_id: u64,
    venue_kind: u8,
    target_leverage_bps: u32,
    hard_max_leverage_bps: u32,
    rebalance_drift_bps: u32,
    hard_max_slippage_bps: u16,
    hard_max_keeper_bounty_bps: u16,
    keeper_bounty_bps: u16,
    min_rebalance_interval_secs: u32,
    max_oracle_staleness_secs: u32,
    max_oracle_conf_bps: u16,
) -> Instruction {
    let (long_pool, _) = pda_long_pool(&quote_mint, &base_mint, pool_id);
    let (long_mint, _) = pda_long_mint(&long_pool);
    let (long_qvault, _) = pda_long_qvault(&long_pool);
    let (perp_pos, _) = pda_perp_position(&venue_market, &long_pool);

    let mut data = Vec::with_capacity(48);
    data.push(13u8);
    data.extend_from_slice(&pool_id.to_le_bytes());
    data.push(venue_kind);
    data.extend_from_slice(&target_leverage_bps.to_le_bytes());
    data.extend_from_slice(&hard_max_leverage_bps.to_le_bytes());
    data.extend_from_slice(&rebalance_drift_bps.to_le_bytes());
    data.extend_from_slice(&hard_max_slippage_bps.to_le_bytes());
    data.extend_from_slice(&hard_max_keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&keeper_bounty_bps.to_le_bytes());
    data.extend_from_slice(&min_rebalance_interval_secs.to_le_bytes());
    data.extend_from_slice(&max_oracle_staleness_secs.to_le_bytes());
    data.extend_from_slice(&max_oracle_conf_bps.to_le_bytes());

    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new(authority, true),
            AccountMeta::new(long_pool, false),
            AccountMeta::new(long_mint, false),
            AccountMeta::new(long_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new_readonly(base_mint, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_mint_long_receipt(
    depositor: Pubkey,
    long_pool: Pubkey,
    long_mint: Pubkey,
    long_qvault: Pubkey,
    quote_mint: Pubkey,
    depositor_quote: Pubkey,
    depositor_long_share: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    venue_perp_vault: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    quote_in: u64,
    min_shares_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(14u8);
    data.extend_from_slice(&quote_in.to_le_bytes());
    data.extend_from_slice(&min_shares_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(depositor, true),
            AccountMeta::new(long_pool, false),
            AccountMeta::new(long_mint, false),
            AccountMeta::new(long_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(depositor_quote, false),
            AccountMeta::new(depositor_long_share, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_burn_long_receipt(
    withdrawer: Pubkey,
    long_pool: Pubkey,
    long_mint: Pubkey,
    long_qvault: Pubkey,
    quote_mint: Pubkey,
    withdrawer_quote: Pubkey,
    withdrawer_long_share: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    venue_perp_vault: Pubkey,
    quote_token_program: Pubkey,
    share_token_program: Pubkey,
    shares_in: u64,
    min_quote_out: u64,
) -> Instruction {
    let mut data = Vec::with_capacity(17);
    data.push(15u8);
    data.extend_from_slice(&shares_in.to_le_bytes());
    data.extend_from_slice(&min_quote_out.to_le_bytes());
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(withdrawer, true),
            AccountMeta::new(long_pool, false),
            AccountMeta::new(long_mint, false),
            AccountMeta::new(long_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(withdrawer_quote, false),
            AccountMeta::new(withdrawer_long_share, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
            AccountMeta::new_readonly(share_token_program, false),
        ],
        data,
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_vaults_crank_rebalance_long(
    keeper: Pubkey,
    keeper_quote: Pubkey,
    long_pool: Pubkey,
    long_qvault: Pubkey,
    quote_mint: Pubkey,
    venue_market: Pubkey,
    perp_pos: Pubkey,
    venue_perp_vault: Pubkey,
    quote_token_program: Pubkey,
) -> Instruction {
    Instruction {
        program_id: BLENDER_VAULTS_ID,
        accounts: vec![
            AccountMeta::new_readonly(keeper, true),
            AccountMeta::new(keeper_quote, false),
            AccountMeta::new(long_pool, false),
            AccountMeta::new(long_qvault, false),
            AccountMeta::new_readonly(quote_mint, false),
            AccountMeta::new(venue_market, false),
            AccountMeta::new(perp_pos, false),
            AccountMeta::new(venue_perp_vault, false),
            AccountMeta::new_readonly(BLENDER_VENUE_ID, false),
            AccountMeta::new_readonly(quote_token_program, false),
        ],
        data: vec![16u8],
    }
}

// ============================================================================
// Additive: Permissionless Any-Mint Lending Banks (`VenueBank`, #[discrim = 13..18])
// ============================================================================

#[allow(clippy::too_many_arguments)]
pub fn ix_venue_init_bank(
    payer: Pubkey,
    mint: Pubkey,
    token_program: Pubkey,
    base_rate_bps: u16,
    slope_rate_bps: u16,
    max_utilization_bps: u16,
    collateral_weight_bps: u16,
) -> Instruction {
    let (bank, _) = pda_venue_bank(&mint);
    let (vault, _) = pda_venue_bank_vault(&bank);
    let mut data = Vec::with_capacity(9);
    data.push(13u8);
    data.extend_from_slice(&base_rate_bps.to_le_bytes());
    data.extend_from_slice(&slope_rate_bps.to_le_bytes());
    data.extend_from_slice(&max_utilization_bps.to_le_bytes());
    data.extend_from_slice(&collateral_weight_bps.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new(payer, true),
            AccountMeta::new(bank, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new(vault, false),
            AccountMeta::new_readonly(token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data,
    }
}

pub fn ix_venue_init_bank_position(payer: Pubkey, owner: Pubkey, mint: Pubkey) -> Instruction {
    let (bank, _) = pda_venue_bank(&mint);
    let (pos, _) = pda_bank_position(&bank, &owner);
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new(payer, true),
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new_readonly(bank, false),
            AccountMeta::new(pos, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        data: vec![18u8],
    }
}

pub fn ix_venue_bank_action(
    discrim: u8,
    owner: Pubkey,
    mint: Pubkey,
    owner_token_account: Pubkey,
    token_program: Pubkey,
    amount: u64,
) -> Instruction {
    let (bank, _) = pda_venue_bank(&mint);
    let (vault, _) = pda_venue_bank_vault(&bank);
    let (pos, _) = pda_bank_position(&bank, &owner);
    let mut data = Vec::with_capacity(9);
    data.push(discrim);
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: BLENDER_VENUE_ID,
        accounts: vec![
            AccountMeta::new_readonly(owner, true),
            AccountMeta::new(bank, false),
            AccountMeta::new(pos, false),
            AccountMeta::new(vault, false),
            AccountMeta::new(owner_token_account, false),
            AccountMeta::new_readonly(mint, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        data,
    }
}
