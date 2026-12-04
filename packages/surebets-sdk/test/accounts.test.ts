// Decoders against (1) account bytes serialized by the Rust mirrors of state.rs with every field
// set to a distinct value, and (2) real mainnet accounts read with read-only RPC
// (test/fixtures/mainnet_accounts.json, scripts/fetch-mainnet-fixtures.mjs).
import { readFileSync } from 'node:fs';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_DISCRIMINATOR, ACCOUNT_SIZE, BPF_UPGRADEABLE_LOADER_ID, PROGRAM_ID, PROGRAM_RELEASE, SurebetsDecodeError, TOKEN_PROGRAM_ID, USDC_MINT,
  base64ToBytes, bytesToHex, decodeBinaryMarket, decodeLockCursor, decodeLpMint, decodeMarketExt, decodeMint, decodePendingOrder, decodeTokenAccount,
  escrowAddress, findMarketAddress, hexToBytes, identifyAccount, isCanonicalMarket, isMarketSettled, parseProgramAccount, parseProgramDataAccount,
  passMintAddress, poolPriceWad, reservesOf, sidePayoutBps,
} from '../src';
import { sha256 } from '@noble/hashes/sha2';

const R = JSON.parse(readFileSync(new URL('./fixtures/rust_vectors.json', import.meta.url), 'utf8')).accounts as Record<string, string>;
const MAIN = JSON.parse(readFileSync(new URL('./fixtures/mainnet_accounts.json', import.meta.url), 'utf8')) as {
  programAccountsSlot: number; accounts: Record<string, { role: string; owner: string; data: string }>;
};
const key = (b: number) => new PublicKey(new Uint8Array(32).fill(b)).toBase58();
const byRole = (role: string) => Object.entries(MAIN.accounts).find(([, a]) => a.role === role)!;

describe('discriminators and sizes', () => {
  it('match sha256("account:<Name>")[0..8]', () => {
    for (const [name, disc] of Object.entries(ACCOUNT_DISCRIMINATOR)) {
      expect(bytesToHex(disc)).toBe(bytesToHex(sha256(new TextEncoder().encode(`account:${name}`)).slice(0, 8)));
    }
  });
  it('identify Rust-serialized accounts', () => {
    for (const name of Object.keys(R)) {
      const bytes = hexToBytes(R[name]);
      expect(bytes.length).toBe(ACCOUNT_SIZE[name as keyof typeof ACCOUNT_SIZE]);
      expect(identifyAccount(bytes)).toBe(name);
    }
  });
});

describe('program accounts from the Rust mirrors (every field distinct)', () => {
  it('BinaryMarket', () => {
    const m = decodeBinaryMarket(hexToBytes(R.BinaryMarket));
    const keys = [m.creator, m.decider, m.oracleAccount, m.collateralMint, m.collateralEscrow, m.passMint, m.failMint, m.ammPassVault, m.ammFailVault,
      m.tokenProgram, m.externalPmAmmPool].map((k) => k.toBase58());
    expect(keys).toEqual(Array.from({ length: 11 }, (_, i) => key(40 + i)));
    expect({
      marketId: m.marketId, unitCollateral: m.unitCollateral, circulation: m.circulation, mintEndSlot: m.mintEndSlot, decideEndSlot: m.decideEndSlot,
      expiryTs: m.expiryTs, initialExpirySpanSecs: m.initialExpirySpanSecs, thresholdI64: m.thresholdI64, upperBoundU64: m.upperBoundU64,
      ammPassReserve: m.ammPassReserve, ammFailReserve: m.ammFailReserve, ammLiquidityL: m.ammLiquidityL, totalVolumeQuote: m.totalVolumeQuote,
      totalFeesQuote: m.totalFeesQuote, snapshotCumFunding: m.snapshotCumFunding,
    }).toEqual({
      marketId: 0x0102030405060708n, unitCollateral: 1_000_000n, circulation: 123_456n, mintEndSlot: 477_388_331n, decideEndSlot: 477_588_331n,
      expiryTs: -1_796_866_483n, initialExpirySpanSecs: 604_797n, thresholdI64: -42n, upperBoundU64: (1n << 64n) - 1n, ammPassReserve: 6_945n,
      ammFailReserve: 10_000n, ammLiquidityL: 10_000n, totalVolumeQuote: 77_777n, totalFeesQuote: 333n, snapshotCumFunding: -(1n << 127n) + 1n,
    });
    expect([m.ammFeeBps, m.predicateKind, m.decision, m.ammCurve, m.collateralDecimals, m.settled, m.reentrancyLock, m.bump, m.passMintBump, m.failMintBump])
      .toEqual([30, 4, 3, 2, 6, 1, 0, 253, 254, 255]);
    expect([m.payoutPassBps, m.hasExt, m.extensionsUsed, Array.from(m.pad)]).toEqual([10_000, true, 2, [0x10, 0x27, 1, 2, 9]]);
    expect(isMarketSettled(m)).toBe(true);
    expect(sidePayoutBps(m, true)).toBe(10_000);
    expect(sidePayoutBps(m, false)).toBe(0);
  });

  it('MarketExt', () => {
    const e = decodeMarketExt(hexToBytes(R.MarketExt));
    const keys = [e.market, e.lpMint, e.quoter, e.feeRecipient, e.worldMarket, e.worldGroup, e.worldVault, e.worldYesMint, e.worldNoMint, e.yesEscrow,
      e.noEscrow].map((k) => k.toBase58());
    expect(keys).toEqual(Array.from({ length: 11 }, (_, i) => key(60 + i)));
    expect([e.l0, e.decaySpanSecs, e.protocolFeePass, e.protocolFeeFail, e.pendingPass, e.pendingFail, e.takerCapPerSlot, e.capSlot, e.capUsed,
      e.lpFeesPass, e.lpFeesFail, e.worldFallbackSlot]).toEqual([10_000n, 86_400n, 11n, 12n, 13n, 14n, 15n, 16n, 17n, 18n, 19n, (1n << 64n) - 2n]);
    expect([e.bumpSlots, e.orderTtlSlots, e.protocolFeeShareBps, e.worldKind, e.bump, e.lpMintBump]).toEqual([2, 300, 5_000, 2, 251, 252]);
  });

  it('LockCursor', () => {
    const c = decodeLockCursor(hexToBytes(R.LockCursor));
    expect([c.user.toBase58(), c.baseAta.toBase58(), c.baseMint.toBase58()]).toEqual([key(80), key(81), USDC_MINT.toBase58()]);
    const opp = Array.from({ length: 32 }, (_, i) => 0x33 ^ ((i * 37) & 0xff));
    expect(Array.from(c.opportunity)).toEqual(opp);
    expect([c.preBalance, c.notional, c.kind, c.active, c.bump]).toEqual([250_000_000n, 1_000_000_000n, 1, 1, 254]);
  });

  it('PendingOrder', () => {
    const o = decodePendingOrder(hexToBytes(R.PendingOrder));
    expect([o.market, o.taker, o.source, o.dest].map((k) => k.toBase58())).toEqual([key(90), key(91), key(92), key(93)]);
    expect([o.nonce, o.amountIn, o.minOut, o.commitSlot, o.execSlot, o.expireSlot, o.passIn, o.bump])
      .toEqual([(1n << 64n) - 1n, 77n, 70n, 1_000n, 1_002n, 1_012n, true, 250]);
  });

  it('rejects wrong sizes and discriminators', () => {
    const m = hexToBytes(R.BinaryMarket);
    expect(() => decodeBinaryMarket(m.subarray(0, 503))).toThrow(SurebetsDecodeError);
    expect(() => decodeMarketExt(m)).toThrow(SurebetsDecodeError);
    const bad = m.slice();
    bad[0] ^= 1;
    expect(() => decodeBinaryMarket(bad)).toThrow(/discriminator/);
    expect(identifyAccount(bad)).toBeNull();
  });
});

describe('real mainnet accounts (read-only snapshot)', () => {
  it('the only program account is market 1, a v1 Gaussian market without ext', () => {
    const programAccounts = Object.entries(MAIN.accounts).filter(([, a]) => a.role === 'program_account');
    expect(programAccounts.length).toBe(1);
    const [address, a] = programAccounts[0];
    expect(a.owner).toBe(PROGRAM_ID.toBase58());
    const data = base64ToBytes(a.data);
    expect(identifyAccount(data)).toBe('BinaryMarket');
    const m = decodeBinaryMarket(data);
    expect(m.marketId).toBe(1n);
    expect(findMarketAddress(m.marketId)[0].toBase58()).toBe(address);
    expect(isCanonicalMarket(address, m)).toBe(true);
    expect(m.collateralMint.equals(USDC_MINT)).toBe(true);
    expect(m.tokenProgram.equals(TOKEN_PROGRAM_ID)).toBe(true);
    expect(m.collateralEscrow.equals(escrowAddress(address))).toBe(true);
    expect(m.passMint.equals(passMintAddress(address))).toBe(true);
    expect([m.ammCurve, m.collateralDecimals, m.hasExt, m.ammFeeBps, m.unitCollateral]).toEqual([2, 6, false, 30, 1_000_000n]);
    expect([m.ammPassReserve, m.ammFailReserve, m.ammLiquidityL]).toEqual([2n, 2n, 2n]);
    expect(poolPriceWad(reservesOf(m))).toBe(500_000_000n);
    expect(m.mintEndSlot < m.decideEndSlot).toBe(true);
  });

  it('its vaults, escrow and outcome mints decode and point back at the market', () => {
    const [address, a] = Object.entries(MAIN.accounts).find(([, x]) => x.role === 'program_account')!;
    const m = decodeBinaryMarket(base64ToBytes(a.data));
    const market = new PublicKey(address);
    for (const [role, mint] of [['amm_pass_vault', m.passMint], ['amm_fail_vault', m.failMint], ['collateral_escrow', m.collateralMint]] as const) {
      const [, acc] = byRole(role);
      const t = decodeTokenAccount(base64ToBytes(acc.data));
      expect(t.owner.equals(market), role).toBe(true);
      expect(t.mint.equals(mint), role).toBe(true);
      expect(t.state).toBe(1);
    }
    const [, vp] = byRole('amm_pass_vault');
    expect(decodeTokenAccount(base64ToBytes(vp.data)).amount).toBe(m.ammPassReserve);
    for (const role of ['pass_mint', 'fail_mint']) {
      const [, acc] = byRole(role);
      // same shape as an LP mint: decimals 0, mint authority = the market, no freeze authority
      const lp = decodeLpMint(base64ToBytes(acc.data), market);
      expect(lp.decimals).toBe(0);
      expect(lp.supply).toBe(m.circulation);
    }
    expect(() => decodeLpMint(base64ToBytes(byRole('usdc_mint')[1].data), market)).toThrow(SurebetsDecodeError);
  });

  it('USDC (SPL Token) and CASH (Token-2022 with extensions) mints', () => {
    const usdc = decodeMint(base64ToBytes(byRole('usdc_mint')[1].data));
    expect([usdc.decimals, usdc.isInitialized]).toEqual([6, true]);
    const cashBytes = base64ToBytes(byRole('cash_mint')[1].data);
    expect(cashBytes.length).toBeGreaterThan(165);
    const cash = decodeMint(cashBytes);
    expect([cash.decimals, cash.isInitialized]).toEqual([6, true]);
  });

  it('program and ProgramData headers', () => {
    const [, prog] = byRole('program');
    expect(prog.owner).toBe(BPF_UPGRADEABLE_LOADER_ID.toBase58());
    const pd = parseProgramAccount(base64ToBytes(prog.data));
    const [pdAddress, head] = byRole('programdata_header_45_bytes');
    expect(pd.toBase58()).toBe(pdAddress);
    const parsed = parseProgramDataAccount(base64ToBytes(head.data));
    expect(parsed.deploySlot).toBe(BigInt(PROGRAM_RELEASE.upgradeSlot));
    expect(parsed.upgradeAuthority).not.toBeNull();
    expect(parsed.programBytes.length).toBe(0);
  });
});
