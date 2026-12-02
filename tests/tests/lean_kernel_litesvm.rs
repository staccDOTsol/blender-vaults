//! Live LiteSVM 0.18 execution & adversarial regression suite for the certified
//! `aeyakovenko/lean-svm` sBPF v3 ELF64 kernel (`formal/artifacts/blender_kernel.cert.so`).
//!
//! Exercises all 4 certified `SolanaM` instructions (T31–T34) on Agave sBPF v3:
//!   - disc 0: `ComputeDeltaSplit(Lbps, wbBps)`
//!   - disc 1: `DepositShares(assets)`
//!   - disc 2: `RedeemShares(shares)`
//!   - disc 3: `BinaryMintPair(amount)`
//! Plus adversarial rejection of wrong owner, invalid magic / closed tombstone,
//! wrong account size, read-only account, leverage > hard cap, settled binary mint,
//! and unknown discriminator.

use blender_math::{compute_delta_neutral_split_bps, preview_deposit, preview_redeem};
use blender_tests::ix::{
    ix_kernel_binary_mint_pair, ix_kernel_compute_delta_split, ix_kernel_deposit_shares,
    ix_kernel_redeem_shares,
};
use blender_tests::{
    assert_tx_fails, funded_keypair, load_certified_kernel_so, send_tx, send_tx_ok,
    BlenderGuardStatePod, BLENDER_KERNEL_ID, MAGIC_BLENDER, SYSTEM_PROGRAM_ID,
};
use litesvm::LiteSVM;
use solana_account::Account;
use solana_instruction::{AccountMeta, Instruction};
use solana_pubkey::Pubkey;

const MAGIC_CLOSED: u32 = 0x4445_4144;

fn set_guard_state(svm: &mut LiteSVM, address: Pubkey, owner: Pubkey, state: BlenderGuardStatePod) {
    let data = bytemuck::bytes_of(&state).to_vec();
    let lamports = svm.minimum_balance_for_rent_exemption(data.len());
    svm.set_account(
        address,
        Account {
            lamports,
            data,
            owner,
            executable: false,
            rent_epoch: 0,
        },
    )
    .expect("set_account failed");
}

fn read_guard_state(svm: &LiteSVM, address: &Pubkey) -> BlenderGuardStatePod {
    let acc = svm.get_account(address).expect("guard account missing");
    assert_eq!(acc.data.len(), 96);
    *bytemuck::from_bytes::<BlenderGuardStatePod>(&acc.data)
}

fn fresh_guard_state() -> BlenderGuardStatePod {
    BlenderGuardStatePod {
        magic: MAGIC_BLENDER,
        flags: 0,
        f_lp_bps: 0,
        f_perp_bps: 0,
        total_assets: 0,
        total_shares: 0,
        binary_escrow: 0,
        pass_supply: 0,
        fail_supply: 0,
        max_lev_bps: 200_000,
        max_delta_bps: 500,
        reserved: [0u8; 16],
    }
}

#[test]
fn test_certified_lean_svm_kernel_all_four_instructions_and_bit_exact_parity() {
    let mut svm = LiteSVM::new();
    let elf_bytes = load_certified_kernel_so(&mut svm);
    let payer = funded_keypair(&mut svm, 10_000_000_000);
    let state_addr = Pubkey::new_unique();
    set_guard_state(&mut svm, state_addr, BLENDER_KERNEL_ID, fresh_guard_state());

    // 1. disc = 0: ComputeDeltaSplit (CPMM 3x & CashAndCarry 5x)
    let split_ix_1 = ix_kernel_compute_delta_split(state_addr, 30_000, 5_000);
    let m0 = send_tx_ok(
        &mut svm,
        &[split_ix_1],
        &payer,
        &[&payer],
        "kernel_compute_delta_split_3x_cpmm",
    );
    let st = read_guard_state(&svm, &state_addr);
    let rust_split_1 = compute_delta_neutral_split_bps(30_000, 5_000).unwrap();
    assert_eq!(st.f_lp_bps, rust_split_1.f_lp_bps);
    assert_eq!(st.f_perp_bps, rust_split_1.f_perp_bps);
    assert_eq!(st.f_lp_bps + st.f_perp_bps, 10_000);

    let split_ix_2 = ix_kernel_compute_delta_split(state_addr, 50_000, 10_000);
    let _ = send_tx_ok(
        &mut svm,
        &[split_ix_2],
        &payer,
        &[&payer],
        "kernel_compute_delta_split_5x_cnc",
    );
    let st = read_guard_state(&svm, &state_addr);
    let rust_split_2 = compute_delta_neutral_split_bps(50_000, 10_000).unwrap();
    assert_eq!(st.f_lp_bps, rust_split_2.f_lp_bps);
    assert_eq!(st.f_perp_bps, rust_split_2.f_perp_bps);
    assert_eq!(st.f_lp_bps + st.f_perp_bps, 10_000);

    // 2. disc = 1: DepositShares (matches blender-math ERC-4626 virtual shares bit-for-bit)
    let dep1 = 1_000_000u64;
    let expected_s1 = preview_deposit(dep1, 0, 0).unwrap();
    let m1 = send_tx_ok(
        &mut svm,
        &[ix_kernel_deposit_shares(state_addr, dep1)],
        &payer,
        &[&payer],
        "kernel_deposit_1",
    );
    let st = read_guard_state(&svm, &state_addr);
    assert_eq!(st.total_assets, dep1);
    assert_eq!(st.total_shares, expected_s1);

    // Second deposit
    let dep2 = 333_333u64;
    let expected_s2 = preview_deposit(dep2, st.total_assets, st.total_shares).unwrap();
    let _ = send_tx_ok(
        &mut svm,
        &[ix_kernel_deposit_shares(state_addr, dep2)],
        &payer,
        &[&payer],
        "kernel_deposit_2",
    );
    let st = read_guard_state(&svm, &state_addr);
    assert_eq!(st.total_assets, dep1 + dep2);
    assert_eq!(st.total_shares, expected_s1 + expected_s2);

    // 3. disc = 2: RedeemShares (no-free-lunch + bit-exact match with blender-math)
    let burn_s = expected_s2;
    let expected_out = preview_redeem(burn_s, st.total_assets, st.total_shares).unwrap();
    assert!(expected_out <= dep2, "T14 no-free-lunch violated");
    let pre_assets = st.total_assets;
    let pre_shares = st.total_shares;
    let m2 = send_tx_ok(
        &mut svm,
        &[ix_kernel_redeem_shares(state_addr, burn_s)],
        &payer,
        &[&payer],
        "kernel_redeem",
    );
    let st = read_guard_state(&svm, &state_addr);
    assert_eq!(st.total_assets, pre_assets - expected_out);
    assert_eq!(st.total_shares, pre_shares - burn_s);

    // 4. disc = 3: BinaryMintPair (exact 1:1 complete-set escrow conservation T34)
    let pairs = 750_000u64;
    let m3 = send_tx_ok(
        &mut svm,
        &[ix_kernel_binary_mint_pair(state_addr, pairs)],
        &payer,
        &[&payer],
        "kernel_binary_mint_pair",
    );
    let st = read_guard_state(&svm, &state_addr);
    assert_eq!(st.binary_escrow, pairs);
    assert_eq!(st.pass_supply, pairs);
    assert_eq!(st.fail_supply, pairs);

    println!(
        "[CU][lean_kernel] ELF={}B | ComputeDeltaSplit={} CU | DepositShares={} CU | RedeemShares={} CU | BinaryMintPair={} CU",
        elf_bytes,
        m0.compute_units_consumed,
        m1.compute_units_consumed,
        m2.compute_units_consumed,
        m3.compute_units_consumed
    );
}

#[test]
fn test_certified_lean_svm_kernel_rejects_adversarial_inputs() {
    let mut svm = LiteSVM::new();
    load_certified_kernel_so(&mut svm);
    let payer = funded_keypair(&mut svm, 10_000_000_000);

    // 1. Rejects wrong owner (account owned by SystemProgram, not BLENDER_KERNEL_ID)
    let wrong_owner_acc = Pubkey::new_unique();
    set_guard_state(&mut svm, wrong_owner_acc, SYSTEM_PROGRAM_ID, fresh_guard_state());
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_kernel_compute_delta_split(wrong_owner_acc, 30_000, 5_000)],
            &payer,
            &[&payer],
        ),
        "wrong owner",
    );

    // 2. Rejects invalid magic (closed tombstone 0x44454144)
    let bad_magic_acc = Pubkey::new_unique();
    let mut closed_state = fresh_guard_state();
    closed_state.magic = MAGIC_CLOSED;
    set_guard_state(&mut svm, bad_magic_acc, BLENDER_KERNEL_ID, closed_state);
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_kernel_deposit_shares(bad_magic_acc, 1000)],
            &payer,
            &[&payer],
        ),
        "closed tombstone magic",
    );

    // 3. Rejects wrong account length (64B instead of 96B)
    let short_acc = Pubkey::new_unique();
    let mut short_data = vec![0u8; 64];
    short_data[0..4].copy_from_slice(&MAGIC_BLENDER.to_le_bytes());
    let rent = svm.minimum_balance_for_rent_exemption(64);
    svm.set_account(
        short_acc,
        Account {
            lamports: rent,
            data: short_data,
            owner: BLENDER_KERNEL_ID,
            executable: false,
            rent_epoch: 0,
        },
    )
    .unwrap();
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_kernel_binary_mint_pair(short_acc, 100)],
            &payer,
            &[&payer],
        ),
        "wrong data length 64B",
    );

    // 4. Rejects read-only account
    let valid_acc = Pubkey::new_unique();
    set_guard_state(&mut svm, valid_acc, BLENDER_KERNEL_ID, fresh_guard_state());
    let mut ro_ix = ix_kernel_deposit_shares(valid_acc, 1000);
    ro_ix.accounts = vec![AccountMeta::new_readonly(valid_acc, false)];
    assert_tx_fails(
        send_tx(&mut svm, &[ro_ix], &payer, &[&payer]),
        "read-only guard account",
    );

    // 5. Rejects leverage > max_lev_bps (250_000 > 200_000)
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_kernel_compute_delta_split(valid_acc, 250_000, 5_000)],
            &payer,
            &[&payer],
        ),
        "leverage exceeding hard cap",
    );

    // 6. Rejects BinaryMintPair once settled (flags bit 0 == 1)
    let settled_acc = Pubkey::new_unique();
    let mut settled_state = fresh_guard_state();
    settled_state.flags = 1;
    set_guard_state(&mut svm, settled_acc, BLENDER_KERNEL_ID, settled_state);
    assert_tx_fails(
        send_tx(
            &mut svm,
            &[ix_kernel_binary_mint_pair(settled_acc, 500)],
            &payer,
            &[&payer],
        ),
        "binary mint after settled",
    );

    // 7. Rejects invalid discriminator
    let bad_disc_ix = Instruction {
        program_id: BLENDER_KERNEL_ID,
        accounts: vec![AccountMeta::new(valid_acc, false)],
        data: vec![99u8, 0, 0, 0, 0, 0, 0, 0, 0],
    };
    assert_tx_fails(
        send_tx(&mut svm, &[bad_disc_ix], &payer, &[&payer]),
        "unknown kernel discriminator",
    );

    // Confirm valid_acc remained 100% unmutated across all rejected attempts!
    let after = read_guard_state(&svm, &valid_acc);
    assert_eq!(after.total_assets, 0);
    assert_eq!(after.total_shares, 0);
    assert_eq!(after.f_lp_bps, 0);
}
