import { useMemo, useState } from 'react';
import { ArrowUpRight, RefreshCw, Search, Sparkles } from 'lucide-react';
import type {
  AgentConfig,
  AgentStrategyStyle,
  Candle,
  PairSymbol,
  Timeframe,
} from '../types/trading';
import { ALL_BACKTEST_STRATEGIES } from '../utils/backtester';
import { formatPrice, TIMEFRAME_SECONDS } from '../utils/forexEngine';
import {
  scanMultiTimeframeMarket,
  type MtfScanRow,
  type ScannerStrategyMode,
} from '../utils/mtfScanner';

interface ScannerViewProps {
  candleBook: Record<PairSymbol, Record<Timeframe, Candle[]>>;
  agentConfig: AgentConfig;
  accountEquity: number;
  gbpUsdRate: number;
  isSyncingTimeframes: boolean;
  onSyncTimeframes: (htf: Timeframe, ltf: Timeframe) => void;
  onOpenChart: (pair: PairSymbol, timeframe: Timeframe) => void;
  onAnalyzeSetup: (pair: PairSymbol, timeframe: Timeframe) => void;
  onOpenBacktest: (
    pair: PairSymbol,
    timeframe: Timeframe,
    strategyStyle: AgentStrategyStyle
  ) => void;
}

type MarketFilter = 'all' | 'forex' | 'synthetic';
type AlignmentFilter = 'all' | 'aligned' | 'bullish' | 'bearish';
type SortMode = 'confluence' | 'winProb' | 'pair' | 'change' | 'rsi';

const HTF_OPTIONS: Timeframe[] = ['1D', '4H', '1H', '30m'];
const LTF_OPTIONS: Timeframe[] = ['1m', '5m', '15m', '30m', '1H'];

export function ScannerView({
  candleBook,
  agentConfig,
  accountEquity,
  gbpUsdRate,
  isSyncingTimeframes,
  onSyncTimeframes,
  onOpenChart,
  onAnalyzeSetup,
  onOpenBacktest,
}: ScannerViewProps) {
  const [htf, setHtf] = useState<Timeframe>('4H');
  const [ltf, setLtf] = useState<Timeframe>('15m');
  const [strategyMode, setStrategyMode] = useState<ScannerStrategyMode>('best');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('all');
  const [alignmentFilter, setAlignmentFilter] =
    useState<AlignmentFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('confluence');
  const [searchQuery, setSearchQuery] = useState('');

  const { rows, summary } = useMemo(
    () =>
      scanMultiTimeframeMarket(candleBook, htf, ltf, agentConfig, {
        strategyMode,
        startingBalance: accountEquity,
        gbpUsdRate,
      }),
    [candleBook, htf, ltf, agentConfig, strategyMode, accountEquity, gbpUsdRate]
  );

  const handleChangeHtf = (nextHtf: Timeframe) => {
    setHtf(nextHtf);
    if (TIMEFRAME_SECONDS[nextHtf] <= TIMEFRAME_SECONDS[ltf]) {
      const lower =
        [...LTF_OPTIONS]
          .reverse()
          .find((tf) => TIMEFRAME_SECONDS[tf] < TIMEFRAME_SECONDS[nextHtf]) ??
        '1m';
      setLtf(lower);
    }
  };

  const handleChangeLtf = (nextLtf: Timeframe) => {
    setLtf(nextLtf);
    if (TIMEFRAME_SECONDS[htf] <= TIMEFRAME_SECONDS[nextLtf]) {
      const higher =
        HTF_OPTIONS.find(
          (tf) => TIMEFRAME_SECONDS[tf] > TIMEFRAME_SECONDS[nextLtf]
        ) ?? '1D';
      setHtf(higher);
    }
  };

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (marketFilter !== 'all' && row.category !== marketFilter) {
        return false;
      }
      if (
        alignmentFilter === 'aligned' &&
        row.alignment !== 'Aligned Bullish' &&
        row.alignment !== 'Aligned Bearish'
      ) {
        return false;
      }
      if (
        alignmentFilter === 'bullish' &&
        row.alignment !== 'Aligned Bullish'
      ) {
        return false;
      }
      if (
        alignmentFilter === 'bearish' &&
        row.alignment !== 'Aligned Bearish'
      ) {
        return false;
      }
      if (
        q &&
        !row.pair.toLowerCase().includes(q) &&
        !row.name.toLowerCase().includes(q) &&
        !row.selectedStrategy.strategyStyle.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    if (sortMode === 'winProb') {
      return [...list].sort((a, b) => {
        const aHas = a.selectedStrategy.totalTrades > 0 ? 1 : 0;
        const bHas = b.selectedStrategy.totalTrades > 0 ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        if (b.selectedStrategy.winRatePct !== a.selectedStrategy.winRatePct) {
          return b.selectedStrategy.winRatePct - a.selectedStrategy.winRatePct;
        }
        if (b.selectedStrategy.netPnlUsd !== a.selectedStrategy.netPnlUsd) {
          return b.selectedStrategy.netPnlUsd - a.selectedStrategy.netPnlUsd;
        }
        return b.matchedFactors - a.matchedFactors;
      });
    }
    if (sortMode === 'pair') {
      return [...list].sort((a, b) => a.pair.localeCompare(b.pair));
    }
    if (sortMode === 'change') {
      return [...list].sort(
        (a, b) => Math.abs(b.changePct24h) - Math.abs(a.changePct24h)
      );
    }
    if (sortMode === 'rsi') {
      return [...list].sort((a, b) => b.ltfRsi - a.ltfRsi);
    }
    return list;
  }, [rows, marketFilter, alignmentFilter, searchQuery, sortMode]);

  const handleResetFilters = () => {
    setMarketFilter('all');
    setAlignmentFilter('all');
    setSearchQuery('');
    setSortMode('confluence');
    setStrategyMode('best');
  };

  const renderAlignmentLabel = (row: MtfScanRow) => {
    if (row.alignment === 'Aligned Bullish') {
      return <span className="text-emerald-400 font-medium">Bullish Aligned</span>;
    }
    if (row.alignment === 'Aligned Bearish') {
      return <span className="text-rose-400 font-medium">Bearish Aligned</span>;
    }
    if (row.alignment === 'Counter-Trend') {
      return <span className="text-amber-400 font-medium">Counter-Trend</span>;
    }
    return <span className="text-slate-400">Ranging</span>;
  };

  return (
    <section
      aria-label="Multi-timeframe confluence scanner"
      className="border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-4 py-3.5 sm:px-5">
        <div>
          <h1 className="font-display text-base font-semibold text-slate-100">
            Multi-Timeframe &amp; Strategy Win-Rate Scanner
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Live {htf}/{ltf} structural alignment paired with walk-forward strategy win probability matching the Backtester across {summary.totalPairs} pairs
          </p>
        </div>

        <button
          type="button"
          onClick={() => onSyncTimeframes(htf, ltf)}
          disabled={isSyncingTimeframes}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0B0F17] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 text-blue-400 ${
              isSyncingTimeframes ? 'animate-spin' : ''
            }`}
            aria-hidden="true"
          />
          <span>
            {isSyncingTimeframes
              ? `Syncing ${htf} & ${ltf}...`
              : `Sync ${htf} & ${ltf} Feeds`}
          </span>
        </button>
      </div>

      {/* 4-column Summary Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/80 border-b border-slate-800/80 bg-[#0F1523] text-xs">
        <div className="p-4">
          <div className="text-slate-400">Instruments Scanned</div>
          <div
            data-testid="scanner-total-count"
            className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums"
          >
            {summary.totalPairs}
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">HTF / LTF Aligned</div>
          <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              data-testid="scanner-aligned-count"
              className="text-base font-semibold text-blue-400"
            >
              {summary.alignedCount}
            </span>
            <span className="text-[11px] text-slate-400">
              {summary.bullishCount} Bull · {summary.bearishCount} Bear
            </span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">High Win Prob (≥60%)</div>
          <div
            data-testid="scanner-high-win-count"
            className="mt-1 font-mono text-base font-semibold text-emerald-400 tabular-nums"
          >
            {summary.highWinProbCount}
            <span className="ml-1.5 text-[11px] font-normal text-slate-400">
              {strategyMode === 'best' ? 'best strategy' : strategyMode}
            </span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-slate-400">Top Strategy Edge</div>
          {summary.topEdge ? (
            <div
              data-testid="scanner-top-edge"
              className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums truncate"
            >
              <span className="text-base font-semibold text-emerald-400">
                {summary.topEdge.winRatePct.toFixed(0)}%
              </span>
              <span className="text-xs font-semibold text-slate-200">
                {summary.topEdge.pair}
              </span>
              <span className="text-[11px] text-slate-400 truncate">
                · {summary.topEdge.strategyStyle} ({summary.topEdge.wins}/
                {summary.topEdge.totalTrades})
              </span>
            </div>
          ) : (
            <div className="mt-1 font-mono text-sm text-slate-500">—</div>
          )}
        </div>
      </div>

      {/* Interactive Filter & Timeframe Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3 sm:px-5 bg-[#0B0F17]/60">
        <div className="flex flex-wrap items-center gap-3">
          {/* Market Filter */}
          <div
            role="group"
            aria-label="Filter scanner by market"
            className="inline-flex items-center gap-1 rounded-lg bg-[#0B0F17] p-0.5 border border-slate-800"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'forex', label: 'FX' },
                { id: 'synthetic', label: 'Deriv' },
              ] as const
            ).map((tab) => {
              const active = marketFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setMarketFilter(tab.id)}
                  aria-pressed={active}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Alignment Filter */}
          <div
            role="group"
            aria-label="Filter scanner by alignment"
            className="inline-flex items-center gap-1 rounded-lg bg-[#0B0F17] p-0.5 border border-slate-800"
          >
            {(
              [
                { id: 'all', label: 'All Setups' },
                { id: 'aligned', label: 'Aligned Only' },
                { id: 'bullish', label: 'Bullish' },
                { id: 'bearish', label: 'Bearish' },
              ] as const
            ).map((tab) => {
              const active = alignmentFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setAlignmentFilter(tab.id)}
                  aria-pressed={active}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Strategy Win-Probability Mode */}
          <label className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Strategy</span>
            <select
              aria-label="Scanner strategy mode"
              data-testid="scanner-strategy-select"
              value={strategyMode}
              onChange={(e) =>
                setStrategyMode(e.target.value as ScannerStrategyMode)
              }
              className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="best">Best Strategy (Auto)</option>
              {ALL_BACKTEST_STRATEGIES.map((s) => (
                <option key={s} value={s}>
                  {s === agentConfig.strategyStyle ? `${s} (Mandate)` : s}
                </option>
              ))}
            </select>
          </label>

          {/* HTF / LTF Selectors */}
          <div className="flex items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-slate-400">
              <span>HTF</span>
              <select
                aria-label="Higher timeframe"
                value={htf}
                onChange={(e) => handleChangeHtf(e.target.value as Timeframe)}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {HTF_OPTIONS.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-slate-400">
              <span>LTF</span>
              <select
                aria-label="Lower timeframe"
                value={ltf}
                onChange={(e) => handleChangeLtf(e.target.value as Timeframe)}
                className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                {LTF_OPTIONS.map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Sort</span>
            <select
              aria-label="Sort scanner rows"
              data-testid="scanner-sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="confluence">Confluence</option>
              <option value="winProb">Win Prob %</option>
              <option value="change">24h Move</option>
              <option value="rsi">RSI (14)</option>
              <option value="pair">Pair Name</option>
            </select>
          </label>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter pair or strategy..."
              aria-label="Search pairs in scanner"
              className="w-40 sm:w-48 rounded-lg border border-slate-800 bg-[#0B0F17] pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Scanner Data Grid */}
      {filteredRows.length === 0 ? (
        <div className="px-4 py-12 text-center">
          <p className="text-sm font-medium text-slate-300">
            No instruments match the current scanner filters
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Adjust the market category, alignment filter, or search query to view available setups.
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-4 inline-flex items-center rounded-lg border border-slate-700 bg-[#0B0F17] px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 bg-[#0F1523] text-slate-400">
              <tr>
                <th className="pl-4 pr-2 py-2.5 font-medium whitespace-nowrap">Instrument</th>
                <th className="px-2 py-2.5 font-medium text-right whitespace-nowrap">Price</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">{htf} Bias</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">{ltf} Entry</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Strategy Win %</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Confluence Drivers</th>
                <th className="px-2 py-2.5 font-medium text-right whitespace-nowrap">Setup ({agentConfig.minRiskReward}:1)</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Alignment</th>
                <th className="pl-2 pr-4 py-2.5 font-medium text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredRows.map((row) => {
                const isUp = row.changePct24h >= 0;
                const isLong = row.setup.direction === 'LONG';
                const st = row.selectedStrategy;
                const hasTrades = st.totalTrades > 0;
                const winColor = !hasTrades
                  ? 'text-slate-500'
                  : st.winRatePct >= 55
                    ? 'text-emerald-400'
                    : st.winRatePct >= 40
                      ? 'text-amber-300'
                      : 'text-rose-400';

                return (
                  <tr
                    key={row.pair}
                    className="hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="pl-4 pr-2 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenChart(row.pair, ltf)}
                        className="text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
                      >
                        <div className="font-semibold text-slate-100 group-hover:text-blue-400 transition-colors">
                          {row.pair}
                        </div>
                        <div className="text-[11px] text-slate-400 max-w-[130px] truncate">
                          {row.category === 'synthetic' ? 'Deriv' : 'FX'}
                          <span aria-hidden="true"> · </span>
                          {row.name}
                        </div>
                      </button>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-slate-100 font-medium">
                        {formatPrice(row.price, row.decimals)}
                      </div>
                      <div
                        className={`text-[11px] ${
                          isUp ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {isUp ? '+' : ''}
                        {row.changePct24h.toFixed(2)}%
                      </div>
                    </td>

                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <div
                        className={`font-medium ${
                          row.htfBias === 'Bullish'
                            ? 'text-emerald-400'
                            : row.htfBias === 'Bearish'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.htfBias}
                      </div>
                      <div className="text-[11px] text-slate-400 max-w-[120px] truncate">
                        {row.htfStructure}
                      </div>
                    </td>

                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <div
                        className={`font-medium ${
                          row.ltfBias === 'Bullish'
                            ? 'text-emerald-400'
                            : row.ltfBias === 'Bearish'
                              ? 'text-rose-400'
                              : 'text-slate-400'
                        }`}
                      >
                        {row.ltfBias}
                        <span className="text-slate-500 font-normal"> · </span>
                        <span className="font-mono text-slate-300 tabular-nums">
                          RSI {row.ltfRsi.toFixed(0)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 max-w-[125px] truncate">
                        {row.ltfStructure}
                      </div>
                    </td>

                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        data-testid={`scanner-win-prob-${row.pair}`}
                        onClick={() =>
                          onOpenBacktest(row.pair, ltf, st.strategyStyle)
                        }
                        aria-label={`Inspect ${st.strategyStyle} backtest for ${row.pair} on ${ltf}`}
                        className="text-left group cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
                      >
                        <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                          <span className={`font-semibold ${winColor}`}>
                            {hasTrades ? `${st.winRatePct.toFixed(0)}%` : '—'}
                          </span>
                          {hasTrades ? (
                            <span className="text-[11px] text-slate-400">
                              {st.wins}/{st.totalTrades}
                              <span aria-hidden="true"> · </span>
                              PF{' '}
                              {st.profitFactor !== null
                                ? st.profitFactor.toFixed(1)
                                : st.wins > 0
                                  ? '∞'
                                  : '0.0'}
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-500">
                              0 triggers
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 group-hover:text-blue-400 transition-colors max-w-[160px] truncate">
                          {st.strategyStyle}
                        </div>
                      </button>
                    </td>

                    <td className="px-2 py-2.5 text-slate-300">
                      <div className="max-w-[165px] truncate text-xs">
                        {row.signals.map((sig, i) => (
                          <span key={sig}>
                            {i > 0 && (
                              <span className="text-slate-500" aria-hidden="true">
                                {' · '}
                              </span>
                            )}
                            <span>{sig}</span>
                          </span>
                        ))}
                      </div>
                    </td>

                    <td className="px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                      <div
                        className={`font-semibold ${
                          isLong ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {row.setup.direction}{' '}
                        {formatPrice(row.setup.entryPrice, row.decimals)}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        SL {formatPrice(row.setup.stopLoss, row.decimals)}
                        <span aria-hidden="true"> · </span>
                        TP {formatPrice(row.setup.takeProfit, row.decimals)}
                      </div>
                    </td>

                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <div>{renderAlignmentLabel(row)}</div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-400">
                        {row.matchedFactors}/{row.maxFactors} · {row.conviction}
                      </div>
                    </td>

                    <td className="pl-2 pr-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenChart(row.pair, ltf)}
                          aria-label={`Open ${row.pair} on ${ltf} chart`}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0B0F17] px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-blue-500/60 hover:text-blue-300 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <span>Chart</span>
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAnalyzeSetup(row.pair, ltf)}
                          aria-label={`Analyze ${row.pair} on ${ltf}`}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-600/90 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          <span>Analyze</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
