import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Layers,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  PROGRAM_IDS,
  USDC_SCALE,
  formatFullUsd,
  formatNumber,
  formatUsd,
  previewDeposit,
  previewRedeem,
  shortAddr,
  type ShortPoolState,
} from '../sim/quantEngine';
import type { TxPreviewRequest } from '../wallet/walletStandard';

interface ShortDeskProps {
  shortPool: ShortPoolState;
  longPool: ShortPoolState;
  userUsdcBalance: number;
  onMintPool: (dir: 'short' | 'long', usdcAmount: number) => void;
  onBurnPool: (dir: 'short' | 'long', sharesAmount: number) => void;
  onCrankPool: (dir: 'short' | 'long') => void;
  onSimulateMove: (dir: 'short' | 'long', pctMove: number) => void;
  onOpenLauncher: () => void;
  onRequestTxPreview: (req: TxPreviewRequest) => void;
}

export const ShortDesk: React.FC<ShortDeskProps> = ({
  shortPool,
  longPool,
  userUsdcBalance,
  onMintPool,
  onBurnPool,
  onCrankPool,
  onSimulateMove,
  onOpenLauncher,
  onRequestTxPreview,
}) => {
  const [activeDir, setActiveDir] = useState<'short' | 'long'>('short');
  const [mode, setMode] = useState<'mint' | 'burn'>('mint');
  const [amountStr, setAmountStr] = useState('2500');
  const [slippageBps, setSlippageBps] = useState(25);

  const pool = activeDir === 'short' ? shortPool : longPool;
  const isShort = pool.direction === 'SHORT';

  const preview = useMemo(() => {
    const val = Math.max(0, Number(amountStr) || 0);
    const totalAssetsBig = BigInt(Math.round(pool.navUsdc * Number(USDC_SCALE)));
    const totalSharesBig = BigInt(Math.round(pool.totalShares * Number(USDC_SCALE)));

    if (mode === 'mint') {
      const assetsIn = BigInt(Math.round(val * Number(USDC_SCALE)));
      const estShares = previewDeposit(assetsIn, totalAssetsBig, totalSharesBig);
      const minShares = (estShares * BigInt(10_000 - slippageBps)) / 10_000n;
      return {
        valid: val > 0 && val <= userUsdcBalance,
        estOut: Number(estShares) / Number(USDC_SCALE),
        minOut: Number(minShares) / Number(USDC_SCALE),
        unit: pool.ticker,
      };
    }

    const sharesIn = BigInt(Math.round(val * Number(USDC_SCALE)));
    const estUsdc = previewRedeem(sharesIn, totalAssetsBig, totalSharesBig);
    const minUsdc = (estUsdc * BigInt(10_000 - slippageBps)) / 10_000n;
    return {
      valid: val > 0 && val <= pool.userShares,
      estOut: Number(estUsdc) / Number(USDC_SCALE),
      minOut: Number(minUsdc) / Number(USDC_SCALE),
      unit: pool.quoteSymbol,
    };
  }, [amountStr, mode, pool, slippageBps, userUsdcBalance]);

  const bandSpan = Math.max(1, pool.bandHigh - pool.bandLow + 1);
  const scaleMin = Math.max(0.5, pool.targetLeverage - bandSpan * 0.5);
  const levPct = Math.max(2, Math.min(98, ((pool.actualLeverage - scaleMin) / bandSpan) * 100));
  const outOfBand = pool.actualLeverage < pool.bandLow || pool.actualLeverage > pool.bandHigh;
  const estBounty = Math.max(
    9.5,
    (pool.navUsdc * Math.abs(pool.actualLeverage - pool.targetLeverage) * pool.keeperBountyBps) /
      100_000,
  );

  const handleSubmit = () => {
    if (!preview.valid) return;
    const amt = Number(amountStr) || 0;
    if (mode === 'mint') {
      onRequestTxPreview({
        title: `Mint Composable ${pool.ticker}`,
        subtitle: isShort
          ? 'Token-2022 leveraged short receipt (ix #1, Lean T18)'
          : 'Token-2022 leveraged long receipt for negative-funding arb (ix #14)',
        programId: PROGRAM_IDS.blenderVaults,
        instructionName: isShort
          ? 'blender_vaults::mint_short_receipt (#1)'
          : 'blender_vaults::mint_long_receipt (#14)',
        estimatedCUs: 64_200,
        tokenMints: [
          {
            symbol: pool.quoteSymbol,
            standard: pool.quoteSymbol === 'USDC' ? 'SPL' : 'Token-2022',
            address: PROGRAM_IDS.mainnetUsdc,
          },
          { symbol: pool.ticker, standard: 'Token-2022', address: pool.mintAddress },
        ],
        slippageBounds: `min_shares_out >= ${formatNumber(preview.minOut, 2)} ${pool.ticker}`,
        items: [
          { label: 'Collateral Deposited', value: `${formatFullUsd(amt)} ${pool.quoteSymbol}` },
          {
            label: isShort ? 'Short Exposure Opened' : 'Long Exposure Opened',
            value: `${isShort ? '-' : '+'}${formatFullUsd(amt * pool.targetLeverage)} ${pool.underlying} (${pool.targetLeverage.toFixed(1)}x)`,
            tone: isShort ? 'crimson' : 'emerald',
          },
          {
            label: 'Estimated Receipt Minted',
            value: `${formatNumber(preview.estOut, 2)} ${pool.ticker}`,
            tone: 'emerald',
          },
          { label: 'Freeze Authority', value: 'None (Permissionless Composable)', tone: 'cyan' },
        ],
        onConfirm: () => onMintPool(activeDir, amt),
      });
    } else {
      onRequestTxPreview({
        title: `Burn ${pool.ticker} for ${pool.quoteSymbol}`,
        subtitle: 'Atomic pro-rata perp unwind · Always enabled (Never Pausable)',
        programId: PROGRAM_IDS.blenderVaults,
        instructionName: isShort
          ? 'blender_vaults::burn_short_receipt (#2)'
          : 'blender_vaults::burn_long_receipt (#15)',
        estimatedCUs: 68_900,
        tokenMints: [
          { symbol: pool.ticker, standard: 'Token-2022', address: pool.mintAddress },
          {
            symbol: pool.quoteSymbol,
            standard: pool.quoteSymbol === 'USDC' ? 'SPL' : 'Token-2022',
            address: PROGRAM_IDS.mainnetUsdc,
          },
        ],
        slippageBounds: `min_quote_out >= ${formatFullUsd(preview.minOut)} ${pool.quoteSymbol}`,
        items: [
          { label: 'Receipt Burned', value: `${formatNumber(amt, 2)} ${pool.ticker}`, tone: 'crimson' },
          { label: 'Estimated Quote Returned', value: `${formatFullUsd(preview.estOut)} ${pool.quoteSymbol}`, tone: 'emerald' },
          { label: 'Pool Leverage After', value: `${pool.actualLeverage.toFixed(2)}x (Invariant)`, tone: 'cyan' },
        ],
        onConfirm: () => onBurnPool(activeDir, amt),
      });
    }
  };

  const handleCrank = () => {
    onRequestTxPreview({
      title: `Crank Rebalance ${pool.ticker}`,
      subtitle: `Permissionless leverage restoration to exact ${pool.targetLeverage.toFixed(2)}x`,
      programId: PROGRAM_IDS.blenderVaults,
      instructionName: isShort
        ? 'blender_vaults::crank_rebalance_short (#3)'
        : 'blender_vaults::crank_rebalance_long (#16)',
      estimatedCUs: 72_400,
      tokenMints: [{ symbol: pool.ticker, standard: 'Token-2022', address: pool.mintAddress }],
      slippageBounds: 'Hard Ceiling <= 50 bps max NAV slippage',
      items: [
        { label: 'Current Leverage', value: `${pool.actualLeverage.toFixed(2)}x`, tone: outOfBand ? 'crimson' : 'amber' },
        { label: 'Target Restored Leverage', value: `${pool.targetLeverage.toFixed(2)}x`, tone: 'emerald' },
        { label: 'Keeper Bounty Paid', value: `+${formatFullUsd(estBounty)} USDC`, tone: 'amber' },
      ],
      onConfirm: () => onCrankPool(activeDir),
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="section-title" style={{ fontSize: 19 }}>
            {isShort ? (
              <TrendingDown size={19} className="text-crimson" />
            ) : (
              <TrendingUp size={19} className="text-emerald" />
            )}
            Bidirectional Levered Perp Token Desk (bSHORT-Lx &amp; bLONG-Lx)
          </h1>
          <p className="section-desc">
            Composable Token-2022 leveraged short (ix #0–3) &amp; leveraged long (ix #13–16) pools for any permissionless base/quote pair
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm btn-crimson"
            onClick={() => onSimulateMove(activeDir, 7)}
          >
            Simulate +7% Drift
          </button>
          <button
            type="button"
            className="btn btn-sm btn-emerald"
            onClick={() => onSimulateMove(activeDir, -7)}
          >
            Simulate -7% Drift
          </button>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenLauncher}>
            <PlusCircle size={13} />
            <span>Launch Custom Pair Pool</span>
          </button>
        </div>
      </div>

      {/* Bidirectional Pool Switcher Cards */}
      <section className="grid-2">
        {[
          { key: 'short' as const, data: shortPool, tone: 'crimson', desc: 'Earns positive perp funding · Pairs with CLMM LP & Cash-and-Carry (ix #0–3)' },
          { key: 'long' as const, data: longPool, tone: 'emerald', desc: 'Earns negative perp funding · Pairs with Borrowed Base Reverse Cash-and-Carry (ix #13–16)' },
        ].map((item) => {
          const selected = activeDir === item.key;
          return (
            <button
              key={item.key}
              type="button"
              className="card"
              onClick={() => setActiveDir(item.key)}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: selected
                  ? item.key === 'short'
                    ? '#FF4D6D'
                    : '#10E5A0'
                  : undefined,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                padding: '14px 16px',
              }}
            >
              <div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                  <span className={`badge ${item.tone}`}>{item.data.ticker}</span>
                  <span className="badge cyan">{item.data.direction} {item.data.targetLeverage.toFixed(1)}x</span>
                  <span className="badge">{item.data.baseSymbol}/{item.data.quoteSymbol}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{item.desc}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div className="mono text-emerald" style={{ fontSize: 17, fontWeight: 700 }}>
                  +{item.data.fundingAprPct.toFixed(1)}%
                </div>
                <div className="mono text-muted" style={{ fontSize: 11 }}>
                  Funding APR · {item.data.actualLeverage.toFixed(2)}x
                </div>
              </div>
            </button>
          );
        })}
      </section>

      {/* KPI Strip */}
      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label"><span>Live Leverage</span></div>
          <div className={`kpi-value ${outOfBand ? 'text-crimson' : 'text-amber'}`}>
            {pool.actualLeverage.toFixed(2)}x
          </div>
          <div className="kpi-sub mono">Band [{pool.bandLow.toFixed(1)}x – {pool.bandHigh.toFixed(1)}x]</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Pool Margin NAV</span></div>
          <div className="kpi-value">{formatUsd(pool.navUsdc)}</div>
          <div className="kpi-sub mono">Notional {formatUsd(pool.shortNotionalUsd)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Cumulative Funding</span></div>
          <div className="kpi-value text-emerald">+{formatUsd(pool.cumulativeFundingEarnedUsd, 0)}</div>
          <div className="kpi-sub mono">+{pool.fundingAprPct.toFixed(1)}% Current Carry</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Margin Ratio</span></div>
          <div className="kpi-value text-cyan">{pool.marginRatioPct.toFixed(2)}%</div>
          <div className="kpi-sub mono">Maint. Floor 5.00%</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label"><span>Your {pool.ticker}</span></div>
          <div className={`kpi-value ${isShort ? 'text-crimson' : 'text-emerald'}`}>
            {formatNumber(pool.userShares, 0)}
          </div>
          <div className="kpi-sub mono">
            {formatFullUsd(pool.userShares * pool.sharePriceUsdc, 0)} (@ ${pool.sharePriceUsdc.toFixed(3)})
          </div>
        </div>
      </section>

      {/* Leverage Band Meter */}
      <section className="card">
        <div className="section-header" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="section-title" style={{ fontSize: 15 }}>
              Autonomous Leverage Maintenance Band [{pool.bandLow.toFixed(1)}x, {pool.bandHigh.toFixed(1)}x] · {pool.ticker}
            </h2>
            <p className="section-desc">
              Permissionless keepers call <span className="mono">{isShort ? 'crank_rebalance_short' : 'crank_rebalance_long'}</span> whenever drift exceeds thresholds
            </p>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${outOfBand ? 'btn-primary' : 'btn-emerald'}`}
            onClick={handleCrank}
          >
            <RefreshCw size={13} />
            <span>Crank to {pool.targetLeverage.toFixed(2)}x (+{formatFullUsd(estBounty, 2)} Bounty)</span>
          </button>
        </div>

        <div style={{ position: 'relative', padding: '14px 0 22px' }}>
          <div
            style={{
              height: 14,
              borderRadius: 999,
              background: '#100C20',
              border: '1px solid var(--border-subtle)',
              position: 'relative',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: '25%',
                width: '50%',
                top: 0,
                bottom: 0,
                background: 'rgba(16, 229, 160, 0.2)',
                borderLeft: '1px dashed #10E5A0',
                borderRight: '1px dashed #10E5A0',
              }}
            />
            <div
              style={{
                position: 'absolute',
                left: '50%',
                top: 0,
                bottom: 0,
                width: 2,
                background: '#38BDF8',
              }}
            />
          </div>

          <div
            style={{
              position: 'absolute',
              left: `${levPct}%`,
              top: 6,
              transform: 'translateX(-50%)',
              transition: 'left 0.25s ease',
            }}
          >
            <div
              style={{
                width: 14,
                height: 28,
                borderRadius: 4,
                background: outOfBand ? '#FF4D6D' : isShort ? '#FF9C24' : '#10E5A0',
                border: '2px solid #0B0818',
                boxShadow: '0 0 12px rgba(255, 156, 36, 0.7)',
              }}
            />
          </div>

          <div className="mono text-muted" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginTop: 10 }}>
            <span>{scaleMin.toFixed(1)}x</span>
            <span className="text-emerald">{pool.bandLow.toFixed(1)}x Band Low</span>
            <span className="text-cyan">{pool.targetLeverage.toFixed(1)}x Target</span>
            <span className="text-emerald">{pool.bandHigh.toFixed(1)}x Band High</span>
            <span className="text-crimson">{(scaleMin + bandSpan).toFixed(1)}x+</span>
          </div>
        </div>
      </section>

      <div className="grid-2">
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2 className="section-title" style={{ fontSize: 16 }}>
              Mint / Burn {pool.ticker}
            </h2>
            <span className={`badge ${isShort ? 'crimson' : 'emerald'}`}>
              {pool.targetLeverage.toFixed(1)}x {pool.direction} {pool.underlying}
            </span>
          </div>

          <div className="seg-control" style={{ width: '100%' }}>
            <button
              type="button"
              className={`seg-btn ${mode === 'mint' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('mint');
                setAmountStr('2500');
              }}
            >
              <ArrowDownLeft size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Mint {pool.ticker}
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'burn' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => {
                setMode('burn');
                setAmountStr(Math.min(2000, Math.floor(pool.userShares)).toString());
              }}
            >
              <ArrowUpRight size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} />
              Burn for {pool.quoteSymbol}
            </button>
          </div>

          <div className="input-group">
            <div className="input-label">
              <span>{mode === 'mint' ? `Collateral Input (${pool.quoteSymbol})` : `Amount to Burn (${pool.ticker})`}</span>
              <span className="mono text-muted">
                Balance:{' '}
                {mode === 'mint'
                  ? `${formatFullUsd(userUsdcBalance)} USDC`
                  : `${formatNumber(pool.userShares, 2)} ${pool.ticker}`}
              </span>
            </div>
            <div className="input-wrap">
              <input
                type="number"
                className="text-input"
                min="0"
                step="any"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm"
                style={{ color: 'var(--accent-amber)' }}
                onClick={() =>
                  setAmountStr(
                    Math.floor(mode === 'mint' ? userUsdcBalance : pool.userShares).toString(),
                  )
                }
              >
                MAX
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            {[10, 25, 50].map((bps) => (
              <button
                key={bps}
                type="button"
                className={`btn btn-sm ${slippageBps === bps ? 'btn-emerald' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setSlippageBps(bps)}
              >
                Slippage {(bps / 100).toFixed(2)}%
              </button>
            ))}
          </div>

          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">Estimated Output</span>
              <span className="mono text-emerald" style={{ fontWeight: 700 }}>
                {formatNumber(preview.estOut, 2)} {preview.unit}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">Minimum Output (Guard)</span>
              <span className="mono text-amber">
                {formatNumber(preview.minOut, 2)} {preview.unit}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">Implied Perp Delta</span>
              <span className={`mono ${isShort ? 'text-crimson' : 'text-emerald'}`}>
                {mode === 'mint'
                  ? `${isShort ? '-' : '+'}${formatFullUsd((Number(amountStr) || 0) * pool.targetLeverage, 0)}`
                  : `${isShort ? '+' : '-'}${formatFullUsd(preview.estOut * pool.targetLeverage, 0)} unwind`}
              </span>
            </div>
          </div>

          <button
            type="button"
            className={`btn ${mode === 'mint' ? (isShort ? 'btn-crimson' : 'btn-emerald') : 'btn-primary'}`}
            style={{ padding: '11px 16px' }}
            disabled={!preview.valid}
            onClick={handleSubmit}
          >
            {mode === 'mint' ? `Preview Mint ${pool.ticker}` : `Preview Atomic Burn ${pool.ticker}`}
          </button>
        </section>

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="section-title" style={{ fontSize: 16 }}>
            <Layers size={16} className="text-cyan" />
            Composable Bidirectional Token-2022 Spec (W6 / W7)
          </h2>
          <p className="section-desc" style={{ marginTop: -4 }}>
            Zero-offset-breaking 400 B Pod struct deployed under <span className="mono">short_pool</span> (ix #0–3) and <span className="mono">long_pool</span> (ix #13–16) PDAs for ANY SPL/Token-2022 pair:
          </p>

          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="text-secondary">Mint Address</span>
              <span className="mono text-cyan">{shortAddr(pool.mintAddress, 6)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="text-secondary">Funding Auto-Flip Mode</span>
              <span className="mono text-emerald">AutoFlipBidirectional (#3)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="text-secondary">Account Layout</span>
              <span className="mono">400 B Zero-Copy Pod (align 8)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="text-secondary">Freeze Authority</span>
              <span className="mono text-emerald">None (100% Permissionless)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="text-secondary">Hard Leverage Ceiling</span>
              <span className="mono text-amber">20.0x (200,000 bps immutable)</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span className="text-secondary">Rebalances Executed</span>
              <span className="mono">#{pool.rebalanceCount} (0 liquidations)</span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
            {[
              {
                icon: <CheckCircle2 size={14} className="text-emerald" />,
                text: 'Bidirectional Funding Capture: bSHORT-Lx harvests positive funding; bLONG-Lx paired with Marginfi/VenueBank borrowed base harvests negative funding!',
              },
              {
                icon: <ShieldCheck size={14} className="text-cyan" />,
                text: 'Proved Solvency (Lean T18): ERC-4626 virtual shares (1, 1000) prevent first-depositor manipulation across arbitrary token decimals.',
              },
              {
                icon: <Lock size={14} className="text-amber" />,
                text: 'Zero-Operator-Key Guarantee: burn_short_receipt & burn_long_receipt can never be paused (Lean T27).',
              },
            ].map((item) => (
              <div
                key={item.text}
                style={{
                  display: 'flex',
                  gap: 8,
                  alignItems: 'flex-start',
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                }}
              >
                <span style={{ marginTop: 2, flexShrink: 0 }}>{item.icon}</span>
                <span>{item.text}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
