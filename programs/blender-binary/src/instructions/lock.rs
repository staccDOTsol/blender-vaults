//! SUREBET lock record (contract: sab2 `research/web_app.md` s.6). Gives the site's indexer
//! an on-chain `LockEvent` per real lock, with the profit measured by this program.
//!
//! A lock transaction brackets the user's atomic legs with two instructions of this program:
//! * `begin_lock(opportunity, notional, kind)` (32), before the legs: stores the balance of the
//!   user's canonical base-token ATA (USDC or World's CASH) in the cursor PDA `["lock", user]`,
//!   created on the user's first lock (the user pays the rent) and reused afterwards.
//! * `record_lock()` (33), after the flash repay and before the profit guard: through the
//!   instructions sysvar it requires being a top-level instruction and a top-level
//!   `begin_lock` of this program for the same user earlier in the same transaction; it reads
//!   the ATA again, requires a rise, logs `LockEvent` with `profit = post - pre` and the
//!   cursor's opportunity, notional and kind, then clears the cursor.
//!
//! Only the user's signature is checked. Between `begin_lock` and `record_lock` nothing but
//! these two instructions writes the cursor (`begin_lock` overwrites it, `record_lock` clears
//! it), and a successful top-level `begin_lock` for the user ran earlier in the transaction,
//! so an open cursor at `record_lock` always holds a balance read in this transaction. A
//! second `record_lock` after the first finds the cursor cleared.

use anchor_lang::prelude::*;
#[allow(unused_imports)]
use anchor_spl::associated_token;
use anchor_spl::token_interface::{TokenAccount, TokenInterface};
use core::ops::Deref;
use pinocchio::sysvars::instructions::Instructions;

use crate::errors::BinaryError;
use crate::events::LockEvent;
use crate::state::{LockCursor, LOCK_KIND_RACE, LOCK_SEED, SPL_TOKEN_PROGRAM_ID, USDC_MINT};
use crate::world_cpi::{TOKEN_2022_PROGRAM_ID, WORLD_CASH_MINT};

/// First data byte of `begin_lock` / `record_lock` (`#[discrim]` in `lib.rs`).
pub const IX_BEGIN_LOCK: u8 = 32;
pub const IX_RECORD_LOCK: u8 = 33;

/// Token program of an accepted lock base mint (USDC: SPL Token, CASH: Token-2022).
#[inline]
pub fn lock_base_token_program(mint: &Address) -> Option<Address> {
    if anchor_lang::address_eq(mint, &USDC_MINT) {
        Some(SPL_TOKEN_PROGRAM_ID)
    } else if anchor_lang::address_eq(mint, &WORLD_CASH_MINT) {
        Some(TOKEN_2022_PROGRAM_ID)
    } else {
        None
    }
}

/// Instructions-sysvar checks of `record_lock`:
/// * the current top-level instruction is a `record_lock` of `program_id`. `record_lock`
///   makes no CPI, so the code running is that instruction itself, not a CPI from another
///   program (whose own instruction would be the current top-level one);
/// * an earlier top-level instruction of the transaction is a `begin_lock` of `program_id`
///   whose account 0 (its signer) is `user`.
pub fn check_record_lock_position<T: Deref<Target = [u8]>>(
    ixs: &Instructions<T>,
    program_id: &Address,
    user: &Address,
) -> core::result::Result<(), BinaryError> {
    let current = ixs.load_current_index() as usize;
    let me = ixs
        .load_instruction_at(current)
        .map_err(|_| BinaryError::LockNotTopLevel)?;
    if !(anchor_lang::address_eq(me.get_program_id(), program_id)
        && me.get_instruction_data().first() == Some(&IX_RECORD_LOCK))
    {
        return Err(BinaryError::LockNotTopLevel);
    }
    for i in (0..current).rev() {
        let ix = ixs
            .load_instruction_at(i)
            .map_err(|_| BinaryError::LockNotBegun)?;
        if anchor_lang::address_eq(ix.get_program_id(), program_id)
            && ix.get_instruction_data().first() == Some(&IX_BEGIN_LOCK)
            && ix
                .get_instruction_account_at(0)
                .is_ok_and(|a| anchor_lang::address_eq(&a.key, user))
        {
            return Ok(());
        }
    }
    Err(BinaryError::LockNotBegun)
}

#[derive(Accounts)]
pub struct BeginLock {
    #[account(mut)]
    pub user: Signer,

    #[account(
        init_if_needed,
        payer = user,
        seeds = [LOCK_SEED, user.address().as_ref()],
        bump
    )]
    pub lock_cursor: Account<LockCursor>,

    /// CHECK: USDC or World's CASH, checked against `token_program` in the handler.
    pub base_mint: UncheckedAccount,

    #[account(
        associated_token::mint = base_mint,
        associated_token::authority = user,
        associated_token::token_program = token_program
    )]
    pub user_base: InterfaceAccount<TokenAccount>,

    pub token_program: Interface<TokenInterface>,
    pub system_program: Program<System>,
}

/// Opens a lock: records the user's base ATA balance (see the module docs).
pub fn handle_begin_lock(
    ctx: &mut Context<BeginLock>,
    opportunity: [u8; 32],
    notional: u64,
    kind: u8,
) -> Result<()> {
    require!(
        notional > 0 && kind <= LOCK_KIND_RACE,
        BinaryError::LockParamsInvalid
    );
    let base_mint = *ctx.accounts.base_mint.address();
    require!(
        lock_base_token_program(&base_mint).is_some_and(|program| {
            anchor_lang::address_eq(&program, ctx.accounts.token_program.address())
        }),
        BinaryError::LockBaseMint
    );
    let user = *ctx.accounts.user.address();
    let base_ata = *ctx.accounts.user_base.address();
    let pre_balance = ctx.accounts.user_base.amount();
    let bump = ctx.bumps.lock_cursor;
    let cursor = &mut ctx.accounts.lock_cursor;
    cursor.user = user;
    cursor.base_ata = base_ata;
    cursor.base_mint = base_mint;
    cursor.opportunity = opportunity;
    cursor.pre_balance = pre_balance;
    cursor.notional = notional;
    cursor.kind = kind;
    cursor.active = 1;
    cursor.bump = bump;
    Ok(())
}

#[derive(Accounts)]
pub struct RecordLock {
    pub user: Signer,

    /// Must hold an open lock (checked before `user_base`, which a cleared cursor no longer
    /// names).
    #[account(
        mut,
        seeds = [LOCK_SEED, user.address().as_ref()],
        bump = lock_cursor.bump,
        constraint = lock_cursor.active == 1 @ BinaryError::LockInactive
    )]
    pub lock_cursor: Account<LockCursor>,

    /// The ATA that `begin_lock` measured.
    #[account(address = lock_cursor.base_ata)]
    pub user_base: InterfaceAccount<TokenAccount>,

    pub instructions: Sysvar<SysvarInstructions>,
}

/// Closes a lock: logs `LockEvent` with the profit measured since `begin_lock`.
pub fn handle_record_lock(ctx: &mut Context<RecordLock>) -> Result<()> {
    let user = *ctx.accounts.user.address();
    check_record_lock_position(&*ctx.accounts.instructions, &crate::ID, &user)?;
    #[cfg(any(target_os = "solana", target_arch = "bpf"))]
    {
        // SAFETY: argument-free syscall; 1 is the transaction level (no CPI frame).
        let height = unsafe { pinocchio::syscalls::sol_get_stack_height() };
        require!(height == 1, BinaryError::LockNotTopLevel);
    }
    let cursor = &ctx.accounts.lock_cursor;
    let post_balance = ctx.accounts.user_base.amount();
    require!(post_balance > cursor.pre_balance, BinaryError::LockNoProfit);
    let event = LockEvent {
        user,
        opportunity: cursor.opportunity,
        base_mint: cursor.base_mint,
        notional: cursor.notional,
        profit: post_balance - cursor.pre_balance,
        kind: cursor.kind,
    };
    let cursor = &mut ctx.accounts.lock_cursor;
    cursor.base_ata = Address::default();
    cursor.base_mint = Address::default();
    cursor.opportunity = [0u8; 32];
    cursor.pre_balance = 0;
    cursor.notional = 0;
    cursor.kind = 0;
    cursor.active = 0;
    emit!(event);
    Ok(())
}

#[cfg(test)]
mod tests {
    extern crate std;
    use super::*;
    use crate::state::LOCK_KIND_ATOMIC;
    use std::vec::Vec;

    const PROGRAM: Address = crate::ID;

    fn key(b: u8) -> Address {
        Address::new_from_array([b; 32])
    }

    type Ix = (Address, Vec<(u8, Address)>, Vec<u8>);

    fn begin(user: Address) -> Ix {
        let mut data = std::vec![IX_BEGIN_LOCK];
        data.extend_from_slice(&[7u8; 32]);
        data.extend_from_slice(&5u64.to_le_bytes());
        data.push(LOCK_KIND_ATOMIC);
        (PROGRAM, std::vec![(3, user), (2, key(0xC0))], data)
    }

    fn record(user: Address) -> Ix {
        (
            PROGRAM,
            std::vec![(1, user), (2, key(0xC0))],
            std::vec![IX_RECORD_LOCK],
        )
    }

    fn other(program: Address) -> Ix {
        (program, std::vec![(2, key(0xEE))], std::vec![1, 2, 3])
    }

    /// The instructions sysvar as the runtime lays it out: `u16` count, `u16` offsets, per
    /// instruction `u16` account count, `(flags u8, key)` per account, program id, `u16` data
    /// length and data; then the `u16` index of the instruction running now.
    fn sysvar(ixs: &[Ix], current: u16) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(&(ixs.len() as u16).to_le_bytes());
        let table = out.len();
        out.resize(table + 2 * ixs.len(), 0);
        for (i, (program, accounts, data)) in ixs.iter().enumerate() {
            let offset = out.len() as u16;
            out[table + 2 * i..table + 2 * i + 2].copy_from_slice(&offset.to_le_bytes());
            out.extend_from_slice(&(accounts.len() as u16).to_le_bytes());
            for (flags, k) in accounts {
                out.push(*flags);
                out.extend_from_slice(k.as_ref());
            }
            out.extend_from_slice(program.as_ref());
            out.extend_from_slice(&(data.len() as u16).to_le_bytes());
            out.extend_from_slice(data);
        }
        out.extend_from_slice(&current.to_le_bytes());
        out
    }

    fn check(ixs: &[Ix], current: u16, user: Address) -> core::result::Result<(), u32> {
        let data = sysvar(ixs, current);
        // SAFETY: `data` has the runtime layout built above.
        let view = unsafe { Instructions::new_unchecked(data.as_slice()) };
        check_record_lock_position(&view, &PROGRAM, &user).map_err(|e| e as u32 + 6100)
    }

    const NOT_TOP_LEVEL: u32 = 6139;
    const NOT_BEGUN: u32 = 6140;

    #[test]
    fn error_codes_are_appended() {
        assert_eq!(BinaryError::WorldFallbackNotOpen as u32 + 6100, 6136);
        let codes = [
            BinaryError::LockBaseMint,
            BinaryError::LockParamsInvalid,
            BinaryError::LockNotTopLevel,
            BinaryError::LockNotBegun,
            BinaryError::LockInactive,
            BinaryError::LockNoProfit,
        ]
        .map(|e| e as u32 + 6100);
        assert_eq!(codes, [6137, 6138, 6139, 6140, 6141, 6142]);
    }

    #[test]
    fn record_after_begin_of_the_same_user_passes() {
        let u = key(1);
        let token = key(0xAA);
        assert_eq!(check(&[begin(u), record(u)], 1, u), Ok(()));
        assert_eq!(
            check(&[other(token), begin(u), other(token), record(u)], 3, u),
            Ok(())
        );
        // a later record of the same transaction still sees the begin (the cursor decides)
        assert_eq!(check(&[begin(u), record(u), record(u)], 2, u), Ok(()));
        // two users in one transaction
        let v = key(2);
        assert_eq!(
            check(&[begin(u), begin(v), record(v), record(u)], 2, v),
            Ok(())
        );
        assert_eq!(
            check(&[begin(u), begin(v), record(v), record(u)], 3, u),
            Ok(())
        );
    }

    #[test]
    fn record_without_an_earlier_begin_of_the_user_is_refused() {
        let u = key(1);
        let v = key(2);
        assert_eq!(check(&[record(u)], 0, u), Err(NOT_BEGUN));
        assert_eq!(check(&[other(key(0xAA)), record(u)], 1, u), Err(NOT_BEGUN));
        // another user's begin does not count
        assert_eq!(check(&[begin(v), record(u)], 1, u), Err(NOT_BEGUN));
        // a begin after the record does not count
        assert_eq!(check(&[record(u), begin(u)], 0, u), Err(NOT_BEGUN));
        // the begin discriminator under another program does not count
        let (_, accounts, data) = begin(u);
        assert_eq!(
            check(&[(key(0xAB), accounts, data), record(u)], 1, u),
            Err(NOT_BEGUN)
        );
        // a begin with the user in another position does not count
        let (program, _, data) = begin(u);
        let shifted = (program, std::vec![(2, key(0xC0)), (3, u)], data);
        assert_eq!(check(&[shifted, record(u)], 1, u), Err(NOT_BEGUN));
        // a begin_lock-tagged instruction without accounts does not count
        assert_eq!(
            check(
                &[(PROGRAM, Vec::new(), std::vec![IX_BEGIN_LOCK]), record(u)],
                1,
                u
            ),
            Err(NOT_BEGUN)
        );
    }

    #[test]
    fn record_reached_through_another_instruction_is_refused() {
        let u = key(1);
        // the current top-level instruction is a proxy that would CPI into record_lock
        let proxy = other(key(0xBB));
        assert_eq!(check(&[begin(u), proxy], 1, u), Err(NOT_TOP_LEVEL));
        // or another instruction of this program
        assert_eq!(check(&[begin(u), begin(u)], 1, u), Err(NOT_TOP_LEVEL));
        // an index past the end
        assert_eq!(check(&[begin(u), record(u)], 2, u), Err(NOT_TOP_LEVEL));
    }

    #[test]
    fn base_mints_and_their_token_programs() {
        assert_eq!(
            lock_base_token_program(&USDC_MINT),
            Some(SPL_TOKEN_PROGRAM_ID)
        );
        assert_eq!(
            lock_base_token_program(&WORLD_CASH_MINT),
            Some(TOKEN_2022_PROGRAM_ID)
        );
        assert_eq!(lock_base_token_program(&key(9)), None);
        assert_eq!(
            USDC_MINT.to_bytes(),
            [
                198, 250, 122, 243, 190, 219, 173, 58, 61, 101, 243, 106, 171, 201, 116, 49, 177,
                187, 228, 194, 210, 246, 224, 228, 124, 166, 2, 3, 69, 47, 93, 97
            ]
        );
    }

    /// `sha256("event:LockEvent")[0..8]` and `sha256("account:LockCursor")[0..8]`, computed
    /// outside Rust (Python `hashlib`).
    const LOCK_EVENT_DISC: [u8; 8] = [76, 37, 6, 186, 14, 42, 253, 15];
    const LOCK_CURSOR_DISC: [u8; 8] = [80, 174, 229, 18, 44, 151, 240, 223];

    #[test]
    fn lock_event_wire_layout_matches_the_indexer() {
        let e = LockEvent {
            user: key(0x11),
            opportunity: [0x22; 32],
            base_mint: USDC_MINT,
            notional: 0x0102_0304_0506_0708,
            profit: 0x1112_1314_1516_1718,
            kind: 1,
        };
        let d = anchor_lang::Event::data(&e);
        assert_eq!(d.len(), 121);
        assert_eq!(&d[0..8], &LOCK_EVENT_DISC);
        assert_eq!(
            <LockEvent as anchor_lang::Discriminator>::DISCRIMINATOR,
            &LOCK_EVENT_DISC
        );
        assert_eq!(&d[8..40], &[0x11; 32]);
        assert_eq!(&d[40..72], &[0x22; 32]);
        assert_eq!(&d[72..104], USDC_MINT.as_ref());
        assert_eq!(&d[104..112], &0x0102_0304_0506_0708u64.to_le_bytes());
        assert_eq!(&d[112..120], &0x1112_1314_1516_1718u64.to_le_bytes());
        assert_eq!(d[120], 1);
    }

    #[test]
    fn lock_cursor_layout() {
        assert_eq!(core::mem::size_of::<LockCursor>(), 152);
        assert_eq!(
            <LockCursor as anchor_lang::Discriminator>::DISCRIMINATOR,
            &LOCK_CURSOR_DISC
        );
        assert_eq!(core::mem::offset_of!(LockCursor, pre_balance), 128);
        assert_eq!(core::mem::offset_of!(LockCursor, active), 145);
        assert_eq!(core::mem::offset_of!(LockCursor, bump), 146);
    }
}
