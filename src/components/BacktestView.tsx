import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type {
  AgentConfig,
  AgentStrategyStyle,
  Candle,
  PairSymbol,
  Timeframe,
} from '../types/trading';
import {
  ALL_BACKTEST_STRATEGIES,
  compareStrategiesOnCandles,
  runStrategyBacktest,
  type BacktestEquityPoint,
} from '../utils/backtester';
import {
  FOREX_LIST,
  formatPrice,
  PAIR_SPECS,
  SYNTHETIC_LIST,
} from '../utils/forexEngine';

interface BacktestViewProps {
  candleBook: Record<PairSymbol, Record<Timeframe, Candle[]>>;
  activePair: PairSymbol;
  activeTimeframe: Timeframe;
  agentConfig: AgentConfig;
  accountEquity: number;
  gbpUsdRate: number;
  isSyncingCandles: boolean;
  onSyncTimeframe: (tf: Timeframe) => void;
  onApplyMandate: (update: {
    strategyStyle: AgentStrategyStyle;
    riskPerTradePct: number;
    minRiskReward: number;
  }) => void;
  onOpenDeskChart: (pair: PairSymbol, tf: Timeframe) => void;
  presetSelection?: {
    pair: PairSymbol;
    timeframe: Timeframe;
    strategyStyle: AgentStrategyStyle;
    revision: number;
  } | null;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];
const RISK_OPTIONS = [0.5, 1.0, 1.5, 2.0, 2.5, 3.0];
const RR_OPTIONS = [1.5, 2.0, 2.5, 3.0];

function formatBarTimestamp(unixSec: number, timeframe: Timeframe): string {
  if (!unixSec) return '—';
  const d = new Date(unixSec * 1000);
  if (timeframe === '1D') {
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatUsdSigned(val: number): string {
  const abs = Math.abs(val).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return val >= 0 ? `+$${abs}` : `-$${abs}`;
}

export function BacktestView({
  candleBook,
  activePair,
  activeTimeframe,
  agentConfig,
  accountEquity,
  gbpUsdRate,
  isSyncingCandles,
  onSyncTimeframe,
  onApplyMandate,
  onOpenDeskChart,
  presetSelection = null,
}: BacktestViewProps) {
  const [selectedPair, setSelectedPair] = useState<PairSymbol>(
    presetSelection?.pair ?? activePair
  );
  const [selectedTf, setSelectedTf] = useState<Timeframe>(
    presetSelection?.timeframe ?? activeTimeframe
  );
  const [strategyStyle, setStrategyStyle] = useState<AgentStrategyStyle>(
    presetSelection?.strategyStyle ?? agentConfig.strategyStyle
  );
  const [riskPerTradePct, setRiskPerTradePct] = useState<number>(
    agentConfig.riskPerTradePct
  );
  const [minRiskReward, setMinRiskReward] = useState<number>(
    agentConfig.minRiskReward
  );
  const [hoveredPointIdx, setHoveredPointIdx] = useState<number | null>(null);
  const [mandateSaved, setMandateSaved] = useState(false);

  useEffect(() => {
    if (!presetSelection) return;
    setSelectedPair(presetSelection.pair);
    setSelectedTf(presetSelection.timeframe);
    setStrategyStyle(presetSelection.strategyStyle);
    setHoveredPointIdx(null);
  }, [presetSelection?.revision]);

  useEffect(() => {
    setMandateSaved(false);
  }, [strategyStyle, riskPerTradePct, minRiskReward]);

  const spec = PAIR_SPECS[selectedPair];
  const candles = candleBook[selectedPair][selectedTf] ?? [];
  const startingBalance = Math.max(10, Math.round(accountEquity));

  const result = useMemo(
    () =>
      runStrategyBacktest({
        pair: selectedPair,
        timeframe: selectedTf,
        candles,
        strategyStyle,
        riskPerTradePct,
        minRiskReward,
        startingBalance,
        gbpUsdRate,
      }),
    [
      selectedPair,
      selectedTf,
      candles,
      strategyStyle,
      riskPerTradePct,
      minRiskReward,
      startingBalance,
      gbpUsdRate,
    ]
  );

  const strategyComparison = useMemo(
    () =>
      compareStrategiesOnCandles({
        pair: selectedPair,
        timeframe: selectedTf,
        candles,
        riskPerTradePct,
        minRiskReward,
        startingBalance,
        gbpUsdRate,
      }),
    [
      selectedPair,
      selectedTf,
      candles,
      riskPerTradePct,
      minRiskReward,
      startingBalance,
      gbpUsdRate,
    ]
  );

  const bestStrategy = strategyComparison[0] ?? null;

  const isCurrentMandate =
    agentConfig.strategyStyle === strategyStyle &&
    agentConfig.riskPerTradePct === riskPerTradePct &&
    agentConfig.minRiskReward === minRiskReward;

  const handleApplyMandate = () => {
    onApplyMandate({
      strategyStyle,
      riskPerTradePct,
      minRiskReward,
    });
    setMandateSaved(true);
  };

  // Equity curve geometry
  const chartDims = {
    width: 680,
    height: 230,
    padLeft: 66,
    padRight: 18,
    padTop: 20,
    padBottom: 28,
  };

  const curveGeometry = useMemo(() => {
    const pts: BacktestEquityPoint[] = result.equityCurve;
    const equities = pts.map((p) => p.equity);
    const rawMin = Math.min(...equities, startingBalance);
    const rawMax = Math.max(...equities, startingBalance);
    const rawRange = rawMax - rawMin;
    const pad = rawRange > 0 ? rawRange * 0.14 : Math.max(50, startingBalance * 0.02);
    const yMin = Math.max(0, rawMin - pad);
    const yMax = rawMax + pad;
    const plotW = chartDims.width - chartDims.padLeft - chartDims.padRight;
    const plotH = chartDims.height - chartDims.padTop - chartDims.padBottom;
    const denom = Math.max(1, pts.length - 1);

    const mapX = (idx: number) =>
      pts.length === 1
        ? chartDims.padLeft + plotW / 2
        : chartDims.padLeft + (idx / denom) * plotW;
    const mapY = (eq: number) =>
      chartDims.padTop + (1 - (eq - yMin) / Math.max(1e-6, yMax - yMin)) * plotH;

    const coords = pts.map((p, idx) => ({
      ...p,
      x: mapX(idx),
      y: mapY(p.equity),
    }));

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(' ');

    const baselineY = mapY(startingBalance);
    const areaPath =
      coords.length > 1
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(chartDims.height - chartDims.padBottom).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(chartDims.height - chartDims.padBottom).toFixed(1)} Z`
        : '';

    const yTicks = [yMax, (yMax + yMin) / 2, yMin];

    return { coords, linePath, areaPath, baselineY, yTicks, yMin, yMax };
  }, [result.equityCurve, startingBalance]);

  const activePoint =
    hoveredPointIdx !== null && curveGeometry.coords[hoveredPointIdx]
      ? curveGeometry.coords[hoveredPointIdx]
      : curveGeometry.coords[curveGeometry.coords.length - 1];

  const activePointTrade =
    activePoint && activePoint.index > 0
      ? result.trades[activePoint.index - 1] ?? null
      : null;

  const isPositive = result.netPnlUsd >= 0;

  return (
    <div className="space-y-4">
      <section
        aria-label="Strategy mandate backtester"
        className="border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-4 py-3.5 sm:px-5">
          <div>
            <h1 className="font-display text-base font-semibold text-slate-100">
              Mandate Strategy Backtester
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              Zero-lookahead walk-forward simulation on {result.candlesAnalyzed} live/cached {selectedTf} candles for {selectedPair} ({spec.brokerLabel})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSyncTimeframe(selectedTf)}
              disabled={isSyncingCandles}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-blue-400 ${
                  isSyncingCandles ? 'animate-spin' : ''
                }`}
                aria-hidden="true"
              />
              <span>
                {isSyncingCandles ? `Syncing ${selectedTf}...` : `Sync ${selectedTf} Candles`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenDeskChart(selectedPair, selectedTf)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-semibold text-slate-200 hover:border-blue-500/60 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <span>Open Chart</span>
              <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleApplyMandate}
              data-testid="apply-mandate-btn"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                mandateSaved || isCurrentMandate
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-blue-600 hover:bg-blue-500'
              }`}
            >
              {mandateSaved || isCurrentMandate ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {mandateSaved
                  ? 'Mandate Applied'
                  : isCurrentMandate
                    ? 'Active Agent Mandate'
                    : 'Apply to Mandate'}
              </span>
            </button>
          </div>
        </div>

        {/* Simulation Parameter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3 sm:px-5 bg-[#0B0F17]/60">
          <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto min-w-0">
            <label className="flex items-center gap-2 text-xs text-slate-400 w-full sm:w-auto min-w-0">
              <span className="shrink-0">Instrument</span>
              <select
                aria-label="Backtest instrument"
                value={selectedPair}
                onChange={(e) => setSelectedPair(e.target.value as PairSymbol)}
                className="min-w-0 flex-1 sm:flex-initial max-w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-semibold text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer truncate"
              >
                <optgroup label="Spot FX & Metals">
                  {FOREX_LIST.map((sym) => (
                    <option key={sym} value={sym}>
                      {sym} · {PAIR_SPECS[sym].name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Deriv Synthetic Indices">
                  {SYNTHETIC_LIST.map((sym) => (
                    <option key={sym} value={sym}>
                      {sym} · {PAIR_SPECS[sym].name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>

            <div
              role="group"
              aria-label="Backtest timeframe"
              className="inline-flex items-center gap-0.5 rounded-lg bg-[#0B0F17] p-0.5 border border-slate-800 max-w-full overflow-x-auto"
            >
              {TIMEFRAMES.map((tf) => {
                const active = selectedTf === tf;
                return (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setSelectedTf(tf)}
                    aria-pressed={active}
                    className={`px-2.5 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-slate-800 text-slate-50'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tf}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Strategy</span>
              <select
                aria-label="Backtest strategy"
                value={strategyStyle}
                onChange={(e) =>
                  setStrategyStyle(e.target.value as AgentStrategyStyle)
                }
                className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {ALL_BACKTEST_STRATEGIES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Risk</span>
              <select
                aria-label="Risk per trade percent"
                value={riskPerTradePct}
                onChange={(e) => setRiskPerTradePct(Number(e.target.value))}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {RISK_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v.toFixed(1)}%
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-400">
              <span>Min R:R</span>
              <select
                aria-label="Minimum risk reward"
                value={minRiskReward}
                onChange={(e) => setMinRiskReward(Number(e.target.value))}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {RR_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    1 : {v.toFixed(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-800/80 border-b border-slate-800/80 text-xs">
          <div className="bg-[#0F1523] p-3.5 sm:p-4">
            <div className="text-slate-400">Net Return (${startingBalance.toLocaleString()} base)</div>
            <div
              data-testid="backtest-net-pnl"
              className={`mt-1 font-mono text-base font-semibold tabular-nums flex flex-wrap items-baseline gap-x-2 ${
                isPositive ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              <span>{formatUsdSigned(result.netPnlUsd)}</span>
              <span className="text-xs font-medium">
                ({result.returnPct >= 0 ? '+' : ''}
                {result.returnPct.toFixed(2)}%)
              </span>
            </div>
          </div>

          <div className="bg-[#0F1523] p-3.5 sm:p-4">
            <div className="text-slate-400">Win Rate &amp; Sample</div>
            <div
              data-testid="backtest-win-rate"
              className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums flex flex-wrap items-baseline gap-x-2"
            >
              <span>{result.winRatePct.toFixed(1)}%</span>
              <span className="text-xs font-normal text-slate-400">
                {result.wins}W / {result.losses}L · {result.totalTrades} trades
              </span>
            </div>
          </div>

          <div className="bg-[#0F1523] p-3.5 sm:p-4">
            <div className="text-slate-400">Profit Factor &amp; Expectancy</div>
            <div className="mt-1 font-mono text-base font-semibold text-blue-400 tabular-nums flex flex-wrap items-baseline gap-x-2">
              <span>
                {result.profitFactor !== null
                  ? result.profitFactor.toFixed(2)
                  : result.wins > 0
                    ? '∞'
                    : '0.00'}
              </span>
              <span className="text-xs font-normal text-slate-400">
                {formatUsdSigned(result.expectancyUsd)}/trade ({result.avgRMultiple >= 0 ? '+' : ''}
                {result.avgRMultiple.toFixed(2)}R)
              </span>
            </div>
          </div>

          <div className="bg-[#0F1523] p-3.5 sm:p-4">
            <div className="text-slate-400">Max Peak-to-Trough Drawdown</div>
            <div className="mt-1 font-mono text-base font-semibold text-rose-400 tabular-nums flex flex-wrap items-baseline gap-x-2">
              <span>-{result.maxDrawdownPct.toFixed(2)}%</span>
              <span className="text-xs font-normal text-slate-400">
                (-${result.maxDrawdownUsd.toLocaleString(undefined, {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })})
              </span>
            </div>
          </div>
        </div>

        {/* Equity Curve & 6-Strategy Comparison Matrix */}
        <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80 border-b border-slate-800/80">
          {/* Equity Curve SVG */}
          <div className="lg:col-span-7 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-100">
                  Simulated Equity Trajectory · {strategyStyle}
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Next-bar open fills with spread, conservative SL-first ordering, and live compound sizing
                </p>
              </div>
              {activePoint && (
                <div className="text-right font-mono text-xs tabular-nums">
                  <div className="text-slate-100 font-semibold">
                    ${activePoint.equity.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {activePointTrade
                      ? `Trade #${activePointTrade.tradeNumber} · ${activePointTrade.direction} · ${formatUsdSigned(activePointTrade.pnlUsd)}`
                      : `Start · ${formatBarTimestamp(activePoint.time, selectedTf)}`}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-[#0B0F17] p-2">
              <svg
                data-testid="backtest-equity-chart"
                viewBox={`0 0 ${chartDims.width} ${chartDims.height}`}
                className="w-full h-56 select-none overflow-visible"
                role="img"
                aria-label={`Equity curve for ${strategyStyle} on ${selectedPair} ${selectedTf}`}
              >
                <defs>
                  <linearGradient id="bt-eq-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor={isPositive ? '#10B981' : '#F43F5E'}
                      stopOpacity="0.22"
                    />
                    <stop
                      offset="100%"
                      stopColor={isPositive ? '#10B981' : '#F43F5E'}
                      stopOpacity="0.01"
                    />
                  </linearGradient>
                </defs>

                {/* Horizontal Y Grid Lines */}
                {curveGeometry.yTicks.map((val, idx) => {
                  const y =
                    chartDims.padTop +
                    (idx / 2) *
                      (chartDims.height - chartDims.padTop - chartDims.padBottom);
                  return (
                    <g key={idx}>
                      <line
                        x1={chartDims.padLeft}
                        y1={y}
                        x2={chartDims.width - chartDims.padRight}
                        y2={y}
                        stroke="#1E293B"
                        strokeWidth="1"
                      />
                      <text
                        x={chartDims.padLeft - 8}
                        y={y + 4}
                        textAnchor="end"
                        fill="#94A3B8"
                        fontSize="10"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        ${Math.round(val).toLocaleString()}
                      </text>
                    </g>
                  );
                })}

                {/* Starting Equity Dashed Baseline */}
                <line
                  x1={chartDims.padLeft}
                  y1={curveGeometry.baselineY}
                  x2={chartDims.width - chartDims.padRight}
                  y2={curveGeometry.baselineY}
                  stroke="#475569"
                  strokeDasharray="4 4"
                  strokeWidth="1"
                />

                {/* Area Fill */}
                {curveGeometry.areaPath && (
                  <path d={curveGeometry.areaPath} fill="url(#bt-eq-grad)" />
                )}

                {/* Equity Line */}
                {curveGeometry.linePath && (
                  <path
                    d={curveGeometry.linePath}
                    fill="none"
                    stroke={isPositive ? '#10B981' : '#F43F5E'}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}

                {/* Trade Markers */}
                {curveGeometry.coords.map((pt, idx) => {
                  const trade = idx > 0 ? result.trades[idx - 1] : null;
                  const fill =
                    idx === 0
                      ? '#64748B'
                      : trade && trade.pnlUsd >= 0
                        ? '#10B981'
                        : '#F43F5E';
                  const isHovered = hoveredPointIdx === idx;
                  return (
                    <g key={pt.index}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isHovered ? 5.5 : 3.5}
                        fill={fill}
                        stroke="#0B0F17"
                        strokeWidth="1.5"
                      />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={12}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredPointIdx(idx)}
                        onMouseLeave={() => setHoveredPointIdx(null)}
                      />
                    </g>
                  );
                })}

                {/* X-axis Start / End Labels */}
                <text
                  x={chartDims.padLeft}
                  y={chartDims.height - 6}
                  textAnchor="start"
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  Start ({formatBarTimestamp(result.equityCurve[0]?.time ?? 0, selectedTf)})
                </text>
                <text
                  x={chartDims.width - chartDims.padRight}
                  y={chartDims.height - 6}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                >
                  End ({formatBarTimestamp(result.equityCurve[result.equityCurve.length - 1]?.time ?? 0, selectedTf)})
                </text>
              </svg>
            </div>
          </div>

          {/* 6-Strategy Comparison Matrix */}
          <div className="lg:col-span-5 flex flex-col">
            <div className="border-b border-slate-800/80 px-4 py-3.5 sm:px-5 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-100">
                  All-Strategy Benchmark ({selectedPair} · {selectedTf})
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Click any strategy row to inspect its curve &amp; trades
                </p>
              </div>
              <TrendingUp className="h-4 w-4 text-blue-400 shrink-0" aria-hidden="true" />
            </div>

            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800/80 bg-[#0F1523] text-slate-400">
                  <tr>
                    <th className="pl-4 pr-2 py-2 font-medium">Strategy</th>
                    <th className="px-2 py-2 font-medium text-right">Trades</th>
                    <th className="px-2 py-2 font-medium text-right">Win %</th>
                    <th className="px-2 py-2 font-medium text-right">Max DD</th>
                    <th className="pl-2 pr-4 py-2 font-medium text-right">Net P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {strategyComparison.map((row) => {
                    const selected = row.strategyStyle === strategyStyle;
                    const rowPos = row.netPnlUsd >= 0;
                    const isMandateStyle =
                      row.strategyStyle === agentConfig.strategyStyle;
                    return (
                      <tr
                        key={row.strategyStyle}
                        className={`transition-colors ${
                          selected
                            ? 'bg-blue-600/12'
                            : 'hover:bg-slate-800/35'
                        }`}
                      >
                        <td className="pl-4 pr-2 py-2.5">
                          <button
                            type="button"
                            onClick={() => setStrategyStyle(row.strategyStyle)}
                            aria-pressed={selected}
                            className="text-left w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
                          >
                            <div
                              className={`font-medium ${
                                selected ? 'text-blue-300' : 'text-slate-100'
                              }`}
                            >
                              {row.strategyStyle}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              PF{' '}
                              {row.profitFactor !== null
                                ? row.profitFactor.toFixed(2)
                                : row.wins > 0
                                  ? '∞'
                                  : '0.00'}
                              {isMandateStyle && (
                                <span className="text-emerald-400"> · Mandate</span>
                              )}
                            </div>
                          </button>
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {row.totalTrades}
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-slate-300">
                          {row.winRatePct.toFixed(0)}%
                        </td>
                        <td className="px-2 py-2.5 text-right font-mono tabular-nums text-rose-400">
                          -{row.maxDrawdownPct.toFixed(1)}%
                        </td>
                        <td
                          className={`pl-2 pr-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            rowPos ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatUsdSigned(row.netPnlUsd)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Simulated Trade Ledger */}
        <div>
          <div className="border-b border-slate-800/80 px-4 py-3 sm:px-5 flex flex-wrap items-center justify-between gap-2 bg-[#0F1523]">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                Simulated Trade Ledger ({result.trades.length})
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Every simulated execution produced by {strategyStyle} on {selectedPair} ({selectedTf})
              </p>
            </div>
          </div>

          {result.trades.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium text-slate-300">
                No {strategyStyle} triggers fired within this {result.candlesAnalyzed}-bar window
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Try another timeframe or inspect the highest-activity strategy from the benchmark table.
              </p>
              {bestStrategy && bestStrategy.totalTrades > 0 && bestStrategy.strategyStyle !== strategyStyle && (
                <button
                  type="button"
                  onClick={() => setStrategyStyle(bestStrategy.strategyStyle)}
                  className="mt-4 inline-flex items-center rounded-lg border border-slate-700 bg-[#0B0F17] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Switch to {bestStrategy.strategyStyle} ({bestStrategy.totalTrades} trades)
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800/80 bg-[#0F1523]/70 text-slate-400">
                  <tr>
                    <th className="pl-4 pr-2 py-2.5 font-medium whitespace-nowrap">#</th>
                    <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Direction &amp; Basis</th>
                    <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Entry Time</th>
                    <th className="px-2.5 py-2.5 font-medium text-right whitespace-nowrap">Entry</th>
                    <th className="px-2.5 py-2.5 font-medium text-right whitespace-nowrap">SL / TP</th>
                    <th className="px-2.5 py-2.5 font-medium text-right whitespace-nowrap">Exit</th>
                    <th className="px-2.5 py-2.5 font-medium text-right whitespace-nowrap">Lots</th>
                    <th className="px-2.5 py-2.5 font-medium whitespace-nowrap">Outcome</th>
                    <th className="px-2.5 py-2.5 font-medium text-right whitespace-nowrap">R-Mult</th>
                    <th className="pl-2.5 pr-4 py-2.5 font-medium text-right whitespace-nowrap">Net P&amp;L</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {result.trades.map((tr) => {
                    const isLong = tr.direction === 'LONG';
                    const isWin = tr.pnlUsd >= 0;
                    return (
                      <tr key={tr.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="pl-4 pr-2 py-2.5 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {tr.tradeNumber}
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <div
                            className={`font-semibold ${
                              isLong ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {tr.direction}
                          </div>
                          <div className="text-[11px] text-slate-400 max-w-[180px] truncate">
                            {tr.basis}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {formatBarTimestamp(tr.entryTime, selectedTf)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-slate-100 tabular-nums whitespace-nowrap">
                          {formatPrice(tr.entryPrice, spec.decimals)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                          <div>SL {formatPrice(tr.stopLoss, spec.decimals)}</div>
                          <div>TP {formatPrice(tr.takeProfit, spec.decimals)}</div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                          {formatPrice(tr.exitPrice, spec.decimals)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {tr.lots.toFixed(2)}
                        </td>
                        <td className="px-2.5 py-2.5 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              tr.outcome === 'Take Profit'
                                ? 'text-emerald-400'
                                : tr.outcome === 'Stop Loss'
                                  ? 'text-rose-400'
                                  : 'text-amber-300'
                            }`}
                          >
                            {tr.outcome}
                          </span>
                        </td>
                        <td
                          className={`px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                            tr.rMultiple >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {tr.rMultiple >= 0 ? '+' : ''}
                          {tr.rMultiple.toFixed(2)}R
                        </td>
                        <td
                          className={`pl-2.5 pr-4 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            isWin ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {formatUsdSigned(tr.pnlUsd)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
