//! World-backed vault (task item 5), its time-limited settlement fallback, and the
//! `PREDICATE_WORLD_MARKET` reader (item 7), end to end with the real `prediCt` ELF, mainnet
//! fixtures and the SBF build of `blender_binary`.
//! `#[ignore]` until `target/deploy/blender_binary.so` exists (`scripts/build-all.sh`):
//! `cargo test -p blender-tests --test e2e_world_vault -- --ignored`.
//! The prediCt side of every CPI used here is already covered without the build by
//! `world_predict_verify.rs` (same rosters).
#![allow(clippy::result_large_err)]

use blender_math::world as w;
use blender_tests::ix::{ix_binary_init_market, ix_binary_redeem_settled, ix_binary_settle_from_oracle};
use solana_account::Account;
use blender_tests::ix_v2::*;
use blender_tests::world::*;
use blender_tests::{
    create_mint, create_token_account, funded_keypair, mint_tokens, pda_binary_amm_fail,
    pda_binary_amm_pass, pda_binary_escrow, pda_binary_fail_mint, pda_binary_market,
    pda_binary_pass_mint, read_anchor_pod, read_mint_supply, warp_clock, BinaryMarketPod,
    PREDICT_PM_AMM_ID, SYSTEM_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
};
use litesvm::LiteSVM;
use solana_keypair::Keypair;
use solana_pubkey::Pubkey;
use solana_signer::Signer;

const UNIT: u64 = 1_000_000;
/// `BinaryError` codes (offset 6100).
const ERR_MINT_WINDOW_CLOSED: &str = "Custom(6101)";
const ERR_ALREADY_SETTLED: &str = "Custom(6103)";
const ERR_INVALID_SLOT_WINDOW: &str = "Custom(6100)";
const ERR_WORLD_MARKET_INVALID: &str = "Custom(6119)";
const ERR_WORLD_RESOLVING: &str = "Custom(6121)";
const ERR_EXT_REQUIRED: &str = "Custom(6123)";
const ERR_UNAUTHORIZED: &str = "Custom(6129)";
const ERR_VOID_NOT_ALLOWED: &str = "Custom(6131)";
const ERR_BACKING_VIOLATION: &str = "Custom(6132)";
const ERR_FALLBACK_NOT_OPEN: &str = "Custom(6136)";

/// Trading to +100k slots, World expected by +150k, fallback from +366k (minimum grace),
/// decider fallback until +600k, void after.
fn schedule() -> WorldSchedule {
    WorldSchedule {
        mint_end_slot: FIXTURE_SLOT + 100_000,
        expected_resolution_slot: FIXTURE_SLOT + 150_000,
        fallback_grace_slots: w::MIN_WORLD_FALLBACK_GRACE_SLOTS,
        decide_end_slot: FIXTURE_SLOT + 600_000,
        expiry_ts: FIXTURE_UNIX_TS + 86_400,
    }
}

struct Vault {
    market: Pubkey,
    link: WorldLink,
    pass_mint: Pubkey,
    fail_mint: Pubkey,
}

fn link_of(m: &WorldMarketFx, group: Option<Pubkey>) -> WorldLink {
    WorldLink {
        world_market: m.market,
        world_group: group.unwrap_or(SYSTEM_PROGRAM_ID),
        yes_mint: m.yes_mint,
        no_mint: m.no_mint,
        vault: m.vault,
    }
}

fn open_vault(svm: &mut LiteSVM, creator: &Keypair, id: u64, m: &WorldMarketFx, group: Option<Pubkey>, ext: &ExtParams) -> Vault {
    let (market, _) = pda_binary_market(id);
    create_atas(svm, creator, &market, &[CASH_MINT, m.yes_mint, m.no_mint]);
    let link = link_of(m, group);
    send_as_ok(
        svm,
        &[ix_init_world_market(creator.pubkey(), creator.pubkey(), id, &link, UNIT, &schedule(), 100, ext)],
        creator,
        "init_world_market",
    );
    send_as_ok(svm, &[ix_init_world_settings(creator.pubkey(), market)], creator, "init_world_settings");
    Vault {
        market,
        link,
        pass_mint: pda_binary_pass_mint(&market).0,
        fail_mint: pda_binary_fail_mint(&market).0,
    }
}

fn outcome_accounts(svm: &mut LiteSVM, payer: &Keypair, v: &Vault, owner: &Pubkey) -> (Pubkey, Pubkey, Pubkey) {
    let p = create_token_account(svm, payer, &v.pass_mint, owner, TOKEN_2022_PROGRAM_ID);
    let f = create_token_account(svm, payer, &v.fail_mint, owner, TOKEN_2022_PROGRAM_ID);
    let lp = create_token_account(svm, payer, &pda_lp_mint(&v.market), owner, TOKEN_2022_PROGRAM_ID);
    (p, f, lp)
}

fn sets(v: &Vault, user: &WorldWallet, pass: Pubkey, fail: Pubkey) -> WorldSetsAccounts {
    WorldSetsAccounts {
        user: user.kp.pubkey(),
        market: v.market,
        user_cash: user.cash,
        user_pass: pass,
        user_fail: fail,
        link: v.link,
    }
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn world_backed_vault_standalone_lifecycle() {
    let (mut svm, fx) = new_world_svm_with_binary();
    let creator = funded_keypair(&mut svm, 20_000_000_000);
    let m = fx.standalone;
    let v = open_vault(&mut svm, &creator, 77, &m, None, &ExtParams::plain(creator.pubkey()));
    let settings = svm.get_account(&user_settings_pda(&v.market)).unwrap();
    assert_eq!(settings.data[w::USER_SETTINGS_AUTO_REDEEM_DISABLED_OFF], 1, "escrow opted out of auto-redeem");
    let ext: MarketExtPod = read_anchor_pod(&svm, &pda_ext(&v.market));
    assert_eq!(ext.world_kind, 1);

    // wrap: World YES/NO bought elsewhere become PASS/FAIL 1:1 (1 PASS = 1e6 raw YES)
    let alice = world_wallet_with_sets(&mut svm, &creator, &m, 20 * UNIT, 10 * UNIT);
    let (ap, af, alp) = outcome_accounts(&mut svm, &creator, &v, &alice.kp.pubkey());
    send_as_ok(&mut svm, &[ix_wrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 15, true)], &alice.kp, "wrap YES");
    send_as_ok(&mut svm, &[ix_wrap_world(alice.kp.pubkey(), v.market, &v.link, alice.no, af, 15, false)], &alice.kp, "wrap NO");
    let yes_escrow = ata(&v.market, &m.yes_mint, &TOKEN_2022_PROGRAM_ID);
    let no_escrow = ata(&v.market, &m.no_mint, &TOKEN_2022_PROGRAM_ID);
    assert_eq!((token_amount(&svm, &ap), token_amount(&svm, &yes_escrow)), (15, 15 * UNIT));

    // split_mint_world: refused without DFlow's split authority, works when it co-signs
    let e = send_as_err(&mut svm, &[ix_split_mint_world(&sets(&v, &alice, ap, af), 5, false)], &alice.kp, "split without authority");
    assert!(e.contains(ERR_UNAUTHORIZED), "{e}");
    send_as_ok(&mut svm, &[ix_split_mint_world(&sets(&v, &alice, ap, af), 5, true)], &alice.kp, "split with authority");
    assert_eq!(token_amount(&svm, &yes_escrow), 20 * UNIT);
    assert_eq!(token_amount(&svm, &ap), 20);

    // merge_burn_world: pairs back to CASH through World's merge
    let c0 = token_amount(&svm, &alice.cash);
    send_as_ok(&mut svm, &[ix_merge_burn_world(&sets(&v, &alice, ap, af), 4)], &alice.kp, "merge_burn_world");
    assert_eq!(token_amount(&svm, &alice.cash), c0 + 4 * UNIT);
    assert_eq!(token_amount(&svm, &no_escrow), 16 * UNIT);

    // unwrap: PASS back to raw World YES
    let y0 = token_amount(&svm, &alice.yes);
    send_as_ok(&mut svm, &[ix_unwrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 2, true)], &alice.kp, "unwrap");
    assert_eq!(token_amount(&svm, &alice.yes), y0 + 2 * UNIT);

    // AMM on PASS/FAIL, halted once World posts an indicative value
    send_as_ok(&mut svm, &[ix_seed_amm_v2(&LpAccounts { owner: alice.kp.pubkey(), market: v.market, owner_pass: ap, owner_fail: af, owner_lp: alp, token_program: TOKEN_2022_PROGRAM_ID }, 10, 6_000)], &alice.kp, "seed");
    send_as_ok(&mut svm, &[ix_swap_v2(alice.kp.pubkey(), v.market, af, ap, TOKEN_2022_PROGRAM_ID, m.market, 4, false, 1)], &alice.kp, "swap while open");
    send_as_ok(&mut svm, &[determine_ix(m.market, 10_000, true)], &creator, "indicative");
    let e = send_as_err(&mut svm, &[ix_swap_v2(alice.kp.pubkey(), v.market, af, ap, TOKEN_2022_PROGRAM_ID, m.market, 1, false, 0)], &alice.kp, "swap during indicative");
    assert!(e.contains(ERR_WORLD_RESOLVING), "{e}");

    // final, forced redeem refused, settle, redeem
    svm.warp_to_slot(FIXTURE_SLOT + 1_000);
    send_as_ok(&mut svm, &[determine_ix(m.market, 10_000, false)], &creator, "final");
    let e = send_as_err(&mut svm, &[redeem_for_user_ix(v.market, &m, m.yes_mint, yes_escrow, v.market)], &creator, "forced redeem of the vault");
    assert!(e.contains("Custom(6018)"), "{e}");
    let cash_escrow = ata(&v.market, &CASH_MINT, &TOKEN_2022_PROGRAM_ID);
    let escrow_yes = token_amount(&svm, &yes_escrow);
    // settle: cranker passes its own CASH/PASS/FAIL accounts (untouched)
    send_as_ok(&mut svm, &[ix_settle_world(&sets(&v, &alice, ap, af))], &alice.kp, "settle_world");
    let pod: BinaryMarketPod = read_anchor_pod(&svm, &v.market);
    assert_eq!((pod.decision, payout_pass_bps(&pod), pod.settled), (1, 10_000, 1));
    assert_eq!(token_amount(&svm, &yes_escrow), 0);
    assert!(token_amount(&svm, &cash_escrow) >= escrow_yes);
    // pool inventory comes out, PASS redeems at 1 CASH
    let shares = token_amount(&svm, &alp);
    send_as_ok(&mut svm, &[ix_withdraw_liquidity(&LpAccounts { owner: alice.kp.pubkey(), market: v.market, owner_pass: ap, owner_fail: af, owner_lp: alp, token_program: TOKEN_2022_PROGRAM_ID }, shares, 0, 0)], &alice.kp, "withdraw");
    let pass = token_amount(&svm, &ap);
    let c1 = token_amount(&svm, &alice.cash);
    let e = send_as_err(&mut svm, &[ix_binary_redeem_settled(alice.kp.pubkey(), v.market, CASH_MINT, cash_escrow, v.pass_mint, ap, alice.cash, TOKEN_2022_PROGRAM_ID, 1)], &alice.kp, "redeem without the other mint");
    assert!(e.contains("Custom(6122)"), "{e}");
    send_as_ok(&mut svm, &[ix_redeem_settled_world(alice.kp.pubkey(), v.market, v.pass_mint, v.fail_mint, ap, alice.cash, pass)], &alice.kp, "redeem PASS");
    assert_eq!(token_amount(&svm, &alice.cash), c1 + pass * UNIT);
    assert_eq!(read_mint_supply(&svm, &v.pass_mint), 0);
    // the vault never held more than it owed
    assert!(token_amount(&svm, &cash_escrow) < UNIT);
}

#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn world_backed_vault_group_member_scalar_settlement() {
    let (mut svm, fx) = new_world_svm_with_binary();
    let creator = funded_keypair(&mut svm, 20_000_000_000);
    let m = fx.member;
    let v = open_vault(&mut svm, &creator, 78, &m, Some(fx.group), &ExtParams::plain(creator.pubkey()));
    let bob = world_wallet_with_sets(&mut svm, &creator, &m, 8 * UNIT, 0);
    let (bp, bf, _) = outcome_accounts(&mut svm, &creator, &v, &bob.kp.pubkey());
    send_as_ok(&mut svm, &[ix_wrap_world(bob.kp.pubkey(), v.market, &v.link, bob.yes, bp, 8, true), ix_wrap_world(bob.kp.pubkey(), v.market, &v.link, bob.no, bf, 8, false)], &bob.kp, "wrap both");
    send_as_ok(&mut svm, &[ix_merge_burn_world(&sets(&v, &bob, bp, bf), 3)], &bob.kp, "merge_group_member via vault");
    assert_eq!(token_amount(&svm, &bob.cash), 3 * UNIT);
    send_as_ok(&mut svm, &[determine_group_member_ix(fx.group, m.market, 5_000)], &creator, "World voids at 5000");
    send_as_ok(&mut svm, &[ix_settle_world(&sets(&v, &bob, bp, bf))], &bob.kp, "settle_world (group)");
    let pod: BinaryMarketPod = read_anchor_pod(&svm, &v.market);
    assert_eq!((pod.decision, payout_pass_bps(&pod)), (3, 5_000));
    let cash_escrow = ata(&v.market, &CASH_MINT, &TOKEN_2022_PROGRAM_ID);
    let _ = cash_escrow;
    for (mint, other, acct) in [(v.pass_mint, v.fail_mint, bp), (v.fail_mint, v.pass_mint, bf)] {
        send_as_ok(&mut svm, &[ix_redeem_settled_world(bob.kp.pubkey(), v.market, mint, other, acct, bob.cash, 5)], &bob.kp, "redeem half");
    }
    assert_eq!(token_amount(&svm, &bob.cash), 8 * UNIT, "3 merged + 5 sets at 50% per side");
}

/// Item 7: a collateral-backed mirror (kind 4) settles from the World `Market` account.
#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn world_market_reader_settles_a_mirror() {
    let (mut svm, fx) = new_world_svm_with_binary();
    let admin = funded_keypair(&mut svm, 20_000_000_000);
    let usd = create_mint(&mut svm, &admin, &admin.pubkey(), 6, TOKEN_2022_PROGRAM_ID);
    let m = fx.standalone;
    let id = 4_444u64;
    let init = |svm: &mut LiteSVM, id: u64, oracle: Pubkey| {
        send_as(
            svm,
            &[ix_binary_init_market(admin.pubkey(), admin.pubkey(), oracle, usd, TOKEN_2022_PROGRAM_ID, id, 4, 2, UNIT, FIXTURE_SLOT + 100, FIXTURE_SLOT + 1_000, FIXTURE_UNIX_TS + 3_600, 0, 0, 0, PREDICT_PM_AMM_ID)],
            &admin,
        )
    };
    assert!(init(&mut svm, id + 1, Pubkey::new_unique()).is_err(), "kind 4 needs a World market");
    init(&mut svm, id, m.market).expect("init kind 4");
    let (market, _) = pda_binary_market(id);
    let holder = funded_keypair(&mut svm, 1_000_000_000);
    let hc = create_token_account(&mut svm, &admin, &usd, &holder.pubkey(), TOKEN_2022_PROGRAM_ID);
    let hp = create_token_account(&mut svm, &admin, &pda_binary_pass_mint(&market).0, &holder.pubkey(), TOKEN_2022_PROGRAM_ID);
    let hf = create_token_account(&mut svm, &admin, &pda_binary_fail_mint(&market).0, &holder.pubkey(), TOKEN_2022_PROGRAM_ID);
    mint_tokens(&mut svm, &admin, &usd, &hc, &admin, 10 * UNIT, TOKEN_2022_PROGRAM_ID);
    send_as_ok(&mut svm, &[blender_tests::ix::ix_binary_split_mint(holder.pubkey(), market, usd, pda_binary_escrow(&market).0, pda_binary_pass_mint(&market).0, pda_binary_fail_mint(&market).0, hc, hp, hf, TOKEN_2022_PROGRAM_ID, 10)], &holder, "split");
    warp_clock(&mut svm, FIXTURE_SLOT + 200, FIXTURE_UNIX_TS + 4_000);
    assert!(send_as(&mut svm, &[ix_binary_settle_from_oracle(market, m.market)], &admin).is_err(), "World not determined yet");
    send_as_ok(&mut svm, &[determine_ix(m.market, 6_200, false)], &admin, "World posts 6200");
    send_as_ok(&mut svm, &[ix_binary_settle_from_oracle(market, m.market)], &admin, "settle from reader");
    let pod: BinaryMarketPod = read_anchor_pod(&svm, &market);
    assert_eq!((pod.decision, payout_pass_bps(&pod)), (3, 6_200));
    send_as_ok(&mut svm, &[ix_binary_redeem_settled(holder.pubkey(), market, usd, pda_binary_escrow(&market).0, pda_binary_pass_mint(&market).0, hp, hc, TOKEN_2022_PROGRAM_ID, 10)], &holder, "redeem PASS");
    assert_eq!(token_amount(&svm, &hc), 6_200_000);
    let _ = (pda_binary_amm_pass(&market), pda_binary_amm_fail(&market));
}

// ---------------------------------------------------- time-limited settlement fallback ----

fn corrupt_world_market(svm: &mut LiteSVM, market: &Pubkey, garbage: bool, owner: Pubkey) {
    let mut a = svm.get_account(market).unwrap();
    if garbage {
        // keep the length, scramble everything (discriminator and layout included)
        for (i, b) in a.data.iter_mut().enumerate() {
            *b = (i as u8).wrapping_mul(31).wrapping_add(7);
        }
    }
    svm.set_account(*market, Account { owner, ..a }).unwrap();
}

/// Fallback not callable before `world_fallback_slot`; callable after it with the World
/// `Market` bytes garbage; `settle_world` refused once the fallback settled; `unwrap_world`
/// open after the fallback slot whatever the World market looks like.
#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn world_fallback_opens_only_after_slot_and_ignores_a_garbage_market() {
    let (mut svm, fx) = new_world_svm_with_binary();
    let creator = funded_keypair(&mut svm, 20_000_000_000);
    let m = fx.standalone;
    let sched = schedule();

    // init bounds: grace below the minimum, or no decider window before decide_end
    let (bad_market, _) = pda_binary_market(90);
    create_atas(&mut svm, &creator, &bad_market, &[CASH_MINT, m.yes_mint, m.no_mint]);
    let ext = ExtParams::plain(creator.pubkey());
    let mut short_grace = sched;
    short_grace.fallback_grace_slots = w::MIN_WORLD_FALLBACK_GRACE_SLOTS - 1;
    let mut no_window = sched;
    no_window.decide_end_slot = sched.fallback_slot();
    for bad in [short_grace, no_window] {
        let e = send_as_err(&mut svm, &[ix_init_world_market(creator.pubkey(), creator.pubkey(), 90, &link_of(&m, None), UNIT, &bad, 100, &ext)], &creator, "bad schedule");
        assert!(e.contains(ERR_INVALID_SLOT_WINDOW), "{e}");
    }

    let v = open_vault(&mut svm, &creator, 91, &m, None, &ext);
    let stored: MarketExtPod = read_anchor_pod(&svm, &pda_ext(&v.market));
    assert_eq!(stored.world_fallback_slot, sched.fallback_slot());
    let alice = world_wallet_with_sets(&mut svm, &creator, &m, 10 * UNIT, 0);
    let (ap, af, _) = outcome_accounts(&mut svm, &creator, &v, &alice.kp.pubkey());
    send_as_ok(&mut svm, &[ix_wrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 10, true), ix_wrap_world(alice.kp.pubkey(), v.market, &v.link, alice.no, af, 10, false)], &alice.kp, "wrap");

    let ext_acct = [pda_ext(&v.market)];
    let decide = |bps| ix_decide_authority_split(creator.pubkey(), v.market, bps, &ext_acct);

    // World's market turns to garbage (layout change, say) while World never resolves
    corrupt_world_market(&mut svm, &m.market, true, PREDICT_ID);
    let e = send_as_err(&mut svm, &[ix_settle_world(&sets(&v, &alice, ap, af))], &alice.kp, "settle on garbage");
    assert!(e.contains(ERR_WORLD_MARKET_INVALID), "{e}");

    // one slot before the fallback: decider and void closed, unwrap still needs the market
    warp_clock(&mut svm, sched.fallback_slot() - 1, FIXTURE_UNIX_TS + 200_000);
    let e = send_as_err(&mut svm, &[decide(10_000)], &creator, "decide before fallback");
    assert!(e.contains(ERR_FALLBACK_NOT_OPEN), "{e}");
    let e = send_as_err(&mut svm, &[ix_decide_authority_split(creator.pubkey(), v.market, 10_000, &[])], &creator, "decide without ext");
    assert!(e.contains(ERR_EXT_REQUIRED), "{e}");
    let e = send_as_err(&mut svm, &[ix_void_market(v.market, &ext_acct)], &creator, "void before fallback");
    assert!(e.contains(ERR_VOID_NOT_ALLOWED), "{e}");
    let e = send_as_err(&mut svm, &[ix_unwrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 1, true)], &alice.kp, "unwrap before fallback");
    assert!(e.contains(ERR_WORLD_MARKET_INVALID), "{e}");

    // at the fallback slot: unwrap reopens without reading the market, wrap is closed
    warp_clock(&mut svm, sched.fallback_slot(), FIXTURE_UNIX_TS + 200_001);
    let y0 = token_amount(&svm, &alice.yes);
    send_as_ok(&mut svm, &[ix_unwrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 2, true)], &alice.kp, "unwrap after fallback");
    assert_eq!(token_amount(&svm, &alice.yes), y0 + 2 * UNIT);
    let e = send_as_err(&mut svm, &[ix_wrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 1, true)], &alice.kp, "wrap after fallback");
    assert!(e.contains(ERR_MINT_WINDOW_CLOSED), "{e}");
    let outsider = funded_keypair(&mut svm, 1_000_000_000);
    let e = send_as_err(&mut svm, &[ix_decide_authority_split(outsider.pubkey(), v.market, 10_000, &ext_acct)], &outsider, "non-decider");
    assert!(e.contains("Custom(6105)"), "{e}");
    send_as_ok(&mut svm, &[decide(10_000)], &creator, "decider fallback");
    let pod: BinaryMarketPod = read_anchor_pod(&svm, &v.market);
    assert_eq!((pod.decision, payout_pass_bps(&pod), pod.settled), (1, 10_000, 1));

    // no double settlement
    let e = send_as_err(&mut svm, &[ix_settle_world(&sets(&v, &alice, ap, af))], &alice.kp, "settle_world after fallback");
    assert!(e.contains(ERR_ALREADY_SETTLED), "{e}");
    let e = send_as_err(&mut svm, &[decide(0)], &creator, "second decision");
    assert!(e.contains(ERR_ALREADY_SETTLED), "{e}");

    // the CASH escrow is empty (never redeemed): no CASH redemption, World tokens remain
    let e = send_as_err(&mut svm, &[ix_redeem_settled_world(alice.kp.pubkey(), v.market, v.pass_mint, v.fail_mint, ap, alice.cash, 1)], &alice.kp, "redeem from empty escrow");
    assert!(e.contains(ERR_BACKING_VIOLATION), "{e}");
    send_as_ok(&mut svm, &[ix_unwrap_world(alice.kp.pubkey(), v.market, &v.link, alice.yes, ap, 8, true), ix_unwrap_world(alice.kp.pubkey(), v.market, &v.link, alice.no, af, 10, false)], &alice.kp, "unwrap after the fallback settlement");
    assert_eq!(token_amount(&svm, &alice.yes), y0 + 10 * UNIT);
    assert_eq!(read_mint_supply(&svm, &v.pass_mint), 0);
}

/// Owner changed under the market (upgrade, close and reuse): after the decider window anyone
/// voids at 5000; `settle_world` refused afterwards.
#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn world_fallback_void_when_market_owner_is_wrong() {
    let (mut svm, fx) = new_world_svm_with_binary();
    let creator = funded_keypair(&mut svm, 20_000_000_000);
    let m = fx.standalone;
    let sched = schedule();
    let v = open_vault(&mut svm, &creator, 92, &m, None, &ExtParams::plain(creator.pubkey()));
    let bob = world_wallet_with_sets(&mut svm, &creator, &m, 4 * UNIT, 0);
    let (bp, bf, _) = outcome_accounts(&mut svm, &creator, &v, &bob.kp.pubkey());
    send_as_ok(&mut svm, &[ix_wrap_world(bob.kp.pubkey(), v.market, &v.link, bob.yes, bp, 4, true), ix_wrap_world(bob.kp.pubkey(), v.market, &v.link, bob.no, bf, 4, false)], &bob.kp, "wrap");
    corrupt_world_market(&mut svm, &m.market, false, SYSTEM_PROGRAM_ID);
    let ext_acct = [pda_ext(&v.market)];
    let anyone = funded_keypair(&mut svm, 1_000_000_000);

    // inside the decider window void is still closed
    warp_clock(&mut svm, sched.fallback_slot() + 10, FIXTURE_UNIX_TS + 200_000);
    let e = send_as_err(&mut svm, &[ix_void_market(v.market, &ext_acct)], &anyone, "void in decider window");
    assert!(e.contains(ERR_VOID_NOT_ALLOWED), "{e}");
    // after decide_end the decider is out and anyone voids
    warp_clock(&mut svm, sched.decide_end_slot + 1, FIXTURE_UNIX_TS + 300_000);
    let e = send_as_err(&mut svm, &[ix_decide_authority_split(creator.pubkey(), v.market, 10_000, &ext_acct)], &creator, "decider after window");
    assert!(e.contains(ERR_FALLBACK_NOT_OPEN), "{e}");
    let wrong_ext = [pda_ext(&pda_binary_market(91).0)];
    let e = send_as_err(&mut svm, &[ix_void_market(v.market, &wrong_ext)], &anyone, "void with a foreign ext");
    assert!(e.contains(ERR_EXT_REQUIRED), "{e}");
    send_as_ok(&mut svm, &[ix_void_market(v.market, &ext_acct)], &anyone, "void");
    let pod: BinaryMarketPod = read_anchor_pod(&svm, &v.market);
    assert_eq!((pod.decision, payout_pass_bps(&pod)), (3, 5_000));
    let e = send_as_err(&mut svm, &[ix_settle_world(&sets(&v, &bob, bp, bf))], &bob.kp, "settle_world after void");
    assert!(e.contains(ERR_ALREADY_SETTLED), "{e}");
    // holders exit into World tokens
    send_as_ok(&mut svm, &[ix_unwrap_world(bob.kp.pubkey(), v.market, &v.link, bob.yes, bp, 4, true)], &bob.kp, "unwrap after void");
    assert_eq!(token_amount(&svm, &bob.yes), 4 * UNIT);
}

/// The other direction: once `settle_world` settled, the fallback paths stay shut.
#[test]
#[ignore = "needs target/deploy/blender_binary.so (scripts/build-all.sh)"]
fn settle_world_first_shuts_the_fallback() {
    let (mut svm, fx) = new_world_svm_with_binary();
    let creator = funded_keypair(&mut svm, 20_000_000_000);
    let m = fx.standalone;
    let sched = schedule();
    let v = open_vault(&mut svm, &creator, 93, &m, None, &ExtParams::plain(creator.pubkey()));
    let carol = world_wallet_with_sets(&mut svm, &creator, &m, 3 * UNIT, 0);
    let (cp, cf, _) = outcome_accounts(&mut svm, &creator, &v, &carol.kp.pubkey());
    send_as_ok(&mut svm, &[ix_wrap_world(carol.kp.pubkey(), v.market, &v.link, carol.yes, cp, 3, true)], &carol.kp, "wrap");
    send_as_ok(&mut svm, &[determine_ix(m.market, 10_000, false)], &creator, "World final");
    send_as_ok(&mut svm, &[ix_settle_world(&sets(&v, &carol, cp, cf))], &carol.kp, "settle_world");
    let ext_acct = [pda_ext(&v.market)];
    warp_clock(&mut svm, sched.fallback_slot(), FIXTURE_UNIX_TS + 200_000);
    let e = send_as_err(&mut svm, &[ix_decide_authority_split(creator.pubkey(), v.market, 0, &ext_acct)], &creator, "decide after settle_world");
    assert!(e.contains(ERR_ALREADY_SETTLED), "{e}");
    warp_clock(&mut svm, sched.decide_end_slot + 1, FIXTURE_UNIX_TS + 300_000);
    let e = send_as_err(&mut svm, &[ix_void_market(v.market, &ext_acct)], &creator, "void after settle_world");
    assert!(e.contains(ERR_ALREADY_SETTLED), "{e}");
    send_as_ok(&mut svm, &[ix_redeem_settled_world(carol.kp.pubkey(), v.market, v.pass_mint, v.fail_mint, cp, carol.cash, 3)], &carol.kp, "redeem PASS");
    assert_eq!(token_amount(&svm, &carol.cash), 3 * UNIT);
}
