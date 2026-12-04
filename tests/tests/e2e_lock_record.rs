//! SUREBET lock record (`begin_lock` 32, `record_lock` 33, `LockEvent`) end to end in
//! LiteSVM with the SBF build of `blender_binary`, the SPL Token and Token-2022 programs and
//! World's mainnet CASH mint (`tests/fixtures/world`). Every lock transaction here has one
//! signer, the user: the balance rise between `begin_lock` and `record_lock` is a real
//! `TransferChecked` from a counterparty account the user may draw from as delegate.
//! `#[ignore]` until `target/deploy/blender_binary.so` exists:
//! `cargo test -p blender-tests --test e2e_lock_record -- --include-ignored`.
#![allow(clippy::result_large_err)]

use blender_tests::lock::*;
use blender_tests::world::*;
use blender_tests::{
    create_mint, funded_keypair, read_anchor_pod, spl_mint_to_ix, spl_transfer_checked_ix,
    BLENDER_BINARY_ID, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID,
};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_pubkey::Pubkey;
use solana_signer::Signer;

/// One unit of a 6-decimal base mint.
const USD: u64 = 1_000_000;

struct Trader {
    kp: Keypair,
    mint: Pubkey,
    token_program: Pubkey,
    /// The trader's canonical ATA of `mint`.
    base: Pubkey,
    /// Counterparty account the trader may draw from as delegate: stands in for the net
    /// payout of the legs inside a one-signer lock transaction.
    source: Pubkey,
}

impl Trader {
    fn user(&self) -> Pubkey {
        self.kp.pubkey()
    }

    /// `amount` from the counterparty into the trader's ATA.
    fn payout(&self, amount: u64) -> Instruction {
        spl_transfer_checked_ix(&self.token_program, &self.source, &self.mint, &self.base, &self.user(), amount, 6)
    }

    /// `amount` from the trader's ATA to the counterparty.
    fn pay(&self, amount: u64) -> Instruction {
        spl_transfer_checked_ix(&self.token_program, &self.base, &self.mint, &self.source, &self.user(), amount, 6)
    }

    /// The lock transaction's profit guard: TransferChecked of the ATA to itself for exactly
    /// `min_balance_after`, which fails below it.
    fn guard(&self, min_balance_after: u64) -> Instruction {
        spl_transfer_checked_ix(&self.token_program, &self.base, &self.mint, &self.base, &self.user(), min_balance_after, 6)
    }

    fn begin(&self, opportunity: [u8; 32], notional: u64, kind: u8) -> Instruction {
        ix_begin_lock(self.user(), self.mint, self.token_program, opportunity, notional, kind)
    }

    fn record(&self) -> Instruction {
        ix_record_lock(self.user(), self.base)
    }

    fn cursor(&self) -> Pubkey {
        pda_lock_cursor(&self.user()).0
    }
}

fn setup() -> (LiteSVM, Keypair) {
    let (mut svm, _fx) = new_world_svm_with_binary();
    let admin = funded_keypair(&mut svm, 100_000_000_000);
    install_usdc_mint(&mut svm, &admin.pubkey());
    (svm, admin)
}

fn usdc_trader(svm: &mut LiteSVM, admin: &Keypair, balance: u64, source_balance: u64) -> Trader {
    let kp = funded_keypair(svm, 10_000_000_000);
    let maker = funded_keypair(svm, 1_000_000_000);
    let tp = TOKEN_PROGRAM_ID;
    send_as_ok(
        svm,
        &[
            create_ata_idempotent_ix(&admin.pubkey(), &kp.pubkey(), &USDC_MINT, &tp),
            create_ata_idempotent_ix(&admin.pubkey(), &maker.pubkey(), &USDC_MINT, &tp),
        ],
        admin,
        "USDC ATAs",
    );
    let base = ata(&kp.pubkey(), &USDC_MINT, &tp);
    let source = ata(&maker.pubkey(), &USDC_MINT, &tp);
    let mut mint_ixs = vec![spl_mint_to_ix(&tp, &USDC_MINT, &source, &admin.pubkey(), source_balance)];
    if balance > 0 {
        mint_ixs.push(spl_mint_to_ix(&tp, &USDC_MINT, &base, &admin.pubkey(), balance));
    }
    send_as_ok(svm, &mint_ixs, admin, "mint USDC");
    send_as_ok(svm, &[spl_approve_ix(&tp, &source, &kp.pubkey(), &maker.pubkey(), u64::MAX)], &maker, "approve");
    Trader { kp, mint: USDC_MINT, token_program: tp, base, source }
}

fn cash_trader(svm: &mut LiteSVM, admin: &Keypair, balance: u64, source_balance: u64) -> Trader {
    let kp = funded_keypair(svm, 10_000_000_000);
    let maker = funded_keypair(svm, 1_000_000_000);
    let base = create_atas(svm, admin, &kp.pubkey(), &[CASH_MINT])[0];
    let source = create_atas(svm, admin, &maker.pubkey(), &[CASH_MINT])[0];
    if balance > 0 {
        credit_tokens(svm, &base, &CASH_MINT, balance);
    }
    credit_tokens(svm, &source, &CASH_MINT, source_balance);
    send_as_ok(
        svm,
        &[spl_approve_ix(&TOKEN_2022_PROGRAM_ID, &source, &kp.pubkey(), &maker.pubkey(), u64::MAX)],
        &maker,
        "approve CASH",
    );
    Trader { kp, mint: CASH_MINT, token_program: TOKEN_2022_PROGRAM_ID, base, source }
}

fn opp(tag: u8) -> [u8; 32] {
    core::array::from_fn(|i| tag ^ (i as u8).wrapping_mul(37))
}

fn cursor_of(svm: &LiteSVM, t: &Trader) -> LockCursorPod {
    read_anchor_pod(svm, &t.cursor())
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn usdc_lock_logs_the_measured_profit_and_reuses_the_cursor() {
    let (mut svm, admin) = setup();
    let t = usdc_trader(&mut svm, &admin, 250 * USD, 10_000 * USD);
    let (cursor, bump) = pda_lock_cursor(&t.user());
    assert!(svm.get_account(&cursor).is_none_or(|a| a.lamports == 0), "no cursor before the first lock");

    // flash borrow, legs and repay net out to `profit` in the user's ATA; record before the guard
    let pre = token_amount(&svm, &t.base);
    let lamports0 = svm.get_balance(&t.user()).unwrap();
    let profit = 3_141_592;
    let meta = send_as_ok(
        &mut svm,
        &[t.begin(opp(1), 1_000 * USD, KIND_ATOMIC), t.payout(profit), t.record(), t.guard(pre + profit)],
        &t.kp,
        "first lock",
    );
    println!("first lock (cursor created): {} CU", meta.compute_units_consumed);
    assert_eq!(token_amount(&svm, &t.base), pre + profit);

    // exactly one 121-byte LockEvent, logged inside blender_binary's own invocation
    let raw = program_data_logs(&meta.logs, &BLENDER_BINARY_ID);
    assert_eq!(raw.len(), 1, "{}", meta.logs.join("\n"));
    assert_eq!(raw[0].len(), 121);
    assert_eq!(raw[0][..8], anchor_disc("event", "LockEvent"));
    let expected = LockEventView {
        user: t.user(),
        opportunity: opp(1),
        base_mint: USDC_MINT,
        notional: 1_000 * USD,
        profit,
        kind: KIND_ATOMIC,
    };
    assert_eq!(lock_events(&meta.logs), vec![expected]);
    // byte-exact against the contract layout
    let mut wire = anchor_disc("event", "LockEvent").to_vec();
    wire.extend_from_slice(t.user().as_ref());
    wire.extend_from_slice(&opp(1));
    wire.extend_from_slice(USDC_MINT.as_ref());
    wire.extend_from_slice(&(1_000 * USD).to_le_bytes());
    wire.extend_from_slice(&profit.to_le_bytes());
    wire.push(KIND_ATOMIC);
    assert_eq!(raw[0], wire);

    // the cursor PDA was created on first use, paid by the user, and is cleared again
    let acc = svm.get_account(&cursor).unwrap();
    let rent = svm.minimum_balance_for_rent_exemption(LOCK_CURSOR_SPACE);
    assert_eq!((acc.owner, acc.data.len(), acc.lamports), (BLENDER_BINARY_ID, LOCK_CURSOR_SPACE, rent));
    assert_eq!(acc.data[..8], anchor_disc("account", "LockCursor"));
    assert_eq!(lamports0 - svm.get_balance(&t.user()).unwrap(), rent + meta.fee);
    let c = cursor_of(&svm, &t);
    assert_eq!((c.user, c.bump, c.active), (t.user().to_bytes(), bump, 0));
    assert_eq!((c.base_ata, c.base_mint, c.opportunity), ([0; 32], [0; 32], [0; 32]));
    assert_eq!((c.pre_balance, c.notional, c.kind), (0, 0, 0));

    // second lock: same cursor, no new rent; kind RACE
    let lamports1 = svm.get_balance(&t.user()).unwrap();
    let meta = send_as_ok(
        &mut svm,
        &[t.begin(opp(2), 40 * USD, KIND_RACE), t.payout(7), t.record(), t.guard(pre + profit + 7)],
        &t.kp,
        "second lock",
    );
    println!("second lock (cursor reused): {} CU", meta.compute_units_consumed);
    assert_eq!(
        lock_events(&meta.logs),
        vec![LockEventView { user: t.user(), opportunity: opp(2), base_mint: USDC_MINT, notional: 40 * USD, profit: 7, kind: KIND_RACE }]
    );
    assert_eq!(lamports1 - svm.get_balance(&t.user()).unwrap(), meta.fee);
    assert_eq!(svm.get_account(&cursor).unwrap().lamports, rent);
    assert_eq!(cursor_of(&svm, &t).active, 0);

    // two locks in one transaction, one begin/record pair each
    let meta = send_as_ok(
        &mut svm,
        &[
            t.begin(opp(3), 10 * USD, KIND_ATOMIC),
            t.payout(5),
            t.record(),
            t.begin(opp(4), 20 * USD, KIND_ATOMIC),
            t.payout(9),
            t.record(),
        ],
        &t.kp,
        "two locks in one transaction",
    );
    let events = lock_events(&meta.logs);
    assert_eq!(events.iter().map(|e| (e.opportunity, e.notional, e.profit)).collect::<Vec<_>>(), vec![(opp(3), 10 * USD, 5), (opp(4), 20 * USD, 9)]);
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn cash_lock_on_token_2022() {
    let (mut svm, admin) = setup();
    let t = cash_trader(&mut svm, &admin, 12 * USD, 5_000 * USD);
    let pre = token_amount(&svm, &t.base);
    let profit = 2 * USD + 17;
    let meta = send_as_ok(
        &mut svm,
        &[t.begin(opp(9), 300 * USD, KIND_ATOMIC), t.payout(profit), t.record(), t.guard(pre + profit)],
        &t.kp,
        "CASH lock",
    );
    let post = token_amount(&svm, &t.base);
    assert_eq!(post - pre, profit);
    assert_eq!(
        lock_events(&meta.logs),
        vec![LockEventView { user: t.user(), opportunity: opp(9), base_mint: CASH_MINT, notional: 300 * USD, profit, kind: KIND_ATOMIC }]
    );
    assert_eq!(cursor_of(&svm, &t).active, 0);
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn record_without_begin_in_the_same_transaction_is_refused() {
    let (mut svm, admin) = setup();
    let t = usdc_trader(&mut svm, &admin, 100 * USD, 1_000 * USD);

    // no cursor at all
    let e = send_as_err(&mut svm, &[t.payout(5), t.record()], &t.kp, "record before any begin");
    assert!(e.contains("InstructionError(1, UninitializedAccount)"), "{e}");
    assert!(svm.get_account(&t.cursor()).is_none_or(|a| a.lamports == 0));

    // begin_lock alone leaves the cursor open with that transaction's balance
    let pre = token_amount(&svm, &t.base);
    send_as_ok(&mut svm, &[t.begin(opp(1), 100 * USD, KIND_ATOMIC)], &t.kp, "begin alone");
    let c = cursor_of(&svm, &t);
    assert_eq!((c.active, c.pre_balance, c.notional, c.kind), (1, pre, 100 * USD, KIND_ATOMIC));
    assert_eq!((c.base_ata, c.base_mint, c.opportunity), (t.base.to_bytes(), USDC_MINT.to_bytes(), opp(1)));

    // funds arriving in a later transaction cannot be recorded against that stale balance
    let e = send_as_err(&mut svm, &[t.payout(5), t.record()], &t.kp, "record in a later transaction");
    assert!(e.contains(ERR_LOCK_NOT_BEGUN), "{e}");

    // another user's begin_lock in the same transaction does not count
    let other = usdc_trader(&mut svm, &admin, 1, 10);
    let e = send_as_err(&mut svm, &[other.begin(opp(2), USD, KIND_ATOMIC), t.payout(5), t.record()], &t.kp, "another user's begin");
    assert!(e.contains(ERR_LOCK_NOT_BEGUN), "{e}");

    // a begin_lock reached through a CPI does not count (top-level begins only)
    let (pda, seeds) = proxy_pda(b"lock-begin");
    let cpi_begin = proxy_ix(&seeds, pda, BLENDER_BINARY_ID, &begin_lock_roster(t.user(), USDC_MINT, TOKEN_PROGRAM_ID), &begin_lock_data(opp(3), USD, KIND_ATOMIC));
    let e = send_as_err(&mut svm, &[cpi_begin, t.payout(5), t.record()], &t.kp, "begin via CPI");
    assert!(e.contains(ERR_LOCK_NOT_BEGUN), "{e}");

    // a begin_lock after the record does not count
    let e = send_as_err(&mut svm, &[t.payout(5), t.record(), t.begin(opp(4), USD, KIND_ATOMIC)], &t.kp, "begin after record");
    assert!(e.contains(ERR_LOCK_NOT_BEGUN), "{e}");

    // the stale cursor is still open and unchanged; a proper lock overwrites it
    assert_eq!(cursor_of(&svm, &t).pre_balance, pre);
    let meta = send_as_ok(&mut svm, &[t.begin(opp(5), 100 * USD, KIND_ATOMIC), t.payout(5), t.record()], &t.kp, "proper lock");
    assert_eq!(lock_events(&meta.logs)[0].profit, 5);

    // and a recorded lock cannot be recorded again later
    let e = send_as_err(&mut svm, &[t.payout(5), t.record()], &t.kp, "record after the lock closed");
    assert!(e.contains(ERR_LOCK_INACTIVE), "{e}");
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn record_without_profit_is_refused() {
    let (mut svm, admin) = setup();
    let t = usdc_trader(&mut svm, &admin, 100 * USD, 1_000 * USD);
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.record()], &t.kp, "no change");
    assert!(e.contains(ERR_LOCK_NO_PROFIT), "{e}");
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.pay(5), t.record()], &t.kp, "a loss");
    assert!(e.contains(ERR_LOCK_NO_PROFIT), "{e}");
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.pay(5), t.payout(5), t.record()], &t.kp, "break even");
    assert!(e.contains(ERR_LOCK_NO_PROFIT), "{e}");
    // nothing was written: the first lock still creates the cursor
    assert!(svm.get_account(&t.cursor()).is_none_or(|a| a.lamports == 0));
    let meta = send_as_ok(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.pay(5), t.payout(6), t.record()], &t.kp, "net +1");
    assert_eq!(lock_events(&meta.logs)[0].profit, 1);
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn foreign_base_mint_and_bad_params_are_refused() {
    let (mut svm, admin) = setup();
    let t = usdc_trader(&mut svm, &admin, 100 * USD, 1_000 * USD);
    let user = t.user();

    // a foreign SPL mint, with a real ATA and balance
    let foreign = create_mint(&mut svm, &admin, &admin.pubkey(), 6, TOKEN_PROGRAM_ID);
    send_as_ok(&mut svm, &[create_ata_idempotent_ix(&admin.pubkey(), &user, &foreign, &TOKEN_PROGRAM_ID)], &admin, "foreign ATA");
    send_as_ok(&mut svm, &[spl_mint_to_ix(&TOKEN_PROGRAM_ID, &foreign, &ata(&user, &foreign, &TOKEN_PROGRAM_ID), &admin.pubkey(), 50 * USD)], &admin, "mint foreign");
    let e = send_as_err(&mut svm, &[ix_begin_lock(user, foreign, TOKEN_PROGRAM_ID, opp(1), USD, KIND_ATOMIC)], &t.kp, "foreign SPL mint");
    assert!(e.contains(ERR_LOCK_BASE_MINT), "{e}");

    // a foreign Token-2022 mint
    let foreign22 = create_mint(&mut svm, &admin, &admin.pubkey(), 6, TOKEN_2022_PROGRAM_ID);
    create_atas(&mut svm, &admin, &user, &[foreign22]);
    let e = send_as_err(&mut svm, &[ix_begin_lock(user, foreign22, TOKEN_2022_PROGRAM_ID, opp(1), USD, KIND_ATOMIC)], &t.kp, "foreign Token-2022 mint");
    assert!(e.contains(ERR_LOCK_BASE_MINT), "{e}");

    // CASH is only accepted under Token-2022: an SPL Token account claiming the CASH mint at
    // the SPL-program ATA address (planted; SPL Token never holds CASH) is refused
    let planted = ata(&user, &CASH_MINT, &TOKEN_PROGRAM_ID);
    let mut data = vec![0u8; 165];
    data[0..32].copy_from_slice(CASH_MINT.as_ref());
    data[32..64].copy_from_slice(user.as_ref());
    data[64..72].copy_from_slice(&(9 * USD).to_le_bytes());
    data[108] = 1; // initialized
    let lamports = svm.minimum_balance_for_rent_exemption(165);
    svm.set_account(planted, Account { lamports, data, owner: TOKEN_PROGRAM_ID, executable: false, rent_epoch: 0 }).unwrap();
    let e = send_as_err(&mut svm, &[ix_begin_lock(user, CASH_MINT, TOKEN_PROGRAM_ID, opp(1), USD, KIND_ATOMIC)], &t.kp, "CASH under SPL Token");
    assert!(e.contains(ERR_LOCK_BASE_MINT), "{e}");

    // a USDC token account of the user that is not the canonical ATA
    let side = blender_tests::create_token_account(&mut svm, &admin, &USDC_MINT, &user, TOKEN_PROGRAM_ID);
    let mut ix = t.begin(opp(1), USD, KIND_ATOMIC);
    ix.accounts[3] = AccountMeta::new_readonly(side, false);
    let e = send_as_err(&mut svm, &[ix], &t.kp, "non-ATA base account");
    assert!(e.contains("Custom(2012)"), "{e}");

    // notional 0, kind other than 0 / 1
    let e = send_as_err(&mut svm, &[t.begin(opp(1), 0, KIND_ATOMIC)], &t.kp, "zero notional");
    assert!(e.contains(ERR_LOCK_PARAMS_INVALID), "{e}");
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, 2)], &t.kp, "kind 2");
    assert!(e.contains(ERR_LOCK_PARAMS_INVALID), "{e}");

    // none of that created the cursor; record_lock only reads the ATA begin_lock measured
    assert!(svm.get_account(&t.cursor()).is_none_or(|a| a.lamports == 0));
    let mut ix = t.record();
    ix.accounts[2] = AccountMeta::new_readonly(t.source, false);
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.payout(5), ix], &t.kp, "record on another account");
    assert!(e.contains("Custom(2012)"), "{e}");
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn second_record_in_the_same_transaction_is_refused() {
    let (mut svm, admin) = setup();
    let t = usdc_trader(&mut svm, &admin, 100 * USD, 1_000 * USD);
    let e = send_as_err(
        &mut svm,
        &[t.begin(opp(1), USD, KIND_ATOMIC), t.payout(5), t.record(), t.payout(5), t.record()],
        &t.kp,
        "second record",
    );
    assert!(e.contains(ERR_LOCK_INACTIVE), "{e}");
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.payout(5), t.record(), t.record()], &t.kp, "record twice");
    assert!(e.contains(ERR_LOCK_INACTIVE), "{e}");
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn record_through_a_cpi_is_refused() {
    let (mut svm, admin) = setup();
    let t = usdc_trader(&mut svm, &admin, 100 * USD, 1_000 * USD);
    let (pda, seeds) = proxy_pda(b"lock-record");
    let cpi_record = proxy_ix(&seeds, pda, BLENDER_BINARY_ID, &record_lock_roster(t.user(), t.base), &[IX_RECORD_LOCK]);
    let e = send_as_err(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.payout(5), cpi_record], &t.kp, "record via CPI");
    assert!(e.contains(ERR_LOCK_NOT_TOP_LEVEL), "{e}");
    // the same lock with a top-level record passes
    let meta = send_as_ok(&mut svm, &[t.begin(opp(1), USD, KIND_ATOMIC), t.payout(5), t.record()], &t.kp, "top-level record");
    assert_eq!(lock_events(&meta.logs).len(), 1);
}
