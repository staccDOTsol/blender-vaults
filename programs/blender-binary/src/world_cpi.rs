//! Program-side access to World (`prediCt`): account checks and PDA-signed CPIs.
//!
//! Instruction rosters come from `blender_math::world` (`*Accounts::ordered()`), the same
//! source the LiteSVM tests use against the deployed `prediCt` ELF. CPIs go through
//! `invoke_signed_unchecked` (as in `predict_adapter.rs`): the market PDA only signs, its own
//! data is not touched by `prediCt`, and every token account involved is re-read after the CPI.

use anchor_lang::prelude::*;
use blender_math::world as w;
use pinocchio::cpi::{invoke_signed_unchecked, CpiAccount, Seed, Signer as PdaSigner};
use pinocchio::instruction::{InstructionAccount, InstructionView};

use crate::errors::BinaryError;

pub const PREDICT_PROGRAM_ID: Address = Address::new_from_array(w::PREDICT_PROGRAM_ID);
pub const WORLD_OPERATOR: Address = Address::new_from_array(w::WORLD_OPERATOR);
pub const WORLD_CASH_MINT: Address = Address::new_from_array(w::WORLD_CASH_MINT);
pub const WORLD_EVENT_AUTHORITY: Address = Address::new_from_array(w::WORLD_EVENT_AUTHORITY);
pub const WORLD_SPLIT_EXTRA: Address = Address::new_from_array(w::WORLD_SPLIT_EXTRA);
pub const TOKEN_2022_PROGRAM_ID: Address =
    anchor_lang::address!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/// `PREDICATE_WORLD_MARKET` reader (design doc item 7): owner `prediCt`, length 320,
/// `Market` discriminator, authority = World's operator. Returns the parsed view.
pub fn read_world_market(view: &AccountView) -> Result<w::WorldMarketView> {
    require!(
        view.owned_by(&PREDICT_PROGRAM_ID) && view.lamports() > 0,
        BinaryError::WorldMarketInvalid
    );
    let data = view.try_borrow()?;
    let m = w::parse_world_market(&data).map_err(|_| BinaryError::WorldMarketInvalid)?;
    require!(m.authority == w::WORLD_OPERATOR, BinaryError::WorldMarketInvalid);
    Ok(m)
}

/// Final YES payout (bps) of a determined World market; errors while undetermined.
pub fn world_final_yes_bps(view: &AccountView) -> Result<u16> {
    let m = read_world_market(view)?;
    m.final_yes_bps()
        .map_err(|_| BinaryError::InvalidPayout)?
        .ok_or_else(|| BinaryError::WorldNotDetermined.into())
}

/// True once `prediCt` no longer owns the account (closed after full redemption).
#[inline]
pub fn world_market_closed(view: &AccountView) -> bool {
    !view.owned_by(&PREDICT_PROGRAM_ID) || view.lamports() == 0
}

/// Trading guard for markets that mirror a World market: open, no indicative value posted.
pub fn require_world_open(view: &AccountView) -> Result<w::WorldMarketView> {
    let m = read_world_market(view)?;
    require!(
        m.determined_at_slot == 0 && m.yes_value_indicative == w::INDICATIVE_NONE,
        BinaryError::WorldResolving
    );
    Ok(m)
}

/// Market PDA signer seeds `["binary_market", market_id_le, bump]`.
pub struct MarketSeeds {
    id: [u8; 8],
    bump: [u8; 1],
}

impl MarketSeeds {
    #[inline]
    pub fn new(market_id: u64, bump: u8) -> Self {
        Self {
            id: market_id.to_le_bytes(),
            bump: [bump],
        }
    }

    #[inline]
    pub fn seeds(&self) -> [Seed<'_>; 3] {
        [
            Seed::from(b"binary_market".as_slice()),
            Seed::from(self.id.as_slice()),
            Seed::from(self.bump.as_slice()),
        ]
    }
}

fn invoke_world<const N: usize>(
    program: &AccountView,
    ordered: [(&AccountView, bool, bool); N],
    data: &[u8],
    seeds: &MarketSeeds,
) -> Result<()> {
    require!(
        anchor_lang::address_eq(program.address(), &PREDICT_PROGRAM_ID),
        BinaryError::InvalidExternalProgram
    );
    let metas: [InstructionAccount; N] = core::array::from_fn(|i| {
        InstructionAccount::new(ordered[i].0.address(), ordered[i].2, ordered[i].1)
    });
    let accounts: [CpiAccount; N] = core::array::from_fn(|i| CpiAccount::from(ordered[i].0));
    let ix = InstructionView {
        program_id: program.address(),
        data,
        accounts: &metas,
    };
    let s = seeds.seeds();
    let signer = PdaSigner::from(&s);
    // SAFETY: every `CpiAccount` comes from a live `AccountView` of this instruction; no Rust
    // reference into a token account's data is held across the call (callers re-read
    // balances afterwards) and the market PDA's own data is not written by `prediCt`.
    unsafe { invoke_signed_unchecked(&ix, &accounts, &[signer]) };
    Ok(())
}

/// `create_user_settings_idempotent` then `update_user_settings(auto_redeem_disabled = true)`,
/// both signed by the market PDA (`payer` funds the rent).
pub fn cpi_init_user_settings(
    program: &AccountView,
    market: &AccountView,
    payer: &AccountView,
    user_settings: &AccountView,
    system_program: &AccountView,
    seeds: &MarketSeeds,
) -> Result<()> {
    let create = w::CreateUserSettingsAccounts {
        user: market,
        payer,
        user_settings,
        system_program,
    };
    invoke_world(program, create.ordered(), &w::IX_CREATE_USER_SETTINGS_IDEMPOTENT, seeds)?;
    let update = w::UpdateUserSettingsAccounts {
        user: market,
        user_settings,
    };
    invoke_world(program, update.ordered(), &w::update_user_settings_data(true), seeds)
}

pub fn cpi_split(
    program: &AccountView,
    accounts: w::SplitAccounts<&AccountView>,
    amount: u64,
    seeds: &MarketSeeds,
) -> Result<()> {
    invoke_world(program, accounts.ordered(), &w::amount_ix_data(w::IX_SPLIT, amount), seeds)
}

pub fn cpi_merge(
    program: &AccountView,
    accounts: w::MergeAccounts<&AccountView>,
    amount: u64,
    seeds: &MarketSeeds,
) -> Result<()> {
    invoke_world(program, accounts.ordered(), &w::amount_ix_data(w::IX_MERGE, amount), seeds)
}

pub fn cpi_merge_group_member(
    program: &AccountView,
    accounts: w::MergeGroupMemberAccounts<&AccountView>,
    amount: u64,
    seeds: &MarketSeeds,
) -> Result<()> {
    invoke_world(
        program,
        accounts.ordered(),
        &w::amount_ix_data(w::IX_MERGE_GROUP_MEMBER, amount),
        seeds,
    )
}

pub fn cpi_redeem(
    program: &AccountView,
    accounts: w::RedeemOutcomeAccounts<&AccountView>,
    amount: u64,
    seeds: &MarketSeeds,
) -> Result<()> {
    invoke_world(
        program,
        accounts.ordered(),
        &w::amount_ix_data(w::IX_REDEEM_OUTCOME, amount),
        seeds,
    )
}

pub fn cpi_redeem_group_member(
    program: &AccountView,
    accounts: w::RedeemOutcomeGroupMemberAccounts<&AccountView>,
    amount: u64,
    seeds: &MarketSeeds,
) -> Result<()> {
    invoke_world(
        program,
        accounts.ordered(),
        &w::amount_ix_data(w::IX_REDEEM_OUTCOME_GROUP_MEMBER, amount),
        seeds,
    )
}
