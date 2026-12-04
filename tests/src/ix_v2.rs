//! Instruction builders for the `blender_binary` v2 instructions (`#[discrim = 11..31]`).
//! Account order = field order of the `#[derive(Accounts)]` structs; data = discriminator
//! byte followed by the Borsh-encoded arguments.

use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;

use crate::world::{CASH_MINT, EVENT_AUTHORITY, PREDICT_ID, SPLIT_EXTRA};
use crate::{
    pda_binary_amm_fail, pda_binary_amm_pass, pda_binary_fail_mint, pda_binary_market,
    pda_binary_pass_mint, BLENDER_BINARY_ID, SYSTEM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
};

pub fn pda_ext(market: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"binary_ext", market.as_ref()], &BLENDER_BINARY_ID).0
}

pub fn pda_lp_mint(market: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"binary_lp", market.as_ref()], &BLENDER_BINARY_ID).0
}

pub fn pda_order(market: &Pubkey, taker: &Pubkey, nonce: u64) -> Pubkey {
    Pubkey::find_program_address(
        &[b"binary_order", market.as_ref(), taker.as_ref(), &nonce.to_le_bytes()],
        &BLENDER_BINARY_ID,
    )
    .0
}

#[derive(Clone, Copy, Debug)]
pub struct ExtParams {
    pub quoter: Pubkey,
    pub fee_recipient: Pubkey,
    pub bump_slots: u16,
    pub order_ttl_slots: u16,
    pub taker_cap_per_slot: u64,
    pub protocol_fee_share_bps: u16,
}

impl ExtParams {
    pub fn plain(quoter: Pubkey) -> Self {
        Self {
            quoter,
            fee_recipient: quoter,
            bump_slots: 0,
            order_ttl_slots: 0,
            taker_cap_per_slot: 0,
            protocol_fee_share_bps: 0,
        }
    }

    pub fn encode(&self, out: &mut Vec<u8>) {
        out.extend_from_slice(self.quoter.as_ref());
        out.extend_from_slice(self.fee_recipient.as_ref());
        out.extend_from_slice(&self.bump_slots.to_le_bytes());
        out.extend_from_slice(&self.order_ttl_slots.to_le_bytes());
        out.extend_from_slice(&self.taker_cap_per_slot.to_le_bytes());
        out.extend_from_slice(&self.protocol_fee_share_bps.to_le_bytes());
    }
}

fn ix(accounts: Vec<AccountMeta>, data: Vec<u8>) -> Instruction {
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts,
        data,
    }
}

// ------------------------------------------------------------------ settlement ----

pub fn ix_decide_authority_split(decider: Pubkey, market: Pubkey, bps: u16, rem: &[Pubkey]) -> Instruction {
    let mut a = vec![AccountMeta::new_readonly(decider, true), AccountMeta::new(market, false)];
    a.extend(rem.iter().map(|k| AccountMeta::new_readonly(*k, false)));
    let mut d = vec![11u8];
    d.extend_from_slice(&bps.to_le_bytes());
    ix(a, d)
}

pub fn ix_void_market(market: Pubkey, rem: &[Pubkey]) -> Instruction {
    let mut a = vec![AccountMeta::new(market, false)];
    a.extend(rem.iter().map(|k| AccountMeta::new_readonly(*k, false)));
    ix(a, vec![12u8])
}

pub fn ix_extend_decide_window(decider: Pubkey, market: Pubkey, new_end: u64) -> Instruction {
    let mut d = vec![13u8];
    d.extend_from_slice(&new_end.to_le_bytes());
    ix(vec![AccountMeta::new_readonly(decider, true), AccountMeta::new(market, false)], d)
}

// ------------------------------------------------------------------------- ext ----

pub fn ix_init_market_ext(creator: Pubkey, market: Pubkey, token_program: Pubkey, p: &ExtParams) -> Instruction {
    let mut d = vec![14u8];
    p.encode(&mut d);
    ix(
        vec![
            AccountMeta::new(creator, true),
            AccountMeta::new(market, false),
            AccountMeta::new(pda_ext(&market), false),
            AccountMeta::new(pda_lp_mint(&market), false),
            AccountMeta::new_readonly(token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        d,
    )
}

pub fn ix_update_market_ext(creator: Pubkey, market: Pubkey, p: &ExtParams) -> Instruction {
    let mut d = vec![15u8];
    p.encode(&mut d);
    ix(
        vec![
            AccountMeta::new_readonly(creator, true),
            AccountMeta::new_readonly(market, false),
            AccountMeta::new(pda_ext(&market), false),
        ],
        d,
    )
}

/// Accounts of `LiquidityV2` (seed_amm_v2 / deposit_liquidity / withdraw_liquidity).
#[derive(Clone, Copy, Debug)]
pub struct LpAccounts {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub owner_pass: Pubkey,
    pub owner_fail: Pubkey,
    pub owner_lp: Pubkey,
    pub token_program: Pubkey,
}

impl LpAccounts {
    fn metas(&self) -> Vec<AccountMeta> {
        let m = self.market;
        vec![
            AccountMeta::new_readonly(self.owner, true),
            AccountMeta::new(m, false),
            AccountMeta::new(pda_ext(&m), false),
            AccountMeta::new_readonly(pda_binary_pass_mint(&m).0, false),
            AccountMeta::new_readonly(pda_binary_fail_mint(&m).0, false),
            AccountMeta::new(pda_binary_amm_pass(&m).0, false),
            AccountMeta::new(pda_binary_amm_fail(&m).0, false),
            AccountMeta::new(self.owner_pass, false),
            AccountMeta::new(self.owner_fail, false),
            AccountMeta::new(pda_lp_mint(&m), false),
            AccountMeta::new(self.owner_lp, false),
            AccountMeta::new_readonly(self.token_program, false),
        ]
    }
}

pub fn ix_seed_amm_v2(a: &LpAccounts, pairs: u64, p_bps: u16) -> Instruction {
    let mut d = vec![16u8];
    d.extend_from_slice(&pairs.to_le_bytes());
    d.extend_from_slice(&p_bps.to_le_bytes());
    ix(a.metas(), d)
}

pub fn ix_deposit_liquidity(a: &LpAccounts, max_pass: u64, max_fail: u64, min_shares: u64) -> Instruction {
    let mut d = vec![17u8];
    d.extend_from_slice(&max_pass.to_le_bytes());
    d.extend_from_slice(&max_fail.to_le_bytes());
    d.extend_from_slice(&min_shares.to_le_bytes());
    ix(a.metas(), d)
}

pub fn ix_withdraw_liquidity(a: &LpAccounts, shares: u64, min_pass: u64, min_fail: u64) -> Instruction {
    let mut d = vec![18u8];
    d.extend_from_slice(&shares.to_le_bytes());
    d.extend_from_slice(&min_pass.to_le_bytes());
    d.extend_from_slice(&min_fail.to_le_bytes());
    ix(a.metas(), d)
}

pub fn ix_sync_liquidity(market: Pubkey) -> Instruction {
    ix(
        vec![AccountMeta::new(market, false), AccountMeta::new_readonly(pda_ext(&market), false)],
        vec![19u8],
    )
}

pub fn ix_sweep_fees(market: Pubkey, recipient_pass: Pubkey, recipient_fail: Pubkey, token_program: Pubkey) -> Instruction {
    let m = market;
    ix(
        vec![
            AccountMeta::new(m, false),
            AccountMeta::new(pda_ext(&m), false),
            AccountMeta::new_readonly(pda_binary_pass_mint(&m).0, false),
            AccountMeta::new_readonly(pda_binary_fail_mint(&m).0, false),
            AccountMeta::new(pda_binary_amm_pass(&m).0, false),
            AccountMeta::new(pda_binary_amm_fail(&m).0, false),
            AccountMeta::new(recipient_pass, false),
            AccountMeta::new(recipient_fail, false),
            AccountMeta::new_readonly(token_program, false),
        ],
        vec![20u8],
    )
}

// ---------------------------------------------------------------------- swaps ----

#[allow(clippy::too_many_arguments)]
pub fn ix_swap_v2(
    trader: Pubkey,
    market: Pubkey,
    trader_in: Pubkey,
    trader_out: Pubkey,
    token_program: Pubkey,
    world_market: Pubkey,
    amount_in: u64,
    pass_in: bool,
    min_out: u64,
) -> Instruction {
    let m = market;
    let mut d = vec![21u8];
    d.extend_from_slice(&amount_in.to_le_bytes());
    d.push(u8::from(pass_in));
    d.extend_from_slice(&min_out.to_le_bytes());
    ix(
        vec![
            AccountMeta::new_readonly(trader, true),
            AccountMeta::new(m, false),
            AccountMeta::new(pda_ext(&m), false),
            AccountMeta::new_readonly(pda_binary_pass_mint(&m).0, false),
            AccountMeta::new_readonly(pda_binary_fail_mint(&m).0, false),
            AccountMeta::new(pda_binary_amm_pass(&m).0, false),
            AccountMeta::new(pda_binary_amm_fail(&m).0, false),
            AccountMeta::new(trader_in, false),
            AccountMeta::new(trader_out, false),
            AccountMeta::new_readonly(token_program, false),
            AccountMeta::new_readonly(world_market, false),
        ],
        d,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn ix_commit_swap(
    taker: Pubkey,
    market: Pubkey,
    nonce: u64,
    taker_in: Pubkey,
    dest: Pubkey,
    token_program: Pubkey,
    world_market: Pubkey,
    amount_in: u64,
    pass_in: bool,
    min_out: u64,
) -> Instruction {
    let m = market;
    let (in_mint, vault_in) = if pass_in {
        (pda_binary_pass_mint(&m).0, pda_binary_amm_pass(&m).0)
    } else {
        (pda_binary_fail_mint(&m).0, pda_binary_amm_fail(&m).0)
    };
    let mut d = vec![22u8];
    d.extend_from_slice(&nonce.to_le_bytes());
    d.extend_from_slice(&amount_in.to_le_bytes());
    d.push(u8::from(pass_in));
    d.extend_from_slice(&min_out.to_le_bytes());
    ix(
        vec![
            AccountMeta::new(taker, true),
            AccountMeta::new_readonly(m, false),
            AccountMeta::new(pda_ext(&m), false),
            AccountMeta::new(pda_order(&m, &taker, nonce), false),
            AccountMeta::new_readonly(in_mint, false),
            AccountMeta::new(vault_in, false),
            AccountMeta::new(taker_in, false),
            AccountMeta::new_readonly(dest, false),
            AccountMeta::new_readonly(token_program, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
            AccountMeta::new_readonly(world_market, false),
        ],
        d,
    )
}

#[allow(clippy::too_many_arguments)]
fn settle_order_ix(
    disc: u8,
    actor: Pubkey,
    market: Pubkey,
    taker: Pubkey,
    nonce: u64,
    source: Pubkey,
    dest: Pubkey,
    token_program: Pubkey,
    world_market: Pubkey,
) -> Instruction {
    let m = market;
    ix(
        vec![
            AccountMeta::new_readonly(actor, true),
            AccountMeta::new(m, false),
            AccountMeta::new(pda_ext(&m), false),
            AccountMeta::new(pda_order(&m, &taker, nonce), false),
            AccountMeta::new(taker, false),
            AccountMeta::new_readonly(pda_binary_pass_mint(&m).0, false),
            AccountMeta::new_readonly(pda_binary_fail_mint(&m).0, false),
            AccountMeta::new(pda_binary_amm_pass(&m).0, false),
            AccountMeta::new(pda_binary_amm_fail(&m).0, false),
            AccountMeta::new(source, false),
            AccountMeta::new(dest, false),
            AccountMeta::new_readonly(token_program, false),
            AccountMeta::new_readonly(world_market, false),
        ],
        vec![disc],
    )
}

#[allow(clippy::too_many_arguments)]
pub fn ix_execute_swap(actor: Pubkey, market: Pubkey, taker: Pubkey, nonce: u64, source: Pubkey, dest: Pubkey, token_program: Pubkey, world_market: Pubkey) -> Instruction {
    settle_order_ix(23, actor, market, taker, nonce, source, dest, token_program, world_market)
}

#[allow(clippy::too_many_arguments)]
pub fn ix_cancel_swap(actor: Pubkey, market: Pubkey, taker: Pubkey, nonce: u64, source: Pubkey, dest: Pubkey, token_program: Pubkey, world_market: Pubkey) -> Instruction {
    settle_order_ix(24, actor, market, taker, nonce, source, dest, token_program, world_market)
}

// ---------------------------------------------------------------------- World ----

pub fn world_ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    crate::world::ata(owner, mint, &TOKEN_2022_PROGRAM_ID)
}

#[derive(Clone, Copy, Debug)]
pub struct WorldLink {
    pub world_market: Pubkey,
    pub world_group: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub vault: Pubkey,
}

/// Slot schedule of a World-backed market: trading until `mint_end_slot`, World expected to
/// resolve by `expected_resolution_slot`, fallback from `expected_resolution_slot +
/// fallback_grace_slots`, decider fallback until `decide_end_slot`, void after it.
#[derive(Clone, Copy, Debug)]
pub struct WorldSchedule {
    pub mint_end_slot: u64,
    pub expected_resolution_slot: u64,
    pub fallback_grace_slots: u64,
    pub decide_end_slot: u64,
    pub expiry_ts: i64,
}

impl WorldSchedule {
    pub fn fallback_slot(&self) -> u64 {
        self.expected_resolution_slot + self.fallback_grace_slots
    }
}

#[allow(clippy::too_many_arguments)]
pub fn ix_init_world_market(
    creator: Pubkey,
    decider: Pubkey,
    market_id: u64,
    link: &WorldLink,
    unit: u64,
    sched: &WorldSchedule,
    fee_bps: u16,
    p: &ExtParams,
) -> Instruction {
    let (m, _) = pda_binary_market(market_id);
    let mut d = vec![25u8];
    d.extend_from_slice(&market_id.to_le_bytes());
    d.extend_from_slice(&unit.to_le_bytes());
    d.extend_from_slice(&sched.mint_end_slot.to_le_bytes());
    d.extend_from_slice(&sched.decide_end_slot.to_le_bytes());
    d.extend_from_slice(&sched.expiry_ts.to_le_bytes());
    d.extend_from_slice(&fee_bps.to_le_bytes());
    d.extend_from_slice(&sched.expected_resolution_slot.to_le_bytes());
    d.extend_from_slice(&sched.fallback_grace_slots.to_le_bytes());
    p.encode(&mut d);
    ix(
        vec![
            AccountMeta::new(creator, true),
            AccountMeta::new_readonly(decider, false),
            AccountMeta::new_readonly(CASH_MINT, false),
            AccountMeta::new(m, false),
            AccountMeta::new_readonly(world_ata(&m, &CASH_MINT), false),
            AccountMeta::new(pda_binary_pass_mint(&m).0, false),
            AccountMeta::new(pda_binary_fail_mint(&m).0, false),
            AccountMeta::new(pda_binary_amm_pass(&m).0, false),
            AccountMeta::new(pda_binary_amm_fail(&m).0, false),
            AccountMeta::new(pda_ext(&m), false),
            AccountMeta::new(pda_lp_mint(&m), false),
            AccountMeta::new_readonly(link.world_market, false),
            AccountMeta::new_readonly(link.world_group, false),
            AccountMeta::new_readonly(link.yes_mint, false),
            AccountMeta::new_readonly(link.no_mint, false),
            AccountMeta::new_readonly(world_ata(&m, &link.yes_mint), false),
            AccountMeta::new_readonly(world_ata(&m, &link.no_mint), false),
            AccountMeta::new_readonly(TOKEN_2022_PROGRAM_ID, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        d,
    )
}

pub fn ix_init_world_settings(payer: Pubkey, market: Pubkey) -> Instruction {
    ix(
        vec![
            AccountMeta::new(payer, true),
            AccountMeta::new_readonly(market, false),
            AccountMeta::new_readonly(PREDICT_ID, false),
            AccountMeta::new(crate::world::user_settings_pda(&market), false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
        ],
        vec![26u8],
    )
}

/// `WorldSets` accounts; `extra` is `SPLIT_EXTRA` (signing) for split, the event authority
/// for merge and settle.
#[derive(Clone, Copy, Debug)]
pub struct WorldSetsAccounts {
    pub user: Pubkey,
    pub market: Pubkey,
    pub user_cash: Pubkey,
    pub user_pass: Pubkey,
    pub user_fail: Pubkey,
    pub link: WorldLink,
}

impl WorldSetsAccounts {
    fn metas(&self, extra: Pubkey, extra_signs: bool) -> Vec<AccountMeta> {
        let m = self.market;
        vec![
            AccountMeta::new_readonly(self.user, true),
            AccountMeta::new(m, false),
            AccountMeta::new_readonly(pda_ext(&m), false),
            AccountMeta::new_readonly(CASH_MINT, false),
            AccountMeta::new(world_ata(&m, &CASH_MINT), false),
            AccountMeta::new(self.user_cash, false),
            AccountMeta::new(pda_binary_pass_mint(&m).0, false),
            AccountMeta::new(pda_binary_fail_mint(&m).0, false),
            AccountMeta::new(self.user_pass, false),
            AccountMeta::new(self.user_fail, false),
            AccountMeta::new_readonly(TOKEN_2022_PROGRAM_ID, false),
            AccountMeta::new_readonly(PREDICT_ID, false),
            AccountMeta::new(self.link.world_market, false),
            AccountMeta::new_readonly(self.link.world_group, false),
            AccountMeta::new(self.link.yes_mint, false),
            AccountMeta::new(self.link.no_mint, false),
            AccountMeta::new(self.link.vault, false),
            AccountMeta::new(world_ata(&m, &self.link.yes_mint), false),
            AccountMeta::new(world_ata(&m, &self.link.no_mint), false),
            AccountMeta::new_readonly(extra, extra_signs),
        ]
    }
}

pub fn ix_split_mint_world(a: &WorldSetsAccounts, pairs: u64, extra_signs: bool) -> Instruction {
    let mut d = vec![27u8];
    d.extend_from_slice(&pairs.to_le_bytes());
    ix(a.metas(SPLIT_EXTRA, extra_signs), d)
}

pub fn ix_merge_burn_world(a: &WorldSetsAccounts, pairs: u64) -> Instruction {
    let mut d = vec![28u8];
    d.extend_from_slice(&pairs.to_le_bytes());
    ix(a.metas(EVENT_AUTHORITY, false), d)
}

pub fn ix_settle_world(a: &WorldSetsAccounts) -> Instruction {
    ix(a.metas(EVENT_AUTHORITY, false), vec![31u8])
}

#[allow(clippy::too_many_arguments)]
fn wrap_ix(disc: u8, user: Pubkey, market: Pubkey, link: &WorldLink, user_world: Pubkey, user_outcome: Pubkey, amount: u64, is_yes: bool) -> Instruction {
    let m = market;
    let (wmint, omint) = if is_yes {
        (link.yes_mint, pda_binary_pass_mint(&m).0)
    } else {
        (link.no_mint, pda_binary_fail_mint(&m).0)
    };
    let mut d = vec![disc];
    d.extend_from_slice(&amount.to_le_bytes());
    d.push(u8::from(is_yes));
    ix(
        vec![
            AccountMeta::new_readonly(user, true),
            AccountMeta::new(m, false),
            AccountMeta::new_readonly(pda_ext(&m), false),
            AccountMeta::new_readonly(link.world_market, false),
            AccountMeta::new_readonly(wmint, false),
            AccountMeta::new(user_world, false),
            AccountMeta::new(world_ata(&m, &wmint), false),
            AccountMeta::new(omint, false),
            AccountMeta::new(user_outcome, false),
            AccountMeta::new_readonly(TOKEN_2022_PROGRAM_ID, false),
        ],
        d,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn ix_wrap_world(user: Pubkey, market: Pubkey, link: &WorldLink, user_world: Pubkey, user_outcome: Pubkey, amount: u64, is_yes: bool) -> Instruction {
    wrap_ix(29, user, market, link, user_world, user_outcome, amount, is_yes)
}

#[allow(clippy::too_many_arguments)]
pub fn ix_unwrap_world(user: Pubkey, market: Pubkey, link: &WorldLink, user_world: Pubkey, user_outcome: Pubkey, amount: u64, is_yes: bool) -> Instruction {
    wrap_ix(30, user, market, link, user_world, user_outcome, amount, is_yes)
}

// ------------------------------------------------------------------- pod mirrors ----

/// Mirror of `blender_binary::state::MarketExt` (464 bytes after the discriminator).
#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct MarketExtPod {
    pub market: [u8; 32],
    pub lp_mint: [u8; 32],
    pub quoter: [u8; 32],
    pub fee_recipient: [u8; 32],
    pub world_market: [u8; 32],
    pub world_group: [u8; 32],
    pub world_vault: [u8; 32],
    pub world_yes_mint: [u8; 32],
    pub world_no_mint: [u8; 32],
    pub yes_escrow: [u8; 32],
    pub no_escrow: [u8; 32],
    pub l0: u64,
    pub decay_span_secs: u64,
    pub protocol_fee_pass: u64,
    pub protocol_fee_fail: u64,
    pub pending_pass: u64,
    pub pending_fail: u64,
    pub taker_cap_per_slot: u64,
    pub cap_slot: u64,
    pub cap_used: u64,
    pub lp_fees_pass: u64,
    pub lp_fees_fail: u64,
    pub world_fallback_slot: u64,
    pub bump_slots: u16,
    pub order_ttl_slots: u16,
    pub protocol_fee_share_bps: u16,
    pub world_kind: u8,
    pub bump: u8,
    pub lp_mint_bump: u8,
    pub _pad: [u8; 7],
}
const _: () = assert!(core::mem::size_of::<MarketExtPod>() == 464);

/// `BinaryMarket::_pad` decoding (payout bps, flags, extensions used).
pub fn payout_pass_bps(m: &crate::BinaryMarketPod) -> u16 {
    u16::from_le_bytes([m._pad[0], m._pad[1]])
}
pub fn has_ext(m: &crate::BinaryMarketPod) -> bool {
    m._pad[2] & 1 != 0
}
pub fn extensions_used(m: &crate::BinaryMarketPod) -> u8 {
    m._pad[3]
}

/// Pool PASS price in bps (float) from a market mirror.
pub fn pool_price_bps(m: &crate::BinaryMarketPod) -> f64 {
    blender_math::gaussian_pm_amm_prob_pass_wad(m.amm_pass_reserve, m.amm_fail_reserve, m.amm_liquidity_l)
        .unwrap() as f64
        / 1e5
}

/// `redeem_settled` (discriminator 9) for a World-backed market: the legacy account list plus
/// the other outcome mint as remaining account 0 (pro-rata check against the CASH escrow).
#[allow(clippy::too_many_arguments)]
pub fn ix_redeem_settled_world(
    holder: Pubkey,
    market: Pubkey,
    redeemed_mint: Pubkey,
    other_mint: Pubkey,
    holder_outcome: Pubkey,
    holder_cash: Pubkey,
    amount: u64,
) -> Instruction {
    let mut ix = crate::ix::ix_binary_redeem_settled(
        holder,
        market,
        CASH_MINT,
        world_ata(&market, &CASH_MINT),
        redeemed_mint,
        holder_outcome,
        holder_cash,
        TOKEN_2022_PROGRAM_ID,
        amount,
    );
    ix.accounts.push(AccountMeta::new_readonly(other_mint, false));
    ix
}
