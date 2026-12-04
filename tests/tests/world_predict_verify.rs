//! "Verify first" items 1 to 3 of the design doc, against the deployed World `prediCt` ELF
//! (mainnet bytes, `tests/fixtures/world/prediCt.so`) and mainnet accounts, in LiteSVM.
//!
//! PDA-signed CPIs go through the test-only `CpiProxy` builtin (`native_invoke_signed`) with
//! the exact rosters and encodings `blender_binary` uses (`blender_math::world`), so a roster
//! or flag the real program rejects fails here. Sigverify is off only to sign as World's
//! operator (outcome postings, forced redemption, close) and as the DFlow-side split
//! authority; nothing is sent anywhere.
#![allow(clippy::result_large_err)]

use blender_math::world as w;
use blender_tests::funded_keypair;
use blender_tests::world::*;
use litesvm::types::{FailedTransactionMetadata, TransactionMetadata};
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_pubkey::Pubkey;
use solana_signer::Signer;

type TxResult = Result<TransactionMetadata, FailedTransactionMetadata>;

fn err_text(r: TxResult) -> String {
    match r {
        Ok(m) => panic!("expected failure, got success:\n{}", m.logs.join("\n")),
        Err(f) => format!("{:?} | {}", f.err, f.meta.logs.join(" | ")),
    }
}

fn ok(r: TxResult, label: &str) -> TransactionMetadata {
    match r {
        Ok(m) => m,
        Err(f) => panic!("{label}: {:?}\n{}", f.err, f.meta.logs.join("\n")),
    }
}

/// A vault-like PDA of the proxy with CASH/YES/NO ATAs and `cash` raw CASH.
struct PdaHolder {
    pda: Pubkey,
    seeds: Vec<Vec<u8>>,
    cash: Pubkey,
    yes: Pubkey,
    no: Pubkey,
}

fn pda_holder(svm: &mut LiteSVM, payer: &Keypair, m: &WorldMarketFx, seed: &[u8], cash: u64) -> PdaHolder {
    let (pda, seeds) = proxy_pda(seed);
    let a = create_atas(svm, payer, &pda, &[CASH_MINT, m.yes_mint, m.no_mint]);
    credit_tokens(svm, &a[0], &CASH_MINT, cash);
    PdaHolder { pda, seeds, cash: a[0], yes: a[1], no: a[2] }
}

fn pda_split(svm: &mut LiteSVM, payer: &Keypair, h: &PdaHolder, m: &WorldMarketFx, amount: u64, authority_signs: bool) -> TxResult {
    let mut r = split_roster(h.pda, m, h.cash, h.yes, h.no, SPLIT_EXTRA);
    r[11].1 = authority_signs;
    send_as(svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_SPLIT, amount))], payer)
}

fn pda_merge(svm: &mut LiteSVM, payer: &Keypair, h: &PdaHolder, m: &WorldMarketFx, amount: u64) -> TxResult {
    let r = merge_roster(h.pda, m, h.cash, h.yes, h.no);
    send_as(svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_MERGE, amount))], payer)
}

fn pda_redeem(svm: &mut LiteSVM, payer: &Keypair, h: &PdaHolder, m: &WorldMarketFx, yes: bool, amount: u64) -> TxResult {
    let (mint, acct) = if yes { (m.yes_mint, h.yes) } else { (m.no_mint, h.no) };
    let r = redeem_roster(h.pda, m, mint, acct, h.cash);
    send_as(svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_REDEEM_OUTCOME, amount))], payer)
}

fn pda_opt_out(svm: &mut LiteSVM, payer: &Keypair, h: &PdaHolder) -> TxResult {
    send_as(
        svm,
        &[
            proxy_ix(&h.seeds, h.pda, PREDICT_ID, &create_settings_roster(h.pda, payer.pubkey()), &w::IX_CREATE_USER_SETTINGS_IDEMPOTENT),
            proxy_ix(&h.seeds, h.pda, PREDICT_ID, &update_settings_roster(h.pda), &w::update_user_settings_data(true)),
        ],
        payer,
    )
}

#[test]
fn fixture_is_the_deployed_program() {
    let (svm, fx) = new_world_svm();
    let elf = std::fs::read(fixtures_dir().join("prediCt.so")).unwrap();
    use sha2::Digest;
    let digest: String = sha2::Sha256::digest(&elf).iter().map(|b| format!("{b:02x}")).collect();
    assert_eq!(digest, fx.program_sha256, "ELF bytes match the dump metadata");
    assert!(elf.len() > 800_000 && &elf[..4] == b"\x7fELF");
    assert_eq!(fx.deploy_slot, 474_014_577, "fixture taken from the 2026-11-26 deploy");
    let m = read_world_market(&svm, &fx.standalone.market).expect("live market fixture");
    assert_eq!(m.authority, w::WORLD_OPERATOR);
    assert_eq!(m.settlement_mint, w::WORLD_CASH_MINT);
    assert_eq!(m.determined_at_slot, 0);
    assert_eq!(m.yes_value_indicative, w::INDICATIVE_NONE);
}

/// Verify first, item 1: a PDA creates its `UserSettings` (separate rent payer) and
/// `auto_redeem_disabled` blocks `redeem_outcome_for_user` on that PDA. Item 3: the market
/// cannot close while the PDA holds a winning unit.
#[test]
fn pda_user_settings_opt_out_blocks_forced_redeem_and_market_close() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.standalone;
    let h = pda_holder(&mut svm, &payer, &m, b"vault", 100_000_000);

    ok(pda_opt_out(&mut svm, &payer, &h), "create + update user settings (PDA signs)");
    let s = svm.get_account(&user_settings_pda(&h.pda)).unwrap();
    assert_eq!(s.owner, PREDICT_ID);
    assert_eq!(s.data.len(), w::USER_SETTINGS_LEN);
    assert_eq!(&s.data[..8], &w::USER_SETTINGS_DISC);
    assert_eq!(&s.data[w::USER_SETTINGS_USER_OFF..w::USER_SETTINGS_USER_OFF + 32], h.pda.as_ref());
    assert_eq!(s.data[w::USER_SETTINGS_AUTO_REDEEM_DISABLED_OFF], 1);
    assert_eq!(&s.data[w::USER_SETTINGS_PAYOUT_RECEIVER_OFF..w::USER_SETTINGS_PAYOUT_RECEIVER_OFF + 32], &[0u8; 32]);
    // idempotent
    ok(pda_opt_out(&mut svm, &payer, &h), "second create is a no-op");

    ok(pda_split(&mut svm, &payer, &h, &m, 6_000_000, true), "split");
    // control holder without settings
    let bob = funded_keypair(&mut svm, 1_000_000_000);
    let b = create_atas(&mut svm, &payer, &bob.pubkey(), &[CASH_MINT, m.yes_mint, m.no_mint]);
    credit_tokens(&mut svm, &b[0], &CASH_MINT, 3_000_000);
    let mut r = split_roster(bob.pubkey(), &m, b[0], b[1], b[2], SPLIT_EXTRA);
    r[11].1 = true;
    ok(send_as(&mut svm, &[world_ix(&r, &w::amount_ix_data(w::IX_SPLIT, 3_000_000))], &bob), "bob split");

    ok(send_as(&mut svm, &[determine_ix(m.market, 10_000, false)], &payer), "operator determines YES");
    let e = err_text(send_as(&mut svm, &[redeem_for_user_ix(h.pda, &m, m.yes_mint, h.yes, h.pda)], &payer));
    assert!(e.contains("Custom(6018)") && e.contains("AutoRedeemDisabled"), "{e}");
    ok(send_as(&mut svm, &[redeem_for_user_ix(bob.pubkey(), &m, m.yes_mint, b[1], bob.pubkey())], &payer), "forced redeem of a holder without settings");
    assert_eq!(token_amount(&svm, &b[1]), 0);
    assert_eq!(token_amount(&svm, &b[0]), 3_000_000);

    create_atas(&mut svm, &payer, &OPERATOR, &[CASH_MINT]);
    ok(send_as(&mut svm, &[burn_worthless_ix(m.market, m.no_mint, b[2], bob.pubkey())], &payer), "burn bob NO");
    ok(send_as(&mut svm, &[burn_worthless_ix(m.market, m.no_mint, h.no, h.pda)], &payer), "anyone burns the PDA's losing side");
    assert_eq!(token_amount(&svm, &h.no), 0);
    // Only 1 raw winning unit left anywhere: close must still fail.
    ok(pda_redeem(&mut svm, &payer, &h, &m, true, 6_000_000 - 1), "redeem all but one raw unit");
    assert_eq!(mint_supply(&svm, &m.yes_mint), 1);
    let e = err_text(send_as(&mut svm, &[close_market_ix(&m)], &payer));
    assert!(e.contains("Custom(6005)") && e.contains("MintSupplyNotZero"), "{e}");
    assert!(read_world_market(&svm, &m.market).is_some());
    let winner_burn = err_text(send_as(&mut svm, &[burn_worthless_ix(m.market, m.yes_mint, h.yes, h.pda)], &payer));
    assert!(winner_burn.contains("Custom(6003)"), "{winner_burn}");
    ok(pda_redeem(&mut svm, &payer, &h, &m, true, 1), "last raw unit");
    ok(send_as(&mut svm, &[close_market_ix(&m)], &payer), "close once supply is zero");
    assert!(read_world_market(&svm, &m.market).is_none(), "Market account closed");
}

/// Verify first, item 2 (standalone): PDA-signed `split`, `merge`, `redeem_outcome`; the split
/// gate; the indicative window.
#[test]
fn pda_split_merge_redeem_standalone_and_split_gate() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.standalone;
    let h = pda_holder(&mut svm, &payer, &m, b"vault", 100_000_000);

    // split needs WORLD_SPLIT_EXTRA as a signer (split.rs:60 key, split.rs:65 signer).
    let e = err_text(pda_split(&mut svm, &payer, &h, &m, 1_000_000, false));
    assert!(e.contains("Custom(6043)") && e.contains("split.rs:65"), "{e}");
    let mut r = split_roster(h.pda, &m, h.cash, h.yes, h.no, Pubkey::new_unique());
    r[11].1 = true;
    let e = err_text(send_as(&mut svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_SPLIT, 1))], &payer));
    assert!(e.contains("Custom(6043)") && e.contains("split.rs:60"), "{e}");
    // the gate is not about the caller: a wallet and World's own operator are refused too
    let user = funded_keypair(&mut svm, 1_000_000_000);
    let u = create_atas(&mut svm, &payer, &user.pubkey(), &[CASH_MINT, m.yes_mint, m.no_mint]);
    credit_tokens(&mut svm, &u[0], &CASH_MINT, 1_000_000);
    let mut r = split_roster(user.pubkey(), &m, u[0], u[1], u[2], SPLIT_EXTRA);
    r[11].1 = false;
    assert!(err_text(send_as(&mut svm, &[world_ix(&r, &w::amount_ix_data(w::IX_SPLIT, 1_000_000))], &user)).contains("Custom(6043)"));
    let o = create_atas(&mut svm, &payer, &OPERATOR, &[CASH_MINT, m.yes_mint, m.no_mint]);
    credit_tokens(&mut svm, &o[0], &CASH_MINT, 1_000_000);
    let mut r = split_roster(OPERATOR, &m, o[0], o[1], o[2], SPLIT_EXTRA);
    r[11].1 = false;
    assert!(err_text(send_as(&mut svm, &[world_ix(&r, &w::amount_ix_data(w::IX_SPLIT, 1_000_000))], &payer)).contains("Custom(6043)"));

    let cash0 = token_amount(&svm, &h.cash);
    let vault0 = token_amount(&svm, &m.vault);
    ok(pda_split(&mut svm, &payer, &h, &m, 10_000_000, true), "PDA split with the authority co-signing");
    assert_eq!(token_amount(&svm, &h.cash), cash0 - 10_000_000);
    assert_eq!(token_amount(&svm, &h.yes), 10_000_000);
    assert_eq!(token_amount(&svm, &h.no), 10_000_000);
    assert_eq!(token_amount(&svm, &m.vault), vault0 + 10_000_000);

    // merge is permissionless (a plain wallet merges without any extra signer)
    ok(pda_merge(&mut svm, &payer, &h, &m, 4_000_000), "PDA merge");
    assert_eq!(token_amount(&svm, &h.cash), cash0 - 6_000_000);
    assert_eq!(token_amount(&svm, &h.yes), 6_000_000);

    // indicative window: value public, split and merge still open, redeem closed
    ok(send_as(&mut svm, &[determine_ix(m.market, 10_000, true)], &payer), "indicative 10000");
    let v = read_world_market(&svm, &m.market).unwrap();
    assert_eq!((v.determined_at_slot, v.yes_value_indicative), (0, 10_000));
    ok(pda_split(&mut svm, &payer, &h, &m, 1_000_000, true), "split during the indicative window");
    ok(pda_merge(&mut svm, &payer, &h, &m, 1_000_000), "merge during the indicative window");
    let e = err_text(pda_redeem(&mut svm, &payer, &h, &m, true, 1));
    assert!(e.contains("Custom(6001)"), "{e}");

    svm.warp_to_slot(FIXTURE_SLOT + 750);
    ok(send_as(&mut svm, &[determine_ix(m.market, 10_000, false)], &payer), "final 10000");
    let v = read_world_market(&svm, &m.market).unwrap();
    assert!(v.determined_at_slot > 0 && v.yes_value_bps == 10_000);
    let e = err_text(pda_merge(&mut svm, &payer, &h, &m, 1));
    assert!(e.contains("Custom(6000)"), "{e}");
    let e = err_text(pda_redeem(&mut svm, &payer, &h, &m, false, 1));
    assert!(e.contains("Custom(6004)") && e.contains("OutcomeIsWorthless"), "{e}");
    let c = token_amount(&svm, &h.cash);
    let meta = ok(pda_redeem(&mut svm, &payer, &h, &m, true, 6_000_000), "PDA redeem YES");
    assert_eq!(token_amount(&svm, &h.cash), c + 6_000_000);
    assert_eq!(meta.return_data.program_id, PREDICT_ID);
    assert_eq!(meta.return_data.data, 6_000_000u64.to_le_bytes().to_vec(), "redeem returns the CASH paid");
}

/// Verify first, item 2 (group member): plain `split` with the group vault; the group-aware
/// `merge_group_member` / `determine_outcome_group_member` / `redeem_outcome_group_member`;
/// a scalar (void-style) 5000 payout pays half per side.
#[test]
fn pda_group_member_paths_and_scalar_payout() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.member;
    let h = pda_holder(&mut svm, &payer, &m, b"vault", 100_000_000);
    ok(pda_split(&mut svm, &payer, &h, &m, 10_000_000, true), "member split into the group vault");
    assert_eq!(token_amount(&svm, &m.vault), 10_000_000);
    let e = err_text(pda_merge(&mut svm, &payer, &h, &m, 1_000_000));
    assert!(e.contains("owner does not match"), "plain merge on a member: {e}");
    let r = merge_group_roster(h.pda, fx.group, &m, h.cash, h.yes, h.no);
    ok(send_as(&mut svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_MERGE_GROUP_MEMBER, 2_000_000))], &payer), "merge_group_member");
    assert_eq!(token_amount(&svm, &h.yes), 8_000_000);

    let e = err_text(send_as(&mut svm, &[determine_ix(m.market, 5_000, false)], &payer));
    assert!(e.contains("Custom(6027)"), "{e}");
    ok(send_as(&mut svm, &[determine_group_member_ix(fx.group, m.market, 5_000)], &payer), "determine_group_member 5000");
    assert!(pda_redeem(&mut svm, &payer, &h, &m, true, 1).is_err(), "plain redeem on a member");
    let c = token_amount(&svm, &h.cash);
    for (mint, acct) in [(m.yes_mint, h.yes), (m.no_mint, h.no)] {
        let r = redeem_group_roster(h.pda, fx.group, &m, mint, acct, h.cash);
        let meta = ok(send_as(&mut svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_REDEEM_OUTCOME_GROUP_MEMBER, 8_000_000))], &payer), "redeem_group_member");
        assert_eq!(meta.return_data.data, 4_000_000u64.to_le_bytes().to_vec());
    }
    assert_eq!(token_amount(&svm, &h.cash), c + 8_000_000, "5000 bps: each side pays half");
}

/// `redeem_outcome` pays into any CASH account the PDA owns (not only its ATA), which is why
/// `blender_binary` can keep its own escrow accounting.
#[test]
fn redeem_pays_into_non_ata_cash_account() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.standalone;
    let h = pda_holder(&mut svm, &payer, &m, b"vault", 10_000_000);
    ok(pda_split(&mut svm, &payer, &h, &m, 5_000_000, true), "split");
    let alt = blender_tests::create_token_account_with_space(&mut svm, &payer, &CASH_MINT, &h.pda, blender_tests::TOKEN_2022_PROGRAM_ID, 200);
    ok(send_as(&mut svm, &[determine_ix(m.market, 0, false)], &payer), "NO wins");
    let r = redeem_roster(h.pda, &m, m.no_mint, h.no, alt);
    ok(send_as(&mut svm, &[proxy_ix(&h.seeds, h.pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 5_000_000))], &payer), "redeem into non-ATA");
    assert_eq!(token_amount(&svm, &alt), 5_000_000);
}
