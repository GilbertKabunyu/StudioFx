import type {
  AgentConfig,
  AgentStrategyStyle,
  Candle,
  MarketCategory,
  PairSymbol,
  StructuralSetup,
  StructureAnalysis,
  TechnicalSnapshot,
  Timeframe,
} from '../types/trading';
import {
  ALL_BACKTEST_STRATEGIES,
  compareStrategiesOnCandles,
} from './backtester';
import {
  computeTechnicalSnapshot,
  PAIR_LIST,
  PAIR_SPECS,
  TIMEFRAME_SECONDS,
} from './forexEngine';
import {
  analyzeMarketStructure,
  computeStructuralSetup,
} from './structureAnalysis';

export type MtfBias = 'Bullish' | 'Bearish' | 'Neutral';
export type MtfAlignment =
  | 'Aligned Bullish'
  | 'Aligned Bearish'
  | 'Counter-Trend'
  | 'Ranging';
export type MtfConviction = 'High' | 'Moderate' | 'Low';
export type ScannerStrategyMode = 'best' | AgentStrategyStyle;

export interface StrategyWinStat {
  strategyStyle: AgentStrategyStyle;
  winRatePct: number;
  wins: number;
  totalTrades: number;
  profitFactor: number | null;
  netPnlUsd: number;
}

export interface MtfScanRow {
  pair: PairSymbol;
  name: string;
  category: MarketCategory;
  decimals: number;
  unitLabel: 'p' | 'pt';
  price: number;
  changePct24h: number;
  htf: Timeframe;
  ltf: Timeframe;
  htfBias: MtfBias;
  htfStructure: StructureAnalysis['marketStructure'];
  htfRsi: number;
  ltfBias: MtfBias;
  ltfStructure: StructureAnalysis['marketStructure'];
  ltfRsi: number;
  alignment: MtfAlignment;
  conviction: MtfConviction;
  matchedFactors: number;
  maxFactors: number;
  signals: string[];
  setup: StructuralSetup;
  hasOb: boolean;
  hasFvg: boolean;
  hasSweep: boolean;
  patternLabel: string | null;
  selectedStrategy: StrategyWinStat;
  strategyStats: StrategyWinStat[];
}

export interface MtfScanSummary {
  totalPairs: number;
  alignedCount: number;
  bullishCount: number;
  bearishCount: number;
  highConvictionCount: number;
  highWinProbCount: number;
  topEdge: {
    pair: PairSymbol;
    strategyStyle: AgentStrategyStyle;
    winRatePct: number;
    wins: number;
    totalTrades: number;
  } | null;
}

const strategyStatsCache = new Map<string, StrategyWinStat[]>();
const MAX_STRATEGY_CACHE_ENTRIES = 600;

function computeCachedStrategyStats(params: {
  pair: PairSymbol;
  ltf: Timeframe;
  ltfCandles: Candle[];
  riskPerTradePct: number;
  minRiskReward: number;
  startingBalance: number;
  gbpUsdRate: number;
}): StrategyWinStat[] {
  const {
    pair,
    ltf,
    ltfCandles,
    riskPerTradePct,
    minRiskReward,
    startingBalance,
    gbpUsdRate,
  } = params;

  if (ltfCandles.length < 22) {
    return ALL_BACKTEST_STRATEGIES.map((strategyStyle) => ({
      strategyStyle,
      winRatePct: 0,
      wins: 0,
      totalTrades: 0,
      profitFactor: null,
      netPnlUsd: 0,
    }));
  }

  const len = ltfCandles.length;
  const firstTime = ltfCandles[0]?.time ?? 0;
  const prevBar = ltfCandles[len - 2];
  const lastBar = ltfCandles[len - 1];
  const roundedBalance = Math.max(10, Math.round(startingBalance));
  const key = [
    pair,
    ltf,
    len,
    firstTime,
    prevBar?.time ?? 0,
    prevBar?.close ?? 0,
    lastBar?.time ?? 0,
    riskPerTradePct,
    minRiskReward,
    roundedBalance,
  ].join('|');

  const hit = strategyStatsCache.get(key);
  if (hit) return hit;

  const backtests = compareStrategiesOnCandles({
    pair,
    timeframe: ltf,
    candles: ltfCandles,
    riskPerTradePct,
    minRiskReward,
    startingBalance: roundedBalance,
    gbpUsdRate,
  });

  const stats: StrategyWinStat[] = backtests.map((b) => ({
    strategyStyle: b.strategyStyle,
    winRatePct: b.winRatePct,
    wins: b.wins,
    totalTrades: b.totalTrades,
    profitFactor: b.profitFactor,
    netPnlUsd: b.netPnlUsd,
  }));

  if (strategyStatsCache.size >= MAX_STRATEGY_CACHE_ENTRIES) {
    const oldestKey = strategyStatsCache.keys().next().value;
    if (oldestKey) strategyStatsCache.delete(oldestKey);
  }
  strategyStatsCache.set(key, stats);
  return stats;
}

export function pickScannerStrategyStat(
  stats: StrategyWinStat[],
  mode: ScannerStrategyMode
): StrategyWinStat {
  if (mode !== 'best') {
    const exact = stats.find((s) => s.strategyStyle === mode);
    if (exact) return exact;
  }

  const withMinSample = stats.filter((s) => s.totalTrades >= 2);
  const pool =
    withMinSample.length > 0
      ? withMinSample
      : stats.filter((s) => s.totalTrades >= 1);

  if (pool.length === 0) {
    return (
      stats[0] ?? {
        strategyStyle: 'Smart Money Concept',
        winRatePct: 0,
        wins: 0,
        totalTrades: 0,
        profitFactor: null,
        netPnlUsd: 0,
      }
    );
  }

  return [...pool].sort((a, b) => {
    if (b.winRatePct !== a.winRatePct) return b.winRatePct - a.winRatePct;
    if (b.netPnlUsd !== a.netPnlUsd) return b.netPnlUsd - a.netPnlUsd;
    return b.totalTrades - a.totalTrades;
  })[0];
}

export function deriveTimeframeBias(
  structure: StructureAnalysis,
  snapshot: TechnicalSnapshot
): MtfBias {
  if (structure.marketStructure.includes('Bullish')) return 'Bullish';
  if (structure.marketStructure.includes('Bearish')) return 'Bearish';
  if (snapshot.trend === 'Bullish') return 'Bullish';
  if (snapshot.trend === 'Bearish') return 'Bearish';
  return 'Neutral';
}

export function isValidHtfLtfPair(htf: Timeframe, ltf: Timeframe): boolean {
  return TIMEFRAME_SECONDS[htf] > TIMEFRAME_SECONDS[ltf];
}

export function scanMultiTimeframePair(
  pair: PairSymbol,
  htf: Timeframe,
  ltf: Timeframe,
  htfCandles: Candle[],
  ltfCandles: Candle[],
  agentConfig: Pick<AgentConfig, 'strategyStyle' | 'minRiskReward'> & {
    riskPerTradePct?: number;
  },
  options?: {
    strategyMode?: ScannerStrategyMode;
    startingBalance?: number;
    gbpUsdRate?: number;
  }
): MtfScanRow {
  const spec = PAIR_SPECS[pair];
  const htfSnap = computeTechnicalSnapshot(htfCandles, spec);
  const htfStruct = analyzeMarketStructure(htfCandles, spec);
  const ltfSnap = computeTechnicalSnapshot(ltfCandles, spec);
  const ltfStruct = analyzeMarketStructure(ltfCandles, spec);

  const midPrice =
    ltfCandles[ltfCandles.length - 1]?.close ??
    htfCandles[htfCandles.length - 1]?.close ??
    spec.basePrice;

  const htfBias = deriveTimeframeBias(htfStruct, htfSnap);
  const ltfBias = deriveTimeframeBias(ltfStruct, ltfSnap);

  let alignment: MtfAlignment = 'Ranging';
  if (htfBias === 'Bullish' && ltfBias === 'Bullish') {
    alignment = 'Aligned Bullish';
  } else if (htfBias === 'Bearish' && ltfBias === 'Bearish') {
    alignment = 'Aligned Bearish';
  } else if (
    (htfBias === 'Bullish' && ltfBias === 'Bearish') ||
    (htfBias === 'Bearish' && ltfBias === 'Bullish')
  ) {
    alignment = 'Counter-Trend';
  }

  const strategyMode: ScannerStrategyMode = options?.strategyMode ?? 'best';
  const strategyStats = computeCachedStrategyStats({
    pair,
    ltf,
    ltfCandles,
    riskPerTradePct: agentConfig.riskPerTradePct ?? 1.0,
    minRiskReward: agentConfig.minRiskReward,
    startingBalance: options?.startingBalance ?? 10_000,
    gbpUsdRate: options?.gbpUsdRate ?? 1.2718,
  });
  const selectedStrategy = pickScannerStrategyStat(strategyStats, strategyMode);

  const effectiveStyleForSetup =
    strategyMode === 'best'
      ? selectedStrategy.strategyStyle
      : strategyMode;

  const setup = computeStructuralSetup(
    spec,
    midPrice,
    ltfSnap,
    ltfStruct,
    {
      strategyStyle: effectiveStyleForSetup,
      minRiskReward: agentConfig.minRiskReward,
    }
  );

  const isBullSetup = setup.direction === 'LONG';
  const matchingOb = ltfStruct.orderBlocks.some((ob) =>
    isBullSetup ? ob.type === 'Bullish OB' : ob.type === 'Bearish OB'
  );
  const matchingFvg = ltfStruct.fairValueGaps.some((fvg) =>
    isBullSetup ? fvg.type === 'Bullish FVG' : fvg.type === 'Bearish FVG'
  );
  const matchingSweep = isBullSetup
    ? ltfStruct.liquiditySweep === 'Sell-Side Liquidity Swept'
    : ltfStruct.liquiditySweep === 'Buy-Side Liquidity Swept';

  const matchingPattern =
    ltfStruct.latestPattern &&
    ((isBullSetup && ltfStruct.latestPattern.bias === 'Bullish') ||
      (!isBullSetup && ltfStruct.latestPattern.bias === 'Bearish'))
      ? ltfStruct.latestPattern.name
      : null;

  const rsiInZone = isBullSetup
    ? ltfSnap.rsi14 >= 34 && ltfSnap.rsi14 <= 70
    : ltfSnap.rsi14 >= 30 && ltfSnap.rsi14 <= 66;

  const isAligned =
    alignment === 'Aligned Bullish' || alignment === 'Aligned Bearish';
  const ltfStructureConfirmed = isBullSetup
    ? ltfStruct.marketStructure.includes('Bullish')
    : ltfStruct.marketStructure.includes('Bearish');

  let matchedFactors = 0;
  if (isAligned) matchedFactors += 1;
  if (ltfStructureConfirmed) matchedFactors += 1;
  if (matchingOb || matchingFvg) matchedFactors += 1;
  if (matchingSweep || matchingPattern !== null) matchedFactors += 1;
  if (rsiInZone) matchedFactors += 1;

  let conviction: MtfConviction = 'Low';
  if (isAligned && matchedFactors >= 4) {
    conviction = 'High';
  } else if (matchedFactors >= 3 || (isAligned && matchedFactors >= 2)) {
    conviction = 'Moderate';
  }

  const signals: string[] = [];
  if (matchingOb) {
    signals.push(isBullSetup ? 'Bullish OB' : 'Bearish OB');
  }
  if (matchingFvg) {
    signals.push(isBullSetup ? 'Bullish FVG' : 'Bearish FVG');
  }
  if (matchingSweep) {
    signals.push(isBullSetup ? 'SSL Swept' : 'BSL Swept');
  }
  if (matchingPattern) {
    signals.push(matchingPattern);
  } else if (ltfStruct.latestPattern) {
    signals.push(ltfStruct.latestPattern.name);
  }
  if (signals.length === 0) {
    signals.push(ltfStruct.marketStructure);
  }

  return {
    pair,
    name: spec.name,
    category: spec.category,
    decimals: spec.decimals,
    unitLabel: spec.unitLabel,
    price: midPrice,
    changePct24h: ltfSnap.changePct24h,
    htf,
    ltf,
    htfBias,
    htfStructure: htfStruct.marketStructure,
    htfRsi: htfSnap.rsi14,
    ltfBias,
    ltfStructure: ltfStruct.marketStructure,
    ltfRsi: ltfSnap.rsi14,
    alignment,
    conviction,
    matchedFactors,
    maxFactors: 5,
    signals: signals.slice(0, 4),
    setup,
    hasOb: matchingOb,
    hasFvg: matchingFvg,
    hasSweep: matchingSweep,
    patternLabel: ltfStruct.latestPattern?.name ?? null,
    selectedStrategy,
    strategyStats,
  };
}

export function scanMultiTimeframeMarket(
  candleBook: Record<PairSymbol, Record<Timeframe, Candle[]>>,
  htf: Timeframe,
  ltf: Timeframe,
  agentConfig: Pick<AgentConfig, 'strategyStyle' | 'minRiskReward'> & {
    riskPerTradePct?: number;
  },
  options?: {
    strategyMode?: ScannerStrategyMode;
    startingBalance?: number;
    gbpUsdRate?: number;
  }
): { rows: MtfScanRow[]; summary: MtfScanSummary } {
  const rows = PAIR_LIST.map((pair) =>
    scanMultiTimeframePair(
      pair,
      htf,
      ltf,
      candleBook[pair][htf] ?? [],
      candleBook[pair][ltf] ?? [],
      agentConfig,
      options
    )
  );

  rows.sort((a, b) => {
    const alignRank = (r: MtfScanRow) =>
      r.alignment === 'Aligned Bullish' || r.alignment === 'Aligned Bearish'
        ? 2
        : r.alignment === 'Counter-Trend'
          ? 1
          : 0;
    const rankDiff = alignRank(b) - alignRank(a);
    if (rankDiff !== 0) return rankDiff;
    if (b.matchedFactors !== a.matchedFactors) {
      return b.matchedFactors - a.matchedFactors;
    }
    if (b.selectedStrategy.winRatePct !== a.selectedStrategy.winRatePct) {
      return b.selectedStrategy.winRatePct - a.selectedStrategy.winRatePct;
    }
    return Math.abs(b.changePct24h) - Math.abs(a.changePct24h);
  });

  const bullishCount = rows.filter(
    (r) => r.alignment === 'Aligned Bullish'
  ).length;
  const bearishCount = rows.filter(
    (r) => r.alignment === 'Aligned Bearish'
  ).length;
  const highConvictionCount = rows.filter(
    (r) => r.conviction === 'High'
  ).length;
  const withTrades = rows.filter((r) => r.selectedStrategy.totalTrades > 0);
  const highWinProbCount = withTrades.filter(
    (r) => r.selectedStrategy.winRatePct >= 60
  ).length;

  const topRow =
    [...withTrades].sort((a, b) => {
      if (b.selectedStrategy.winRatePct !== a.selectedStrategy.winRatePct) {
        return b.selectedStrategy.winRatePct - a.selectedStrategy.winRatePct;
      }
      if (b.selectedStrategy.totalTrades !== a.selectedStrategy.totalTrades) {
        return b.selectedStrategy.totalTrades - a.selectedStrategy.totalTrades;
      }
      return b.selectedStrategy.netPnlUsd - a.selectedStrategy.netPnlUsd;
    })[0] ?? null;

  return {
    rows,
    summary: {
      totalPairs: rows.length,
      alignedCount: bullishCount + bearishCount,
      bullishCount,
      bearishCount,
      highConvictionCount,
      highWinProbCount,
      topEdge: topRow
        ? {
            pair: topRow.pair,
            strategyStyle: topRow.selectedStrategy.strategyStyle,
            winRatePct: topRow.selectedStrategy.winRatePct,
            wins: topRow.selectedStrategy.wins,
            totalTrades: topRow.selectedStrategy.totalTrades,
          }
        : null,
    },
  };
}
