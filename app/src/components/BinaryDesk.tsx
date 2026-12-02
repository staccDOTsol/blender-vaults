import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  ArrowLeftRight,
  Binary,
  CheckCircle2,
  ExternalLink,
  Gavel,
  Scale,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  PROGRAM_IDS,
  computePmAmmVsCpmmLvr,
  formatFullUsd,
  formatNumber,
  formatUsd,
  pmAmmDynamicL,
  pmAmmImpliedProb,
  shortAddr,
  simulateBinaryOptionNet4Quad,
  solvePmAmmSwapOut,
  type BinaryMarketState,
} from '../sim/quantEngine';
import type { TxPreviewRequest } from '../wallet/walletStandard';

interface BinaryDeskProps {
  markets: BinaryMarketState[];
  userUsdcBalance: number;
  onPmAmmBuy: (marketId: BinaryMarketState['id'], buyPass: boolean, usdcIn: number) => void;
  onSplitMint: (marketId: BinaryMarketState['id'], pairs: number) => void;
  onMergeBurn: (marketId: BinaryMarketState['id'], pairs: number) => void;
  onOracleSettle: (marketId: BinaryMarketState['id'], decision: 'Pass' | 'Fail') => void;
  onRedeemSettled: (marketId: BinaryMarketState['id'], amount: number) => void;
  onResetEpoch: (marketId: BinaryMarketState['id']) => void;
  onRequestTxPreview: (req: TxPreviewRequest) => void;
}

type DeskActionTab = 'pm-amm' | 'split-merge' | 'net-4quad' | 'settle-redeem';

export const BinaryDesk: React.FC<BinaryDeskProps> = ({
  markets,
  userUsdcBalance,
  onPmAmmBuy,
  onSplitMint,
  onMergeBurn,
  onOracleSettle,
  onRedeemSettled,
  onResetEpoch,
  onRequestTxPreview,
}) => {
  const [selectedId, setSelectedId] = useState<BinaryMarketState['id']>('funding-regime');
  const [actionTab, setActionTab] = useState<DeskActionTab>('pm-amm');

  // pm-AMM swap inputs
  const [buyPass, setBuyPass] = useState(false); // default to buying hedge (FAIL: FUNDING_NEG / OUT_OF_RANGE)
  const [swapUsdcStr, setSwapUsdcStr] = useState('500');

  // Split / Merge inputs
  const [splitMergeMode, setSplitMergeMode] = useState<'split' | 'merge'>('split');
  const [pairsStr, setPairsStr] = useState('1000');

  // 4-Quadrant Netting interactive tester (defaulted to famous SPL Case 2 bug regression!)
  const [qSize, setQSize] = useState(10);
  const [qNb, setQNb] = useState(6);
  const [qNs, setQNs] = useState(6);
  const [qBuyCents, setQBuyCents] = useState(42);

  // LVR chart volatility slider
  const [lvrVolPct, setLvrVolPct] = useState(60);

  const market = useMemo(
    () => markets.find((m) => m.id === selectedId) ?? markets[0],
    [markets, selectedId],
  );

  const dynamicL = useMemo(
    () => pmAmmDynamicL(market.ammBaseL, market.hoursRemaining, market.totalHours),
    [market.ammBaseL, market.hoursRemaining, market.totalHours],
  );

  const passProb = useMemo(
    () => pmAmmImpliedProb(market.ammPassReserve, market.ammFailReserve, dynamicL),
    [market.ammPassReserve, market.ammFailReserve, dynamicL],
  );
  const failProb = 1 - passProb;

  const swapQuote = useMemo(() => {
    const amt = Math.max(0, Number(swapUsdcStr) || 0);
    const rTarget = buyPass ? market.ammPassReserve : market.ammFailReserve;
    const rOther = buyPass ? market.ammFailReserve : market.ammPassReserve;
    const res = solvePmAmmSwapOut(rTarget, rOther, amt, dynamicL, 30);
    const totalOut = amt + res.swapOut;
    return {
      amt,
      totalOut,
      effectivePrice: res.effectivePrice,
      newProbTarget: res.newProbTarget,
      valid: !market.settled && amt > 0 && amt <= userUsdcBalance,
    };
  }, [swapUsdcStr, buyPass, market, dynamicL, userUsdcBalance]);

  const net4Quad = useMemo(
    () => simulateBinaryOptionNet4Quad(qSize, qNb, qNs, qBuyCents),
    [qSize, qNb, qNs, qBuyCents],
  );

  const lvrPoints = useMemo(
    () => computePmAmmVsCpmmLvr(passProb, lvrVolPct),
    [passProb, lvrVolPct],
  );

  // --- lightweight-charts v5: Paradigm Gaussian pm-AMM vs CPMM Near-Expiry LVR ---
  const lvrContainerRef = useRef<HTMLDivElement | null>(null);
  const lvrChartRef = useRef<IChartApi | null>(null);
  const cpmmSeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const pmAmmSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  useEffect(() => {
    const el = lvrContainerRef.current;
    if (!el) return undefined;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 256,
      layout: {
        background: { type: ColorType.Solid, color: '#100C20' },
        textColor: '#A9A2C8',
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(46, 39, 80, 0.55)' },
        horzLines: { color: 'rgba(46, 39, 80, 0.55)' },
      },
      rightPriceScale: { borderColor: '#2E2750' },
      timeScale: {
        borderColor: '#2E2750',
        tickMarkFormatter: (t: number) => {
          const hrsLeft = Math.max(1, 48 - t);
          return `T-${hrsLeft}h`;
        },
      },
      localization: {
        timeFormatter: (t: number) => `Expiry - ${Math.max(1, 48 - t)}h`,
        priceFormatter: (v: number) => `${v.toFixed(0)} bps/hr`,
      },
      crosshair: {
        vertLine: { color: 'rgba(155, 107, 255, 0.55)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(155, 107, 255, 0.55)', style: LineStyle.Dashed },
      },
    });

    const cpmmSeries = chart.addSeries(AreaSeries, {
      lineColor: '#FF4D6D',
      topColor: 'rgba(255, 77, 109, 0.25)',
      bottomColor: 'rgba(255, 77, 109, 0.02)',
      lineWidth: 2,
      title: 'CPMM LVR (Explodes)',
    });
    const pmAmmSeries = chart.addSeries(LineSeries, {
      color: '#10E5A0',
      lineWidth: 3,
      title: 'Gaussian pm-AMM (Bounded)',
    });

    lvrChartRef.current = chart;
    cpmmSeriesRef.current = cpmmSeries;
    pmAmmSeriesRef.current = pmAmmSeries;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          chart.applyOptions({ width: Math.floor(entry.contentRect.width) });
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      lvrChartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!cpmmSeriesRef.current || !pmAmmSeriesRef.current) return;
    cpmmSeriesRef.current.setData(
      lvrPoints.map((pt) => ({ time: pt.hourIdx as UTCTimestamp, value: pt.cpmmLvrBps })),
    );
    pmAmmSeriesRef.current.setData(
      lvrPoints.map((pt) => ({ time: pt.hourIdx as UTCTimestamp, value: pt.pmAmmLvrBps })),
    );
    lvrChartRef.current?.timeScale().fitContent();
  }, [lvrPoints]);

  const handlePmAmmSubmit = () => {
    if (!swapQuote.valid) return;
    const sym = buyPass ? market.passSymbol : market.failSymbol;
    const targetMint = buyPass ? market.passMint : market.failMint;

    onRequestTxPreview({
      title: `Gaussian pm-AMM Buy ${sym}`,
      subtitle: '1-tx Atomic Split + Swap via Paradigm Gaussian invariant (Lean T25)',
      programId: PROGRAM_IDS.blenderBinary,
      instructionName: 'blender_binary::buy_outcome_amm (#5)',
      estimatedCUs: 54_800,
      tokenMints: [
        { symbol: market.collateralSymbol, standard: 'Token-2022', address: PROGRAM_IDS.predictUsdgDevnet },
        { symbol: sym, standard: 'Token-2022', address: targetMint },
      ],
      slippageBounds: `min_outcome_out >= ${formatNumber(swapQuote.totalOut * 0.99, 2)} ${sym}`,
      items: [
        { label: 'Collateral Spent', value: `${formatFullUsd(swapQuote.amt)} USDG` },
        { label: `Est. ${sym} Received`, value: `${formatNumber(swapQuote.totalOut, 2)} ${sym}`, tone: 'violet' },
        { label: 'Effective Fill Price', value: `$${swapQuote.effectivePrice.toFixed(4)} / claim`, tone: 'cyan' },
        { label: 'Dynamic Liquidity L(t)', value: formatNumber(dynamicL, 0), tone: 'emerald' },
      ],
      onConfirm: () => onPmAmmBuy(market.id, buyPass, swapQuote.amt),
    });
  };

  const handleSplitMergeSubmit = () => {
    const n = Math.floor(Number(pairsStr) || 0);
    if (n <= 0 || market.settled) return;

    if (splitMergeMode === 'split') {
      if (n > userUsdcBalance) return;
      onRequestTxPreview({
        title: `Complete-Set Split · ${market.passSymbol} + ${market.failSymbol}`,
        subtitle: 'Upgraded SPL binary-oracle-pair::Deposit (strict slot < mint_end_slot, Lean T19)',
        programId: PROGRAM_IDS.blenderBinary,
        instructionName: 'blender_binary::split_mint (#1)',
        estimatedCUs: 38_100,
        tokenMints: [
          { symbol: market.collateralSymbol, standard: 'Token-2022', address: PROGRAM_IDS.predictUsdgDevnet },
          { symbol: market.passSymbol, standard: 'Token-2022', address: market.passMint },
          { symbol: market.failSymbol, standard: 'Token-2022', address: market.failMint },
        ],
        slippageBounds: 'Exact 1:1 complete set conservation',
        items: [
          { label: 'Collateral Locked', value: `${formatFullUsd(n)} USDG` },
          { label: `${market.passSymbol} Minted`, value: `+${formatNumber(n, 0)}`, tone: 'emerald' },
          { label: `${market.failSymbol} Minted`, value: `+${formatNumber(n, 0)}`, tone: 'violet' },
        ],
        onConfirm: () => onSplitMint(market.id, n),
      });
    } else {
      if (n > market.userPassBalance || n > market.userFailBalance) return;
      onRequestTxPreview({
        title: `Symmetric Complete-Set Merge · ${market.passSymbol} + ${market.failSymbol}`,
        subtitle: 'Burns EXACT n PASS AND n FAIL — closes SPL asymmetric drain bug (Lean T20)',
        programId: PROGRAM_IDS.blenderBinary,
        instructionName: 'blender_binary::merge_burn (#2)',
        estimatedCUs: 41_400,
        tokenMints: [
          { symbol: market.passSymbol, standard: 'Token-2022', address: market.passMint },
          { symbol: market.failSymbol, standard: 'Token-2022', address: market.failMint },
          { symbol: market.collateralSymbol, standard: 'Token-2022', address: PROGRAM_IDS.predictUsdgDevnet },
        ],
        slippageBounds: 'Exact symmetric burn enforced on-chain',
        items: [
          { label: `${market.passSymbol} Burned`, value: `-${formatNumber(n, 0)}`, tone: 'crimson' },
          { label: `${market.failSymbol} Burned`, value: `-${formatNumber(n, 0)}`, tone: 'crimson' },
          { label: 'Collateral Released', value: `+${formatFullUsd(n)} USDG`, tone: 'emerald' },
        ],
        onConfirm: () => onMergeBurn(market.id, n),
      });
    }
  };

  const winningBalance =
    market.decision === 'Pass'
      ? market.userPassBalance
      : market.decision === 'Fail'
        ? market.userFailBalance
        : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="section-title" style={{ fontSize: 19 }}>
            <Binary size={19} className="text-violet" />
            Binary Oracle Pairs, Options &amp; $PREDICT pm-AMM Hedge Desk
          </h1>
          <p className="section-desc">
            Unified Token-2022 <span className="mono">blender_binary</span> engine coalescing SPL <span className="mono">binary-oracle-pair</span> + <span className="mono">binary-option</span> + Paradigm Gaussian <span className="mono">pm-AMM</span>
          </p>
        </div>
        <a
          href={`https://solscan.io/account/${PROGRAM_IDS.predictPmAmm}?cluster=devnet`}
          target="_blank"
          rel="noreferrer"
          className="btn btn-violet btn-sm"
          style={{ textDecoration: 'none' }}
        >
          <span>$PREDICT pm-AMM Devnet</span>
          <ExternalLink size={12} />
        </a>
      </div>

      {/* Market Selector Cards */}
      <section className="grid-2">
        {markets.map((m) => {
          const mL = pmAmmDynamicL(m.ammBaseL, m.hoursRemaining, m.totalHours);
          const mPassP = pmAmmImpliedProb(m.ammPassReserve, m.ammFailReserve, mL);
          const isSelected = m.id === market.id;

          return (
            <button
              key={m.id}
              type="button"
              className="card"
              onClick={() => setSelectedId(m.id)}
              style={{
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: isSelected ? '#9B6BFF' : undefined,
                boxShadow: isSelected ? '0 0 0 1px rgba(155, 107, 255, 0.5), var(--shadow-card)' : undefined,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span className="badge violet">Market #{m.marketId}</span>
                  <span className="badge cyan">{m.predicateKind}</span>
                  <span className={`badge ${m.settled ? 'amber' : 'emerald'}`}>
                    {m.settled ? `Settled: ${m.decision.toUpperCase()}` : `${m.hoursRemaining}h to Expiry`}
                  </span>
                </div>
                <span className="mono text-secondary" style={{ fontSize: 11.5 }}>
                  Vol {formatUsd(m.volume24hUsd, 0)}
                </span>
              </div>

              <div>
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 15.5, color: 'var(--text-primary)' }}>
                  {m.title}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{m.subtitle}</div>
              </div>

              {/* Implied Prob Bar */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                  <span className="text-emerald">
                    {m.passSymbol} {(mPassP * 100).toFixed(1)}¢
                  </span>
                  <span className="text-violet">
                    {m.failSymbol} {((1 - mPassP) * 100).toFixed(1)}¢
                  </span>
                </div>
                <div className="split-bar-track">
                  <div style={{ width: `${mPassP * 100}%`, background: '#10E5A0', height: '100%' }} />
                  <div style={{ width: `${(1 - mPassP) * 100}%`, background: '#9B6BFF', height: '100%' }} />
                </div>
              </div>

              <div className="mono text-muted" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span>Escrow: {formatUsd(m.escrowUsdc, 0)} (1:1 backed)</span>
                <span>
                  You: {formatNumber(m.userPassBalance, 0)} / {formatNumber(m.userFailBalance, 0)}
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Main Binary Desk Grid */}
      <div className="grid-binary">
        {/* Left: 4-Mode Interactive Execution Engine */}
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="seg-control" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`seg-btn ${actionTab === 'pm-amm' ? 'active' : ''}`}
                onClick={() => setActionTab('pm-amm')}
              >
                Gaussian pm-AMM
              </button>
              <button
                type="button"
                className={`seg-btn ${actionTab === 'split-merge' ? 'active' : ''}`}
                onClick={() => setActionTab('split-merge')}
              >
                Split / Merge
              </button>
              <button
                type="button"
                className={`seg-btn ${actionTab === 'net-4quad' ? 'active' : ''}`}
                onClick={() => setActionTab('net-4quad')}
              >
                4-Quad Trade
              </button>
              <button
                type="button"
                className={`seg-btn ${actionTab === 'settle-redeem' ? 'active' : ''}`}
                onClick={() => setActionTab('settle-redeem')}
              >
                Oracle Settle &amp; Redeem
              </button>
            </div>
          </div>

          {/* Sub-tab 1: Gaussian pm-AMM 1-Click Buy */}
          {actionTab === 'pm-amm' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <button
                  type="button"
                  className={`card-elevated`}
                  onClick={() => setBuyPass(true)}
                  style={{
                    cursor: 'pointer',
                    textAlign: 'left',
                    borderColor: buyPass ? '#10E5A0' : undefined,
                    background: buyPass ? 'rgba(16, 229, 160, 0.12)' : undefined,
                  }}
                >
                  <div className="mono text-emerald" style={{ fontSize: 12, fontWeight: 700 }}>
                    BUY {market.passSymbol} (PASS)
                  </div>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {(passProb * 100).toFixed(1)}¢
                  </div>
                  <div className="mono text-muted" style={{ fontSize: 11 }}>
                    Your bal: {formatNumber(market.userPassBalance, 0)}
                  </div>
                </button>

                <button
                  type="button"
                  className="card-elevated"
                  onClick={() => setBuyPass(false)}
                  style={{
                    cursor: 'pointer',
                    textAlign: 'left',
                    borderColor: !buyPass ? '#9B6BFF' : undefined,
                    background: !buyPass ? 'rgba(155, 107, 255, 0.14)' : undefined,
                  }}
                >
                  <div className="mono text-violet" style={{ fontSize: 12, fontWeight: 700 }}>
                    BUY {market.failSymbol} (HEDGE)
                  </div>
                  <div className="mono" style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
                    {(failProb * 100).toFixed(1)}¢
                  </div>
                  <div className="mono text-muted" style={{ fontSize: 11 }}>
                    Your bal: {formatNumber(market.userFailBalance, 0)}
                  </div>
                </button>
              </div>

              <div className="input-group">
                <div className="input-label">
                  <span>Collateral Input ({market.collateralSymbol})</span>
                  <span className="mono text-muted">Avail: {formatFullUsd(userUsdcBalance)}</span>
                </div>
                <div className="input-wrap">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    className="text-input"
                    value={swapUsdcStr}
                    onChange={(e) => setSwapUsdcStr(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-amber)' }}
                    onClick={() => setSwapUsdcStr('1000')}
                  >
                    $1,000
                  </button>
                </div>
              </div>

              <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Gaussian Invariant Dynamic L(t)</span>
                  <span className="mono text-cyan">{formatNumber(dynamicL, 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Estimated Claim Tokens Out</span>
                  <span className="mono text-emerald" style={{ fontWeight: 700 }}>
                    {formatNumber(swapQuote.totalOut, 2)} {buyPass ? market.passSymbol : market.failSymbol}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Avg Fill Price / Potential Payout</span>
                  <span className="mono">
                    ${swapQuote.effectivePrice.toFixed(3)} → <span className="text-amber">$1.000</span>
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Post-Trade Implied Probability</span>
                  <span className="mono text-violet">{(swapQuote.newProbTarget * 100).toFixed(2)}%</span>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: '11px 16px' }}
                disabled={!swapQuote.valid}
                onClick={handlePmAmmSubmit}
              >
                <Sparkles size={15} />
                <span>
                  {market.settled
                    ? 'Market Settled — Switch to Redeem Tab'
                    : `1-Click Buy ${buyPass ? market.passSymbol : market.failSymbol} via pm-AMM`}
                </span>
              </button>
            </div>
          )}

          {/* Sub-tab 2: World-Style Split / Merge */}
          {actionTab === 'split-merge' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="seg-control" style={{ width: '100%' }}>
                <button
                  type="button"
                  className={`seg-btn ${splitMergeMode === 'split' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setSplitMergeMode('split')}
                >
                  Split (1 USDG → 1 PASS + 1 FAIL)
                </button>
                <button
                  type="button"
                  className={`seg-btn ${splitMergeMode === 'merge' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setSplitMergeMode('merge')}
                >
                  Merge (1 PASS + 1 FAIL → 1 USDG)
                </button>
              </div>

              <div className="input-group">
                <div className="input-label">
                  <span>Complete-Set Pairs (n)</span>
                  <span className="mono text-muted">
                    {splitMergeMode === 'split'
                      ? `Max: ${formatNumber(Math.floor(userUsdcBalance), 0)}`
                      : `Max Pair: ${formatNumber(Math.min(market.userPassBalance, market.userFailBalance), 0)}`}
                  </span>
                </div>
                <div className="input-wrap">
                  <input
                    type="number"
                    min="1"
                    className="text-input"
                    value={pairsStr}
                    onChange={(e) => setPairsStr(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ color: 'var(--accent-amber)' }}
                    onClick={() =>
                      setPairsStr(
                        String(
                          splitMergeMode === 'split'
                            ? Math.min(2000, Math.floor(userUsdcBalance))
                            : Math.min(market.userPassBalance, market.userFailBalance),
                        ),
                      )
                    }
                  >
                    MAX
                  </button>
                </div>
              </div>

              <div className="card-elevated" style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', gap: 8 }}>
                <ShieldCheck size={16} className="text-emerald" style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  <strong className="text-emerald">SPL binary-oracle-pair Drain Fixed (T20):</strong>{' '}
                  Symmetric burn requires <span className="mono">user_pass &gt;= n &amp;&amp; user_fail &gt;= n</span> and strict slot separation{' '}
                  <span className="mono">{market.currentSlot.toLocaleString()} &lt; {market.mintEndSlot.toLocaleString()} &lt; {market.decideEndSlot.toLocaleString()}</span>.
                </span>
              </div>

              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: '11px 16px' }}
                disabled={market.settled || (Number(pairsStr) || 0) <= 0}
                onClick={handleSplitMergeSubmit}
              >
                <ArrowLeftRight size={15} />
                <span>
                  {splitMergeMode === 'split'
                    ? `Split ${pairsStr} Complete Sets`
                    : `Symmetric Merge ${pairsStr} Pairs`}
                </span>
              </button>
            </div>
          )}

          {/* Sub-tab 3: Fixed 4-Quadrant SPL Binary-Option Netting */}
          {actionTab === 'net-4quad' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                  Interactive 4-Quadrant Bilateral Netting Engine (<span className="mono">trade_binary #3</span>)
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-violet"
                  onClick={() => {
                    setQSize(10);
                    setQNb(6);
                    setQNs(6);
                    setQBuyCents(42);
                  }}
                >
                  Load SPL Case 2 Bug (n_b=6, n_s=6, n=10)
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
                <div className="input-group">
                  <span className="input-label">Size n</span>
                  <div className="input-wrap">
                    <input
                      type="number"
                      min={1}
                      max={1000}
                      className="text-input"
                      value={qSize}
                      onChange={(e) => setQSize(Math.max(1, Number(e.target.value) || 1))}
                    />
                  </div>
                </div>
                <div className="input-group">
                  <span className="input-label">Buyer Short n_b</span>
                  <div className="input-wrap">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      className="text-input"
                      value={qNb}
                      onChange={(e) => setQNb(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </div>
                </div>
                <div className="input-group">
                  <span className="input-label">Seller Long n_s</span>
                  <div className="input-wrap">
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      className="text-input"
                      value={qNs}
                      onChange={(e) => setQNs(Math.max(0, Number(e.target.value) || 0))}
                    />
                  </div>
                </div>
                <div className="input-group">
                  <span className="input-label">Buy Price ¢</span>
                  <div className="input-wrap">
                    <input
                      type="number"
                      min={1}
                      max={99}
                      className="text-input"
                      value={qBuyCents}
                      onChange={(e) => setQBuyCents(Math.max(1, Math.min(99, Number(e.target.value) || 50)))}
                    />
                  </div>
                </div>
              </div>

              <div
                className="card-elevated"
                style={{
                  borderColor: net4Quad.splBugTriggered ? 'rgba(16, 229, 160, 0.5)' : undefined,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 7,
                  fontSize: 12.5,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="text-secondary">Active Quadrant</span>
                  <span className={`badge ${net4Quad.splBugTriggered ? 'emerald' : 'cyan'}`}>
                    {net4Quad.quadrant}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Buyer Action</span>
                  <span className="mono">
                    Burn {net4Quad.buyerBurnShort} SHORT · Mint {net4Quad.buyerMintLong} LONG
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Seller Action</span>
                  <span className="mono">
                    Burn {net4Quad.sellerBurnLong} LONG · Mint {net4Quad.sellerMintShort} SHORT
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Exact ΔCirculation &amp; ΔEscrow</span>
                  <span className="mono text-emerald" style={{ fontWeight: 700 }}>
                    {net4Quad.deltaCirculation >= 0 ? '+' : ''}
                    {net4Quad.deltaCirculation} pairs ({net4Quad.deltaEscrowUsdc >= 0 ? '+' : ''}
                    ${net4Quad.deltaEscrowUsdc.toFixed(2)})
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">Price Sum Constraint</span>
                  <span className="mono text-cyan">
                    ${(qBuyCents / 100).toFixed(2)} + ${((100 - qBuyCents) / 100).toFixed(2)} = $1.00 Exact
                  </span>
                </div>
                {net4Quad.splBugTriggered && (
                  <div className="text-emerald" style={{ fontSize: 11.5, marginTop: 2 }}>
                    Upstream SPL binary-option computed <span className="mono">n - n_b - n_s</span> (underflow panic!).
                    BlenderVaults computes <span className="mono">decrement((n_b + n_s) - n) = {qNb + qNs - qSize}</span> cleanly (Lean T23).
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Sub-tab 4: Permissionless Oracle Settle & Holder-Signed Redeem */}
          {actionTab === 'settle-redeem' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span className="text-secondary">On-Chain Oracle Predicate</span>
                  <span className="badge cyan">{market.predicateKind}</span>
                </div>
                <div className="mono text-primary" style={{ fontSize: 12 }}>{market.oracleDescription}</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                  <span className="text-secondary">Settlement State</span>
                  <span className={`badge ${market.settled ? 'amber' : 'emerald'}`}>
                    {market.settled ? `IRREVERSIBLY SETTLED: ${market.decision.toUpperCase()}` : 'UNDECIDED (OPEN)'}
                  </span>
                </div>
              </div>

              {!market.settled ? (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-emerald"
                    style={{ padding: '11px 14px' }}
                    onClick={() => onOracleSettle(market.id, 'Pass')}
                  >
                    <Gavel size={15} />
                    <span>Oracle Settle → {market.passSymbol}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-violet"
                    style={{ padding: '11px 14px' }}
                    onClick={() => onOracleSettle(market.id, 'Fail')}
                  >
                    <Gavel size={15} />
                    <span>Oracle Settle → {market.failSymbol}</span>
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="card-elevated" style={{ borderColor: 'rgba(16, 229, 160, 0.45)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div className="text-emerald" style={{ fontWeight: 700, fontSize: 13 }}>
                        Winning Claim: {market.decision === 'Pass' ? market.passSymbol : market.failSymbol}
                      </div>
                      <div className="mono text-secondary" style={{ fontSize: 12 }}>
                        Your Redeemable Balance: {formatNumber(winningBalance, 0)} claims → {formatFullUsd(winningBalance)} USDG
                      </div>
                    </div>
                    <CheckCircle2 size={18} className="text-emerald" />
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      disabled={winningBalance <= 0}
                      onClick={() => onRedeemSettled(market.id, winningBalance)}
                    >
                      Holder-Signed Redeem ({formatFullUsd(winningBalance)})
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => onResetEpoch(market.id)}
                    >
                      Roll Next Epoch
                    </button>
                  </div>
                </div>
              )}

              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                Zero <span className="mono">spl_approve</span> delegate hacks: holders or Vault PDAs burn winning Token-2022 claims directly via CPI, preserving 100% secondary-market composability.
              </div>
            </div>
          )}
        </section>

        {/* Right: Paradigm Gaussian pm-AMM vs CPMM Near-Expiry LVR Chart + $PREDICT Card */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
              <div>
                <h2 className="section-title" style={{ fontSize: 15 }}>
                  <Scale size={15} className="text-emerald" />
                  Paradigm Gaussian pm-AMM vs CPMM Near-Expiry LVR
                </h2>
                <p className="section-desc">
                  Dynamic <span className="mono">L(t) = L₀√((T-t)/T₀)</span> prevents CPMM LP wipeout in the final hours
                </p>
              </div>
              <div className="chart-legend">
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: '#FF4D6D' }} /> CPMM LVR
                </span>
                <span className="legend-item">
                  <span className="legend-swatch" style={{ background: '#10E5A0' }} /> Gaussian pm-AMM
                </span>
              </div>
            </div>

            <div className="input-group">
              <div className="input-label">
                <span>Outcome Probability Volatility σ</span>
                <span className="mono text-amber">{lvrVolPct}%</span>
              </div>
              <input
                type="range"
                className="range-slider"
                min={25}
                max={100}
                step={5}
                value={lvrVolPct}
                onChange={(e) => setLvrVolPct(Number(e.target.value))}
              />
            </div>

            <div ref={lvrContainerRef} className="chart-container" />

            <div className="mono text-muted" style={{ fontSize: 11, textAlign: 'center' }}>
              Invariant: (y − x)·Φ((y − x)/L(t)) + L(t)·ϕ((y − x)/L(t)) − y = 0
            </div>
          </section>

          {/* $PREDICT pm-AMM Integration Card */}
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="section-title" style={{ fontSize: 14.5 }}>
                $PREDICT pm-AMM Devnet Routing (W1)
              </h3>
              <span className="badge violet">CPI ix #10 Live</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span className="text-secondary">$PREDICT Program</span>
              <a
                href={`https://solscan.io/account/${PROGRAM_IDS.predictPmAmm}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                className="mono text-cyan"
                style={{ textDecoration: 'none' }}
              >
                {shortAddr(PROGRAM_IDS.predictPmAmm, 6)} ↗
              </a>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span className="text-secondary">Devnet USDG (Token-2022)</span>
              <a
                href={`https://solscan.io/token/${PROGRAM_IDS.predictUsdgDevnet}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                className="mono text-cyan"
                style={{ textDecoration: 'none' }}
              >
                {shortAddr(PROGRAM_IDS.predictUsdgDevnet, 6)} ↗
              </a>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
              <span className="text-secondary">Solvency Invariant (Lean T25)</span>
              <span className="mono text-emerald">R ≥ max(Y_circ, N_circ) · U</span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
