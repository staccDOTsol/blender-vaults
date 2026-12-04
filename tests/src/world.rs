//! LiteSVM harness for the real World `prediCt` program.
//!
//! * `tests/fixtures/world/prediCt.so` is the deployed mainnet ELF and `accounts.json` holds
//!   mainnet accounts (CASH mint, live markets, mints, vaults, a group), both dumped read-only
//!   by `scripts/dump_world_fixtures.py`.
//! * Signature verification is off so the tests can sign as World's operator (to determine
//!   outcomes) without any key; nothing leaves the process.
//! * `CpiProxy` is a test-only builtin that forwards one instruction through
//!   `native_invoke_signed`, signing for a PDA of its own program id. It is how the tests make
//!   PDA-signed CPIs into the real `prediCt` binary without the SBF build of `blender_binary`,
//!   using the same rosters (`blender_math::world`) that the program uses.

use base64::Engine;
use blender_math::world;
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_program_runtime::declare_process_instruction;
use solana_program_runtime::solana_sbpf::program::BuiltinFunctionDefinition;
use solana_pubkey::{pubkey, Pubkey};
use solana_signature::Signature;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::path::PathBuf;
use std::str::FromStr;

use crate::{
    warp_clock, workspace_root, ASSOCIATED_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID,
    TOKEN_2022_PROGRAM_ID,
};

pub const PREDICT_ID: Pubkey = Pubkey::new_from_array(world::PREDICT_PROGRAM_ID);
pub const CASH_MINT: Pubkey = Pubkey::new_from_array(world::WORLD_CASH_MINT);
pub const OPERATOR: Pubkey = Pubkey::new_from_array(world::WORLD_OPERATOR);
pub const EVENT_AUTHORITY: Pubkey = Pubkey::new_from_array(world::WORLD_EVENT_AUTHORITY);
pub const SPLIT_EXTRA: Pubkey = Pubkey::new_from_array(world::WORLD_SPLIT_EXTRA);
pub const CPI_PROXY_ID: Pubkey = pubkey!("CpiProxyTest1111111111111111111111111111111");

/// Mainnet slot and time close to the fixture dump (2026-12-04).
pub const FIXTURE_SLOT: u64 = 477_461_400;
pub const FIXTURE_UNIX_TS: i64 = 1_796_391_660;

#[derive(Clone, Copy, Debug)]
pub struct WorldMarketFx {
    pub market: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    pub vault: Pubkey,
}

#[derive(Clone, Debug)]
pub struct WorldFixtures {
    pub standalone: WorldMarketFx,
    pub member: WorldMarketFx,
    pub group: Pubkey,
    pub program_sha256: String,
    pub deploy_slot: u64,
}

fn pk_of(v: &serde_json::Value, key: &str) -> Pubkey {
    Pubkey::from_str(v[key].as_str().unwrap_or_else(|| panic!("missing {key}"))).unwrap()
}

pub fn fixtures_dir() -> PathBuf {
    workspace_root().join("tests").join("fixtures").join("world")
}

/// Loads the `prediCt` ELF and every fixture account into `svm`.
pub fn load_world_fixtures(svm: &mut LiteSVM) -> WorldFixtures {
    let dir = fixtures_dir();
    let elf = std::fs::read(dir.join("prediCt.so")).expect("tests/fixtures/world/prediCt.so");
    svm.add_program(PREDICT_ID, &elf).expect("load prediCt");
    let raw = std::fs::read_to_string(dir.join("accounts.json")).expect("accounts.json");
    let doc: serde_json::Value = serde_json::from_str(&raw).unwrap();
    for (addr, a) in doc["accounts"].as_object().unwrap() {
        if a.get("missing").is_some() {
            continue;
        }
        let data = base64::engine::general_purpose::STANDARD
            .decode(a["data_b64"].as_str().unwrap())
            .unwrap();
        svm.set_account(
            Pubkey::from_str(addr).unwrap(),
            Account {
                lamports: a["lamports"].as_u64().unwrap(),
                data,
                owner: Pubkey::from_str(a["owner"].as_str().unwrap()).unwrap(),
                executable: a["executable"].as_bool().unwrap(),
                rent_epoch: 0,
            },
        )
        .unwrap();
    }
    let meta = &doc["meta"];
    let fx = |m: &serde_json::Value| WorldMarketFx {
        market: pk_of(m, "market"),
        yes_mint: pk_of(m, "yes_mint"),
        no_mint: pk_of(m, "no_mint"),
        vault: pk_of(m, "vault"),
    };
    WorldFixtures {
        standalone: fx(&meta["standalone"]),
        member: fx(&meta["member"]),
        group: pk_of(&meta["group"], "group"),
        program_sha256: meta["program"]["elf_sha256"].as_str().unwrap().to_string(),
        deploy_slot: meta["program"]["deploy_slot"].as_u64().unwrap(),
    }
}

/// LiteSVM with sigverify off, the mainnet clock, the World fixtures and the CPI proxy.
pub fn new_world_svm() -> (LiteSVM, WorldFixtures) {
    let mut svm = LiteSVM::new().with_sigverify(false);
    warp_clock(&mut svm, FIXTURE_SLOT, FIXTURE_UNIX_TS);
    let fx = load_world_fixtures(&mut svm);
    svm.add_builtin(CPI_PROXY_ID, CpiProxy::register);
    (svm, fx)
}

// --------------------------------------------------------------------- CPI proxy ----

declare_process_instruction!(CpiProxy, 0, |invoke_context| {
    use solana_program_runtime::__private::InstructionError;
    let (ix, seeds) = {
        let ic = invoke_context
            .transaction_context
            .get_current_instruction_context()?;
        let data = ic.get_instruction_data().to_vec();
        let mut off = 0usize;
        let mut take = |n: usize| -> Result<Vec<u8>, InstructionError> {
            let s = data
                .get(off..off + n)
                .ok_or(InstructionError::InvalidInstructionData)?
                .to_vec();
            off += n;
            Ok(s)
        };
        let n_seeds = take(1)?[0] as usize;
        let mut seeds: Vec<Vec<u8>> = Vec::with_capacity(n_seeds);
        for _ in 0..n_seeds {
            let len = take(1)?[0] as usize;
            seeds.push(take(len)?);
        }
        let n_inner = take(1)?[0] as usize;
        let flags = take(n_inner)?;
        let rest = data[off..].to_vec();
        let program = *ic.get_key_of_instruction_account(0)?;
        let mut metas = Vec::with_capacity(n_inner);
        for (j, f) in flags.iter().enumerate() {
            let key = *ic.get_key_of_instruction_account((j + 1) as u16)?;
            metas.push(AccountMeta {
                pubkey: key,
                is_signer: f & 1 != 0,
                is_writable: f & 2 != 0,
            });
        }
        (
            Instruction {
                program_id: program,
                accounts: metas,
                data: rest,
            },
            seeds,
        )
    };
    let refs: Vec<&[u8]> = seeds.iter().map(|s| s.as_slice()).collect();
    invoke_context.native_invoke_signed(ix, &[&refs])
});

/// PDA of the proxy for `seed`, with the seeds (bump included) that sign for it.
pub fn proxy_pda(seed: &[u8]) -> (Pubkey, Vec<Vec<u8>>) {
    let (pda, bump) = Pubkey::find_program_address(&[seed], &CPI_PROXY_ID);
    (pda, vec![seed.to_vec(), vec![bump]])
}

/// Wraps `(program, roster, data)` so that the proxy signs for `pda` (seeds) and forwards it.
pub fn proxy_ix(
    seeds: &[Vec<u8>],
    pda: Pubkey,
    program: Pubkey,
    roster: &[(Pubkey, bool, bool)],
    data: &[u8],
) -> Instruction {
    let mut d = vec![seeds.len() as u8];
    for s in seeds {
        d.push(s.len() as u8);
        d.extend_from_slice(s);
    }
    d.push(roster.len() as u8);
    for (_, signer, writable) in roster {
        d.push(u8::from(*signer) | (u8::from(*writable) << 1));
    }
    d.extend_from_slice(data);
    let mut accounts = vec![AccountMeta::new_readonly(program, false)];
    for (k, signer, writable) in roster {
        let outer_signer = *signer && *k != pda;
        accounts.push(if *writable {
            AccountMeta::new(*k, outer_signer)
        } else {
            AccountMeta::new_readonly(*k, outer_signer)
        });
    }
    Instruction {
        program_id: CPI_PROXY_ID,
        accounts,
        data: d,
    }
}

/// A plain top-level instruction to `prediCt` from a roster.
pub fn world_ix(roster: &[(Pubkey, bool, bool)], data: &[u8]) -> Instruction {
    Instruction {
        program_id: PREDICT_ID,
        accounts: roster
            .iter()
            .map(|(k, s, w)| {
                if *w {
                    AccountMeta::new(*k, *s)
                } else {
                    AccountMeta::new_readonly(*k, *s)
                }
            })
            .collect(),
        data: data.to_vec(),
    }
}

/// Sends with `payer` signing for real and every other required signer left as a default
/// signature (sigverify is off in the World harness). Used to sign as World's operator.
#[allow(clippy::result_large_err)]
pub fn send_as(
    svm: &mut LiteSVM,
    ixs: &[Instruction],
    payer: &Keypair,
) -> Result<TransactionMetadata, FailedTransactionMetadata> {
    let mut msg = Message::new(ixs, Some(&payer.pubkey()));
    msg.recent_blockhash = svm.latest_blockhash();
    let n = msg.header.num_required_signatures as usize;
    let mut tx = Transaction::new_unsigned(msg);
    tx.signatures = vec![Signature::default(); n];
    tx.signatures[0] = payer.sign_message(&tx.message_data());
    let res = svm.send_transaction(tx);
    svm.expire_blockhash();
    res
}

pub fn send_as_ok(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair, label: &str) -> TransactionMetadata {
    match send_as(svm, ixs, payer) {
        Ok(m) => m,
        Err(f) => panic!("{label} failed: {:?}\n{}", f.err, f.meta.logs.join("\n")),
    }
}

pub fn send_as_err(svm: &mut LiteSVM, ixs: &[Instruction], payer: &Keypair, label: &str) -> String {
    match send_as(svm, ixs, payer) {
        Ok(m) => panic!("{label} unexpectedly succeeded\n{}", m.logs.join("\n")),
        Err(f) => format!("{:?} | {}", f.err, f.meta.logs.join(" | ")),
    }
}

// ------------------------------------------------------------------- token utils ----

pub fn ata(owner: &Pubkey, mint: &Pubkey, token_program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(
        &[owner.as_ref(), token_program.as_ref(), mint.as_ref()],
        &ASSOCIATED_TOKEN_PROGRAM_ID,
    )
    .0
}

pub fn create_ata_idempotent_ix(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey, token_program: &Pubkey) -> Instruction {
    Instruction {
        program_id: ASSOCIATED_TOKEN_PROGRAM_ID,
        accounts: vec![
            AccountMeta::new(*payer, true),
            AccountMeta::new(ata(owner, mint, token_program), false),
            AccountMeta::new_readonly(*owner, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(SYSTEM_PROGRAM_ID, false),
            AccountMeta::new_readonly(*token_program, false),
        ],
        data: vec![1],
    }
}

/// Creates Token-2022 ATAs of `owner` for each mint and returns them in order.
pub fn create_atas(svm: &mut LiteSVM, payer: &Keypair, owner: &Pubkey, mints: &[Pubkey]) -> Vec<Pubkey> {
    let ixs: Vec<Instruction> = mints
        .iter()
        .map(|m| create_ata_idempotent_ix(&payer.pubkey(), owner, m, &TOKEN_2022_PROGRAM_ID))
        .collect();
    send_as_ok(svm, &ixs, payer, "create_atas");
    mints.iter().map(|m| ata(owner, m, &TOKEN_2022_PROGRAM_ID)).collect()
}

pub fn token_amount(svm: &LiteSVM, account: &Pubkey) -> u64 {
    match svm.get_account(account) {
        Some(a) if a.data.len() >= 72 => u64::from_le_bytes(a.data[64..72].try_into().unwrap()),
        _ => 0,
    }
}

pub fn mint_supply(svm: &LiteSVM, mint: &Pubkey) -> u64 {
    let a = svm.get_account(mint).unwrap();
    u64::from_le_bytes(a.data[36..44].try_into().unwrap())
}

/// Credits `amount` raw tokens to `account` by editing the token account and the mint supply
/// (CASH has an off-curve Bridge mint authority, so the tests cannot mint it).
pub fn credit_tokens(svm: &mut LiteSVM, account: &Pubkey, mint: &Pubkey, amount: u64) {
    let mut a = svm.get_account(account).unwrap();
    let bal = u64::from_le_bytes(a.data[64..72].try_into().unwrap());
    a.data[64..72].copy_from_slice(&(bal + amount).to_le_bytes());
    svm.set_account(*account, a).unwrap();
    let mut m = svm.get_account(mint).unwrap();
    let sup = u64::from_le_bytes(m.data[36..44].try_into().unwrap());
    m.data[36..44].copy_from_slice(&(sup + amount).to_le_bytes());
    svm.set_account(*mint, m).unwrap();
}

pub fn user_settings_pda(user: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[world::USER_SETTINGS_SEED, user.as_ref()], &PREDICT_ID).0
}

pub fn read_world_market(svm: &LiteSVM, market: &Pubkey) -> Option<world::WorldMarketView> {
    let a = svm.get_account(market)?;
    if a.owner != PREDICT_ID || a.lamports == 0 {
        return None;
    }
    world::parse_world_market(&a.data).ok()
}

// --------------------------------------------------------- World roster builders ----

pub fn split_roster(user: Pubkey, m: &WorldMarketFx, user_cash: Pubkey, user_yes: Pubkey, user_no: Pubkey, extra: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::SplitAccounts {
        user,
        market: m.market,
        settlement_mint: CASH_MINT,
        yes_mint: m.yes_mint,
        no_mint: m.no_mint,
        user_cash,
        vault: m.vault,
        user_yes,
        user_no,
        settlement_token_program: TOKEN_2022_PROGRAM_ID,
        outcome_token_program: TOKEN_2022_PROGRAM_ID,
        extra,
    }
    .ordered()
    .to_vec()
}

pub fn merge_roster(user: Pubkey, m: &WorldMarketFx, user_cash: Pubkey, user_yes: Pubkey, user_no: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::MergeAccounts {
        user,
        market: m.market,
        settlement_mint: CASH_MINT,
        yes_mint: m.yes_mint,
        no_mint: m.no_mint,
        user_cash,
        vault: m.vault,
        user_yes,
        user_no,
        settlement_token_program: TOKEN_2022_PROGRAM_ID,
        outcome_token_program: TOKEN_2022_PROGRAM_ID,
    }
    .ordered()
    .to_vec()
}

pub fn merge_group_roster(user: Pubkey, group: Pubkey, m: &WorldMarketFx, user_cash: Pubkey, user_yes: Pubkey, user_no: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::MergeGroupMemberAccounts {
        user,
        group,
        market: m.market,
        settlement_mint: CASH_MINT,
        yes_mint: m.yes_mint,
        no_mint: m.no_mint,
        user_cash,
        group_vault: m.vault,
        user_yes,
        user_no,
        settlement_token_program: TOKEN_2022_PROGRAM_ID,
        outcome_token_program: TOKEN_2022_PROGRAM_ID,
    }
    .ordered()
    .to_vec()
}

pub fn redeem_roster(user: Pubkey, m: &WorldMarketFx, mint: Pubkey, user_outcome: Pubkey, user_cash: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::RedeemOutcomeAccounts {
        user,
        market: m.market,
        settlement_mint: CASH_MINT,
        mint,
        user_outcome,
        user_cash,
        vault: m.vault,
        settlement_token_program: TOKEN_2022_PROGRAM_ID,
        outcome_token_program: TOKEN_2022_PROGRAM_ID,
        event_authority: EVENT_AUTHORITY,
        program: PREDICT_ID,
    }
    .ordered()
    .to_vec()
}

pub fn redeem_group_roster(user: Pubkey, group: Pubkey, m: &WorldMarketFx, mint: Pubkey, user_outcome: Pubkey, user_cash: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::RedeemOutcomeGroupMemberAccounts {
        user,
        group,
        market: m.market,
        settlement_mint: CASH_MINT,
        mint,
        user_outcome,
        user_cash,
        group_vault: m.vault,
        settlement_token_program: TOKEN_2022_PROGRAM_ID,
        outcome_token_program: TOKEN_2022_PROGRAM_ID,
        event_authority: EVENT_AUTHORITY,
        program: PREDICT_ID,
    }
    .ordered()
    .to_vec()
}

pub fn create_settings_roster(user: Pubkey, payer: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::CreateUserSettingsAccounts {
        user,
        payer,
        user_settings: user_settings_pda(&user),
        system_program: SYSTEM_PROGRAM_ID,
    }
    .ordered()
    .to_vec()
}

pub fn update_settings_roster(user: Pubkey) -> Vec<(Pubkey, bool, bool)> {
    world::UpdateUserSettingsAccounts {
        user,
        user_settings: user_settings_pda(&user),
    }
    .ordered()
    .to_vec()
}

// Operator-only instructions, rosters as decoded from mainnet transactions.

pub fn determine_ix(market: Pubkey, yes_bps: u16, indicative: bool) -> Instruction {
    let disc = if indicative {
        world::IX_DETERMINE_OUTCOME_INDICATIVE
    } else {
        world::IX_DETERMINE_OUTCOME
    };
    world_ix(
        &[
            (OPERATOR, true, true),
            (market, false, true),
            (EVENT_AUTHORITY, false, false),
            (PREDICT_ID, false, false),
        ],
        &world::determine_data(disc, yes_bps),
    )
}

pub fn determine_group_member_ix(group: Pubkey, market: Pubkey, yes_bps: u16) -> Instruction {
    world_ix(
        &[
            (OPERATOR, true, true),
            (group, false, true),
            (market, false, true),
            (EVENT_AUTHORITY, false, false),
            (PREDICT_ID, false, false),
        ],
        &world::determine_data(world::IX_DETERMINE_OUTCOME_GROUP_MEMBER, yes_bps),
    )
}

/// `redeem_outcome_for_user` (16 accounts): the operator pushes `user`'s winning tokens.
pub fn redeem_for_user_ix(user: Pubkey, m: &WorldMarketFx, mint: Pubkey, user_outcome: Pubkey, receiver: Pubkey) -> Instruction {
    world_ix(
        &[
            (OPERATOR, true, true),
            (user, false, true),
            (m.market, false, false),
            (CASH_MINT, false, false),
            (mint, false, true),
            (user_outcome, false, true),
            (receiver, false, true),
            (ata(&receiver, &CASH_MINT, &TOKEN_2022_PROGRAM_ID), false, true),
            (m.vault, false, true),
            (user_settings_pda(&user), false, false),
            (TOKEN_2022_PROGRAM_ID, false, false),
            (TOKEN_2022_PROGRAM_ID, false, false),
            (ASSOCIATED_TOKEN_PROGRAM_ID, false, false),
            (SYSTEM_PROGRAM_ID, false, false),
            (EVENT_AUTHORITY, false, false),
            (PREDICT_ID, false, false),
        ],
        &world::IX_REDEEM_OUTCOME_FOR_USER,
    )
}

/// `close_market` (11 accounts): rent and leftovers to the operator's CASH ATA.
pub fn close_market_ix(m: &WorldMarketFx) -> Instruction {
    world_ix(
        &[
            (m.market, false, true),
            (OPERATOR, true, true),
            (CASH_MINT, false, false),
            (ata(&OPERATOR, &CASH_MINT, &TOKEN_2022_PROGRAM_ID), false, true),
            (m.yes_mint, false, true),
            (m.no_mint, false, true),
            (m.vault, false, true),
            (TOKEN_2022_PROGRAM_ID, false, false),
            (TOKEN_2022_PROGRAM_ID, false, false),
            (EVENT_AUTHORITY, false, false),
            (PREDICT_ID, false, false),
        ],
        &world::IX_CLOSE_MARKET,
    )
}

/// `burn_worthless_outcome` (7 accounts, no signer).
pub fn burn_worthless_ix(market: Pubkey, mint: Pubkey, token_account: Pubkey, owner: Pubkey) -> Instruction {
    world_ix(
        &[
            (market, false, false),
            (mint, false, true),
            (token_account, false, true),
            (owner, false, true),
            (TOKEN_2022_PROGRAM_ID, false, false),
            (EVENT_AUTHORITY, false, false),
            (PREDICT_ID, false, false),
        ],
        &world::IX_BURN_WORTHLESS_OUTCOME,
    )
}

/// World harness plus the SBF build of `blender_binary` (needs `target/deploy/blender_binary.so`).
pub fn new_world_svm_with_binary() -> (LiteSVM, WorldFixtures) {
    let (mut svm, fx) = new_world_svm();
    crate::load_program_so(&mut svm, crate::BLENDER_BINARY_ID, "blender_binary.so");
    (svm, fx)
}

/// A wallet that obtained World YES/NO through a (simulated) DFlow-orchestrated split:
/// the split authority is impersonated, as only DFlow can sign for it on mainnet.
pub struct WorldWallet {
    pub kp: Keypair,
    pub cash: Pubkey,
    pub yes: Pubkey,
    pub no: Pubkey,
}

pub fn world_wallet_with_sets(svm: &mut LiteSVM, payer: &Keypair, m: &WorldMarketFx, raw_sets: u64, extra_cash: u64) -> WorldWallet {
    let kp = crate::funded_keypair(svm, 5_000_000_000);
    let a = create_atas(svm, payer, &kp.pubkey(), &[CASH_MINT, m.yes_mint, m.no_mint]);
    credit_tokens(svm, &a[0], &CASH_MINT, raw_sets + extra_cash);
    if raw_sets > 0 {
        let r = split_roster(kp.pubkey(), m, a[0], a[1], a[2], SPLIT_EXTRA);
        send_as_ok(svm, &[world_ix(&r, &world::amount_ix_data(world::IX_SPLIT, raw_sets))], &kp, "wallet split (authority impersonated)");
    }
    WorldWallet { kp, cash: a[0], yes: a[1], no: a[2] }
}
