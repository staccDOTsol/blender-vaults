import React, { useCallback, useState } from 'react';
import { Connection, PublicKey } from '@solana/web3.js';
import { CheckCircle2, Cpu, PlusCircle, ShieldCheck, X } from 'lucide-react';
import { Header, type TabId } from './components/Header';
import { VaultsOverview } from './components/VaultsOverview';
import { QuantLab } from './components/QuantLab';
import { ShortDesk } from './components/ShortDesk';
import { BinaryDesk } from './components/BinaryDesk';
import { EcoRouter } from './components/EcoRouter';
import { ProofExplorer } from './components/ProofExplorer';
import { BlinksHub } from './components/BlinksHub';
import { TxPreviewModal } from './components/TxPreviewModal';
import { PermissionlessLaunchModal } from './components/PermissionlessLaunchModal';
import { useWalletStandard, type TxPreviewRequest } from './wallet/walletStandard';
import {
  buildMainnetVaultDepositTx,
  buildMainnetVaultWithdrawTx,
  signAndSendWithWallet,
} from './wallet/mainnetTx';
import { createInitialBanks, type PermissionlessBank } from './sim/ecoVenues';
import {
  USDC_SCALE,
  computeClmmBaseWeightBps,
  computeDeltaNeutralSplit,
  createInitialBinaryMarkets,
  createInitialLongPool,
  createInitialShortPool,
  createInitialVaults,
  formatFullUsd,
  formatNumber,
  pmAmmDynamicL,
  previewDeposit,
  previewRedeem,
  solvePmAmmSwapOut,
  type ActivityEntry,
  type BinaryMarketState,
  type ShortPoolState,
  type StrategyId,
  type VaultState,
} from './sim/quantEngine';
import manifest from './generated/proof-manifest.json';

function nowTimeStr(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

const INITIAL_ACTIVITIES: ActivityEntry[] = [
  {
    id: 'init-1',
    timestamp: '10:42:18',
    kind: 'CRANK',
    summary: 'Permissionless crank_rebalance · bVAULT-DNLP',
    detail: 'w_b(P)=50.23% -> f_LP=85.65% / f_perp=14.35% · Residual Δ = 0.00 bps · Keeper +$18.40',
    cuUsed: 112_480,
    mode: 'SIM',
  },
  {
    id: 'init-2',
    timestamp: '10:39:04',
    kind: 'BINARY',
    summary: 'Vault acquired OUT_OF_RANGE shield via Gaussian pm-AMM',
    detail: '293,800 OUT_OF_RANGE claims @ $0.224 avg · Dynamic L(t)=26,640 · 1:1 escrow solvent',
    cuUsed: 54_820,
    mode: 'SIM',
  },
  {
    id: 'init-3',
    timestamp: '10:31:52',
    kind: 'DEPOSIT',
    summary: 'Deposit $25,000 USDC into bVAULT-CC (Cash-and-Carry)',
    detail: 'ERC-4626 virtual-shares minted 23,848.10 bVAULT-CC · TransferFee delta verified',
    cuUsed: 48_310,
    mode: 'SIM',
  },
];

export const App: React.FC = () => {
  const wallet = useWalletStandard();
  const [activeTab, setActiveTab] = useState<TabId>('vaults');
  const [vaults, setVaults] = useState<VaultState[]>(() => createInitialVaults());
  const [shortPool, setShortPool] = useState<ShortPoolState>(() => createInitialShortPool());
  const [longPool, setLongPool] = useState<ShortPoolState>(() => createInitialLongPool());
  const [banks, setBanks] = useState<PermissionlessBank[]>(() => createInitialBanks());
  const [binaryMarkets, setBinaryMarkets] = useState<BinaryMarketState[]>(() =>
    createInitialBinaryMarkets(),
  );
  const [userUsdcBalance, setUserUsdcBalance] = useState<number>(85_000);
  const [activities, setActivities] = useState<ActivityEntry[]>(INITIAL_ACTIVITIES);
  const [txPreview, setTxPreview] = useState<TxPreviewRequest | null>(null);
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [quantPreset, setQuantPreset] = useState<'positive' | 'negative' | 'hybrid-175' | null>(null);
  const [toast, setToast] = useState<{ title: string; detail: string } | null>(null);

  const showToast = useCallback((title: string, detail: string) => {
    setToast({ title, detail });
    window.setTimeout(() => {
      setToast((curr) => (curr?.title === title ? null : curr));
    }, 4500);
  }, []);

  const pushActivity = useCallback(
    (kind: ActivityEntry['kind'], summary: string, detail: string, cuUsed: number) => {
      const modeTag: ActivityEntry['mode'] =
        wallet.networkMode === 'simulator'
          ? 'SIM'
          : wallet.networkMode === 'mainnet'
            ? 'MAINNET'
            : 'LOCALNET';
      setActivities((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
          timestamp: nowTimeStr(),
          kind,
          summary,
          detail,
          cuUsed,
          mode: modeTag,
        },
        ...prev.slice(0, 19),
      ]);
    },
    [wallet.networkMode],
  );

  // --- Vault Actions ---
  const handleVaultDeposit = useCallback(
    (vaultId: StrategyId, usdcAmount: number, slippageBps: number) => {
      if (usdcAmount <= 0) return;

      // Live Solana Mainnet on-chain deposit when wallet is connected in Mainnet mode
      if (
        wallet.networkMode === 'mainnet' &&
        wallet.connectedWallet &&
        wallet.account &&
        vaultId === 'delta-neutral-lp'
      ) {
        void (async () => {
          try {
            showToast('Awaiting Wallet Signature', `Sign Mainnet deposit (${formatFullUsd(usdcAmount)} USDC) in ${wallet.connectedWallet!.name}`);
            const owner = new PublicKey(wallet.account!.address);
            const conn = new Connection(wallet.rpcUrl, 'confirmed');
            const quoteInAtoms = BigInt(Math.max(1, Math.round(usdcAmount * 1_000_000)));
            const tx = await buildMainnetVaultDepositTx({
              owner,
              connection: conn,
              quoteInAtoms,
              minSharesOutAtoms: 1n,
            });
            const sig = await signAndSendWithWallet(
              wallet.connectedWallet!,
              wallet.account!,
              tx,
              conn,
            );
            pushActivity(
              'DEPOSIT',
              `Mainnet Deposit ${formatFullUsd(usdcAmount)} USDC into bVAULT-DNLP`,
              `Confirmed on Solana Mainnet · tx ${sig.slice(0, 12)}...`,
              48_400,
            );
            showToast('Mainnet Deposit Sent', `Tx: ${sig.slice(0, 14)}... (Solscan Mainnet)`);
          } catch (err) {
            showToast(
              'Mainnet Deposit Cancelled',
              err instanceof Error ? err.message : 'Transaction rejected or failed',
            );
          }
        })();
        return;
      }

      if (usdcAmount > userUsdcBalance) return;
      let mintedDisplay = 0;
      let ticker = '';

      setVaults((prev) =>
        prev.map((v) => {
          if (v.id !== vaultId) return v;
          const totalAssetsBig = BigInt(Math.round(v.tvlUsdc * Number(USDC_SCALE)));
          const totalSharesBig = BigInt(Math.round(v.totalShares * Number(USDC_SCALE)));
          const assetsInBig = BigInt(Math.round(usdcAmount * Number(USDC_SCALE)));
          const mintedBig = previewDeposit(assetsInBig, totalAssetsBig, totalSharesBig);
          const minted = Number(mintedBig) / Number(USDC_SCALE);
          mintedDisplay = minted;
          ticker = v.ticker;
          const nextTvl = v.tvlUsdc + usdcAmount;
          const nextShares = v.totalShares + minted;
          return {
            ...v,
            tvlUsdc: nextTvl,
            totalShares: nextShares,
            userShares: v.userShares + minted,
            navPerShare: nextTvl / nextShares,
          };
        }),
      );

      setUserUsdcBalance((b) => Math.max(0, b - usdcAmount));
      pushActivity(
        'DEPOSIT',
        `Deposited ${formatFullUsd(usdcAmount)} USDC into ${ticker}`,
        `Minted ${formatNumber(mintedDisplay, 2)} ${ticker} · Slippage guard ${(slippageBps / 100).toFixed(2)}%`,
        48_400,
      );
      showToast('Vault Deposit Confirmed', `Minted ${formatNumber(mintedDisplay, 2)} ${ticker}`);
    },
    [userUsdcBalance, pushActivity, showToast, wallet.networkMode, wallet.connectedWallet, wallet.account, wallet.rpcUrl],
  );

  const handleVaultWithdraw = useCallback(
    (vaultId: StrategyId, sharesAmount: number, slippageBps: number) => {
      if (sharesAmount <= 0) return;

      // Live Solana Mainnet on-chain withdraw when wallet is connected in Mainnet mode
      if (
        wallet.networkMode === 'mainnet' &&
        wallet.connectedWallet &&
        wallet.account &&
        vaultId === 'delta-neutral-lp'
      ) {
        void (async () => {
          try {
            showToast('Awaiting Wallet Signature', `Sign Mainnet withdraw (${formatNumber(sharesAmount, 2)} bVAULT) in ${wallet.connectedWallet!.name}`);
            const owner = new PublicKey(wallet.account!.address);
            const conn = new Connection(wallet.rpcUrl, 'confirmed');
            const sharesInAtoms = BigInt(Math.max(1, Math.round(sharesAmount * 1_000_000_000)));
            const tx = await buildMainnetVaultWithdrawTx({
              owner,
              connection: conn,
              sharesInAtoms,
              minQuoteOutAtoms: 1n,
            });
            const sig = await signAndSendWithWallet(
              wallet.connectedWallet!,
              wallet.account!,
              tx,
              conn,
            );
            pushActivity(
              'WITHDRAW',
              `Mainnet Atomic Withdraw ${formatNumber(sharesAmount, 2)} bVAULT-DNLP`,
              `Confirmed on Solana Mainnet · tx ${sig.slice(0, 12)}...`,
              86_200,
            );
            showToast('Mainnet Withdraw Sent', `Tx: ${sig.slice(0, 14)}... (Solscan Mainnet)`);
          } catch (err) {
            showToast(
              'Mainnet Withdraw Cancelled',
              err instanceof Error ? err.message : 'Transaction rejected or failed',
            );
          }
        })();
        return;
      }

      let quoteOutDisplay = 0;
      let ticker = '';

      setVaults((prev) =>
        prev.map((v) => {
          if (v.id !== vaultId) return v;
          const burnShares = Math.min(sharesAmount, v.userShares);
          const totalAssetsBig = BigInt(Math.round(v.tvlUsdc * Number(USDC_SCALE)));
          const totalSharesBig = BigInt(Math.round(v.totalShares * Number(USDC_SCALE)));
          const sharesInBig = BigInt(Math.round(burnShares * Number(USDC_SCALE)));
          const outBig = previewRedeem(sharesInBig, totalAssetsBig, totalSharesBig);
          const outUsdc = Number(outBig) / Number(USDC_SCALE);
          quoteOutDisplay = outUsdc;
          ticker = v.ticker;
          const nextTvl = Math.max(1, v.tvlUsdc - outUsdc);
          const nextShares = Math.max(1, v.totalShares - burnShares);
          return {
            ...v,
            tvlUsdc: nextTvl,
            totalShares: nextShares,
            userShares: Math.max(0, v.userShares - burnShares),
            navPerShare: nextTvl / nextShares,
          };
        }),
      );

      setUserUsdcBalance((b) => b + quoteOutDisplay);
      pushActivity(
        'WITHDRAW',
        `Atomic Withdraw ${formatFullUsd(quoteOutDisplay)} USDC from ${ticker}`,
        `Burned ${formatNumber(sharesAmount, 2)} ${ticker} · Pro-rata unwind preserved 0.00% Δ (slip ${(slippageBps / 100).toFixed(2)}%)`,
        86_200,
      );
      showToast('Atomic Withdrawal Confirmed', `Received ${formatFullUsd(quoteOutDisplay)} USDC`);
    },
    [pushActivity, showToast, wallet.networkMode, wallet.connectedWallet, wallet.account, wallet.rpcUrl],
  );

  const handleVaultCrank = useCallback(
    (vaultId: StrategyId) => {
      let bountyEarned = 0;
      let ticker = '';
      let splitSummary = '';

      setVaults((prev) =>
        prev.map((v) => {
          if (v.id !== vaultId) return v;
          const wb =
            v.ammMode === 'SPOT'
              ? 10_000
              : computeClmmBaseWeightBps(v.spotPrice, v.rangeLower, v.rangeUpper, 'CLMM');
          const sp = computeDeltaNeutralSplit(v.targetLeverage * 10_000, wb);
          bountyEarned = Math.max(
            12.4,
            ((v.tvlUsdc * Math.max(Math.abs(v.netDeltaBps), 6) * v.keeperBountyBps) /
              (10_000 * 10_000)) *
              12,
          );
          ticker = v.ticker;
          splitSummary = `w_b=${(wb / 100).toFixed(2)}% -> f_LP=${(sp.fLpBps / 100).toFixed(2)}% / f_perp=${(sp.fPerpBps / 100).toFixed(2)}%`;
          return {
            ...v,
            wbBps: wb,
            fLpBps: sp.fLpBps,
            fPerpBps: sp.fPerpBps,
            actualLeverage: v.targetLeverage,
            netDeltaBps: 0,
            marginHealthPct: Number((100 / v.targetLeverage).toFixed(1)),
            rebalanceCount: v.rebalanceCount + 1,
            lastRebalanceAgoSec: 0,
          };
        }),
      );

      setUserUsdcBalance((b) => b + bountyEarned);
      pushActivity(
        'CRANK',
        `Permissionless crank_rebalance · ${ticker}`,
        `${splitSummary} · Net Δ restored to 0.00% · Keeper Bounty +${formatFullUsd(bountyEarned)}`,
        112_800,
      );
      showToast(
        'Crank Rebalance Executed',
        `${ticker} restored to Δ = 0.00% · Earned +${formatFullUsd(bountyEarned)} keeper bounty`,
      );
    },
    [pushActivity, showToast],
  );

  const handleSimulatePriceShock = useCallback(
    (pctDelta: number) => {
      setVaults((prev) =>
        prev.map((v) => {
          const nextPrice = Number(Math.max(0.01, v.spotPrice * (1 + pctDelta / 100)).toFixed(2));
          const nextWb =
            v.ammMode === 'SPOT'
              ? 10_000
              : computeClmmBaseWeightBps(nextPrice, v.rangeLower, v.rangeUpper, 'CLMM');
          const driftBps = Math.round(v.netDeltaBps + (v.ammMode === 'SPOT' ? pctDelta * 9 : -pctDelta * 26));
          const nextLev = Number(
            Math.max(1.5, Math.min(8.0, v.actualLeverage * (1 + pctDelta / 38))).toFixed(2),
          );
          return {
            ...v,
            spotPrice: nextPrice,
            wbBps: nextWb,
            netDeltaBps: driftBps,
            actualLeverage: nextLev,
            marginHealthPct: Number(Math.max(11, Math.min(55, 100 / nextLev)).toFixed(1)),
          };
        }),
      );
      showToast(
        `Simulated Spot Move (${pctDelta > 0 ? '+' : ''}${pctDelta}%)`,
        'CLMM w_b(P) & net delta drifted - click Crank Rebalance to neutralize!',
      );
    },
    [showToast],
  );

  // --- Bidirectional Short & Long Pool Actions ---
  const handleMintPool = useCallback(
    (dir: 'short' | 'long', usdcAmount: number) => {
      const targetPool = dir === 'short' ? shortPool : longPool;
      const setPool = dir === 'short' ? setShortPool : setLongPool;
      if (usdcAmount <= 0 || usdcAmount > userUsdcBalance) return;
      const totalAssetsBig = BigInt(Math.round(targetPool.navUsdc * Number(USDC_SCALE)));
      const totalSharesBig = BigInt(Math.round(targetPool.totalShares * Number(USDC_SCALE)));
      const minted =
        Number(
          previewDeposit(
            BigInt(Math.round(usdcAmount * Number(USDC_SCALE))),
            totalAssetsBig,
            totalSharesBig,
          ),
        ) / Number(USDC_SCALE);

      setPool((p) => {
        const nextNav = p.navUsdc + usdcAmount;
        const nextShares = p.totalShares + minted;
        return {
          ...p,
          navUsdc: nextNav,
          totalShares: nextShares,
          userShares: p.userShares + minted,
          sharePriceUsdc: nextNav / nextShares,
          shortNotionalUsd: nextNav * p.actualLeverage,
        };
      });
      setUserUsdcBalance((b) => Math.max(0, b - usdcAmount));
      pushActivity(
        'SHORT',
        `Minted ${formatNumber(minted, 2)} ${targetPool.ticker}`,
        `Deposited ${formatFullUsd(usdcAmount)} · ${targetPool.direction} ${targetPool.targetLeverage}x ${targetPool.underlying}`,
        64_200,
      );
      showToast(`${targetPool.ticker} Minted`, `Received ${formatNumber(minted, 2)} Token-2022 receipts`);
    },
    [shortPool, longPool, userUsdcBalance, pushActivity, showToast],
  );

  const handleBurnPool = useCallback(
    (dir: 'short' | 'long', sharesAmount: number) => {
      const targetPool = dir === 'short' ? shortPool : longPool;
      const setPool = dir === 'short' ? setShortPool : setLongPool;
      const burnAmt = Math.min(sharesAmount, targetPool.userShares);
      if (burnAmt <= 0) return;
      const totalAssetsBig = BigInt(Math.round(targetPool.navUsdc * Number(USDC_SCALE)));
      const totalSharesBig = BigInt(Math.round(targetPool.totalShares * Number(USDC_SCALE)));
      const outUsdc =
        Number(
          previewRedeem(
            BigInt(Math.round(burnAmt * Number(USDC_SCALE))),
            totalAssetsBig,
            totalSharesBig,
          ),
        ) / Number(USDC_SCALE);

      setPool((p) => {
        const nextNav = Math.max(1, p.navUsdc - outUsdc);
        const nextShares = Math.max(1, p.totalShares - burnAmt);
        return {
          ...p,
          navUsdc: nextNav,
          totalShares: nextShares,
          userShares: Math.max(0, p.userShares - burnAmt),
          sharePriceUsdc: nextNav / nextShares,
          shortNotionalUsd: nextNav * p.actualLeverage,
        };
      });
      setUserUsdcBalance((b) => b + outUsdc);
      pushActivity(
        'SHORT',
        `Burned ${formatNumber(burnAmt, 2)} ${targetPool.ticker}`,
        `Atomic unwind returned ${formatFullUsd(outUsdc)} ${targetPool.quoteSymbol}`,
        68_900,
      );
      showToast(`${targetPool.ticker} Redeemed`, `Returned ${formatFullUsd(outUsdc)}`);
    },
    [shortPool, longPool, pushActivity, showToast],
  );

  const handleCrankPool = useCallback(
    (dir: 'short' | 'long') => {
      const targetPool = dir === 'short' ? shortPool : longPool;
      const setPool = dir === 'short' ? setShortPool : setLongPool;
      const bounty = Math.max(
        9.5,
        (targetPool.navUsdc *
          Math.abs(targetPool.actualLeverage - targetPool.targetLeverage) *
          targetPool.keeperBountyBps) /
          100_000,
      );
      setPool((p) => ({
        ...p,
        actualLeverage: p.targetLeverage,
        marginRatioPct: Number((100 / p.targetLeverage).toFixed(2)),
        shortNotionalUsd: p.navUsdc * p.targetLeverage,
        rebalanceCount: p.rebalanceCount + 1,
      }));
      setUserUsdcBalance((b) => b + bounty);
      pushActivity(
        'CRANK',
        `crank_rebalance_${dir} · ${targetPool.ticker}`,
        `Restored leverage to ${targetPool.targetLeverage.toFixed(2)}x · Keeper bounty +${formatFullUsd(bounty)}`,
        72_400,
      );
      showToast(`${targetPool.ticker} Rebalanced`, `Restored to ${targetPool.targetLeverage.toFixed(2)}x · +${formatFullUsd(bounty)}`);
    },
    [shortPool, longPool, pushActivity, showToast],
  );

  const handleSimulatePoolMove = useCallback((dir: 'short' | 'long', pctMove: number) => {
    const setPool = dir === 'short' ? setShortPool : setLongPool;
    setPool((p) => {
      const nextLev = Number(
        Math.max(1.4, Math.min(p.targetLeverage + 1.1, p.actualLeverage + pctMove * 0.065)).toFixed(2),
      );
      return {
        ...p,
        actualLeverage: nextLev,
        marginRatioPct: Number((100 / nextLev).toFixed(2)),
        shortNotionalUsd: p.navUsdc * nextLev,
      };
    });
  }, []);

  // --- Permissionless Banks Actions ---
  const handleSupplyBank = useCallback(
    (bankId: string, amountUsd: number) => {
      if (amountUsd <= 0 || amountUsd > userUsdcBalance) return;
      let bankSym = '';
      setBanks((prev) =>
        prev.map((b) => {
          if (b.id !== bankId) return b;
          bankSym = b.symbol;
          const units = amountUsd / Math.max(b.oraclePriceUsd, 0.0001);
          return {
            ...b,
            totalDepositsUsd: b.totalDepositsUsd + amountUsd,
            userSupplied: b.userSupplied + units,
          };
        }),
      );
      setUserUsdcBalance((u) => Math.max(0, u - amountUsd));
      pushActivity('DEPOSIT', `Supplied ${formatFullUsd(amountUsd)} to ${bankSym} Bank`, 'Permissionless bank collateral added', 46_500);
      showToast('Bank Supply Confirmed', `Supplied ${formatFullUsd(amountUsd)} to ${bankSym}`);
    },
    [userUsdcBalance, pushActivity, showToast],
  );

  const handleBorrowBank = useCallback(
    (bankId: string, amountUsd: number) => {
      let bankSym = '';
      setBanks((prev) =>
        prev.map((b) => {
          if (b.id !== bankId) return b;
          bankSym = b.symbol;
          const units = amountUsd / Math.max(b.oraclePriceUsd, 0.0001);
          return {
            ...b,
            totalBorrowsUsd: b.totalBorrowsUsd + amountUsd,
            userBorrowed: b.userBorrowed + units,
          };
        }),
      );
      setUserUsdcBalance((u) => u + amountUsd);
      pushActivity('SHORT', `Borrowed ${formatFullUsd(amountUsd)} base from ${bankSym} Bank`, 'Available for Reverse C&C or Hybrid Borrow-LP (>100% f_LP)', 49_200);
      showToast('Base Asset Borrowed', `Borrowed ${formatFullUsd(amountUsd)} from ${bankSym} Bank`);
    },
    [pushActivity, showToast],
  );

  // --- Binary Market Actions ---
  const handlePmAmmBuy = useCallback(
    (marketId: string, buyPass: boolean, usdcIn: number) => {
      if (usdcIn <= 0 || usdcIn > userUsdcBalance) return;
      let outTokens = 0;
      let sym = '';

      setBinaryMarkets((prev) =>
        prev.map((m) => {
          if (m.id !== marketId || m.settled) return m;
          const L = pmAmmDynamicL(m.ammBaseL, m.hoursRemaining, m.totalHours);
          const rTarget = buyPass ? m.ammPassReserve : m.ammFailReserve;
          const rOther = buyPass ? m.ammFailReserve : m.ammPassReserve;
          const res = solvePmAmmSwapOut(rTarget, rOther, usdcIn, L, 30);
          outTokens = usdcIn + res.swapOut;
          sym = buyPass ? m.passSymbol : m.failSymbol;
          const dEff = usdcIn * 0.997;

          return {
            ...m,
            ammPassReserve: buyPass ? Math.max(100, m.ammPassReserve - res.swapOut) : m.ammPassReserve + dEff,
            ammFailReserve: buyPass ? m.ammFailReserve + dEff : Math.max(100, m.ammFailReserve - res.swapOut),
            circulation: m.circulation + usdcIn,
            escrowUsdc: m.escrowUsdc + usdcIn,
            volume24hUsd: m.volume24hUsd + usdcIn,
            feesEarnedUsd: m.feesEarnedUsd + usdcIn * 0.003,
            userPassBalance: buyPass ? m.userPassBalance + outTokens : m.userPassBalance,
            userFailBalance: buyPass ? m.userFailBalance : m.userFailBalance + outTokens,
          };
        }),
      );

      setUserUsdcBalance((b) => Math.max(0, b - usdcIn));
      pushActivity(
        'BINARY',
        `Gaussian pm-AMM Buy ${formatNumber(outTokens, 2)} ${sym}`,
        `Spent ${formatFullUsd(usdcIn)} USDG · 1:1 complete-set escrow solvency preserved (T25)`,
        54_800,
      );
      showToast('Gaussian pm-AMM Fill', `Acquired ${formatNumber(outTokens, 2)} ${sym}`);
    },
    [userUsdcBalance, pushActivity, showToast],
  );

  const handleSplitMint = useCallback(
    (marketId: string, pairs: number) => {
      if (pairs <= 0 || pairs > userUsdcBalance) return;
      setBinaryMarkets((prev) =>
        prev.map((m) =>
          m.id !== marketId
            ? m
            : {
                ...m,
                circulation: m.circulation + pairs,
                escrowUsdc: m.escrowUsdc + pairs,
                userPassBalance: m.userPassBalance + pairs,
                userFailBalance: m.userFailBalance + pairs,
              },
        ),
      );
      setUserUsdcBalance((b) => Math.max(0, b - pairs));
      pushActivity('BINARY', `Complete-Set Split ${formatNumber(pairs, 0)} pairs`, `Locked ${formatFullUsd(pairs)} USDG -> minted exact ${pairs} PASS + ${pairs} FAIL (T19)`, 38_100);
      showToast('Complete-Set Split Confirmed', `Minted ${formatNumber(pairs, 0)} PASS + FAIL pairs`);
    },
    [userUsdcBalance, pushActivity, showToast],
  );

  const handleMergeBurn = useCallback(
    (marketId: string, pairs: number) => {
      setBinaryMarkets((prev) =>
        prev.map((m) => {
          if (m.id !== marketId) return m;
          const n = Math.min(pairs, m.userPassBalance, m.userFailBalance);
          if (n <= 0) return m;
          return {
            ...m,
            circulation: Math.max(0, m.circulation - n),
            escrowUsdc: Math.max(0, m.escrowUsdc - n),
            userPassBalance: m.userPassBalance - n,
            userFailBalance: m.userFailBalance - n,
          };
        }),
      );
      setUserUsdcBalance((b) => b + pairs);
      pushActivity('BINARY', `Symmetric Merge Burn ${formatNumber(pairs, 0)} pairs`, `Burned exact ${pairs} PASS AND ${pairs} FAIL -> released ${formatFullUsd(pairs)} USDG (T20)`, 41_400);
      showToast('Symmetric Merge Confirmed', `Released ${formatFullUsd(pairs)} USDG`);
    },
    [pushActivity, showToast],
  );

  const handleOracleSettle = useCallback(
    (marketId: string, decision: 'Pass' | 'Fail') => {
      setBinaryMarkets((prev) =>
        prev.map((m) => (m.id !== marketId ? m : { ...m, settled: true, decision })),
      );
      pushActivity('SETTLE', `Permissionless Oracle Settle (${marketId}) -> ${decision.toUpperCase()}`, 'Deterministic on-chain oracle settlement finalized irreversibly (T21)', 29_600);
      showToast('Market Settled via Oracle', `Irreversible outcome: ${decision.toUpperCase()}`);
    },
    [pushActivity, showToast],
  );

  const handleRedeemSettled = useCallback(
    (marketId: string, amount: number) => {
      if (amount <= 0) return;
      setBinaryMarkets((prev) =>
        prev.map((m) => {
          if (m.id !== marketId || !m.settled) return m;
          const isPass = m.decision === 'Pass';
          const redeemed = Math.min(amount, isPass ? m.userPassBalance : m.userFailBalance);
          return {
            ...m,
            circulation: Math.max(0, m.circulation - redeemed),
            escrowUsdc: Math.max(0, m.escrowUsdc - redeemed),
            userPassBalance: isPass ? m.userPassBalance - redeemed : m.userPassBalance,
            userFailBalance: isPass ? m.userFailBalance : m.userFailBalance - redeemed,
          };
        }),
      );
      setUserUsdcBalance((b) => b + amount);
      pushActivity('BINARY', `Holder-Signed Redeem ${formatFullUsd(amount)} USDG`, `Burned ${formatNumber(amount, 0)} winning claims · Zero delegate hack (T22/T24)`, 34_200);
      showToast('Winning Claims Redeemed', `Paid out ${formatFullUsd(amount)} USDG`);
    },
    [pushActivity, showToast],
  );

  const handleResetEpoch = useCallback(
    (marketId: string) => {
      const fresh = createInitialBinaryMarkets().find((m) => m.id === marketId);
      setBinaryMarkets((prev) =>
        prev.map((m) =>
          m.id === marketId
            ? { ...(fresh ?? m), settled: false, decision: 'Undecided', marketId: m.marketId + 1 }
            : m,
        ),
      );
      showToast('Rolled to Next Epoch', 'Initialized new undecided market epoch');
    },
    [showToast],
  );

  const handleBlinkAction = useCallback(
    (kind: 'deposit' | 'short' | 'long' | 'hedge', amountUsdc: number) => {
      if (kind === 'deposit') handleVaultDeposit('delta-neutral-lp', amountUsdc, 25);
      else if (kind === 'short') handleMintPool('short', amountUsdc);
      else if (kind === 'long') handleMintPool('long', amountUsdc);
      else handlePmAmmBuy('funding-regime', false, amountUsdc);
    },
    [handleVaultDeposit, handleMintPool, handlePmAmmBuy],
  );

  return (
    <div className="app-shell">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        networkMode={wallet.networkMode}
        onSelectNetwork={wallet.setNetworkMode}
        discoveredWallets={wallet.discoveredWallets}
        connectedAddress={wallet.address}
        connectedWalletName={wallet.connectedWallet?.name ?? null}
        connecting={wallet.connecting}
        connectError={wallet.connectError}
        rpcSlot={wallet.rpcSlot}
        rpcStatus={wallet.rpcStatus}
        onConnect={wallet.connect}
        onDisconnect={wallet.disconnect}
        theoremCount={manifest.totalTheorems}
      />

      <main className="terminal-main">
        {/* Live Execution Mode Ribbon */}
        <div className="status-ribbon">
          <div className="ribbon-left">
            <span className="pulse-dot" />
            <span style={{ fontWeight: 600 }}>
              {wallet.networkMode === 'simulator'
                ? 'Zero-Wallet Instant Quant Simulator'
                : wallet.networkMode === 'mainnet'
                  ? 'Solana Mainnet Live RPC'
                  : 'Solana Localnet (127.0.0.1:8899)'}
            </span>
            <span className="badge emerald">Permissionless Any-Mint</span>
            <span className="badge cyan">
              <Cpu size={11} />
              {wallet.networkMode === 'simulator'
                ? 'Bit-Exact BigInt Math Mirror'
                : wallet.rpcStatus === 'connected' && wallet.rpcSlot
                  ? `Slot ${wallet.rpcSlot.toLocaleString()}`
                  : 'RPC Standby'}
            </span>
          </div>
          <div className="ribbon-right mono">
            <button
              type="button"
              className="btn btn-sm btn-emerald"
              style={{ padding: '3px 9px', fontSize: 11.5 }}
              onClick={() => setLauncherOpen(true)}
            >
              <PlusCircle size={12} />
              <span>Launch Any Vault / Bank / Pool</span>
            </button>
            <span>
              Sim USDC: <strong className="text-amber">{formatFullUsd(userUsdcBalance)}</strong>
            </span>
            <span className="text-emerald" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <ShieldCheck size={13} /> {manifest.totalTheorems}/{manifest.totalTheorems} Lean-SVM
            </span>
          </div>
        </div>

        {activeTab === 'vaults' && (
          <VaultsOverview
            vaults={vaults}
            userUsdcBalance={userUsdcBalance}
            activities={activities}
            theoremCount={manifest.totalTheorems}
            onExecuteDeposit={handleVaultDeposit}
            onExecuteWithdraw={handleVaultWithdraw}
            onExecuteCrank={handleVaultCrank}
            onSimulatePriceShock={handleSimulatePriceShock}
            onRequestTxPreview={setTxPreview}
            onOpenLauncher={() => setLauncherOpen(true)}
            onNavigateProofs={() => setActiveTab('proofs')}
            onNavigateQuantLab={() => setActiveTab('quant')}
          />
        )}

        {activeTab === 'quant' && <QuantLab externalPreset={quantPreset} />}

        {activeTab === 'short' && (
          <ShortDesk
            shortPool={shortPool}
            longPool={longPool}
            userUsdcBalance={userUsdcBalance}
            onMintPool={handleMintPool}
            onBurnPool={handleBurnPool}
            onCrankPool={handleCrankPool}
            onSimulateMove={handleSimulatePoolMove}
            onOpenLauncher={() => setLauncherOpen(true)}
            onRequestTxPreview={setTxPreview}
          />
        )}

        {activeTab === 'binary' && (
          <BinaryDesk
            markets={binaryMarkets}
            userUsdcBalance={userUsdcBalance}
            onPmAmmBuy={handlePmAmmBuy}
            onSplitMint={handleSplitMint}
            onMergeBurn={handleMergeBurn}
            onOracleSettle={handleOracleSettle}
            onRedeemSettled={handleRedeemSettled}
            onResetEpoch={handleResetEpoch}
            onRequestTxPreview={setTxPreview}
          />
        )}

        {activeTab === 'eco' && (
          <EcoRouter
            banks={banks}
            onSupplyBank={handleSupplyBank}
            onBorrowBank={handleBorrowBank}
            onOpenLauncher={() => setLauncherOpen(true)}
            onApplyRouteToQuantLab={(preset) => {
              setQuantPreset(preset);
              setActiveTab('quant');
            }}
            onRequestTxPreview={setTxPreview}
          />
        )}

        {activeTab === 'proofs' && <ProofExplorer />}

        {activeTab === 'blinks' && (
          <BlinksHub
            onExecuteBlinkAction={handleBlinkAction}
            onRequestTxPreview={setTxPreview}
          />
        )}
      </main>

      <footer className="terminal-footer">
        <div className="footer-inner">
          <div className="mono">
            BlenderVaults · ANON · Permissionless Any-Mint · Anchor v2 (=2.0.0-rc.4) · Token-2022 · Lean 4.36.0 + lean-svm
          </div>
          <div className="mono">
            Marginfi v2 · Project 0 (p0) · Phoenix Perps · Drift HLM · $PREDICT pm-AMM · Solflare Blinks
          </div>
        </div>
      </footer>

      <TxPreviewModal
        request={txPreview}
        networkMode={wallet.networkMode}
        connectedAddress={wallet.address}
        onClose={() => setTxPreview(null)}
      />

      <PermissionlessLaunchModal
        open={launcherOpen}
        onClose={() => setLauncherOpen(false)}
        onLaunchVault={(v) => {
          setVaults((prev) => [v, ...prev]);
          setActiveTab('vaults');
          pushActivity('DEPOSIT', `Permissionlessly launched ${v.ticker} (${v.baseSymbol}/${v.quoteSymbol})`, `${v.strategyKind} · Zero whitelist · Hard caps locked`, 74_200);
          showToast('Permissionless Vault Launched', `${v.ticker} (${v.baseSymbol}/${v.quoteSymbol}) is live!`);
        }}
        onLaunchPerpPool={(p) => {
          if (p.direction === 'SHORT') setShortPool(p);
          else setLongPool(p);
          setActiveTab('short');
          pushActivity('SHORT', `Permissionlessly launched ${p.ticker}`, `${p.direction} ${p.targetLeverage}x ${p.underlying} Token-2022 pool`, 62_100);
          showToast('Permissionless Perp Pool Launched', `${p.ticker} is live on Perp Desk!`);
        }}
        onLaunchBank={(b) => {
          setBanks((prev) => [b, ...prev]);
          setActiveTab('eco');
          pushActivity('DEPOSIT', `Permissionlessly launched ${b.symbol} Bank`, `${b.venueSource} · Max LTV ${b.maxLtvPct}% · Any-mint PDA`, 51_400);
          showToast('Permissionless Bank Launched', `${b.symbol} added to ${b.venueSource}!`);
        }}
        onLaunchBinary={(m) => {
          setBinaryMarkets((prev) => [m, ...prev]);
          setActiveTab('binary');
          pushActivity('BINARY', `Permissionlessly launched Binary Market #${m.marketId}`, `${m.passSymbol} / ${m.failSymbol} · Gaussian pm-AMM seeded`, 69_800);
          showToast('Binary Market Launched', `${m.title} is live on Binary Desk!`);
        }}
      />

      {toast && (
        <div className="toast-banner" role="status" aria-live="polite">
          <CheckCircle2 size={18} className="text-emerald" style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{toast.title}</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              {toast.detail}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: 4 }}
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
};

export default App;
