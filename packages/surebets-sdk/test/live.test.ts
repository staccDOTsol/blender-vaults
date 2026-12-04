// Live, read-only checks against mainnet and surebets.fun. Runs only with SUREBETS_LIVE=1
// (`npm run test:live`); RPC from SOLANA_RPC_URL or the public endpoint.
import { Connection } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { PROGRAM_ID, PROGRAM_RELEASE, SurebetsApiClient, fetchAllMarkets, fetchMarket, verifyDeployedProgram } from '../src';

const LIVE = process.env.SUREBETS_LIVE === '1';
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';

describe.skipIf(!LIVE)('mainnet (read-only)', () => {
  const connection = new Connection(RPC, 'confirmed');

  it('the deployed program is the release build', async () => {
    const r = await verifyDeployedProgram(connection);
    expect(r.sha256).toBe(PROGRAM_RELEASE.sha256);
    expect(r.match).toBe(true);
    expect(r.programData.deploySlot >= BigInt(PROGRAM_RELEASE.upgradeSlot)).toBe(true);
  });

  it('getProgramAccounts finds the markets and they decode', async () => {
    const all = await fetchAllMarkets(connection);
    expect(all.length).toBeGreaterThan(0);
    for (const e of all) {
      const one = await fetchMarket(connection, e.address);
      expect(one!.market.marketId).toBe(e.market.marketId);
    }
    expect(PROGRAM_ID.toBase58()).toBe(PROGRAM_RELEASE.programId);
  });

  it('surebets.fun answers config, surebets and leaderboard', async () => {
    const api = new SurebetsApiClient();
    expect((await api.getConfig()).programId).toBe(PROGRAM_ID.toBase58());
    expect(Array.isArray((await api.getSurebets()).surebets)).toBe(true);
    expect(Array.isArray((await api.getLeaderboard({ period: 'all' })).rows)).toBe(true);
  });
});
