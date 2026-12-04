//! World (`prediCt`) facts shared by the on-chain program and the host tests.
//!
//! Everything here was read from mainnet (program bytes, live `Market` accounts, decoded
//! transactions) and re-checked in LiteSVM against the deployed `prediCt` ELF
//! (`tests/fixtures/world/prediCt.so`, `tests/tests/world_predict_verify.rs`). The program
//! builds its CPIs from the `*Accounts::ordered()` rosters below and the tests build their
//! instructions from the same rosters, so a roster that the real program rejects fails a test.
//!
//! Byte offsets include the 8-byte Anchor discriminator.

use crate::{MathError, MathResult, BPS};

/// `prediCtPZCttYMvm2W3PtxmMxLmT1dtN7riU6Cxh6tM`
pub const PREDICT_PROGRAM_ID: [u8; 32] = [
    12, 66, 111, 167, 187, 132, 205, 251, 8, 199, 2, 20, 181, 90, 119, 7, 110, 251, 236, 101, 196,
    181, 95, 131, 249, 20, 238, 247, 42, 185, 141, 166,
];
/// `DDucv2DeUsTsg1rfAcWAnUSUVpqfdHEzxX66ARB2JYVg`: creator and resolver of World's own markets.
pub const WORLD_OPERATOR: [u8; 32] = [
    181, 154, 181, 165, 102, 176, 51, 82, 31, 74, 126, 197, 85, 109, 149, 88, 241, 17, 42, 19, 6,
    130, 88, 212, 98, 55, 160, 159, 54, 4, 155, 83,
];
/// `CASHx9KJUStyftLFWGvEVf59SGeG9sh5FfcnZMVPCASH` (Token-2022, 6 dp, Bridge-controlled).
pub const WORLD_CASH_MINT: [u8; 32] = [
    165, 219, 97, 170, 241, 86, 157, 167, 18, 52, 204, 0, 28, 18, 48, 18, 233, 131, 17, 103, 132,
    239, 158, 217, 88, 235, 82, 95, 25, 250, 136, 150,
];
/// `3szuQmavzLtzPitk9LbuUtcRd6W3299f7zNGNKD5vK82` = PDA `["__event_authority"]` of `prediCt`.
pub const WORLD_EVENT_AUTHORITY: [u8; 32] = [
    42, 199, 226, 217, 195, 95, 241, 228, 71, 187, 175, 158, 1, 112, 52, 209, 207, 117, 205, 155,
    32, 239, 127, 31, 199, 152, 12, 49, 207, 150, 98, 39,
];
/// `8xeaWCsJYxRoudEZGJWURdfrtFhLYZz9b4iHJnW5tb3d`: read-only 12th account of every `split`
/// observed on mainnet (476 of 476, three different callers); a system-owned account with no
/// data. See `tests/tests/world_predict_verify.rs` for what the program checks about it.
pub const WORLD_SPLIT_EXTRA: [u8; 32] = [
    118, 67, 61, 254, 126, 238, 253, 42, 29, 49, 254, 10, 29, 68, 229, 70, 53, 8, 52, 153, 130,
    154, 89, 218, 42, 21, 152, 40, 19, 198, 222, 120,
];

pub const USER_SETTINGS_SEED: &[u8] = b"user_settings";
pub const EVENT_AUTHORITY_SEED: &[u8] = b"__event_authority";

// ---------------------------------------------------------------- account layouts ----

pub const MARKET_DISC: [u8; 8] = [0xdb, 0xbe, 0xd5, 0x37, 0x00, 0xe3, 0xc6, 0x9a];
pub const GROUP_DISC: [u8; 8] = [0xd1, 0xf9, 0xd0, 0x3f, 0xb6, 0x59, 0xba, 0xfe];
pub const USER_SETTINGS_DISC: [u8; 8] = [0x93, 0xe5, 0x78, 0x38, 0x9e, 0x56, 0x4d, 0xd1];

pub const MARKET_LEN: usize = 320;
pub const MARKET_AUTHORITY_OFF: usize = 8;
pub const MARKET_SETTLEMENT_MINT_OFF: usize = 40;
pub const MARKET_YES_MINT_OFF: usize = 72;
pub const MARKET_NO_MINT_OFF: usize = 104;
pub const MARKET_VAULT_OFF: usize = 136;
pub const MARKET_ID_OFF: usize = 168;
pub const MARKET_DETERMINED_AT_SLOT_OFF: usize = 176;
pub const MARKET_YES_VALUE_OFF: usize = 184;
pub const MARKET_YES_VALUE_INDICATIVE_OFF: usize = 186;
pub const MARKET_DISPUTE_WINDOW_OFF: usize = 200;
/// `yes_redemption_value_indicative` when no indicative value is posted.
pub const INDICATIVE_NONE: u16 = u16::MAX;

pub const GROUP_VAULT_OFF: usize = 72;
pub const GROUP_MEMBER_COUNT_OFF: usize = 119;
pub const GROUP_MEMBERS_OFF: usize = 123;
pub const GROUP_MEMBER_STRIDE: usize = 36;

pub const USER_SETTINGS_LEN: usize = 113;
pub const USER_SETTINGS_USER_OFF: usize = 8;
pub const USER_SETTINGS_AUTO_REDEEM_DISABLED_OFF: usize = 40;
pub const USER_SETTINGS_PAYOUT_RECEIVER_OFF: usize = 41;

// ---------------------------------------------------------------- discriminators ----
// sha256("global:<name>")[..8], every one seen in decoded mainnet transactions.

pub const IX_SPLIT: [u8; 8] = [0x7c, 0xbd, 0x1b, 0x2b, 0xd8, 0x28, 0x93, 0x42];
pub const IX_MERGE: [u8; 8] = [0x94, 0x8d, 0xec, 0x2f, 0xae, 0x7e, 0x45, 0x6f];
pub const IX_MERGE_GROUP_MEMBER: [u8; 8] = [0xa1, 0x40, 0x95, 0x70, 0xf2, 0xa0, 0x45, 0xb9];
pub const IX_REDEEM_OUTCOME: [u8; 8] = [0x84, 0xe7, 0x6d, 0x14, 0xc5, 0xac, 0xb4, 0x20];
pub const IX_REDEEM_OUTCOME_GROUP_MEMBER: [u8; 8] =
    [0xac, 0x4d, 0x4a, 0xdd, 0x18, 0x23, 0xe6, 0x31];
pub const IX_CREATE_USER_SETTINGS_IDEMPOTENT: [u8; 8] =
    [0x8e, 0x64, 0x3f, 0xfe, 0xcb, 0x32, 0x43, 0x61];
pub const IX_UPDATE_USER_SETTINGS: [u8; 8] = [0x3a, 0x26, 0x89, 0xe8, 0xec, 0x5d, 0xaf, 0xea];
// Operator-only instructions; the tests sign them as the operator with sigverify off.
pub const IX_DETERMINE_OUTCOME: [u8; 8] = [0x18, 0x71, 0x16, 0x66, 0x31, 0x95, 0x6d, 0x52];
pub const IX_DETERMINE_OUTCOME_INDICATIVE: [u8; 8] =
    [0x21, 0xb5, 0x8f, 0x9b, 0x9e, 0x0d, 0x49, 0x7e];
pub const IX_DETERMINE_OUTCOME_GROUP_MEMBER: [u8; 8] =
    [0x03, 0xaa, 0x5c, 0x6e, 0x9b, 0x8f, 0x21, 0xcc];
pub const IX_REDEEM_OUTCOME_FOR_USER: [u8; 8] = [0x00, 0x11, 0xa7, 0x62, 0xe9, 0x1c, 0x6b, 0x34];
pub const IX_CLOSE_MARKET: [u8; 8] = [0x58, 0x9a, 0xf8, 0xba, 0x30, 0x0e, 0x7b, 0xf4];
pub const IX_BURN_WORTHLESS_OUTCOME: [u8; 8] = [0xb0, 0x80, 0xce, 0x01, 0x6e, 0x20, 0x5a, 0x2d];

/// `disc || amount_le` (split, merge, merge_group_member, redeem_outcome[_group_member]).
#[inline]
pub fn amount_ix_data(disc: [u8; 8], amount: u64) -> [u8; 16] {
    let mut d = [0u8; 16];
    d[..8].copy_from_slice(&disc);
    d[8..].copy_from_slice(&amount.to_le_bytes());
    d
}

/// `update_user_settings(auto_redeem_disabled: bool)`: `disc || u8`.
#[inline]
pub fn update_user_settings_data(auto_redeem_disabled: bool) -> [u8; 9] {
    let mut d = [0u8; 9];
    d[..8].copy_from_slice(&IX_UPDATE_USER_SETTINGS);
    d[8] = u8::from(auto_redeem_disabled);
    d
}

/// `determine_outcome*(yes_redemption_value_bps: u16)`: `disc || u16`.
#[inline]
pub fn determine_data(disc: [u8; 8], yes_bps: u16) -> [u8; 10] {
    let mut d = [0u8; 10];
    d[..8].copy_from_slice(&disc);
    d[8..].copy_from_slice(&yes_bps.to_le_bytes());
    d
}

// ------------------------------------------------------------------- market view ----

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WorldMarketView {
    pub authority: [u8; 32],
    pub settlement_mint: [u8; 32],
    pub yes_mint: [u8; 32],
    pub no_mint: [u8; 32],
    pub vault: [u8; 32],
    pub market_id: u64,
    pub determined_at_slot: u64,
    pub yes_value_bps: u16,
    pub yes_value_indicative: u16,
    pub dispute_window_seconds: u32,
}

#[inline]
fn pk(data: &[u8], off: usize) -> [u8; 32] {
    let mut out = [0u8; 32];
    out.copy_from_slice(&data[off..off + 32]);
    out
}

#[inline]
fn u64_at(data: &[u8], off: usize) -> u64 {
    let mut b = [0u8; 8];
    b.copy_from_slice(&data[off..off + 8]);
    u64::from_le_bytes(b)
}

#[inline]
fn u16_at(data: &[u8], off: usize) -> u16 {
    u16::from_le_bytes([data[off], data[off + 1]])
}

/// Parses a `prediCt` `Market` account body (owner must be checked by the caller).
pub fn parse_world_market(data: &[u8]) -> MathResult<WorldMarketView> {
    if data.len() != MARKET_LEN || data[..8] != MARKET_DISC {
        return Err(MathError::InvalidInput);
    }
    Ok(WorldMarketView {
        authority: pk(data, MARKET_AUTHORITY_OFF),
        settlement_mint: pk(data, MARKET_SETTLEMENT_MINT_OFF),
        yes_mint: pk(data, MARKET_YES_MINT_OFF),
        no_mint: pk(data, MARKET_NO_MINT_OFF),
        vault: pk(data, MARKET_VAULT_OFF),
        market_id: u64_at(data, MARKET_ID_OFF),
        determined_at_slot: u64_at(data, MARKET_DETERMINED_AT_SLOT_OFF),
        yes_value_bps: u16_at(data, MARKET_YES_VALUE_OFF),
        yes_value_indicative: u16_at(data, MARKET_YES_VALUE_INDICATIVE_OFF),
        dispute_window_seconds: u32::from_le_bytes([
            data[MARKET_DISPUTE_WINDOW_OFF],
            data[MARKET_DISPUTE_WINDOW_OFF + 1],
            data[MARKET_DISPUTE_WINDOW_OFF + 2],
            data[MARKET_DISPUTE_WINDOW_OFF + 3],
        ]),
    })
}

impl WorldMarketView {
    /// Final YES payout in bps once `determined_at_slot != 0`, else `None`.
    /// Values above 10000 are rejected (the program itself refuses them).
    pub fn final_yes_bps(&self) -> MathResult<Option<u16>> {
        if self.determined_at_slot == 0 {
            return Ok(None);
        }
        if self.yes_value_bps as u64 > BPS {
            return Err(MathError::InvalidInput);
        }
        Ok(Some(self.yes_value_bps))
    }
}

/// Group account: returns (vault, member_count) and checks that `member` is listed.
pub fn group_contains_member(data: &[u8], member: &[u8; 32]) -> MathResult<[u8; 32]> {
    if data.len() < GROUP_MEMBERS_OFF || data[..8] != GROUP_DISC {
        return Err(MathError::InvalidInput);
    }
    let count = u32::from_le_bytes([
        data[GROUP_MEMBER_COUNT_OFF],
        data[GROUP_MEMBER_COUNT_OFF + 1],
        data[GROUP_MEMBER_COUNT_OFF + 2],
        data[GROUP_MEMBER_COUNT_OFF + 3],
    ]) as usize;
    let end = GROUP_MEMBERS_OFF
        .checked_add(count.checked_mul(GROUP_MEMBER_STRIDE).ok_or(MathError::Overflow)?)
        .ok_or(MathError::Overflow)?;
    if data.len() < end {
        return Err(MathError::InvalidInput);
    }
    for i in 0..count {
        let off = GROUP_MEMBERS_OFF + i * GROUP_MEMBER_STRIDE;
        if &data[off..off + 32] == member.as_slice() {
            return Ok(pk(data, GROUP_VAULT_OFF));
        }
    }
    Err(MathError::InvalidInput)
}

// ---------------------------------------------------------------------- rosters ----
// `(account, is_signer, is_writable)` in the exact order `prediCt` expects. `T` is whatever
// handle the caller uses (an `AccountView` reference on chain, a `Pubkey` in tests).

/// `split(amount)`: 12 accounts. The two token-program slots are the settlement-mint program
/// and the outcome-mint program (both Token-2022 for CASH markets). `extra` must be
/// `WORLD_SPLIT_EXTRA` and must sign (`split.rs:60` key check, `split.rs:65` Unauthorized):
/// it is an off-curve address that signs from depth 1 under the DFlow orchestrator in every
/// observed split, so only DFlow-orchestrated transactions can mint new World sets.
#[derive(Clone, Copy)]
pub struct SplitAccounts<T: Copy> {
    pub user: T,
    pub market: T,
    pub settlement_mint: T,
    pub yes_mint: T,
    pub no_mint: T,
    pub user_cash: T,
    pub vault: T,
    pub user_yes: T,
    pub user_no: T,
    pub settlement_token_program: T,
    pub outcome_token_program: T,
    pub extra: T,
}

impl<T: Copy> SplitAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 12] {
        [
            (self.user, true, true),
            (self.market, false, true),
            (self.settlement_mint, false, false),
            (self.yes_mint, false, true),
            (self.no_mint, false, true),
            (self.user_cash, false, true),
            (self.vault, false, true),
            (self.user_yes, false, true),
            (self.user_no, false, true),
            (self.settlement_token_program, false, false),
            (self.outcome_token_program, false, false),
            (self.extra, true, false),
        ]
    }
}

/// `merge(amount)` on a standalone market: 11 accounts (split's roster without the extra).
#[derive(Clone, Copy)]
pub struct MergeAccounts<T: Copy> {
    pub user: T,
    pub market: T,
    pub settlement_mint: T,
    pub yes_mint: T,
    pub no_mint: T,
    pub user_cash: T,
    pub vault: T,
    pub user_yes: T,
    pub user_no: T,
    pub settlement_token_program: T,
    pub outcome_token_program: T,
}

impl<T: Copy> MergeAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 11] {
        [
            (self.user, true, true),
            (self.market, false, true),
            (self.settlement_mint, false, false),
            (self.yes_mint, false, true),
            (self.no_mint, false, true),
            (self.user_cash, false, true),
            (self.vault, false, true),
            (self.user_yes, false, true),
            (self.user_no, false, true),
            (self.settlement_token_program, false, false),
            (self.outcome_token_program, false, false),
        ]
    }
}

/// `merge_group_member(amount)`: 12 accounts, the group follows the user and the vault is the
/// group's shared vault.
#[derive(Clone, Copy)]
pub struct MergeGroupMemberAccounts<T: Copy> {
    pub user: T,
    pub group: T,
    pub market: T,
    pub settlement_mint: T,
    pub yes_mint: T,
    pub no_mint: T,
    pub user_cash: T,
    pub group_vault: T,
    pub user_yes: T,
    pub user_no: T,
    pub settlement_token_program: T,
    pub outcome_token_program: T,
}

impl<T: Copy> MergeGroupMemberAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 12] {
        [
            (self.user, true, true),
            (self.group, false, false),
            (self.market, false, true),
            (self.settlement_mint, false, false),
            (self.yes_mint, false, true),
            (self.no_mint, false, true),
            (self.user_cash, false, true),
            (self.group_vault, false, true),
            (self.user_yes, false, true),
            (self.user_no, false, true),
            (self.settlement_token_program, false, false),
            (self.outcome_token_program, false, false),
        ]
    }
}

/// `redeem_outcome(amount)`: 11 accounts; `mint`/`user_outcome` are the YES or the NO side.
#[derive(Clone, Copy)]
pub struct RedeemOutcomeAccounts<T: Copy> {
    pub user: T,
    pub market: T,
    pub settlement_mint: T,
    pub mint: T,
    pub user_outcome: T,
    pub user_cash: T,
    pub vault: T,
    pub settlement_token_program: T,
    pub outcome_token_program: T,
    pub event_authority: T,
    pub program: T,
}

impl<T: Copy> RedeemOutcomeAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 11] {
        [
            (self.user, true, true),
            (self.market, false, true),
            (self.settlement_mint, false, false),
            (self.mint, false, true),
            (self.user_outcome, false, true),
            (self.user_cash, false, true),
            (self.vault, false, true),
            (self.settlement_token_program, false, false),
            (self.outcome_token_program, false, false),
            (self.event_authority, false, false),
            (self.program, false, false),
        ]
    }
}

/// `redeem_outcome_group_member(amount)`: 12 accounts.
#[derive(Clone, Copy)]
pub struct RedeemOutcomeGroupMemberAccounts<T: Copy> {
    pub user: T,
    pub group: T,
    pub market: T,
    pub settlement_mint: T,
    pub mint: T,
    pub user_outcome: T,
    pub user_cash: T,
    pub group_vault: T,
    pub settlement_token_program: T,
    pub outcome_token_program: T,
    pub event_authority: T,
    pub program: T,
}

impl<T: Copy> RedeemOutcomeGroupMemberAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 12] {
        [
            (self.user, true, true),
            (self.group, false, false),
            (self.market, false, true),
            (self.settlement_mint, false, false),
            (self.mint, false, true),
            (self.user_outcome, false, true),
            (self.user_cash, false, true),
            (self.group_vault, false, true),
            (self.settlement_token_program, false, false),
            (self.outcome_token_program, false, false),
            (self.event_authority, false, false),
            (self.program, false, false),
        ]
    }
}

/// `create_user_settings_idempotent()`: the user signs read-only, a separate payer funds rent.
#[derive(Clone, Copy)]
pub struct CreateUserSettingsAccounts<T: Copy> {
    pub user: T,
    pub payer: T,
    pub user_settings: T,
    pub system_program: T,
}

impl<T: Copy> CreateUserSettingsAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 4] {
        [
            (self.user, true, false),
            (self.payer, true, true),
            (self.user_settings, false, true),
            (self.system_program, false, false),
        ]
    }
}

/// `update_user_settings(auto_redeem_disabled)`.
#[derive(Clone, Copy)]
pub struct UpdateUserSettingsAccounts<T: Copy> {
    pub user: T,
    pub user_settings: T,
}

impl<T: Copy> UpdateUserSettingsAccounts<T> {
    pub fn ordered(&self) -> [(T, bool, bool); 2] {
        [(self.user, true, false), (self.user_settings, false, true)]
    }
}

// ------------------------------------------------------------------ payout math ----

/// Collateral owed for `amount` outcome tokens at `side_bps` of `unit` each (floor).
#[inline]
pub fn side_payout(amount: u64, unit: u64, side_bps: u16) -> MathResult<u64> {
    if side_bps as u64 > BPS {
        return Err(MathError::InvalidInput);
    }
    let v = (amount as u128)
        .checked_mul(unit as u128)
        .and_then(|x| x.checked_mul(side_bps as u128))
        .ok_or(MathError::Overflow)?
        / BPS as u128;
    u64::try_from(v).map_err(|_| MathError::Overflow)
}

/// Collateral that must sit in escrow so every outstanding PASS and FAIL can be redeemed at
/// `pass_bps` / `10000 - pass_bps`.
#[inline]
pub fn required_split_reserve(
    pass_supply: u64,
    fail_supply: u64,
    unit: u64,
    pass_bps: u16,
) -> MathResult<u64> {
    let fail_bps = (BPS as u16).checked_sub(pass_bps).ok_or(MathError::InvalidInput)?;
    side_payout(pass_supply, unit, pass_bps)?
        .checked_add(side_payout(fail_supply, unit, fail_bps)?)
        .ok_or(MathError::Overflow)
}

// ------------------------------------------------------- time-limited fallback ----
//
// A World-backed market settles from World (`settle_world`) and from nothing else until
// `world_fallback_slot` = expected World resolution slot + a bounded grace window. From that
// slot on, if it is still unsettled for any reason (Market layout or owner changed, account
// closed, CPI refused, CASH escrow frozen, no result), the decider may post a scalar payout in
// `[world_fallback_slot, decide_end_slot]` and anyone may void it (5000 bps) after
// `decide_end_slot`. Neither fallback path reads the World `Market`. The first settlement wins.

/// Smallest grace window after the expected World resolution (about one day at 400 ms).
pub const MIN_WORLD_FALLBACK_GRACE_SLOTS: u64 = 216_000;
/// Largest grace window (about thirty days at 400 ms).
pub const MAX_WORLD_FALLBACK_GRACE_SLOTS: u64 = 6_480_000;

/// `expected_resolution_slot + grace_slots` with the grace bounded, resolution not before the
/// end of trading, and a non-empty decider window before `decide_end_slot`.
pub fn world_fallback_slot(
    mint_end_slot: u64,
    decide_end_slot: u64,
    expected_resolution_slot: u64,
    grace_slots: u64,
) -> MathResult<u64> {
    if !(MIN_WORLD_FALLBACK_GRACE_SLOTS..=MAX_WORLD_FALLBACK_GRACE_SLOTS).contains(&grace_slots) {
        return Err(MathError::InvalidInput);
    }
    if expected_resolution_slot < mint_end_slot {
        return Err(MathError::InvalidRange);
    }
    let fallback = expected_resolution_slot
        .checked_add(grace_slots)
        .ok_or(MathError::Overflow)?;
    if decide_end_slot <= fallback {
        return Err(MathError::InvalidRange);
    }
    Ok(fallback)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WorldSettlePath {
    /// Redeem the escrowed World tokens (needs World's final value; reads the `Market`).
    SettleWorld,
    /// Decider posts the payout (fallback; no `Market` read).
    DeciderSplit,
    /// Anyone voids at 5000 bps (fallback; no `Market` read).
    Void,
}

/// Whether `path` may settle a World-backed market at `slot`.
pub fn world_settle_path_open(
    path: WorldSettlePath,
    slot: u64,
    fallback_slot: u64,
    decide_end_slot: u64,
    settled: bool,
) -> bool {
    if settled {
        return false;
    }
    match path {
        WorldSettlePath::SettleWorld => true,
        WorldSettlePath::DeciderSplit => slot >= fallback_slot && slot <= decide_end_slot,
        WorldSettlePath::Void => slot >= fallback_slot && slot > decide_end_slot,
    }
}

/// `unwrap_world` before the fallback slot needs a live, undetermined World market and an
/// unsettled vault; from the fallback slot on it needs neither (holders can always take the
/// escrowed World tokens back).
#[inline]
pub fn world_unwrap_needs_market(slot: u64, fallback_slot: u64) -> bool {
    slot < fallback_slot
}

/// Pro-rata haircut: the full `nominal` payout while the escrow covers every outstanding claim
/// (`required`), otherwise `floor(nominal * escrow / required)`. The ratio `escrow / required`
/// stays constant across redemptions (up to rounding toward the escrow), so order does not
/// matter.
pub fn haircut_payout(nominal: u64, escrow: u64, required: u64) -> MathResult<u64> {
    if escrow >= required {
        return Ok(nominal);
    }
    // escrow < required implies required > 0
    let v = (nominal as u128) * (escrow as u128) / (required as u128);
    u64::try_from(v).map_err(|_| MathError::Overflow)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_market(determined: u64, bps: u16) -> [u8; MARKET_LEN] {
        let mut d = [0u8; MARKET_LEN];
        d[..8].copy_from_slice(&MARKET_DISC);
        d[MARKET_AUTHORITY_OFF..MARKET_AUTHORITY_OFF + 32].copy_from_slice(&WORLD_OPERATOR);
        d[MARKET_SETTLEMENT_MINT_OFF..MARKET_SETTLEMENT_MINT_OFF + 32]
            .copy_from_slice(&WORLD_CASH_MINT);
        d[MARKET_DETERMINED_AT_SLOT_OFF..MARKET_DETERMINED_AT_SLOT_OFF + 8]
            .copy_from_slice(&determined.to_le_bytes());
        d[MARKET_YES_VALUE_OFF..MARKET_YES_VALUE_OFF + 2].copy_from_slice(&bps.to_le_bytes());
        d[MARKET_YES_VALUE_INDICATIVE_OFF..MARKET_YES_VALUE_INDICATIVE_OFF + 2]
            .copy_from_slice(&INDICATIVE_NONE.to_le_bytes());
        d
    }

    #[test]
    fn market_view_reads_final_value_only_after_determination() {
        let open = parse_world_market(&sample_market(0, 0)).unwrap();
        assert_eq!(open.final_yes_bps().unwrap(), None);
        assert_eq!(open.authority, WORLD_OPERATOR);
        let fin = parse_world_market(&sample_market(477_000_000, 5_000)).unwrap();
        assert_eq!(fin.final_yes_bps().unwrap(), Some(5_000));
        let bad = parse_world_market(&sample_market(1, 10_001)).unwrap();
        assert!(bad.final_yes_bps().is_err());
        let mut wrong = sample_market(0, 0);
        wrong[0] ^= 1;
        assert!(parse_world_market(&wrong).is_err());
        assert!(parse_world_market(&wrong[..319]).is_err());
    }

    #[test]
    fn split_payouts_never_exceed_full_sets() {
        for &bps in &[0u16, 1, 2_500, 5_000, 6_200, 9_999, 10_000] {
            for &(p, f) in &[(10u64, 10u64), (7, 3), (1_000_000, 999_999), (0, 5)] {
                let need = required_split_reserve(p, f, 1_000_000, bps).unwrap();
                assert!(need <= p.max(f) * 1_000_000);
                let a = side_payout(p, 1_000_000, bps).unwrap();
                let b = side_payout(f, 1_000_000, 10_000 - bps).unwrap();
                assert_eq!(need, a + b);
            }
        }
        assert!(side_payout(1, 1, 10_001).is_err());
    }

    #[test]
    fn group_member_lookup() {
        let mut g = [0u8; GROUP_MEMBERS_OFF + 2 * GROUP_MEMBER_STRIDE];
        g[..8].copy_from_slice(&GROUP_DISC);
        g[GROUP_VAULT_OFF..GROUP_VAULT_OFF + 32].copy_from_slice(&[7u8; 32]);
        g[GROUP_MEMBER_COUNT_OFF..GROUP_MEMBER_COUNT_OFF + 4].copy_from_slice(&2u32.to_le_bytes());
        g[GROUP_MEMBERS_OFF..GROUP_MEMBERS_OFF + 32].copy_from_slice(&[1u8; 32]);
        g[GROUP_MEMBERS_OFF + 36..GROUP_MEMBERS_OFF + 68].copy_from_slice(&[2u8; 32]);
        assert_eq!(group_contains_member(&g, &[2u8; 32]).unwrap(), [7u8; 32]);
        assert!(group_contains_member(&g, &[3u8; 32]).is_err());
    }

    #[test]
    fn roster_lengths_and_signers() {
        let s = SplitAccounts {
            user: 0u8,
            market: 1,
            settlement_mint: 2,
            yes_mint: 3,
            no_mint: 4,
            user_cash: 5,
            vault: 6,
            user_yes: 7,
            user_no: 8,
            settlement_token_program: 9,
            outcome_token_program: 10,
            extra: 11,
        }
        .ordered();
        assert_eq!(s.iter().filter(|a| a.1).count(), 2);
        for (i, a) in s.iter().enumerate() {
            assert_eq!(a.0 as usize, i);
        }
        assert_eq!(amount_ix_data(IX_SPLIT, 5)[8], 5);
        assert_eq!(update_user_settings_data(true)[8], 1);
    }

    #[test]
    fn fallback_slot_bounds() {
        let (mint_end, exp) = (1_000u64, 5_000u64);
        let f = world_fallback_slot(mint_end, 900_000, exp, MIN_WORLD_FALLBACK_GRACE_SLOTS).unwrap();
        assert_eq!(f, exp + 216_000);
        assert!(world_fallback_slot(mint_end, 900_000, exp, MIN_WORLD_FALLBACK_GRACE_SLOTS - 1).is_err());
        assert!(world_fallback_slot(mint_end, u64::MAX, exp, MAX_WORLD_FALLBACK_GRACE_SLOTS + 1).is_err());
        assert!(world_fallback_slot(mint_end, 900_000, mint_end - 1, 216_000).is_err(), "resolution before trading ends");
        assert!(world_fallback_slot(mint_end, exp + 216_000, exp, 216_000).is_err(), "empty decider window");
        assert!(world_fallback_slot(0, u64::MAX, u64::MAX - 10, 216_000).is_err(), "overflow");
    }

    #[test]
    fn fallback_paths_open_only_after_the_slot_and_never_twice() {
        use WorldSettlePath::*;
        let (f, end) = (10_000u64, 20_000u64);
        // before the fallback slot: settle_world only
        for slot in [0u64, 9_999] {
            assert!(world_settle_path_open(SettleWorld, slot, f, end, false));
            assert!(!world_settle_path_open(DeciderSplit, slot, f, end, false));
            assert!(!world_settle_path_open(Void, slot, f, end, false));
        }
        // decider window, then void; settle_world stays open until something settles
        assert!(world_settle_path_open(DeciderSplit, f, f, end, false));
        assert!(world_settle_path_open(DeciderSplit, end, f, end, false));
        assert!(!world_settle_path_open(Void, end, f, end, false));
        assert!(world_settle_path_open(Void, end + 1, f, end, false));
        assert!(!world_settle_path_open(DeciderSplit, end + 1, f, end, false));
        assert!(world_settle_path_open(SettleWorld, end + 1, f, end, false));
        // no double settlement, whichever path came first
        for path in [SettleWorld, DeciderSplit, Void] {
            for slot in [0u64, f, end, end + 1] {
                assert!(!world_settle_path_open(path, slot, f, end, true));
            }
        }
        assert!(world_unwrap_needs_market(f - 1, f) && !world_unwrap_needs_market(f, f));
    }

    #[test]
    fn haircut_is_order_independent_and_never_overpays() {
        assert_eq!(haircut_payout(700, 10_000, 10_000).unwrap(), 700);
        assert_eq!(haircut_payout(700, 0, 10_000).unwrap(), 0);
        // escrow covers 60%: two holders redeem in either order and get the same ratio
        let (mut escrow, mut required) = (6_000u64, 10_000u64);
        let mut paid = 0;
        for claim in [3_000u64, 7_000] {
            let p = haircut_payout(claim, escrow, required).unwrap();
            assert_eq!(p * 10, claim * 6);
            escrow -= p;
            required -= claim;
            paid += p;
        }
        assert_eq!(paid, 6_000);
    }
}

