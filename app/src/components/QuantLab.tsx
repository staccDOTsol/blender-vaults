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
import { Activity, Gauge, RotateCcw, Shield, Sliders, Sparkles } from 'lucide-react';
import {
  computeClmmBaseWeightBps,
  computeDeltaNeutralSplit,
  computeHawkeyeMargin,
  computeQuantCurves,
  computeYieldAttribution,
  formatFullUsd,
  type QuantParams,
} from '../sim/quantEngine';

export type QuantStrategyMode = 'dnlp' | 'cc-pos' | 'cc-rev' | 'hybrid-borrow';

interface QuantLabProps {
  externalPreset?: 'positive' | 'negative' | 'hybrid-175' | null;
}

const DEFAULT_PARAMS: QuantParams = {
  spotPrice: 184.5,
  entryPrice: 184.5,
  leverage: 3.0,
  rangeLower: 155,
  rangeUpper: 220,
  fundingAprPct: 24.8,
  ammFeeAprPct: 46.2,
  capitalUsd: 100_000,
  ammMode: 'CLMM',
  binaryHedgeEnabled: true,
  hedgeBudgetPct: 3.0,
};

const priceToTime = (price: number): UTCTimestamp => Math.round(price * 100) as UTCTimestamp;
const timeToPriceLabel = (time: number): string => `$${(time / 100).toFixed(0)}`;

export const QuantLab: React.FC<QuantLabProps> = ({ externalPreset }) => {
  const [strategyMode, setStrategyMode] = useState<QuantStrategyMode>('dnlp');
  const [params, setParams] = useState<QuantParams>(DEFAULT_PARAMS);
  const [borrowLtvPct, setBorrowLtvPct] = useState<number>(68); // Drives Hybrid Borrow-Base f_LP > 100%!
  const [borrowRateAprPct, setBorrowRateAprPct] = useState<number>(6.8);

  useEffect(() => {
    if (!externalPreset) return;
    if (externalPreset === 'positive') {
      setStrategyMode('dnlp');
      setParams({ ...DEFAULT_PARAMS, leverage: 5.0, fundingAprPct: 24.8, ammFeeAprPct: 48.0 });
    } else if (externalPreset === 'negative') {
      setStrategyMode('cc-rev');
      setParams({ ...DEFAULT_PARAMS, leverage: 4.0, fundingAprPct: -19.6, ammFeeAprPct: 0 });
    } else if (externalPreset === 'hybrid-175') {
      setStrategyMode('hybrid-borrow');
      setBorrowLtvPct(72);
      setParams({ ...DEFAULT_PARAMS, leverage: 5.0, fundingAprPct: 21.5, ammFeeAprPct: 52.0 });
    }
  }, [externalPreset]);

  const wbBps = useMemo(() => {
    if (strategyMode === 'cc-pos' || strategyMode === 'cc-rev') return 10_000;
    return computeClmmBaseWeightBps(
      params.spotPrice,
      params.rangeLower,
      params.rangeUpper,
      params.ammMode,
    );
  }, [strategyMode, params.spotPrice, params.rangeLower, params.rangeUpper, params.ammMode]);

  const split = useMemo(
    () => computeDeltaNeutralSplit(params.leverage * 10_000, wbBps),
    [params.leverage, wbBps],
  );

  // Hybrid Borrow-Base + Perp Gamma capital multiplier (f_LP > 100%!)
  const hybridMultiplier = useMemo(() => {
    if (strategyMode !== 'hybrid-borrow') return 1.0;
    const ltv = Math.min(0.85, Math.max(0.1, borrowLtvPct / 100));
    // Borrowing base against LP/kToken/Marginfi v2 frees quote margin, boosting effective LP exposure:
    return Number((1 / (1 - ltv * 0.68)).toFixed(3));
  }, [strategyMode, borrowLtvPct]);

  const effectiveFlpPct = useMemo(() => {
    if (strategyMode === 'hybrid-borrow') {
      return Number((split.fLpPct * hybridMultiplier).toFixed(1));
    }
    return Number(split.fLpPct.toFixed(2));
  }, [strategyMode, split.fLpPct, hybridMultiplier]);

  const curves = useMemo(() => computeQuantCurves(params, 64), [params]);
  const hawkeye = useMemo(() => computeHawkeyeMargin(params), [params]);

  const yieldAttr = useMemo(() => {
    const base = computeYieldAttribution(params);
    if (strategyMode === 'cc-pos') {
      const carryApr = params.fundingAprPct * (split.fPerpPct / 100) * params.leverage;
      const net = carryApr - 0.6 + base.binaryHedgeNetAprPct;
      return {
        ...base,
        lpFeeAprPct: 0,
        fundingAprPct: Number(carryApr.toFixed(2)),
        rebalanceDragAprPct: 0.6,
        netStrategyAprPct: Number(net.toFixed(2)),
        thirtyDayUsd: Number(((params.capitalUsd * net) / 100 * (30 / 365)).toFixed(2)),
      };
    }
    if (strategyMode === 'cc-rev') {
      // Reverse Cash-and-Carry: Borrow base from Marginfi v2 / VenueBank + LONG perp -> earns when funding < 0!
      const longFundingCarry = -params.fundingAprPct * (split.fPerpPct / 100) * params.leverage;
      const borrowDrag = borrowRateAprPct * (split.fLpPct / 100);
      const net = longFundingCarry - borrowDrag + base.binaryHedgeNetAprPct;
      return {
        ...base,
        lpFeeAprPct: 0,
        fundingAprPct: Number(longFundingCarry.toFixed(2)),
        rebalanceDragAprPct: Number(borrowDrag.toFixed(2)),
        netStrategyAprPct: Number(net.toFixed(2)),
        thirtyDayUsd: Number(((params.capitalUsd * net) / 100 * (30 / 365)).toFixed(2)),
      };
    }
    if (strategyMode === 'hybrid-borrow') {
      const boostedLp = base.lpFeeAprPct * hybridMultiplier;
      const borrowCost = borrowRateAprPct * (hybridMultiplier - 1);
      const net = boostedLp + base.fundingAprPct - base.rebalanceDragAprPct - borrowCost + base.binaryHedgeNetAprPct;
      return {
        ...base,
        lpFeeAprPct: Number(boostedLp.toFixed(2)),
        rebalanceDragAprPct: Number((base.rebalanceDragAprPct + borrowCost).toFixed(2)),
        netStrategyAprPct: Number(net.toFixed(2)),
        thirtyDayUsd: Number(((params.capitalUsd * net) / 100 * (30 / 365)).toFixed(2)),
      };
    }
    return base;
  }, [params, strategyMode, split, hybridMultiplier, borrowRateAprPct]);

  // --- Chart 1: Dynamic w_b(P), f_LP(P), f_perp(P) ---
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const splitChartRef = useRef<IChartApi | null>(null);
  const wbSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const fLpSeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const fPerpSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  useEffect(() => {
    const el = splitContainerRef.current;
    if (!el) return undefined;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 244,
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
      rightPriceScale: { borderColor: '#2E2750', scaleMargins: { top: 0.12, bottom: 0.1 } },
      timeScale: {
        borderColor: '#2E2750',
        rightOffset: 3,
        tickMarkFormatter: (t: number) => timeToPriceLabel(t),
      },
      localization: {
        timeFormatter: (t: number) => `Spot ${timeToPriceLabel(t)}`,
        priceFormatter: (p: number) => `${p.toFixed(1)}%`,
      },
      crosshair: {
        vertLine: { color: 'rgba(255, 156, 36, 0.5)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(255, 156, 36, 0.5)', style: LineStyle.Dashed },
      },
    });

    const fLpSeries = chart.addSeries(AreaSeries, {
      lineColor: '#10E5A0',
      topColor: 'rgba(16, 229, 160, 0.24)',
      bottomColor: 'rgba(16, 229, 160, 0.01)',
      lineWidth: 2,
      title: 'Eff f_LP %',
    });
    const wbSeries = chart.addSeries(LineSeries, {
      color: '#38BDF8',
      lineWidth: 2,
      title: 'w_b(P) %',
    });
    const fPerpSeries = chart.addSeries(LineSeries, {
      color: '#FF4D6D',
      lineWidth: 2,
      title: 'f_perp %',
    });

    splitChartRef.current = chart;
    fLpSeriesRef.current = fLpSeries;
    wbSeriesRef.current = wbSeries;
    fPerpSeriesRef.current = fPerpSeries;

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
      splitChartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!fLpSeriesRef.current || !wbSeriesRef.current || !fPerpSeriesRef.current) return;
    fLpSeriesRef.current.setData(
      curves.map((pt) => ({
        time: priceToTime(pt.price),
        value: Number((pt.fLpPct * hybridMultiplier).toFixed(2)),
      })),
    );
    wbSeriesRef.current.setData(
      curves.map((pt) => ({ time: priceToTime(pt.price), value: pt.wbPct })),
    );
    fPerpSeriesRef.current.setData(
      curves.map((pt) => ({ time: priceToTime(pt.price), value: pt.fPerpPct })),
    );
    splitChartRef.current?.timeScale().fitContent();
  }, [curves, hybridMultiplier]);

  // --- Chart 2: Hedged vs Binary-Shielded vs Unhedged LP PnL ---
  const pnlContainerRef = useRef<HTMLDivElement | null>(null);
  const pnlChartRef = useRef<IChartApi | null>(null);
  const hedgedSeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const shieldedSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const unhedgedSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);

  useEffect(() => {
    const el = pnlContainerRef.current;
    if (!el) return undefined;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: 244,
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
      rightPriceScale: { borderColor: '#2E2750', scaleMargins: { top: 0.14, bottom: 0.12 } },
      timeScale: {
        borderColor: '#2E2750',
        rightOffset: 3,
        tickMarkFormatter: (t: number) => timeToPriceLabel(t),
      },
      localization: {
        timeFormatter: (t: number) => `Spot ${timeToPriceLabel(t)}`,
        priceFormatter: (p: number) => `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`,
      },
      crosshair: {
        vertLine: { color: 'rgba(155, 107, 255, 0.5)', style: LineStyle.Dashed },
        horzLine: { color: 'rgba(155, 107, 255, 0.5)', style: LineStyle.Dashed },
      },
    });

    const hedgedSeries = chart.addSeries(AreaSeries, {
      lineColor: '#10E5A0',
      topColor: 'rgba(16, 229, 160, 0.22)',
      bottomColor: 'rgba(16, 229, 160, 0.01)',
      lineWidth: 2,
      title: 'Delta-Neutral',
    });
    const shieldedSeries = chart.addSeries(LineSeries, {
      color: '#9B6BFF',
      lineWidth: 2,
      title: '+Binary Shield',
    });
    const unhedgedSeries = chart.addSeries(LineSeries, {
      color: '#FF9C24',
      lineWidth: 2,
      lineStyle: LineStyle.Dashed,
      title: 'Unhedged LP',
    });

    pnlChartRef.current = chart;
    hedgedSeriesRef.current = hedgedSeries;
    shieldedSeriesRef.current = shieldedSeries;
    unhedgedSeriesRef.current = unhedgedSeries;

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
      pnlChartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!hedgedSeriesRef.current || !shieldedSeriesRef.current || !unhedgedSeriesRef.current) return;
    hedgedSeriesRef.current.setData(
      curves.map((pt) => ({ time: priceToTime(pt.price), value: pt.hedgedPnlPct })),
    );
    shieldedSeriesRef.current.setData(
      curves.map((pt) => ({ time: priceToTime(pt.price), value: pt.binaryShieldedPnlPct })),
    );
    unhedgedSeriesRef.current.setData(
      curves.map((pt) => ({ time: priceToTime(pt.price), value: pt.unhedgedPnlPct })),
    );
    pnlChartRef.current?.timeScale().fitContent();
  }, [curves]);

  const gaugeArc = 188.5;
  const gaugeOffset = gaugeArc * (1 - hawkeye.healthScore / 100);
  const gaugeColor =
    hawkeye.status === 'OPTIMAL'
      ? '#10E5A0'
      : hawkeye.status === 'WATCH'
        ? '#FF9C24'
        : '#FF4D6D';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="section-title" style={{ fontSize: 19 }}>
            <Activity size={19} className="text-emerald" />
            Interactive Delta-Neutral Quant Lab (All 4 Mechanical Strategies)
          </h1>
          <p className="section-desc">
            Real-time mirror of <span className="mono">crates/blender-math</span> - switch between CLMM DN LP, Positive C&amp;C, Reverse C&amp;C (-Funding), and Hybrid Borrow-LP (<span className="mono">f_LP &gt; 100%</span>)
          </p>
        </div>
        <div className="seg-control">
          {(
            [
              ['dnlp', 'CLMM DN LP'],
              ['cc-pos', 'C&C (+Funding)'],
              ['cc-rev', 'Reverse C&C (-Funding)'],
              ['hybrid-borrow', 'Hybrid Borrow-LP (>100%)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`seg-btn ${strategyMode === id ? 'active' : ''}`}
              onClick={() => {
                setStrategyMode(id);
                if (id === 'cc-rev' && params.fundingAprPct > 0) {
                  setParams((p) => ({ ...p, fundingAprPct: -19.6 }));
                }
                if (id === 'cc-pos' && params.fundingAprPct < 0) {
                  setParams((p) => ({ ...p, fundingAprPct: 24.8 }));
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid-quant">
        {/* Left Parameter Sliders */}
        <aside className="card" style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className="section-title" style={{ fontSize: 15 }}>
              <Sliders size={15} className="text-amber" />
              Parameters
            </span>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {(strategyMode === 'dnlp' || strategyMode === 'hybrid-borrow') && (
                <div className="seg-control">
                  <button
                    type="button"
                    className={`seg-btn ${params.ammMode === 'CLMM' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 11 }}
                    onClick={() => setParams((p) => ({ ...p, ammMode: 'CLMM' }))}
                  >
                    CLMM
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${params.ammMode === 'CPMM' ? 'active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 11 }}
                    onClick={() => setParams((p) => ({ ...p, ammMode: 'CPMM' }))}
                  >
                    CPMM
                  </button>
                </div>
              )}
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '4px 7px' }}
                onClick={() => setParams(DEFAULT_PARAMS)}
                title="Reset parameters"
              >
                <RotateCcw size={12} />
              </button>
            </div>
          </div>

          <div className="input-group">
            <div className="input-label">
              <span>Spot Price P</span>
              <span className="mono text-amber">${params.spotPrice.toFixed(2)}</span>
            </div>
            <input
              type="range"
              className="range-slider"
              min={90}
              max={300}
              step={0.5}
              value={params.spotPrice}
              onChange={(e) => setParams((p) => ({ ...p, spotPrice: Number(e.target.value) }))}
            />
          </div>

          <div className="input-group">
            <div className="input-label">
              <span>{strategyMode === 'cc-rev' ? 'Target Long Perp Leverage L' : 'Target Short Perp Leverage L'}</span>
              <span className={`mono ${strategyMode === 'cc-rev' ? 'text-emerald' : 'text-crimson'}`}>
                {params.leverage.toFixed(2)}x
              </span>
            </div>
            <input
              type="range"
              className="range-slider"
              min={1}
              max={10}
              step={0.25}
              value={params.leverage}
              onChange={(e) => setParams((p) => ({ ...p, leverage: Number(e.target.value) }))}
            />
          </div>

          {(strategyMode === 'hybrid-borrow' || strategyMode === 'cc-rev') && (
            <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 8, borderColor: 'rgba(255, 156, 36, 0.38)' }}>
              <div className="mono text-amber" style={{ fontSize: 11, fontWeight: 700 }}>
                MARGINFI v2 / PROJECT 0 / VENUEBANK BORROW LEG
              </div>
              {strategyMode === 'hybrid-borrow' && (
                <div className="input-group">
                  <div className="input-label">
                    <span>Base Borrow LTV %</span>
                    <span className="mono text-amber">{borrowLtvPct}% (Eff f_LP {effectiveFlpPct}%)</span>
                  </div>
                  <input
                    type="range"
                    className="range-slider"
                    min={20}
                    max={85}
                    step={2}
                    value={borrowLtvPct}
                    onChange={(e) => setBorrowLtvPct(Number(e.target.value))}
                  />
                </div>
              )}
              <div className="input-group">
                <div className="input-label">
                  <span>Bank Borrow Rate APR</span>
                  <span className="mono text-crimson">{borrowRateAprPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  className="range-slider"
                  min={2}
                  max={18}
                  step={0.2}
                  value={borrowRateAprPct}
                  onChange={(e) => setBorrowRateAprPct(Number(e.target.value))}
                />
              </div>
            </div>
          )}

          {(strategyMode === 'dnlp' || strategyMode === 'hybrid-borrow') && params.ammMode === 'CLMM' && (
            <>
              <div className="input-group">
                <div className="input-label">
                  <span>CLMM Range [P_a, P_b]</span>
                  <span className="mono text-cyan">${params.rangeLower} – ${params.rangeUpper}</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <input
                    type="range"
                    className="range-slider"
                    min={80}
                    max={Math.min(185, params.rangeUpper - 15)}
                    step={5}
                    value={params.rangeLower}
                    onChange={(e) => setParams((p) => ({ ...p, rangeLower: Number(e.target.value) }))}
                  />
                  <input
                    type="range"
                    className="range-slider"
                    min={Math.max(190, params.rangeLower + 15)}
                    max={320}
                    step={5}
                    value={params.rangeUpper}
                    onChange={(e) => setParams((p) => ({ ...p, rangeUpper: Number(e.target.value) }))}
                  />
                </div>
              </div>
            </>
          )}

          <div className="input-group">
            <div className="input-label">
              <span>Perp Funding Rate APR (Shorts Earn +)</span>
              <span className={`mono ${params.fundingAprPct >= 0 ? 'text-emerald' : 'text-crimson'}`}>
                {params.fundingAprPct >= 0 ? '+' : ''}
                {params.fundingAprPct.toFixed(1)}%
              </span>
            </div>
            <input
              type="range"
              className="range-slider"
              min={-35}
              max={60}
              step={0.5}
              value={params.fundingAprPct}
              onChange={(e) => setParams((p) => ({ ...p, fundingAprPct: Number(e.target.value) }))}
            />
          </div>

          {(strategyMode === 'dnlp' || strategyMode === 'hybrid-borrow') && (
            <div className="input-group">
              <div className="input-label">
                <span>AMM LP Fee APR</span>
                <span className="mono text-emerald">+{params.ammFeeAprPct.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                className="range-slider"
                min={0}
                max={120}
                step={1}
                value={params.ammFeeAprPct}
                onChange={(e) => setParams((p) => ({ ...p, ammFeeAprPct: Number(e.target.value) }))}
              />
            </div>
          )}

          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Shield size={13} className="text-violet" />
                Binary Tail Shield
              </span>
              <button
                type="button"
                className={`btn btn-sm ${params.binaryHedgeEnabled ? 'btn-violet' : ''}`}
                onClick={() => setParams((p) => ({ ...p, binaryHedgeEnabled: !p.binaryHedgeEnabled }))}
              >
                {params.binaryHedgeEnabled ? 'ACTIVE' : 'OFF'}
              </button>
            </div>
            {params.binaryHedgeEnabled && (
              <div className="input-group">
                <div className="input-label">
                  <span>Hedge Budget (% NAV)</span>
                  <span className="mono text-violet">{params.hedgeBudgetPct.toFixed(1)}%</span>
                </div>
                <input
                  type="range"
                  className="range-slider"
                  min={1}
                  max={8}
                  step={0.5}
                  value={params.hedgeBudgetPct}
                  onChange={(e) => setParams((p) => ({ ...p, hedgeBudgetPct: Number(e.target.value) }))}
                />
              </div>
            )}
          </div>

          {/* Master Formula Readout */}
          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: 5, borderColor: 'rgba(16, 229, 160, 0.32)' }}>
            <div className="text-muted" style={{ fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Exact WAD (10⁹) Engine · Lean T1–T5
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">Base Weight w_b(P)</span>
              <span className="mono text-cyan">{(wbBps / 100).toFixed(2)}%</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">Effective f_LP</span>
              <span className={`mono ${effectiveFlpPct > 100 ? 'text-amber' : 'text-emerald'}`} style={{ fontWeight: 700 }}>
                {effectiveFlpPct}% {effectiveFlpPct > 100 ? '(Borrow-Boosted!)' : ''}
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">Perp Margin f_perp</span>
              <span className="mono text-crimson">{split.fPerpPct.toFixed(3)}%</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5 }}>
              <span className="text-secondary">WAD Residual Net Δ</span>
              <span className="mono text-emerald">{Math.abs(split.residualDeltaBps).toFixed(5)} bps</span>
            </div>
          </div>
        </aside>

        {/* Right Charts + Yield Attribution + Hawkeye */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="section-header" style={{ marginBottom: 8 }}>
              <div>
                <h2 className="section-title" style={{ fontSize: 15 }}>
                  Dynamic Capital Efficiency Split: w_b(P), Effective f_LP(P), f_perp(P)
                </h2>
                <p className="section-desc">
                  {strategyMode === 'hybrid-borrow'
                    ? `Hybrid Borrow-Base pushes Effective f_LP up to ${effectiveFlpPct}% (>100%) while high-L perp absorbs dynamic gamma`
                    : strategyMode === 'cc-rev'
                      ? 'Reverse Cash-and-Carry pairs borrowed base with leveraged LONG perp to harvest negative funding'
                      : `Permissionless cranks maintain zero net delta across [${params.ammMode === 'CLMM' ? `$${params.rangeLower}, $${params.rangeUpper}` : '0, ∞'}]`}
                </p>
              </div>
              <div className="chart-legend">
                <span className="legend-item"><span className="legend-swatch" style={{ background: '#10E5A0' }} /> Eff f_LP %</span>
                <span className="legend-item"><span className="legend-swatch" style={{ background: '#38BDF8' }} /> w_b(P) %</span>
                <span className="legend-item"><span className="legend-swatch" style={{ background: '#FF4D6D' }} /> f_perp %</span>
              </div>
            </div>
            <div ref={splitContainerRef} className="chart-container" />
          </div>

          <div className="card">
            <div className="section-header" style={{ marginBottom: 8 }}>
              <div>
                <h2 className="section-title" style={{ fontSize: 15 }}>
                  30-Day Payoff Envelope: Hedged Delta-Neutral vs Unhedged CLMM LP
                </h2>
                <p className="section-desc">
                  Flattens directional price exposure around ${params.entryPrice.toFixed(0)} while <span className="mono text-violet">OUT_OF_RANGE</span> binary claims cushion breakout IL
                </p>
              </div>
              <div className="chart-legend">
                <span className="legend-item"><span className="legend-swatch" style={{ background: '#10E5A0' }} /> Delta-Neutral</span>
                <span className="legend-item"><span className="legend-swatch" style={{ background: '#9B6BFF' }} /> +Binary Shield</span>
                <span className="legend-item"><span className="legend-swatch" style={{ background: '#FF9C24' }} /> Unhedged LP</span>
              </div>
            </div>
            <div ref={pnlContainerRef} className="chart-container" />
          </div>

          <div className="grid-2">
            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="section-title" style={{ fontSize: 15 }}>
                  <Sparkles size={15} className="text-amber" />
                  30-Day Yield Attribution
                </h3>
                <span className={`badge ${yieldAttr.netStrategyAprPct >= 0 ? 'emerald' : 'crimson'}`}>
                  Net {yieldAttr.netStrategyAprPct >= 0 ? '+' : ''}
                  {yieldAttr.netStrategyAprPct.toFixed(1)}% APR
                </span>
              </div>

              {[
                { label: strategyMode === 'hybrid-borrow' ? `Boosted LP Fees (${hybridMultiplier}x)` : 'AMM LP Fee Yield', val: yieldAttr.lpFeeAprPct, color: '#10E5A0' },
                { label: strategyMode === 'cc-rev' ? 'Long Perp Funding Carry (-r_f)' : 'Short Perp Funding Carry', val: yieldAttr.fundingAprPct, color: yieldAttr.fundingAprPct >= 0 ? '#38BDF8' : '#FF4D6D' },
                { label: strategyMode === 'cc-rev' || strategyMode === 'hybrid-borrow' ? 'Borrow Rate + Rebalance Drag' : 'Rebalance Slippage Drag', val: -yieldAttr.rebalanceDragAprPct, color: '#FF9C24' },
                { label: 'Binary Hedge Net', val: yieldAttr.binaryHedgeNetAprPct, color: '#9B6BFF' },
              ].map((row) => (
                <div key={row.label} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span className="text-secondary">{row.label}</span>
                    <span className="mono" style={{ color: row.color, fontWeight: 600 }}>
                      {row.val >= 0 ? '+' : ''}
                      {row.val.toFixed(2)}%
                    </span>
                  </div>
                  <div style={{ width: '100%', height: 6, borderRadius: 999, background: '#100C20', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(100, Math.abs(row.val) * 1.4)}%`, height: '100%', background: row.color, borderRadius: 999 }} />
                  </div>
                </div>
              ))}

              <div className="card-elevated" style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Est. 30d PnL on {formatFullUsd(params.capitalUsd, 0)}
                </span>
                <span className={`mono ${yieldAttr.thirtyDayUsd >= 0 ? 'text-emerald' : 'text-crimson'}`} style={{ fontSize: 16, fontWeight: 700 }}>
                  {yieldAttr.thirtyDayUsd >= 0 ? '+' : ''}
                  {formatFullUsd(yieldAttr.thirtyDayUsd, 0)}
                </span>
              </div>
            </div>

            <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 className="section-title" style={{ fontSize: 15 }}>
                  <Gauge size={15} className="text-cyan" />
                  Phoenix Hawkeye Margin View
                </h3>
                <span className={`badge ${hawkeye.status === 'OPTIMAL' ? 'emerald' : hawkeye.status === 'WATCH' ? 'amber' : 'crimson'}`}>
                  {hawkeye.status}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <svg width="144" height="86" viewBox="0 0 150 90" aria-label="Margin Health Gauge">
                  <path d="M 15 78 A 60 60 0 0 1 135 78" fill="none" stroke="#251F42" strokeWidth="12" strokeLinecap="round" />
                  <path d="M 15 78 A 60 60 0 0 1 135 78" fill="none" stroke={gaugeColor} strokeWidth="12" strokeLinecap="round" strokeDasharray={gaugeArc} strokeDashoffset={gaugeOffset} />
                  <text x="75" y="62" textAnchor="middle" fill="#F4F2FF" fontFamily="JetBrains Mono, monospace" fontWeight="700" fontSize="20">
                    {hawkeye.healthScore}
                  </text>
                  <text x="75" y="78" textAnchor="middle" fill="#A9A2C8" fontFamily="Inter, sans-serif" fontSize="10">
                    HEALTH / 100
                  </text>
                </svg>

                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span className="text-secondary">Margin Ratio</span>
                    <span className="mono" style={{ color: gaugeColor, fontWeight: 700 }}>{hawkeye.marginRatioPct.toFixed(1)}%</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span className="text-secondary">Maint. Floor</span>
                    <span className="mono text-muted">{hawkeye.maintMarginPct.toFixed(2)}%</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span className="text-secondary">Est. Liq Price</span>
                    <span className="mono text-crimson">${hawkeye.liqPriceUsd.toFixed(2)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span className="text-secondary">Buffer to Liq</span>
                    <span className="mono text-emerald">
                      {hawkeye.distanceToLiqPct >= 0 ? '+' : ''}
                      {hawkeye.distanceToLiqPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>

              <div className="card-elevated" style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                <span>Perp Equity: <strong className="mono text-primary">{formatFullUsd(hawkeye.perpEquityUsd, 0)}</strong></span>
                <span>Notional: <strong className="mono text-crimson">{formatFullUsd(hawkeye.shortNotionalUsd, 0)}</strong></span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
