//! Builders and decoders for the SUREBET lock record of `blender_binary`
//! (`begin_lock` 32, `record_lock` 33, `LockEvent`), independent of the program crate: the
//! wire formats here are written from the contract (sab2 `research/web_app.md` s.6).

use base64::Engine;
use litesvm::LiteSVM;
use sha2::{Digest, Sha256};
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::{pubkey, Pubkey};

use crate::world::ata;
use crate::{BLENDER_BINARY_ID, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID};

pub const USDC_MINT: Pubkey = pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
pub const INSTRUCTIONS_SYSVAR_ID: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");

pub const IX_BEGIN_LOCK: u8 = 32;
pub const IX_RECORD_LOCK: u8 = 33;
pub const KIND_ATOMIC: u8 = 0;
pub const KIND_RACE: u8 = 1;

/// `BinaryError` codes of the lock record (offset 6100).
pub const ERR_LOCK_BASE_MINT: &str = "Custom(6137)";
pub const ERR_LOCK_PARAMS_INVALID: &str = "Custom(6138)";
pub const ERR_LOCK_NOT_TOP_LEVEL: &str = "Custom(6139)";
pub const ERR_LOCK_NOT_BEGUN: &str = "Custom(6140)";
pub const ERR_LOCK_INACTIVE: &str = "Custom(6141)";
pub const ERR_LOCK_NO_PROFIT: &str = "Custom(6142)";

pub const LOCK_EVENT_LEN: usize = 8 + 32 + 32 + 32 + 8 + 8 + 1;
/// `LockCursor` account size: discriminator + 152-byte payload.
pub const LOCK_CURSOR_SPACE: usize = 8 + 152;

/// `sha256(namespace ":" name)[0..8]`, Anchor's event / account discriminator.
pub fn anchor_disc(namespace: &str, name: &str) -> [u8; 8] {
    let h = Sha256::digest(format!("{namespace}:{name}").as_bytes());
    h[..8].try_into().unwrap()
}

pub fn pda_lock_cursor(user: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[b"lock", user.as_ref()], &BLENDER_BINARY_ID)
}

/// Accounts of `begin_lock`: [user S W, cursor W, base mint, user's ATA, token program, system].
pub fn begin_lock_roster(user: Pubkey, base_mint: Pubkey, token_program: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    vec![
        (user, true, true),
        (pda_lock_cursor(&user).0, false, true),
        (base_mint, false, false),
        (ata(&user, &base_mint, &token_program), false, false),
        (token_program, false, false),
        (SYSTEM_PROGRAM_ID, false, false),
    ]
}

pub fn begin_lock_data(opportunity: [u8; 32], notional: u64, kind: u8) -> Vec<u8> {
    let mut d = vec![IX_BEGIN_LOCK];
    d.extend_from_slice(&opportunity);
    d.extend_from_slice(&notional.to_le_bytes());
    d.push(kind);
    d
}

/// Accounts of `record_lock`: [user S, cursor W, user's base ATA, instructions sysvar].
pub fn record_lock_roster(user: Pubkey, user_base: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    vec![
        (user, true, false),
        (pda_lock_cursor(&user).0, false, true),
        (user_base, false, false),
        (INSTRUCTIONS_SYSVAR_ID, false, false),
    ]
}

fn to_ix(roster: &[(Pubkey, bool, bool)], data: Vec<u8>) -> Instruction {
    Instruction {
        program_id: BLENDER_BINARY_ID,
        accounts: roster
            .iter()
            .map(|(k, s, w)| if *w { AccountMeta::new(*k, *s) } else { AccountMeta::new_readonly(*k, *s) })
            .collect(),
        data,
    }
}

pub fn ix_begin_lock(user: Pubkey, base_mint: Pubkey, token_program: Pubkey, opportunity: [u8; 32], notional: u64, kind: u8) -> Instruction {
    to_ix(&begin_lock_roster(user, base_mint, token_program), begin_lock_data(opportunity, notional, kind))
}

pub fn ix_record_lock(user: Pubkey, user_base: Pubkey) -> Instruction {
    to_ix(&record_lock_roster(user, user_base), vec![IX_RECORD_LOCK])
}

/// SPL Token / Token-2022 `Approve` (4): `owner` lets `delegate` move up to `amount`.
pub fn spl_approve_ix(token_program: &Pubkey, source: &Pubkey, delegate: &Pubkey, owner: &Pubkey, amount: u64) -> Instruction {
    let mut data = vec![4u8];
    data.extend_from_slice(&amount.to_le_bytes());
    Instruction {
        program_id: *token_program,
        accounts: vec![
            AccountMeta::new(*source, false),
            AccountMeta::new_readonly(*delegate, false),
            AccountMeta::new_readonly(*owner, true),
        ],
        data,
    }
}

/// Puts an SPL Token mint at the USDC address (6 decimals, `authority` may mint), so the
/// tests can hold real USDC-mint token accounts. Only the address matters to the program.
pub fn install_usdc_mint(svm: &mut LiteSVM, authority: &Pubkey) {
    let mut data = vec![0u8; 82];
    data[0..4].copy_from_slice(&1u32.to_le_bytes());
    data[4..36].copy_from_slice(authority.as_ref());
    data[44] = 6;
    data[45] = 1;
    svm.set_account(
        USDC_MINT,
        Account {
            lamports: svm.minimum_balance_for_rent_exemption(82),
            data,
            owner: TOKEN_PROGRAM_ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
}

/// A decoded `LockEvent`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct LockEventView {
    pub user: Pubkey,
    pub opportunity: [u8; 32],
    pub base_mint: Pubkey,
    pub notional: u64,
    pub profit: u64,
    pub kind: u8,
}

/// Decodes exactly the contract layout: disc | user | opportunity | base_mint | notional |
/// profit | kind, 121 bytes.
pub fn decode_lock_event(b: &[u8]) -> Option<LockEventView> {
    if b.len() != LOCK_EVENT_LEN || b[..8] != anchor_disc("event", "LockEvent") {
        return None;
    }
    let u64_at = |o: usize| u64::from_le_bytes(b[o..o + 8].try_into().unwrap());
    Some(LockEventView {
        user: Pubkey::try_from(&b[8..40]).unwrap(),
        opportunity: b[40..72].try_into().unwrap(),
        base_mint: Pubkey::try_from(&b[72..104]).unwrap(),
        notional: u64_at(104),
        profit: u64_at(112),
        kind: b[120],
    })
}

/// "Program data:" payloads logged while `program` was the innermost running program (the
/// web indexer's rule, `web/shared/lockEvent.ts` `programDataLogs`).
pub fn program_data_logs(logs: &[String], program: &Pubkey) -> Vec<Vec<u8>> {
    let me = program.to_string();
    let mut stack: Vec<String> = Vec::new();
    let mut out = Vec::new();
    for line in logs {
        let words: Vec<&str> = line.split(' ').collect();
        if words.len() == 4 && words[0] == "Program" && words[2] == "invoke" {
            stack.push(words[1].to_string());
        } else if words.len() >= 3 && words[0] == "Program" && (words[2] == "success" || words[2] == "failed:") {
            assert_eq!(stack.pop().as_deref(), Some(words[1]), "unbalanced program logs");
        } else if let Some(rest) = line.strip_prefix("Program data: ") {
            if stack.last() == Some(&me) {
                for part in rest.split(' ') {
                    out.push(base64::engine::general_purpose::STANDARD.decode(part).unwrap());
                }
            }
        }
    }
    out
}

/// Every `LockEvent` the program logged in its own invocation.
pub fn lock_events(logs: &[String]) -> Vec<LockEventView> {
    program_data_logs(logs, &BLENDER_BINARY_ID)
        .iter()
        .filter_map(|d| decode_lock_event(d))
        .collect()
}

/// Mirror of `blender_binary::state::LockCursor` (152 bytes after the discriminator).
#[repr(C)]
#[derive(Clone, Copy, Debug, bytemuck::Pod, bytemuck::Zeroable)]
pub struct LockCursorPod {
    pub user: [u8; 32],
    pub base_ata: [u8; 32],
    pub base_mint: [u8; 32],
    pub opportunity: [u8; 32],
    pub pre_balance: u64,
    pub notional: u64,
    pub kind: u8,
    pub active: u8,
    pub bump: u8,
    pub _pad: [u8; 5],
}
const _: () = assert!(core::mem::size_of::<LockCursorPod>() == 152);
