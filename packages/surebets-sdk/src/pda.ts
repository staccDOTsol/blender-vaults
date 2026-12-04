// Program derived addresses of blender_binary (seeds from the program's #[account] constraints,
// matching tests/src/lib.rs, tests/src/ix_v2.rs and tests/src/lock.rs), and associated token
// accounts. Every function is pure; nothing is cached at module level.
import { PublicKey } from '@solana/web3.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, PROGRAM_ID, SEEDS } from './constants';
import { type Address, type IntLike, toBigInt, toPublicKey, u64 } from './encoding';

const enc = /* @__PURE__ */ new TextEncoder();
const seed = (s: string): Uint8Array => enc.encode(s);

function find(seeds: Uint8Array[], programId: PublicKey = PROGRAM_ID): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(seeds, programId);
}

/** `["binary_market", market_id u64 LE]` with its bump. */
export const findMarketAddress = (marketId: IntLike, programId?: PublicKey): [PublicKey, number] =>
  find([seed(SEEDS.market), u64(marketId, 'marketId')], programId);
export const marketAddress = (marketId: IntLike, programId?: PublicKey): PublicKey => findMarketAddress(marketId, programId)[0];

const perMarket = (s: string) => (market: Address, programId?: PublicKey): PublicKey =>
  find([seed(s), toPublicKey(market).toBytes()], programId)[0];

/** `["binary_escrow", market]`: collateral escrow of markets made by `init_binary_market`. */
export const escrowAddress = perMarket(SEEDS.escrow);
/** `["binary_pass", market]` */
export const passMintAddress = perMarket(SEEDS.passMint);
/** `["binary_fail", market]` */
export const failMintAddress = perMarket(SEEDS.failMint);
/** `["binary_amm_pass", market]`: the pool's PASS vault. */
export const ammPassVaultAddress = perMarket(SEEDS.ammPassVault);
/** `["binary_amm_fail", market]`: the pool's FAIL vault. */
export const ammFailVaultAddress = perMarket(SEEDS.ammFailVault);
/** `["binary_ext", market]`: the v2 `MarketExt`. */
export const extAddress = perMarket(SEEDS.ext);
/** `["binary_lp", market]`: LP share mint (decimals 0, authority = market). */
export const lpMintAddress = perMarket(SEEDS.lpMint);

/** `["binary_order", market, taker, nonce u64 LE]`: a committed swap under the speed bump. */
export const orderAddress = (market: Address, taker: Address, nonce: IntLike, programId?: PublicKey): PublicKey =>
  find([seed(SEEDS.order), toPublicKey(market).toBytes(), toPublicKey(taker).toBytes(), u64(nonce, 'nonce')], programId)[0];

/** `["lock", user]`: the user's lock cursor, with its bump. */
export const findLockCursorAddress = (user: Address, programId?: PublicKey): [PublicKey, number] =>
  find([seed(SEEDS.lockCursor), toPublicKey(user).toBytes()], programId);
export const lockCursorAddress = (user: Address, programId?: PublicKey): PublicKey => findLockCursorAddress(user, programId)[0];

/** Canonical associated token account (`[owner, token_program, mint]` under the ATA program); owners may be PDAs. */
export function associatedTokenAddress(owner: Address, mint: Address, tokenProgram: Address): PublicKey {
  return PublicKey.findProgramAddressSync(
    [toPublicKey(owner).toBytes(), toPublicKey(tokenProgram).toBytes(), toPublicKey(mint).toBytes()],
    ASSOCIATED_TOKEN_PROGRAM_ID,
  )[0];
}

/** Every PDA of a market created by `init_binary_market` (+ `init_market_ext`). */
export interface MarketAddresses {
  marketId: bigint;
  market: PublicKey;
  bump: number;
  escrow: PublicKey;
  passMint: PublicKey;
  failMint: PublicKey;
  ammPassVault: PublicKey;
  ammFailVault: PublicKey;
  ext: PublicKey;
  lpMint: PublicKey;
}

export function marketAddresses(marketId: IntLike, programId?: PublicKey): MarketAddresses {
  const [market, bump] = findMarketAddress(marketId, programId);
  return {
    marketId: toBigInt(marketId, 'marketId'),
    market,
    bump,
    escrow: escrowAddress(market, programId),
    passMint: passMintAddress(market, programId),
    failMint: failMintAddress(market, programId),
    ammPassVault: ammPassVaultAddress(market, programId),
    ammFailVault: ammFailVaultAddress(market, programId),
    ext: extAddress(market, programId),
    lpMint: lpMintAddress(market, programId),
  };
}
