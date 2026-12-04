# surebets-sdk

TypeScript SDK for the **blender_binary** Solana program (`55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen`, mainnet) and the **surebets.fun** API.

- PDAs, account decoders (`BinaryMarket`, `MarketExt`, `LockCursor`, `PendingOrder`, LP mint, SPL mints and token accounts)
- Gaussian pm-AMM v2 quote math in exact BigInt (same integer steps and errors as the Rust crate `blender-math`)
- Instruction builders for discriminators 0, 1, 2, 9, 14, 16 to 24, 32 and 33
- `LockEvent` decoder from transaction logs (the site indexer's innermost-program rule)
- Earn helpers: deposit (`split_mint` + `deposit_liquidity`, creating missing token accounts) and withdraw (`withdraw_liquidity` + `merge_burn`)
- Lock helpers: `begin_lock` + your legs + `record_lock` (+ the site's profit guard)
- A GET-only client for `https://surebets.fun/api`
- Program verification: hash the deployed ProgramData and compare with a release or a local build

Works with `@solana/web3.js` v1 (peer dependency). ESM and CommonJS builds with type declarations. No side effects: importing the package reads nothing, sends nothing and keeps no state. Nothing in it signs or sends a transaction.

```
npm install surebets-sdk @solana/web3.js@1
```

## The program

| | |
|---|---|
| Program id | `55U6wiXKCSjh8YzN1hmcaag2cEmRKW7NXGVpC15dKwen` |
| Release | blender-vaults `blender-binary-v2` @ `61b2563`, sBPF v0, 457,704 bytes |
| sha256 | `211be0b67a759d1cc40b76dd8b297400638ea97026bc5d814bfad997668edf65` (`PROGRAM_RELEASE`) |
| Upgraded at | slot 477,507,020 |

## Examples

### Read and price markets

```ts
import { Connection } from '@solana/web3.js';
import { fetchAllMarkets, fetchEarnPool, poolDepth, poolPriceWad, quoteSwapV2, syncReserves, wadToNumber } from 'surebets-sdk';

const connection = new Connection('https://api.mainnet-beta.solana.com', 'confirmed');
for (const { address, market, ext } of await fetchAllMarkets(connection)) {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const reserves = ext ? syncReserves(market, ext, now) : { rPass: market.ammPassReserve, rFail: market.ammFailReserve, liquidity: market.ammLiquidityL };
  const price = poolPriceWad(reserves); // PASS price, 1e9 = 1.0
  const depth = poolDepth(reserves, market.ammFeeBps); // smallest swaps that move the price 2 points
  console.log(address.toBase58(), market.marketId, price === null ? '-' : wadToNumber(price), depth.up?.amountIn, depth.down?.amountIn);
}

// exact swap_v2 quote, as the program computes it (sync to L(t), then the curve and the fee)
const pool = await fetchEarnPool(connection, 'MARKET_ADDRESS');
const q = quoteSwapV2(pool.market, pool.ext, BigInt(Math.floor(Date.now() / 1000)), 1_000n, /* passIn */ false);
console.log(q.amountOut, q.feeTokens, q.priceAfterWad);
```

### Build instructions

```ts
import { marketAddresses, swapV2Instruction, TOKEN_PROGRAM_ID, associatedTokenAddress } from 'surebets-sdk';

const m = marketAddresses(42n); // market, escrow, pass/fail mints, AMM vaults, ext, LP mint
const ix = swapV2Instruction({
  trader: wallet.publicKey, market: m.market, tokenProgram: TOKEN_PROGRAM_ID,
  traderIn: associatedTokenAddress(wallet.publicKey, m.failMint, TOKEN_PROGRAM_ID),
  traderOut: associatedTokenAddress(wallet.publicKey, m.passMint, TOKEN_PROGRAM_ID),
  worldMarket: market.oracleAccount, // the mirrored World market for kinds 4 and 5; any account otherwise
}, 1_000n, false, q.amountOut);
```

| # | Builder | Instruction |
|---|---|---|
| 0 | `initBinaryMarketInstruction` | `init_binary_market` |
| 1, 2 | `splitMintInstruction`, `mergeBurnInstruction` | `split_mint`, `merge_burn` |
| 9 | `redeemSettledInstruction` | `redeem_settled` (pass `otherMint` for World-backed markets) |
| 14 | `initMarketExtInstruction` (+ `encodeMarketExtParams`, `plainMarketExtParams`) | `init_market_ext` |
| 16, 17, 18 | `seedAmmV2Instruction`, `depositLiquidityInstruction`, `withdrawLiquidityInstruction` | v2 liquidity |
| 19, 20 | `syncLiquidityInstruction`, `sweepFeesInstruction` | permissionless cranks |
| 21 | `swapV2Instruction` | PASS <-> FAIL swap |
| 22, 23, 24 | `commitSwapInstruction`, `executeSwapInstruction`, `cancelSwapInstruction` | speed-bump orders |
| 32, 33 | `beginLockInstruction`, `recordLockInstruction` | SUREBET lock record |

Integer arguments accept `bigint`, safe integers or decimal strings and are range checked (a value outside u64/i64/u16/u8 throws instead of wrapping). Every builder takes an optional `programId` for localnets.

### Earn

```ts
import { buildEarnDeposit, buildEarnWithdraw, fetchEarnBalances, fetchEarnPool } from 'surebets-sdk';

const pool = await fetchEarnPool(connection, marketAddress);
const balances = await fetchEarnBalances(connection, pool, owner);

// 100 USDC: split 100 pairs, deposit them for LP shares; missing PASS/FAIL/LP accounts are created
const dep = buildEarnDeposit(pool, owner, 100_000_000n, { balances, slippageBps: 200 });
// dep.instructions, dep.plan = { pairs, collateral, shares, minShares, passIn, failIn, keepPass, keepFail }

// all shares back; merges matched PASS + FAIL to collateral while merging is open
const wd = buildEarnWithdraw(pool, owner, balances.lp!, { balances, slot: pool.slot!, walletPass: balances.pass ?? 0n, walletFail: balances.fail ?? 0n });
```

### Lock and LockEvent

```ts
import { buildLockInstructions, opportunityHash, parseLockEvents, USDC_MINT } from 'surebets-sdk';

const ixs = buildLockInstructions({
  user, baseMint: USDC_MINT, opportunity: opportunityHash(surebet.id), // = the feed's idHash
  notional: 250_000_000n, kind: 0, legs: myLegs, minBalanceAfter: pre + minProfit,
});
// [begin_lock, ...legs, record_lock, profit guard]; record_lock fails with LockNoProfit (6142) without a balance rise

const events = parseLockEvents(tx.meta.logMessages); // only events blender_binary logged in its own frame
```

### surebets.fun API

```ts
import { SurebetsApiClient } from 'surebets-sdk';
const api = new SurebetsApiClient(); // https://surebets.fun/api
const { surebets } = await api.getSurebets();
const board = await api.getLeaderboard({ period: 'week' });
```

`getSurebets`, `getConfig`, `getLeaderboard`, `getActivity`, `getMe`, `getPools`, `getHealth`. GET only. The API serves operator-pushed and chain-derived data: treat its strings as untrusted text.

### Verify the deployed program

```ts
import { verifyDeployedProgram } from 'surebets-sdk';
const r = await verifyDeployedProgram(connection); // ProgramData vs PROGRAM_RELEASE
console.log(r.match, r.sha256, r.programData.deploySlot);
```

## How it is checked

- **Builders**: byte for byte (program id, account order, signer and writable flags, data) against the Rust test builders in `tests/src/ix.rs`, `ix_v2.rs` and `lock.rs`. The fixture is written by `tests/tests/surebets_sdk_vectors.rs`, which also fails `cargo test` when it goes stale.
- **Math**: 1,200+ vectors printed by `crates/blender-math`, outputs and error variants identical.
- **Decoders**: Rust-serialized accounts with every field distinct, plus real mainnet accounts read with read-only RPC (`test/fixtures/mainnet_accounts.json`).
- **End to end**: every builder, the Earn helpers and the lock bracket run in LiteSVM against the exact program bytes that are live on mainnet (sha256 checked), and the results are compared with the SDK's quotes and decoders (`test/e2e.litesvm.test.ts`). Get the bytes with `npm run program:dump` (reads the mainnet ProgramData) or build them in the repo.

```
npm test                 # offline suite (e2e runs when the program bytes are present)
npm run test:live        # read-only checks against mainnet and surebets.fun
npm run program:dump     # .cache/blender_binary.so from mainnet ProgramData, hash checked
npm run fixtures:mainnet # refresh the mainnet account snapshot (read-only)
SUREBETS_SDK_WRITE_FIXTURES=1 cargo test -p blender-tests --test surebets_sdk_vectors   # regenerate Rust vectors (repo root)
```

## License

Apache-2.0
