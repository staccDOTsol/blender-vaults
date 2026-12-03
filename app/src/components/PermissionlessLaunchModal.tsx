import React, { useState } from 'react';
import { Globe, PlusCircle, Rocket, ShieldCheck, X } from 'lucide-react';
import { PAIR_PRESETS, type PermissionlessBank } from '../sim/ecoVenues';
import {
  PROGRAM_IDS,
  computeClmmBaseWeightBps,
  computeDeltaNeutralSplit,
  type BinaryMarketState,
  type ShortPoolState,
  type VaultState,
} from '../sim/quantEngine';

export type LaunchKind = 'vault' | 'perp-pool' | 'bank' | 'binary';

interface PermissionlessLaunchModalProps {
  open: boolean;
  onClose: () => void;
  onLaunchVault: (vault: VaultState) => void;
  onLaunchPerpPool: (pool: ShortPoolState) => void;
  onLaunchBank: (bank: PermissionlessBank) => void;
  onLaunchBinary: (market: BinaryMarketState) => void;
}

export const PermissionlessLaunchModal: React.FC<PermissionlessLaunchModalProps> = ({
  open,
  onClose,
  onLaunchVault,
  onLaunchPerpPool,
  onLaunchBank,
  onLaunchBinary,
}) => {
  const [kind, setKind] = useState<LaunchKind>('vault');
  const [baseSymbol, setBaseSymbol] = useState('JitoSOL');
  const [quoteSymbol, setQuoteSymbol] = useState('USDG');
  const [baseMint, setBaseMint] = useState('J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn');
  const [quoteMint, setQuoteMint] = useState('4F6PM96JJxngmHnZLBh9n58RH4aTVNWvDs2nuwrT5BP7');
  const [baseDecimals, setBaseDecimals] = useState(9);
  const [quoteDecimals, setQuoteDecimals] = useState(6);
  const [spotPrice, setSpotPrice] = useState(214.2);

  // Vault-specific
  const [strategyKind, setStrategyKind] = useState<VaultState['strategyKind']>('HybridBorrowLpGamma');
  const [targetLeverage, setTargetLeverage] = useState(4.0);
  const [borrowLtvPct, setBorrowLtvPct] = useState(65);
  const [fundingAprPct, setFundingAprPct] = useState(21.5);

  // Perp Pool-specific
  const [poolDir, setPoolDir] = useState<'SHORT' | 'LONG'>('LONG');

  // Bank-specific
  const [bankVenue, setBankVenue] = useState<PermissionlessBank['venueSource']>('BlenderVenue Bank');
  const [bankStandard, setBankStandard] = useState<'Token-2022' | 'SPL'>('Token-2022');

  // Binary-specific
  const [predicateKind, setPredicateKind] = useState<'FundingRegime' | 'PriceRangeBound'>('FundingRegime');

  if (!open) return null;

  const applyPreset = (presetId: string) => {
    const p = PAIR_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setBaseSymbol(p.baseSymbol);
    setQuoteSymbol(p.quoteSymbol);
    setBaseMint(p.baseMint);
    setQuoteMint(p.quoteMint);
    setBaseDecimals(p.baseDecimals);
    setQuoteDecimals(p.quoteDecimals);
    setSpotPrice(p.spotPrice);
    setFundingAprPct(p.fundingAprPct);
  };

  const handleLaunch = () => {
    const cleanBase = baseSymbol.trim().toUpperCase() || 'TOKEN';
    const cleanQuote = quoteSymbol.trim().toUpperCase() || 'USDC';
    const tsSuffix = String(Date.now()).slice(-4);

    if (kind === 'vault') {
      const rangeLo = Number((spotPrice * 0.84).toFixed(2));
      const rangeHi = Number((spotPrice * 1.2).toFixed(2));
      const ammMode: VaultState['ammMode'] =
        strategyKind === 'CashAndCarry' || strategyKind === 'ReverseCashAndCarry' ? 'SPOT' : 'CLMM';
      const wbBps =
        ammMode === 'SPOT' ? 10_000 : computeClmmBaseWeightBps(spotPrice, rangeLo, rangeHi, 'CLMM');
      const split = computeDeltaNeutralSplit(targetLeverage * 10_000, wbBps);
      const effectiveFlp =
        strategyKind === 'HybridBorrowLpGamma'
          ? Number((100 / (1 - (borrowLtvPct / 100) * 0.65)).toFixed(1))
          : undefined;
      const isRev = strategyKind === 'ReverseCashAndCarry';
      const ticker =
        strategyKind === 'CashAndCarry'
          ? `bVAULT-${cleanBase}-CC`
          : strategyKind === 'ReverseCashAndCarry'
            ? `bVAULT-${cleanBase}-REV`
            : strategyKind === 'HybridBorrowLpGamma'
              ? `bVAULT-${cleanBase}-HYB`
              : `bVAULT-${cleanBase}-DNLP`;

      onLaunchVault({
        id: `custom-vault-${tsSuffix}`,
        name: `${cleanBase}/${cleanQuote} ${
          isRev
            ? 'Reverse Cash-and-Carry (Neg Funding)'
            : strategyKind === 'HybridBorrowLpGamma'
              ? 'Hybrid Borrow-Base CLMM × Perp Gamma'
              : strategyKind === 'CashAndCarry'
                ? 'Cash-and-Carry Funding Vault'
                : 'Delta-Neutral CLMM LP Vault'
        }`,
        ticker,
        baseSymbol: cleanBase,
        quoteSymbol: cleanQuote,
        baseMint: baseMint.trim(),
        quoteMint: quoteMint.trim(),
        shortTicker: isRev ? `bLONG-${cleanBase}-${targetLeverage}x` : `bSHORT-${cleanBase}-${targetLeverage}x`,
        strategyKind,
        ammMode,
        venueLabel:
          strategyKind === 'HybridBorrowLpGamma'
            ? `Marginfi v2 / Project 0 + Orca CLMM + ${targetLeverage}x Perp`
            : isRev
              ? `BlenderVenue Bank Borrow + bLONG-${cleanBase}`
              : `Phoenix / Drift + BlenderVenue`,
        programId: PROGRAM_IDS.blenderVaults,
        shareMintAddress: `BV${tsSuffix}${cleanBase}Token2022ShareMint1111111111111`,
        tvlUsdc: 250_000,
        totalShares: 250_000,
        userShares: 5_000,
        navPerShare: 1.0,
        targetLeverage,
        actualLeverage: targetLeverage,
        spotPrice,
        rangeLower: rangeLo,
        rangeUpper: rangeHi,
        wbBps,
        fLpBps: split.fLpBps,
        fPerpBps: split.fPerpBps,
        effectiveFlpPct: effectiveFlp,
        fundingAprPct: isRev ? Math.abs(fundingAprPct) : fundingAprPct,
        lpFeeAprPct: ammMode === 'SPOT' ? 0 : 42.5,
        netAprPct:
          ammMode === 'SPOT'
            ? Number((Math.abs(fundingAprPct) * 0.78).toFixed(1))
            : Number(((effectiveFlp ? effectiveFlp / 100 : split.fLpPct / 100) * 42.5 + 9.2).toFixed(1)),
        netDeltaBps: 0,
        marginHealthPct: Number((100 / targetLeverage).toFixed(1)),
        keeperBountyBps: 10,
        rebalanceCount: 1,
        lastRebalanceAgoSec: 0,
        activeHedgeTicker: ammMode === 'SPOT' ? 'FUNDING_NEG' : 'OUT_OF_RANGE',
        activeHedgeShares: 10_000,
        activeHedgeCoveragePct: 4.0,
        depositsPaused: false,
      });
      onClose();
      return;
    }

    if (kind === 'perp-pool') {
      const ticker = `b${poolDir}-${cleanBase}-${targetLeverage}x`;
      onLaunchPerpPool({
        id: poolDir === 'SHORT' ? 'short' : 'long',
        direction: poolDir,
        ticker,
        mintAddress: `B${poolDir[0]}${tsSuffix}Token2022${cleanBase}Mint111111111111111`,
        baseSymbol: cleanBase,
        quoteSymbol: cleanQuote,
        underlying: `${cleanBase}-PERP`,
        targetLeverage,
        actualLeverage: targetLeverage,
        bandLow: Number(Math.max(1, targetLeverage - 0.5).toFixed(1)),
        bandHigh: Number((targetLeverage + 0.5).toFixed(1)),
        navUsdc: 500_000,
        totalShares: 500_000,
        userShares: 2_500,
        sharePriceUsdc: 1.0,
        fundingAprPct: Math.abs(fundingAprPct),
        cumulativeFundingEarnedUsd: 0,
        marginRatioPct: Number((100 / targetLeverage).toFixed(2)),
        shortNotionalUsd: 500_000 * targetLeverage,
        keeperBountyBps: 10,
        rebalanceCount: 1,
      });
      onClose();
      return;
    }

    if (kind === 'bank') {
      onLaunchBank({
        id: `bank-${cleanBase.toLowerCase()}-${tsSuffix}`,
        symbol: `${cleanBase} (${bankStandard === 'Token-2022' ? 'T22' : 'SPL'})`,
        mintAddress: baseMint.trim(),
        decimals: baseDecimals,
        standard: bankStandard,
        venueSource: bankVenue,
        totalDepositsUsd: 1_250_000,
        totalBorrowsUsd: 420_000,
        supplyAprPct: 5.4,
        borrowAprPct: 7.8,
        maxLtvPct: borrowLtvPct,
        userSupplied: 10,
        userBorrowed: 0,
        oraclePriceUsd: spotPrice,
      });
      onClose();
      return;
    }

    onLaunchBinary({
      id: `binary-${cleanBase.toLowerCase()}-${tsSuffix}`,
      marketId: 100 + Number(tsSuffix.slice(-2)),
      title: `${cleanBase}/${cleanQuote} ${
        predicateKind === 'FundingRegime' ? '7d Funding Regime' : 'CLMM Range Shield'
      }`,
      subtitle: `Permissionlessly launched Token-2022 complete-set + Gaussian pm-AMM market`,
      predicateKind,
      oracleDescription:
        predicateKind === 'FundingRegime'
          ? `${cleanBase}-PERP cum_funding_q64(T) - snapshot >= 0`
          : `Pyth Pull: $${(spotPrice * 0.85).toFixed(2)} <= P(${cleanBase}) <= $${(spotPrice * 1.18).toFixed(2)}`,
      passSymbol: predicateKind === 'FundingRegime' ? `${cleanBase}_FUND+` : `${cleanBase}_IN`,
      failSymbol: predicateKind === 'FundingRegime' ? `${cleanBase}_FUND-` : `${cleanBase}_OUT`,
      passMint: `BP${tsSuffix}${cleanBase}Token2022PassMint111111111111`,
      failMint: `BF${tsSuffix}${cleanBase}Token2022FailMint111111111111`,
      collateralSymbol: `${cleanQuote} (T22)`,
      unitCollateral: 1.0,
      ammPassReserve: 50_000,
      ammFailReserve: 50_000,
      ammBaseL: 55_000,
      hoursRemaining: 168,
      totalHours: 168,
      circulation: 100_000,
      escrowUsdc: 100_000,
      volume24hUsd: 0,
      feesEarnedUsd: 0,
      settled: false,
      decision: 'Undecided',
      mintEndSlot: 318_600_000,
      decideEndSlot: 318_650_000,
      currentSlot: 318_210_480,
      userPassBalance: 500,
      userFailBalance: 500,
      predictPoolAddress: PROGRAM_IDS.predictPmAmm,
      mainnetSampleSig: `PermLaunch${cleanBase}${tsSuffix}PredictPmAmm`,
    });
    onClose();
  };

  return (
    <div
      className="overlay-backdrop center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Permissionless Launch Any Vault, Pool, Bank, or Binary Market"
    >
      <div className="modal-panel" style={{ width: 580 }} onClick={(e) => e.stopPropagation()}>
        <div className="section-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="section-title">
              <Rocket size={18} className="text-amber" />
              Permissionless Any-Mint Launcher
            </h2>
            <p className="section-desc">
              Zero whitelists · Zero SOL/USDC lock-in · Launch any SPL or Token-2022 pair permissionlessly
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="Close launcher">
            <X size={15} />
          </button>
        </div>

        {/* Primitive Selector */}
        <div className="seg-control" style={{ width: '100%' }}>
          {[
            { id: 'vault' as const, label: 'BlenderVault' },
            { id: 'perp-pool' as const, label: 'bSHORT / bLONG' },
            { id: 'bank' as const, label: 'Lending Bank' },
            { id: 'binary' as const, label: 'Binary pm-AMM' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`seg-btn ${kind === t.id ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setKind(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Instant Pair Presets */}
        <div>
          <div className="input-label" style={{ marginBottom: 6 }}>
            <span>Quick Pair Presets (or paste ANY arbitrary SPL / Token-2022 mint below)</span>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {PAIR_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="btn btn-sm"
                onClick={() => applyPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Arbitrary Base & Quote Mints */}
        <div className="grid-2" style={{ gap: 10 }}>
          <div className="input-group">
            <span className="input-label">Base Symbol &amp; Decimals</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <div className="input-wrap" style={{ flex: 1 }}>
                <input
                  className="text-input"
                  value={baseSymbol}
                  onChange={(e) => setBaseSymbol(e.target.value)}
                  placeholder="BASE"
                />
              </div>
              <div className="input-wrap" style={{ width: 72 }}>
                <input
                  type="number"
                  min={0}
                  max={12}
                  className="text-input"
                  value={baseDecimals}
                  onChange={(e) => setBaseDecimals(Number(e.target.value) || 6)}
                />
              </div>
            </div>
          </div>

          <div className="input-group">
            <span className="input-label">Quote Symbol &amp; Decimals</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <div className="input-wrap" style={{ flex: 1 }}>
                <input
                  className="text-input"
                  value={quoteSymbol}
                  onChange={(e) => setQuoteSymbol(e.target.value)}
                  placeholder="QUOTE"
                />
              </div>
              <div className="input-wrap" style={{ width: 72 }}>
                <input
                  type="number"
                  min={0}
                  max={12}
                  className="text-input"
                  value={quoteDecimals}
                  onChange={(e) => setQuoteDecimals(Number(e.target.value) || 6)}
                />
              </div>
            </div>
          </div>
        </div>

        <div className="grid-2" style={{ gap: 10 }}>
          <div className="input-group">
            <span className="input-label">Base Mint Pubkey (SPL or Token-2022)</span>
            <div className="input-wrap">
              <input
                className="text-input"
                style={{ fontSize: 11.5 }}
                value={baseMint}
                onChange={(e) => setBaseMint(e.target.value)}
              />
            </div>
          </div>
          <div className="input-group">
            <span className="input-label">Quote Mint Pubkey (SPL or Token-2022)</span>
            <div className="input-wrap">
              <input
                className="text-input"
                style={{ fontSize: 11.5 }}
                value={quoteMint}
                onChange={(e) => setQuoteMint(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Primitive-Specific Config */}
        {kind === 'vault' && (
          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="input-group">
              <span className="input-label">Strategy Engine</span>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {(
                  [
                    ['CashAndCarry', 'Cash-and-Carry (+Funding)'],
                    ['ReverseCashAndCarry', 'Reverse C&C (-Funding)'],
                    ['DeltaNeutralLp', 'Delta-Neutral CLMM LP'],
                    ['HybridBorrowLpGamma', 'Hybrid Borrow-LP (>100% f_LP)'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn btn-sm ${strategyKind === id ? 'btn-emerald' : ''}`}
                    onClick={() => setStrategyKind(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid-2" style={{ gap: 10 }}>
              <div className="input-group">
                <span className="input-label">
                  <span>Target Perp Leverage L</span>
                  <span className="mono text-amber">{targetLeverage.toFixed(1)}x</span>
                </span>
                <input
                  type="range"
                  className="range-slider"
                  min={1}
                  max={10}
                  step={0.5}
                  value={targetLeverage}
                  onChange={(e) => setTargetLeverage(Number(e.target.value))}
                />
              </div>

              <div className="input-group">
                <span className="input-label">
                  <span>Bank Borrow LTV (Hybrid)</span>
                  <span className="mono text-cyan">{borrowLtvPct}%</span>
                </span>
                <input
                  type="range"
                  className="range-slider"
                  min={25}
                  max={85}
                  step={5}
                  value={borrowLtvPct}
                  onChange={(e) => setBorrowLtvPct(Number(e.target.value))}
                />
              </div>
            </div>
          </div>
        )}

        {kind === 'perp-pool' && (
          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="seg-control" style={{ width: '100%' }}>
              <button
                type="button"
                className={`seg-btn ${poolDir === 'SHORT' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setPoolDir('SHORT')}
              >
                bSHORT-Lx (ix #0–3 · Earns +Funding)
              </button>
              <button
                type="button"
                className={`seg-btn ${poolDir === 'LONG' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setPoolDir('LONG')}
              >
                bLONG-Lx (ix #13–16 · Earns -Funding)
              </button>
            </div>
            <div className="input-group">
              <span className="input-label">
                <span>Target Leverage Band Center</span>
                <span className="mono text-amber">{targetLeverage.toFixed(1)}x (Cap 20x)</span>
              </span>
              <input
                type="range"
                className="range-slider"
                min={1}
                max={20}
                step={0.5}
                value={targetLeverage}
                onChange={(e) => setTargetLeverage(Number(e.target.value))}
              />
            </div>
          </div>
        )}

        {kind === 'bank' && (
          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {(['BlenderVenue Bank', 'Marginfi v2', 'Project 0 (p0)', 'Kamino v2'] as const).map((src) => (
                <button
                  key={src}
                  type="button"
                  className={`btn btn-sm ${bankVenue === src ? 'btn-emerald' : ''}`}
                  onClick={() => setBankVenue(src)}
                >
                  {src}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className={`btn btn-sm ${bankStandard === 'Token-2022' ? 'btn-violet' : ''}`}
                onClick={() => setBankStandard('Token-2022')}
              >
                Token-2022 (TransferFee Safe)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${bankStandard === 'SPL' ? 'btn-cyan' : ''}`}
                onClick={() => setBankStandard('SPL')}
              >
                SPL Token (Legacy)
              </button>
            </div>
          </div>
        )}

        {kind === 'binary' && (
          <div className="card-elevated" style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className={`btn btn-sm ${predicateKind === 'FundingRegime' ? 'btn-violet' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setPredicateKind('FundingRegime')}
            >
              Funding-Regime (+ / -)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${predicateKind === 'PriceRangeBound' ? 'btn-emerald' : ''}`}
              style={{ flex: 1 }}
              onClick={() => setPredicateKind('PriceRangeBound')}
            >
              CLMM Price Range (IN / OUT)
            </button>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--text-muted)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <ShieldCheck size={13} className="text-emerald" />
            Immutable hard risk ceilings locked at init (Lean T27)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Globe size={12} className="text-cyan" /> 100% Permissionless
          </span>
        </div>

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={handleLaunch}>
            <PlusCircle size={15} />
            <span>
              Launch Permissionless{' '}
              {kind === 'vault'
                ? 'Vault'
                : kind === 'perp-pool'
                  ? `b${poolDir} Pool`
                  : kind === 'bank'
                    ? 'Bank'
                    : 'Binary Market'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
