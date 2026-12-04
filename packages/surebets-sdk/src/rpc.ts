// Read-only chain helpers over a web3.js v1 `Connection`: getAccountInfo, getMultipleAccountsInfo,
// getProgramAccounts and getSlot only. Nothing here signs or sends.
import type { Commitment, Connection, PublicKey } from '@solana/web3.js';
import {
  type BinaryMarket, type LockCursor, type MarketExt, decodeBinaryMarket, decodeLockCursor, decodeMarketExt, decodeMint, decodeTokenAccount,
} from './accounts';
import { ACCOUNT_DISCRIMINATOR_BASE58, ACCOUNT_SIZE, BPF_UPGRADEABLE_LOADER_ID, PROGRAM_ID, PROGRAM_RELEASE } from './constants';
import { type Address, toPublicKey } from './encoding';
import { type EarnBalances, type EarnPool, earnUserAccounts } from './earn';
import { extAddress, lockCursorAddress } from './pda';
import { type ProgramData, type ProgramHashCheck, parseProgramAccount, parseProgramDataAccount, verifyProgramBytes } from './verify';

const own = (a: { owner: PublicKey } | null, program: PublicKey) => !!a && a.owner.equals(program);

export interface MarketEntry {
  address: PublicKey;
  market: BinaryMarket;
  ext: MarketExt | null;
  extAddress: PublicKey;
}

/** Every BinaryMarket of the program (getProgramAccounts with size + discriminator filters), with its MarketExt. */
export async function fetchAllMarkets(connection: Connection, o: { programId?: PublicKey; commitment?: Commitment } = {}): Promise<MarketEntry[]> {
  const program = o.programId ?? PROGRAM_ID;
  const filters = (name: 'BinaryMarket' | 'MarketExt') => [
    { dataSize: ACCOUNT_SIZE[name] },
    { memcmp: { offset: 0, bytes: ACCOUNT_DISCRIMINATOR_BASE58[name] } },
  ];
  const [mk, ex] = await Promise.all([
    connection.getProgramAccounts(program, { commitment: o.commitment ?? 'confirmed', filters: filters('BinaryMarket') }),
    connection.getProgramAccounts(program, { commitment: o.commitment ?? 'confirmed', filters: filters('MarketExt') }),
  ]);
  const exts = new Map<string, MarketExt>();
  for (const a of ex) {
    try {
      const e = decodeMarketExt(a.account.data);
      if (extAddress(e.market, program).equals(a.pubkey)) exts.set(e.market.toBase58(), e);
    } catch {
      // not a MarketExt: skipped
    }
  }
  const out: MarketEntry[] = [];
  for (const a of mk) {
    try {
      const market = decodeBinaryMarket(a.account.data);
      out.push({ address: a.pubkey, market, ext: exts.get(a.pubkey.toBase58()) ?? null, extAddress: extAddress(a.pubkey, program) });
    } catch {
      // not a BinaryMarket: skipped
    }
  }
  out.sort((x, y) => (x.market.marketId < y.market.marketId ? -1 : x.market.marketId > y.market.marketId ? 1 : 0));
  return out;
}

/** One market and its ext (null when absent). */
export async function fetchMarket(connection: Connection, market: Address, o: { programId?: PublicKey; commitment?: Commitment } = {}): Promise<MarketEntry | null> {
  const program = o.programId ?? PROGRAM_ID;
  const address = toPublicKey(market);
  const extAddr = extAddress(address, program);
  const [ma, ea] = await connection.getMultipleAccountsInfo([address, extAddr], o.commitment ?? 'confirmed');
  if (!ma || !own(ma, program)) return null;
  const m = decodeBinaryMarket(ma.data);
  const e = ea && own(ea, program) ? decodeMarketExt(ea.data) : null;
  return { address, market: m, ext: e && e.market.equals(address) ? e : null, extAddress: extAddr };
}

/** Everything a quote, deposit or withdrawal needs: market, ext, vault balances, LP supply, slot. */
export async function fetchEarnPool(connection: Connection, market: Address, o: { programId?: PublicKey; commitment?: Commitment } = {}): Promise<EarnPool> {
  const entry = await fetchMarket(connection, market, o);
  if (!entry) throw new Error(`no blender_binary market at ${toPublicKey(market).toBase58()}`);
  if (!entry.ext) throw new Error('market has no MarketExt (not a v2 pool)');
  const m = entry.market;
  const [accts, slot] = await Promise.all([
    connection.getMultipleAccountsInfo([m.ammPassVault, m.ammFailVault, entry.ext.lpMint], o.commitment ?? 'confirmed'),
    connection.getSlot(o.commitment ?? 'confirmed'),
  ]);
  const [vp, vf, lm] = accts;
  if (!vp || !vf || !lm) throw new Error('pool vaults or LP mint missing');
  const pass = decodeTokenAccount(vp.data);
  const fail = decodeTokenAccount(vf.data);
  if (!pass.mint.equals(m.passMint) || !fail.mint.equals(m.failMint) || !pass.owner.equals(entry.address) || !fail.owner.equals(entry.address)) {
    throw new Error('pool vaults do not belong to this market');
  }
  if (!lm.owner.equals(m.tokenProgram)) throw new Error('LP mint is not owned by the market token program');
  return {
    address: entry.address, market: m, ext: entry.ext, vaultPass: pass.amount, vaultFail: fail.amount, lpSupply: decodeMint(lm.data).supply,
    slot: BigInt(slot),
  };
}

/** The owner's ATA balances for a pool (null where the account does not exist). */
export async function fetchEarnBalances(connection: Connection, pool: Pick<EarnPool, 'market' | 'ext'>, owner: Address, commitment: Commitment = 'confirmed'): Promise<EarnBalances> {
  const u = earnUserAccounts(owner, pool);
  const keys = [u.collateral, u.pass, u.fail, u.lp];
  const accts = await connection.getMultipleAccountsInfo(keys, commitment);
  const ownerKey = toPublicKey(owner);
  const bal = (i: number): bigint | null => {
    const a = accts[i];
    if (!a) return null;
    const t = decodeTokenAccount(a.data);
    if (!t.owner.equals(ownerKey)) throw new Error(`${keys[i].toBase58()} is not owned by ${ownerKey.toBase58()}`);
    return t.amount;
  };
  return { collateral: bal(0), pass: bal(1), fail: bal(2), lp: bal(3) };
}

/** The user's lock cursor (null before the first lock). */
export async function fetchLockCursor(connection: Connection, user: Address, o: { programId?: PublicKey; commitment?: Commitment } = {}): Promise<LockCursor | null> {
  const program = o.programId ?? PROGRAM_ID;
  const a = await connection.getAccountInfo(lockCursorAddress(user, program), o.commitment ?? 'confirmed');
  return a && own(a, program) ? decodeLockCursor(a.data) : null;
}

export interface ProgramDataRead extends ProgramData {
  programId: PublicKey;
  programDataAddress: PublicKey;
  /** slot the ProgramData account was read at */
  contextSlot: number;
}

/** Reads an upgradeable program's ProgramData (program account, then the ProgramData account). */
export async function fetchProgramData(connection: Connection, programId: Address = PROGRAM_ID, commitment: Commitment = 'confirmed'): Promise<ProgramDataRead> {
  const id = toPublicKey(programId);
  const prog = await connection.getAccountInfo(id, commitment);
  if (!prog) throw new Error(`program ${id.toBase58()} not found`);
  if (!prog.owner.equals(BPF_UPGRADEABLE_LOADER_ID)) throw new Error(`program ${id.toBase58()} is not owned by the upgradeable loader`);
  const pdAddr = parseProgramAccount(prog.data);
  const pd = await connection.getAccountInfoAndContext(pdAddr, commitment);
  if (!pd.value) throw new Error(`ProgramData ${pdAddr.toBase58()} not found`);
  if (!pd.value.owner.equals(BPF_UPGRADEABLE_LOADER_ID)) throw new Error('ProgramData is not owned by the upgradeable loader');
  return { ...parseProgramDataAccount(pd.value.data), programId: id, programDataAddress: pdAddr, contextSlot: pd.context.slot };
}

/** Reads the program from chain and checks its bytes against the mainnet release (or `expected`). */
export async function verifyDeployedProgram(
  connection: Connection,
  expected: { sha256: string; length: number } = PROGRAM_RELEASE,
  programId: Address = PROGRAM_ID,
): Promise<ProgramHashCheck & { programData: ProgramDataRead }> {
  const programData = await fetchProgramData(connection, programId);
  return { ...verifyProgramBytes(programData.programBytes, expected), programData };
}

