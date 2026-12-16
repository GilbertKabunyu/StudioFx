import type {
  AgentStrategyStyle,
  Candle,
  PairSpec,
  PairSymbol,
  Timeframe,
  TradeDirection,
} from '../types/trading';
import {
  computeTechnicalSnapshot,
  getBidAsk,
  PAIR_SPECS,
  roundPrice,
} from './forexEngine';
import {
  calculatePips,
  calculateSuggestedLots,
  pipValuePerStandardLotUsd,
} from './riskMath';
import {
  analyzeMarketStructure,
  computeStructuralSetup,
} from './structureAnalysis';

export interface BacktestTrade {
  id: string;
  tradeNumber: number;
  pair: PairSymbol;
  direction: TradeDirection;
  entryBarIndex: number;
  exitBarIndex: number;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  lots: number;
  outcome: 'Take Profit' | 'Stop Loss' | 'End of Window';
  pnlUsd: number;
  pnlPips: number;
  rMultiple: number;
  basis: string;
}

export interface BacktestEquityPoint {
  index: number;
  time: number;
  equity: number;
  drawdownPct: number;
}

export interface BacktestResult {
  pair: PairSymbol;
  timeframe: Timeframe;
  strategyStyle: AgentStrategyStyle;
  candlesAnalyzed: number;
  startingBalance: number;
  endingEquity: number;
  netPnlUsd: number;
  returnPct: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number | null;
  expectancyUsd: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  avgRMultiple: number;
  equityCurve: BacktestEquityPoint[];
  trades: BacktestTrade[];
}

export interface BacktestParams {
  pair: PairSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  strategyStyle: AgentStrategyStyle;
  riskPerTradePct: number;
  minRiskReward: number;
  startingBalance?: number;
  gbpUsdRate?: number;
}

export const ALL_BACKTEST_STRATEGIES: AgentStrategyStyle[] = [
  'Smart Money Concept',
  'Price Action',
  'Candlestick Pattern',
  'Trend Following',
  'Mean Reversion',
  'Macro Catalyst',
];

function computeTradePnlUsd(
  spec: PairSpec,
  direction: TradeDirection,
  entryPrice: number,
  exitPrice: number,
  lots: number,
  gbpUsdRate: number
): { pnlUsd: number; pnlPips: number } {
  const pnlPips = calculatePips(spec, direction, entryPrice, exitPrice);
  if (spec.category === 'synthetic') {
    const diff =
      direction === 'LONG' ? exitPrice - entryPrice : entryPrice - exitPrice;
    return {
      pnlUsd: Number((diff * spec.contractMultiplier * lots).toFixed(2)),
      pnlPips,
    };
  }
  const pipVal = pipValuePerStandardLotUsd(spec, exitPrice, gbpUsdRate);
  return {
    pnlUsd: Number((pnlPips * pipVal * lots).toFixed(2)),
    pnlPips,
  };
}

interface BarAnalysisEntry {
  snap: ReturnType<typeof computeTechnicalSnapshot>;
  struct: ReturnType<typeof analyzeMarketStructure>;
}

function evaluateStrategyTrigger(
  strategyStyle: AgentStrategyStyle,
  candles: Candle[],
  barIndex: number,
  spec: PairSpec,
  minRiskReward: number,
  analysisCache?: Map<number, BarAnalysisEntry>
): {
  triggered: boolean;
  direction: TradeDirection;
  stopLoss: number;
  takeProfit: number;
  basis: string;
} {
  let cached = analysisCache?.get(barIndex);
  if (!cached) {
    const windowCandles = candles.slice(0, barIndex + 1);
    cached = {
      snap: computeTechnicalSnapshot(windowCandles, spec),
      struct: analyzeMarketStructure(windowCandles, spec),
    };
    analysisCache?.set(barIndex, cached);
  }
  const { snap, struct } = cached;
  const curBar = candles[barIndex];
  const setup = computeStructuralSetup(
    spec,
    curBar.close,
    snap,
    struct,
    { strategyStyle, minRiskReward }
  );

  let triggered = false;
  let direction = setup.direction;
  let stopLoss = setup.stopLoss;
  let takeProfit = setup.takeProfit;
  let basis = setup.entryBasis;

  if (strategyStyle === 'Smart Money Concept') {
    const hasSmcZone =
      struct.orderBlocks.length > 0 ||
      struct.fairValueGaps.length > 0 ||
      struct.liquiditySweep !== 'None';
    triggered = struct.marketStructure !== 'Consolidation' && hasSmcZone;
  } else if (strategyStyle === 'Price Action') {
    triggered =
      struct.marketStructure !== 'Consolidation' ||
      struct.liquiditySweep !== 'None';
  } else if (strategyStyle === 'Candlestick Pattern') {
    const pat = struct.latestPattern;
    if (pat && pat.barIndex === barIndex && pat.bias !== 'Neutral') {
      triggered = true;
      direction = pat.bias === 'Bullish' ? 'LONG' : 'SHORT';
      const { bid, ask } = getBidAsk(curBar.close, spec);
      const entry = direction === 'LONG' ? ask : bid;
      const minDist = Math.max(snap.atr14 * 1.1, spec.pipSize * 10);
      stopLoss =
        direction === 'LONG'
          ? roundPrice(Math.min(pat.suggestedStopLoss, entry - minDist), spec.decimals)
          : roundPrice(Math.max(pat.suggestedStopLoss, entry + minDist), spec.decimals);
      const dist = Math.abs(entry - stopLoss);
      takeProfit =
        direction === 'LONG'
          ? roundPrice(entry + dist * minRiskReward, spec.decimals)
          : roundPrice(entry - dist * minRiskReward, spec.decimals);
      basis = pat.name;
    }
  } else if (strategyStyle === 'Trend Following') {
    const bullPullback =
      snap.trend === 'Bullish' &&
      curBar.low <= snap.ema20 + snap.atr14 * 0.25 &&
      curBar.close > snap.ema20;
    const bearPullback =
      snap.trend === 'Bearish' &&
      curBar.high >= snap.ema20 - snap.atr14 * 0.25 &&
      curBar.close < snap.ema20;
    if (bullPullback || bearPullback) {
      triggered = true;
      direction = bullPullback ? 'LONG' : 'SHORT';
      const { bid, ask } = getBidAsk(curBar.close, spec);
      const entry = direction === 'LONG' ? ask : bid;
      const minDist = Math.max(snap.atr14 * 1.2, spec.pipSize * 10);
      stopLoss =
        direction === 'LONG'
          ? roundPrice(Math.min(struct.priceActionStopLong, entry - minDist), spec.decimals)
          : roundPrice(Math.max(struct.priceActionStopShort, entry + minDist), spec.decimals);
      const dist = Math.abs(entry - stopLoss);
      takeProfit =
        direction === 'LONG'
          ? roundPrice(entry + dist * minRiskReward, spec.decimals)
          : roundPrice(entry - dist * minRiskReward, spec.decimals);
      basis = `EMA20 Trend Pullback (${snap.trend})`;
    }
  } else if (strategyStyle === 'Mean Reversion') {
    if (snap.rsi14 <= 34 || snap.rsi14 >= 66) {
      triggered = true;
      direction = snap.rsi14 <= 34 ? 'LONG' : 'SHORT';
      const { bid, ask } = getBidAsk(curBar.close, spec);
      const entry = direction === 'LONG' ? ask : bid;
      const minDist = Math.max(snap.atr14 * 1.15, spec.pipSize * 10);
      stopLoss =
        direction === 'LONG'
          ? roundPrice(Math.min(snap.support - snap.atr14 * 0.3, entry - minDist), spec.decimals)
          : roundPrice(Math.max(snap.resistance + snap.atr14 * 0.3, entry + minDist), spec.decimals);
      const dist = Math.abs(entry - stopLoss);
      takeProfit =
        direction === 'LONG'
          ? roundPrice(entry + dist * minRiskReward, spec.decimals)
          : roundPrice(entry - dist * minRiskReward, spec.decimals);
      basis = `RSI(${snap.rsi14.toFixed(0)}) Mean Reversion`;
    }
  } else {
    // Macro Catalyst / Volatility Impulse
    const body = Math.abs(curBar.close - curBar.open);
    if (snap.trend !== 'Ranging' && body >= snap.atr14 * 0.9) {
      triggered = true;
      direction = curBar.close >= curBar.open ? 'LONG' : 'SHORT';
      const { bid, ask } = getBidAsk(curBar.close, spec);
      const entry = direction === 'LONG' ? ask : bid;
      const minDist = Math.max(snap.atr14 * 1.2, spec.pipSize * 10);
      stopLoss =
        direction === 'LONG'
          ? roundPrice(Math.min(struct.priceActionStopLong, entry - minDist), spec.decimals)
          : roundPrice(Math.max(struct.priceActionStopShort, entry + minDist), spec.decimals);
      const dist = Math.abs(entry - stopLoss);
      takeProfit =
        direction === 'LONG'
          ? roundPrice(entry + dist * minRiskReward, spec.decimals)
          : roundPrice(entry - dist * minRiskReward, spec.decimals);
      basis = 'Momentum Displacement';
    }
  }

  return { triggered, direction, stopLoss, takeProfit, basis };
}

function runStrategyBacktestInternal(
  params: BacktestParams,
  analysisCache?: Map<number, BarAnalysisEntry>
): BacktestResult {
  const {
    pair,
    timeframe,
    candles,
    strategyStyle,
    riskPerTradePct,
    minRiskReward,
    startingBalance = 10_000,
    gbpUsdRate = 1.2718,
  } = params;

  const spec = PAIR_SPECS[pair];
  const warmupBars = Math.min(36, Math.max(18, Math.floor(candles.length * 0.35)));
  const trades: BacktestTrade[] = [];

  let equity = startingBalance;
  let peakEquity = startingBalance;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;

  const firstTime = candles[Math.min(warmupBars, Math.max(0, candles.length - 1))]?.time ?? 0;
  const equityCurve: BacktestEquityPoint[] = [
    { index: 0, time: firstTime, equity: startingBalance, drawdownPct: 0 },
  ];

  let i = warmupBars;
  while (i < candles.length - 1) {
    const signal = evaluateStrategyTrigger(
      strategyStyle,
      candles,
      i,
      spec,
      minRiskReward,
      analysisCache
    );

    if (!signal.triggered) {
      i += 1;
      continue;
    }

    // Enter on next bar open (adjusted for bid/ask spread)
    const entryBarIndex = i + 1;
    const entryBar = candles[entryBarIndex];
    const { bid, ask } = getBidAsk(entryBar.open, spec);
    const entryPrice = signal.direction === 'LONG' ? ask : bid;

    // Ensure SL and TP sit on valid sides of actual fill price
    const minDist = spec.pipSize * 4;
    const stopLoss =
      signal.direction === 'LONG'
        ? roundPrice(Math.min(signal.stopLoss, entryPrice - minDist), spec.decimals)
        : roundPrice(Math.max(signal.stopLoss, entryPrice + minDist), spec.decimals);
    const slDist = Math.abs(entryPrice - stopLoss);
    const takeProfit =
      signal.direction === 'LONG'
        ? roundPrice(
            Math.max(signal.takeProfit, entryPrice + slDist * minRiskReward),
            spec.decimals
          )
        : roundPrice(
            Math.min(signal.takeProfit, entryPrice - slDist * minRiskReward),
            spec.decimals
          );

    const lots = calculateSuggestedLots(
      Math.max(100, equity),
      riskPerTradePct,
      entryPrice,
      stopLoss,
      spec,
      gbpUsdRate
    );

    let exitBarIndex = candles.length - 1;
    let exitPrice = candles[exitBarIndex].close;
    let outcome: BacktestTrade['outcome'] = 'End of Window';

    const spreadHalf = (spec.spreadPips * spec.pipSize) / 2;
    for (let j = entryBarIndex; j < candles.length; j++) {
      const bar = candles[j];
      if (signal.direction === 'LONG') {
        const barBidLow = bar.low - spreadHalf;
        const barBidHigh = bar.high - spreadHalf;
        // Conservative ordering: Stop Loss checked before Take Profit on same bar
        if (barBidLow <= stopLoss) {
          exitBarIndex = j;
          exitPrice = stopLoss;
          outcome = 'Stop Loss';
          break;
        }
        if (barBidHigh >= takeProfit) {
          exitBarIndex = j;
          exitPrice = takeProfit;
          outcome = 'Take Profit';
          break;
        }
      } else {
        const barAskHigh = bar.high + spreadHalf;
        const barAskLow = bar.low + spreadHalf;
        if (barAskHigh >= stopLoss) {
          exitBarIndex = j;
          exitPrice = stopLoss;
          outcome = 'Stop Loss';
          break;
        }
        if (barAskLow <= takeProfit) {
          exitBarIndex = j;
          exitPrice = takeProfit;
          outcome = 'Take Profit';
          break;
        }
      }
    }

    const { pnlUsd, pnlPips } = computeTradePnlUsd(
      spec,
      signal.direction,
      entryPrice,
      exitPrice,
      lots,
      gbpUsdRate
    );

    const riskPriceDist = Math.abs(entryPrice - stopLoss);
    const actualMove =
      signal.direction === 'LONG'
        ? exitPrice - entryPrice
        : entryPrice - exitPrice;
    const rMultiple =
      riskPriceDist > 0 ? Number((actualMove / riskPriceDist).toFixed(2)) : 0;

    equity = Math.max(0, Number((equity + pnlUsd).toFixed(2)));
    if (equity > peakEquity) {
      peakEquity = equity;
    }
    const ddUsd = Number((peakEquity - equity).toFixed(2));
    const ddPct =
      peakEquity > 0 ? Number(((ddUsd / peakEquity) * 100).toFixed(2)) : 0;
    if (ddUsd > maxDrawdownUsd) maxDrawdownUsd = ddUsd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const tradeNumber = trades.length + 1;
    trades.push({
      id: `bt-${tradeNumber}-${entryBar.time}`,
      tradeNumber,
      pair,
      direction: signal.direction,
      entryBarIndex,
      exitBarIndex,
      entryTime: entryBar.time,
      exitTime: candles[exitBarIndex].time,
      entryPrice,
      exitPrice,
      stopLoss,
      takeProfit,
      lots,
      outcome,
      pnlUsd,
      pnlPips,
      rMultiple,
      basis: signal.basis,
    });

    equityCurve.push({
      index: tradeNumber,
      time: candles[exitBarIndex].time,
      equity,
      drawdownPct: ddPct,
    });

    // Advance past exit bar (cooldown 1 bar)
    i = exitBarIndex + 1;
  }

  const wins = trades.filter((t) => t.pnlUsd > 0).length;
  const losses = trades.filter((t) => t.pnlUsd < 0).length;
  const totalTrades = trades.length;
  const netPnlUsd = Number((equity - startingBalance).toFixed(2));
  const returnPct =
    startingBalance > 0
      ? Number(((netPnlUsd / startingBalance) * 100).toFixed(2))
      : 0;
  const winRatePct =
    totalTrades > 0 ? Number(((wins / totalTrades) * 100).toFixed(1)) : 0;

  const grossProfit = trades
    .filter((t) => t.pnlUsd > 0)
    .reduce((sum, t) => sum + t.pnlUsd, 0);
  const grossLoss = trades
    .filter((t) => t.pnlUsd < 0)
    .reduce((sum, t) => sum + Math.abs(t.pnlUsd), 0);
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : null;

  const expectancyUsd =
    totalTrades > 0 ? Number((netPnlUsd / totalTrades).toFixed(2)) : 0;
  const avgRMultiple =
    totalTrades > 0
      ? Number(
          (
            trades.reduce((sum, t) => sum + t.rMultiple, 0) / totalTrades
          ).toFixed(2)
        )
      : 0;

  return {
    pair,
    timeframe,
    strategyStyle,
    candlesAnalyzed: candles.length,
    startingBalance,
    endingEquity: equity,
    netPnlUsd,
    returnPct,
    totalTrades,
    wins,
    losses,
    winRatePct,
    profitFactor,
    expectancyUsd,
    maxDrawdownUsd,
    maxDrawdownPct,
    avgRMultiple,
    equityCurve,
    trades,
  };
}

export function runStrategyBacktest(params: BacktestParams): BacktestResult {
  return runStrategyBacktestInternal(params);
}

export function compareStrategiesOnCandles(
  params: Omit<BacktestParams, 'strategyStyle'>
): BacktestResult[] {
  const sharedBarCache = new Map<number, BarAnalysisEntry>();
  return ALL_BACKTEST_STRATEGIES.map((strategyStyle) =>
    runStrategyBacktestInternal({ ...params, strategyStyle }, sharedBarCache)
  ).sort((a, b) => b.netPnlUsd - a.netPnlUsd);
}
