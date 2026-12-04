//! Exploratory checks against the real prediCt ELF (kept as a scratch test while designing).
use blender_tests::world::*;
use blender_tests::{funded_keypair, TOKEN_2022_PROGRAM_ID};
use blender_math::world as w;
use solana_signer::Signer;

fn show(label: &str, r: Result<litesvm::types::TransactionMetadata, litesvm::types::FailedTransactionMetadata>) -> bool {
    match r {
        Ok(m) => { eprintln!("{label}: OK cu={} ret={:?} {:?}", m.compute_units_consumed, m.return_data.data, m.logs.iter().filter(|l| l.contains("log:")).collect::<Vec<_>>()); true }
        Err(f) => { eprintln!("{label}: ERR {:?} {:?}", f.err, f.meta.logs.iter().filter(|l| l.contains("log:") || l.contains("failed")).collect::<Vec<_>>()); false }
    }
}

#[test]
fn explore_lifecycle() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.standalone;
    let (pda, seeds) = proxy_pda(b"vault");
    let accs = create_atas(&mut svm, &payer, &pda, &[CASH_MINT, m.yes_mint, m.no_mint]);
    let (cash, yes, no) = (accs[0], accs[1], accs[2]);
    credit_tokens(&mut svm, &cash, &CASH_MINT, 100_000_000);
    show("settings", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &create_settings_roster(pda, payer.pubkey()), &w::IX_CREATE_USER_SETTINGS_IDEMPOTENT), proxy_ix(&seeds, pda, PREDICT_ID, &update_settings_roster(pda), &w::update_user_settings_data(true))], &payer));
    let mut r = split_roster(pda, &m, cash, yes, no, SPLIT_EXTRA); r[11].1 = true;
    show("pda split 10 (8xea co-signs)", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_SPLIT, 10_000_000))], &payer));
    eprintln!("cash {} yes {} no {} vault {}", token_amount(&svm, &cash), token_amount(&svm, &yes), token_amount(&svm, &no), token_amount(&svm, &m.vault));
    show("pda merge 4", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &merge_roster(pda, &m, cash, yes, no), &w::amount_ix_data(w::IX_MERGE, 4_000_000))], &payer));
    eprintln!("cash {} yes {} no {}", token_amount(&svm, &cash), token_amount(&svm, &yes), token_amount(&svm, &no));
    // a second holder without settings
    let bob = funded_keypair(&mut svm, 1_000_000_000);
    let b = create_atas(&mut svm, &payer, &bob.pubkey(), &[CASH_MINT, m.yes_mint, m.no_mint]);
    credit_tokens(&mut svm, &b[0], &CASH_MINT, 10_000_000);
    let mut r = split_roster(bob.pubkey(), &m, b[0], b[1], b[2], SPLIT_EXTRA); r[11].1 = true;
    show("bob split 3", send_as(&mut svm, &[world_ix(&r, &w::amount_ix_data(w::IX_SPLIT, 3_000_000))], &bob));
    // indicative
    show("indicative 10000", send_as(&mut svm, &[determine_ix(m.market, 10_000, true)], &payer));
    let v = read_world_market(&svm, &m.market).unwrap();
    eprintln!("after indicative: determined_at {} yes {} ind {}", v.determined_at_slot, v.yes_value_bps, v.yes_value_indicative);
    let mut r = split_roster(pda, &m, cash, yes, no, SPLIT_EXTRA); r[11].1 = true;
    show("split during indicative", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_SPLIT, 1_000_000))], &payer));
    show("merge during indicative", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &merge_roster(pda, &m, cash, yes, no), &w::amount_ix_data(w::IX_MERGE, 1_000_000))], &payer));
    show("redeem during indicative", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.yes_mint, yes, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 1_000_000))], &payer));
    // final
    svm.warp_to_slot(FIXTURE_SLOT + 1000);
    show("determine 10000", send_as(&mut svm, &[determine_ix(m.market, 10_000, false)], &payer));
    let v = read_world_market(&svm, &m.market).unwrap();
    eprintln!("after final: determined_at {} yes {} ind {}", v.determined_at_slot, v.yes_value_bps, v.yes_value_indicative);
    show("merge after final", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &merge_roster(pda, &m, cash, yes, no), &w::amount_ix_data(w::IX_MERGE, 1_000_000))], &payer));
    show("redeem_for_user on pda (auto_redeem_disabled)", send_as(&mut svm, &[redeem_for_user_ix(pda, &m, m.yes_mint, yes, pda)], &payer));
    show("redeem_for_user on bob (no settings)", send_as(&mut svm, &[redeem_for_user_ix(bob.pubkey(), &m, m.yes_mint, b[1], bob.pubkey())], &payer));
    eprintln!("bob cash {} yes {}", token_amount(&svm, &b[0]), token_amount(&svm, &b[1]));
    create_atas(&mut svm, &payer, &OPERATOR, &[CASH_MINT]);
    show("close_market while pda holds YES", send_as(&mut svm, &[close_market_ix(&m)], &payer));
    show("burn worthless NO of pda", send_as(&mut svm, &[burn_worthless_ix(m.market, m.no_mint, no, pda)], &payer));
    eprintln!("pda no {} no acct exists {}", token_amount(&svm, &no), svm.get_account(&no).map(|a| a.lamports).unwrap_or(0));
    show("burn worthless NO of bob", send_as(&mut svm, &[burn_worthless_ix(m.market, m.no_mint, b[2], bob.pubkey())], &payer));
    show("burn worthless YES of pda (winner)", send_as(&mut svm, &[burn_worthless_ix(m.market, m.yes_mint, yes, pda)], &payer));
    let ybal = token_amount(&svm, &yes);
    let c0 = token_amount(&svm, &cash);
    show("pda redeem YES all", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.yes_mint, yes, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, ybal))], &payer));
    eprintln!("pda cash delta {} yes left {}", token_amount(&svm, &cash) - c0, token_amount(&svm, &yes));
    eprintln!("supplies yes {} no {}", mint_supply(&svm, &m.yes_mint), mint_supply(&svm, &m.no_mint));
    show("close_market after all redeemed", send_as(&mut svm, &[close_market_ix(&m)], &payer));
    eprintln!("market alive {}", read_world_market(&svm, &m.market).is_some());
    let _ = TOKEN_2022_PROGRAM_ID;
}

#[test]
fn explore_group_and_scalar() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.member;
    let (pda, seeds) = proxy_pda(b"vault");
    let accs = create_atas(&mut svm, &payer, &pda, &[CASH_MINT, m.yes_mint, m.no_mint]);
    let (cash, yes, no) = (accs[0], accs[1], accs[2]);
    credit_tokens(&mut svm, &cash, &CASH_MINT, 100_000_000);
    let mut r = split_roster(pda, &m, cash, yes, no, SPLIT_EXTRA); r[11].1 = true;
    show("member split 10", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_SPLIT, 10_000_000))], &payer));
    eprintln!("cash {} yes {} no {} group vault {}", token_amount(&svm, &cash), token_amount(&svm, &yes), token_amount(&svm, &no), token_amount(&svm, &m.vault));
    show("member plain merge (should need group variant)", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &merge_roster(pda, &m, cash, yes, no), &w::amount_ix_data(w::IX_MERGE, 1_000_000))], &payer));
    show("merge_group_member 2", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &merge_group_roster(pda, fx.group, &m, cash, yes, no), &w::amount_ix_data(w::IX_MERGE_GROUP_MEMBER, 2_000_000))], &payer));
    eprintln!("cash {} yes {} no {}", token_amount(&svm, &cash), token_amount(&svm, &yes), token_amount(&svm, &no));
    show("determine member 5000 (plain ix)", send_as(&mut svm, &[determine_ix(m.market, 5_000, false)], &payer));
    show("determine_group_member 5000", send_as(&mut svm, &[determine_group_member_ix(fx.group, m.market, 5_000)], &payer));
    let v = read_world_market(&svm, &m.market).unwrap();
    eprintln!("member after final: determined_at {} yes {} ind {}", v.determined_at_slot, v.yes_value_bps, v.yes_value_indicative);
    let c0 = token_amount(&svm, &cash);
    show("plain redeem on member", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.yes_mint, yes, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 1_000_000))], &payer));
    show("redeem_group_member YES 8", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_group_roster(pda, fx.group, &m, m.yes_mint, yes, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME_GROUP_MEMBER, 8_000_000))], &payer));
    show("redeem_group_member NO 8", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_group_roster(pda, fx.group, &m, m.no_mint, no, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME_GROUP_MEMBER, 8_000_000))], &payer));
    eprintln!("pda cash delta {} (expect 8,000,000)", token_amount(&svm, &cash) - c0);
}

#[test]
fn explore_zero_side_redeem_and_extra_checks() {
    let (mut svm, fx) = new_world_svm();
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let m = fx.standalone;
    let (pda, seeds) = proxy_pda(b"vault");
    let accs = create_atas(&mut svm, &payer, &pda, &[CASH_MINT, m.yes_mint, m.no_mint]);
    let (cash, yes, no) = (accs[0], accs[1], accs[2]);
    credit_tokens(&mut svm, &cash, &CASH_MINT, 100_000_000);
    let mut r = split_roster(pda, &m, cash, yes, no, SPLIT_EXTRA); r[11].1 = true;
    show("split 5", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &r, &w::amount_ix_data(w::IX_SPLIT, 5_000_000))], &payer));
    // non-ATA CASH account owned by the pda
    let alt = blender_tests::create_token_account_with_space(&mut svm, &payer, &CASH_MINT, &pda, TOKEN_2022_PROGRAM_ID, 200);
    eprintln!("alt created {}", alt);
    show("determine 0", send_as(&mut svm, &[determine_ix(m.market, 0, false)], &payer));
    show("redeem YES at 0", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.yes_mint, yes, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 5_000_000))], &payer));
    show("redeem NO at 10000 into non-ATA cash acct", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.no_mint, no, alt), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 1_000_000))], &payer));
    show("redeem NO more than balance", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.no_mint, no, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 50_000_000))], &payer));
    show("redeem NO rest", send_as(&mut svm, &[proxy_ix(&seeds, pda, PREDICT_ID, &redeem_roster(pda, &m, m.no_mint, no, cash), &w::amount_ix_data(w::IX_REDEEM_OUTCOME, 4_000_000))], &payer));
    eprintln!("cash {} alt {} no {}", token_amount(&svm, &cash), token_amount(&svm, &alt), token_amount(&svm, &no));
}
