import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAIR_SPECS,
  SYNTHETIC_LIST,
  TIMEFRAME_SECONDS,
  calculateEMA,
  calculateRSI,
  computeTechnicalSnapshot,
  generateInitialCandles,
  getBidAsk,
} from './forexEngine';
import {
  calculatePips,
  calculatePositionPnl,
  calculateRequiredMarginUsd,
  calculateRiskReward,
  calculateSuggestedLots,
  checkStopAndTarget,
  computePortfolioMetrics,
  computeUpdatedPaperBalance,
  MAX_PAPER_BALANCE_USD,
  MIN_PAPER_BALANCE_USD,
  pipValuePerStandardLotUsd,
} from './riskMath';
import { resetTradingState } from './storage';
import {
  analyzeMarketStructure,
  computeStructuralSetup,
  detectCandlestickPatterns,
  detectOrderBlocksAndFVGs,
} from './structureAnalysis';
import {
  aggregateCandlesToTimeframe,
  parseDerivCandlesResponse,
  parseYahooChartResponse,
} from './marketFeed';
import {
  clampText,
  normalizeConfluenceModes,
  sanitizeFirestoreId,
} from './payloadSanitizers';
import {
  isValidHtfLtfPair,
  pickScannerStrategyStat,
  scanMultiTimeframeMarket,
  scanMultiTimeframePair,
} from './mtfScanner';
import { PAIR_LIST } from './forexEngine';
import {
  computeDragTradeMetrics,
  computeFibLevels,
  hitTestDrawing,
  hitTestSlTpLine,
  priceToY,
  timeToX,
  xToTime,
  yToPrice,
  type ChartDrawing,
  type ChartPlotBounds,
} from './chartDrawings';
import {
  ALL_BACKTEST_STRATEGIES,
  compareStrategiesOnCandles,
  runStrategyBacktest,
} from './backtester';
import {
  analyzeSyntheticRegime,
  classifySyntheticFamily,
  detectBoomCrashSpikes,
} from './syntheticRegime';
import {
  analyzeJournalCoachReport,
  computeDailyDrawdownStatus,
  DEFAULT_GUARDRAIL_CONFIG,
  getLocalDayKey,
  scoreClosedTradeAgainstMandate,
} from './journalCoach';
import type {
  AgentConfig,
  Candle,
  ClosedTrade,
  OpenPosition,
  Timeframe,
} from '../types/trading';

test('generateInitialCandles produces deterministic OHLC series aligned to basePrice for FX and Deriv synthetics', () => {
  const a = generateInitialCandles('EUR/USD', '1H', 60);
  const b = generateInitialCandles('EUR/USD', '1H', 60);
  assert.equal(a.length, 60);
  assert.deepEqual(a, b);
  assert.equal(a[a.length - 1].close, PAIR_SPECS['EUR/USD'].basePrice);

  const v75 = generateInitialCandles('V75', '1H', 60);
  assert.equal(v75[v75.length - 1].close, PAIR_SPECS['V75'].basePrice);

  const boom = generateInitialCandles('BOOM 1000', '15m', 60);
  assert.equal(boom[boom.length - 1].close, PAIR_SPECS['BOOM 1000'].basePrice);
  for (const c of [...a, ...v75, ...boom]) {
    assert.ok(c.high >= Math.max(c.open, c.close));
    assert.ok(c.low <= Math.min(c.open, c.close));
  }
});

test('getBidAsk applies exact spread in pips for 5-decimal, JPY, and synthetic pairs', () => {
  const eurBidAsk = getBidAsk(1.0842, PAIR_SPECS['EUR/USD']);
  assert.ok(Math.abs((eurBidAsk.ask - eurBidAsk.bid) / 0.0001 - 0.8) < 0.05);

  const jpyBidAsk = getBidAsk(151.64, PAIR_SPECS['USD/JPY']);
  assert.ok(Math.abs((jpyBidAsk.ask - jpyBidAsk.bid) / 0.01 - 0.9) < 0.05);

  const v100BidAsk = getBidAsk(1842.65, PAIR_SPECS['V100']);
  assert.ok(Math.abs((v100BidAsk.ask - v100BidAsk.bid) - 1.2) < 0.05);
});

test('RSI stays bounded between 0 and 100 and EMA tracks trend direction', () => {
  const upSeries = Array.from({ length: 30 }, (_, i) => 1.08 + i * 0.001);
  const rsi = calculateRSI(upSeries, 14);
  const ema = calculateEMA(upSeries, 10);
  assert.equal(rsi[rsi.length - 1], 100);
  assert.ok(ema[ema.length - 1] < upSeries[upSeries.length - 1]);

  const candles = generateInitialCandles('GBP/USD', '4H', 80);
  const snap = computeTechnicalSnapshot(candles, PAIR_SPECS['GBP/USD']);
  assert.ok(snap.rsi14 >= 0 && snap.rsi14 <= 100);
  assert.ok(snap.resistance >= snap.support);
});

test('pip value and PnL math match standard FX and Deriv synthetic conventions', () => {
  const eurSpec = PAIR_SPECS['EUR/USD'];
  assert.equal(pipValuePerStandardLotUsd(eurSpec, 1.0842), 10);
  assert.equal(calculatePips(eurSpec, 'LONG', 1.0800, 1.0850), 50);
  assert.equal(calculatePips(eurSpec, 'SHORT', 1.0850, 1.0800), 50);

  // Deriv V75: 0.01 lot * 1000 points gain = $10.00 profit
  const v75Spec = PAIR_SPECS['V75'];
  const v75Pos: OpenPosition = {
    id: 'syn-1',
    pair: 'V75',
    direction: 'LONG',
    lots: 0.01,
    entryPrice: 41000,
    stopLoss: 40500,
    takeProfit: 42000,
    openedAt: 1700000000000,
    marginUsed: 13.67,
    source: 'AI Agent',
  };
  const v75Mid = 42000 + (v75Spec.spreadPips * v75Spec.pipSize) / 2;
  const v75Pnl = calculatePositionPnl(v75Pos, v75Mid, v75Spec);
  assert.equal(v75Pnl.pnlPips, 1000);
  assert.equal(v75Pnl.pnlUsd, 10);
});

test('position sizing and risk-reward enforce guardrails for FX and V75 minLot', () => {
  const eurSpec = PAIR_SPECS['EUR/USD'];
  const lots = calculateSuggestedLots(100000, 1.0, 1.0850, 1.0800, eurSpec);
  assert.equal(lots, 2);

  // V75: $10,000 equity, 1% risk = $100 budget, 2000 pt stop -> 0.05 lots
  const v75Lots = calculateSuggestedLots(10000, 1.0, 368000, 366000, PAIR_SPECS['V75']);
  assert.equal(v75Lots, 0.05);

  const rr = calculateRiskReward('LONG', 1.0850, 1.0800, 1.0950);
  assert.equal(rr, 2);

  const margin = calculateRequiredMarginUsd(eurSpec, 1.0, 1.0842, 30);
  assert.equal(margin, 3614);
});

test('Candlestick patterns, SMC Order Blocks, and Fair Value Gaps detect correctly', () => {
  const eurSpec = PAIR_SPECS['EUR/USD'];
  const customCandles: Candle[] = [
    { time: 1000, open: 1.0850, high: 1.0860, low: 1.0830, close: 1.0832, volume: 1000 },
    { time: 4600, open: 1.0832, high: 1.0840, low: 1.0810, close: 1.0815, volume: 1200 },
    // Bullish pin bar with long lower wick and tight upper wick
    { time: 8200, open: 1.0816, high: 1.0822, low: 1.0770, close: 1.0820, volume: 1800 },
    // Strong bullish displacement leaving Bullish FVG (candle[1].high=1.0840 < candle[3].low=1.0855)
    { time: 11800, open: 1.0820, high: 1.0880, low: 1.0819, close: 1.0875, volume: 2400 },
    { time: 15400, open: 1.0875, high: 1.0910, low: 1.0855, close: 1.0905, volume: 2200 },
  ];

  const patterns = detectCandlestickPatterns(customCandles, eurSpec, 0.002);
  assert.ok(patterns.some((p) => p.name === 'Bullish Pin Bar'));
  const pin = patterns.find((p) => p.name === 'Bullish Pin Bar')!;
  assert.ok(pin.suggestedStopLoss < 1.0770);

  const { orderBlocks, fairValueGaps } = detectOrderBlocksAndFVGs(customCandles, eurSpec, 0.002);
  assert.ok(orderBlocks.some((ob) => ob.type === 'Bullish OB'));
  assert.ok(fairValueGaps.some((fvg) => fvg.type === 'Bullish FVG'));

  const structure = analyzeMarketStructure(
    generateInitialCandles('V75', '1H', 80),
    PAIR_SPECS['V75']
  );
  assert.ok(structure.swingHigh >= structure.swingLow);
  assert.ok(structure.priceActionStopLong < structure.priceActionStopShort);
});

test('checkStopAndTarget and computePortfolioMetrics behave accurately', () => {
  const pos: OpenPosition = {
    id: 'p2',
    pair: 'EUR/USD',
    direction: 'SHORT',
    lots: 0.5,
    entryPrice: 1.0850,
    stopLoss: 1.0880,
    takeProfit: 1.0790,
    openedAt: 1700000000000,
    marginUsed: 1807,
    source: 'AI Agent',
  };
  assert.equal(checkStopAndTarget(pos, 1.0785, 1.0789), 'Take Profit');
  assert.equal(checkStopAndTarget(pos, 1.0875, 1.0882), 'Stop Loss');
  assert.equal(checkStopAndTarget(pos, 1.0840, 1.0842), null);

  const metrics = computePortfolioMetrics(100000, [pos], [], {
    'XAU/USD': 3782.8,
    'EUR/USD': 1.0840,
    'GBP/USD': 1.2718,
    'USD/JPY': 151.64,
    'AUD/USD': 0.6548,
    'USD/CHF': 0.8836,
    'EUR/GBP': 0.8525,
    V10: 4969.763,
    V25: 2418.34,
    V50: 81.1583,
    V75: 368420.5,
    V100: 1842.65,
    'V10 (1s)': 9798.01,
    'V50 (1s)': 242740.11,
    'V75 (1s)': 6412.8,
    'V100 (1s)': 2370.7,
    'BOOM 300': 516.061,
    'BOOM 500': 5990.547,
    'BOOM 1000': 11248.35,
    'CRASH 300': 2157.026,
    'CRASH 500': 2858.917,
    'CRASH 1000': 6184.72,
    'STEP IDX': 8492.4,
    'JUMP 25': 121518.21,
    'JUMP 75': 94180.25,
    'JUMP 100': 24.81,
    'RANGE 100': 49891.0,
    'V15 (1s)': 14161.671,
    'V25 (1s)': 992941.27,
    'V30 (1s)': 7013.941,
    'V90 (1s)': 23386.375,
    'BOOM 600': 5544.94,
    'CRASH 600': 21536.096,
    'STEP 200': 11388.6,
    'STEP 500': 3825.0,
    'JUMP 10': 88481.56,
    'JUMP 50': 67674.97,
    'RANGE 200': 72178.0,
    'BULL IDX': 1180.7964,
    'BEAR IDX': 934.6084,
  });
  assert.equal(metrics.usedMargin, 1807);
  assert.ok(metrics.equity > 100000);
});

test('parseYahooChartResponse, 4H aggregation, and parseDerivCandlesResponse handle real feed payloads', () => {
  const mockYahoo = {
    chart: {
      result: [
        {
          meta: { regularMarketPrice: 1.0872, regularMarketTime: 1700010800 },
          timestamp: [1700000000, 1700003600, 1700007200, 1700010800],
          indicators: {
            quote: [
              {
                open: [1.084, 1.085, 1.086, 1.0865],
                high: [1.0855, 1.0865, 1.087, 1.0875],
                low: [1.0835, 1.0845, 1.0855, 1.086],
                close: [1.085, 1.086, 1.0865, 1.087],
                volume: [100, 200, 300, 400],
              },
            ],
          },
        },
      ],
    },
  };

  const parsed = parseYahooChartResponse(mockYahoo, 5);
  assert.equal(parsed.candles.length, 4);
  assert.equal(parsed.latestPrice, 1.0872);
  assert.equal(parsed.candles[3].close, 1.0872);

  const agg4h = aggregateCandlesToTimeframe(parsed.candles, '4H');
  assert.ok(agg4h.length >= 1 && agg4h.length <= 2);
  const firstBar = agg4h[0];
  assert.equal(firstBar.open, 1.084);

  const derivCandles = parseDerivCandlesResponse(
    [
      { epoch: 1700000000, open: '368000.1', high: '368500.5', low: '367900.0', close: '368420.5' },
      { epoch: 1700003600, open: 368420.5, high: 368900.0, low: 368300.0, close: 368800.25 },
    ],
    2
  );
  assert.equal(derivCandles.length, 2);
  assert.equal(derivCandles[1].close, 368800.25);
});

test('Gold (XAU/USD) contract math and computeStructuralSetup produce valid Entry and Stop Loss', () => {
  const goldSpec = PAIR_SPECS['XAU/USD'];
  assert.equal(pipValuePerStandardLotUsd(goldSpec, 3782.8), 10);
  const goldMargin = calculateRequiredMarginUsd(goldSpec, 0.1, 3782.8, 30);
  assert.ok(Math.abs(goldMargin - 1260.93) < 0.05);

  const goldCandles = generateInitialCandles('XAU/USD', '1H', 80);
  const snap = computeTechnicalSnapshot(goldCandles, goldSpec);
  const struct = analyzeMarketStructure(goldCandles, goldSpec);
  const setup = computeStructuralSetup(
    goldSpec,
    goldCandles[goldCandles.length - 1].close,
    snap,
    struct,
    { strategyStyle: 'Smart Money Concept', minRiskReward: 2.0 }
  );

  if (setup.direction === 'LONG') {
    assert.ok(setup.stopLoss < setup.entryPrice);
    assert.ok(setup.takeProfit > setup.entryPrice);
  } else {
    assert.ok(setup.stopLoss > setup.entryPrice);
    assert.ok(setup.takeProfit < setup.entryPrice);
  }
  assert.ok(setup.stopDistanceUnits > 0);
});

test('1m, 5m, and 30m timeframes produce exact step intervals and valid candles', () => {
  assert.equal(TIMEFRAME_SECONDS['1m'], 60);
  assert.equal(TIMEFRAME_SECONDS['5m'], 300);
  assert.equal(TIMEFRAME_SECONDS['30m'], 1800);

  for (const tf of ['1m', '5m', '30m'] as const) {
    const series = generateInitialCandles('XAU/USD', tf, 40);
    assert.equal(series.length, 40);
    assert.equal(series[1].time - series[0].time, TIMEFRAME_SECONDS[tf]);
  }
});

test('Firestore payload sanitizers enforce schema ID regex, length limits, and bounded lists', () => {
  const badId = 'pos/../../evil?id#' + 'x'.repeat(200);
  const safeId = sanitizeFirestoreId(badId, 'pos');
  assert.ok(safeId.length <= 128);
  assert.match(safeId, /^[a-zA-Z0-9_-]+$/);

  assert.equal(clampText('abcdef', 4), 'abcd');
  assert.equal(clampText(undefined, 10), '');

  const modes = normalizeConfluenceModes([
    'Price Action',
    'Price Action',
    'Smart Money Concept',
  ]);
  assert.deepEqual(modes, ['Price Action', 'Smart Money Concept']);
  assert.deepEqual(normalizeConfluenceModes([]), ['Smart Money Concept']);
});

test('All Deriv synthetic indices define valid specs, Deriv API codes, and deterministic OHLC candles', () => {
  assert.equal(SYNTHETIC_LIST.length, 33);
  for (const sym of SYNTHETIC_LIST) {
    const spec = PAIR_SPECS[sym];
    assert.ok(spec, `Missing PAIR_SPECS for ${sym}`);
    assert.equal(spec.category, 'synthetic');
    assert.ok(spec.derivSymbol && spec.derivSymbol.length >= 3);
    assert.ok(spec.basePrice > 0 && spec.minLot > 0 && spec.maxLot >= spec.minLot);

    const series = generateInitialCandles(sym, '15m', 48);
    assert.equal(series.length, 48);
    assert.equal(series[series.length - 1].close, spec.basePrice);
    for (const c of series) {
      assert.ok(c.high >= Math.max(c.open, c.close));
      assert.ok(c.low <= Math.min(c.open, c.close));
    }

    const { bid, ask } = getBidAsk(spec.basePrice, spec);
    assert.ok(ask > bid);
  }
});

test('Multi-timeframe scanner detects HTF/LTF bullish confluence and scans all instruments', () => {
  assert.equal(isValidHtfLtfPair('4H', '15m'), true);
  assert.equal(isValidHtfLtfPair('15m', '4H'), false);
  assert.equal(isValidHtfLtfPair('1H', '1H'), false);

  const makeBullTrendCandles = (stepSec: number, startPrice: number): Candle[] =>
    Array.from({ length: 60 }, (_, i) => {
      const base = startPrice + i * 0.0005 + (i % 5 === 0 ? -0.0004 : 0.0003);
      return {
        time: 1700000000 + i * stepSec,
        open: base - 0.0002,
        high: base + 0.0006,
        low: base - 0.0004,
        close: base + 0.0003,
        volume: 1200,
      };
    });

  const htfBull = makeBullTrendCandles(4 * 3600, 1.07);
  const ltfBull = makeBullTrendCandles(15 * 60, 1.09);

  const singleRow = scanMultiTimeframePair(
    'EUR/USD',
    '4H',
    '15m',
    htfBull,
    ltfBull,
    { strategyStyle: 'Smart Money Concept', minRiskReward: 2.0 }
  );
  assert.equal(singleRow.htfBias, 'Bullish');
  assert.equal(singleRow.ltfBias, 'Bullish');
  assert.equal(singleRow.alignment, 'Aligned Bullish');
  assert.equal(singleRow.setup.direction, 'LONG');
  assert.ok(singleRow.matchedFactors >= 2);
  assert.ok(singleRow.signals.length >= 1);

  const book = {} as Record<(typeof PAIR_LIST)[number], Record<Timeframe, Candle[]>>;
  const tfs: Timeframe[] = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];
  for (const pair of PAIR_LIST) {
    book[pair] = {} as Record<Timeframe, Candle[]>;
    for (const tf of tfs) {
      book[pair][tf] = generateInitialCandles(pair, tf, 60);
    }
  }

  const result = scanMultiTimeframeMarket(book, '4H', '15m', {
    strategyStyle: 'Smart Money Concept',
    minRiskReward: 2.0,
  });
  assert.equal(result.rows.length, PAIR_LIST.length);
  assert.equal(result.summary.totalPairs, PAIR_LIST.length);
  assert.equal(
    result.summary.alignedCount,
    result.summary.bullishCount + result.summary.bearishCount
  );
});

test('Chart coordinate transforms and Fibonacci levels round-trip accurately', () => {
  const candles = generateInitialCandles('EUR/USD', '1H', 64);
  const bounds: ChartPlotBounds = {
    padLeft: 12,
    padRight: 84,
    padTop: 14,
    priceAreaBottom: 310,
    width: 780,
    height: 430,
    minPrice: 1.075,
    maxPrice: 1.095,
    candleCount: 64,
  };

  const y = priceToY(1.085, bounds);
  assert.ok(Math.abs(y - (14 + (310 - 14) / 2)) < 0.01);
  assert.equal(yToPrice(y, bounds, 5), 1.085);

  const targetTime = candles[20].time;
  const x = timeToX(targetTime, candles, bounds);
  const roundTripTime = xToTime(x, candles, bounds);
  assert.ok(Math.abs(roundTripTime - targetTime) <= 60);

  const fibs = computeFibLevels(1.08, 1.09, 5);
  assert.equal(fibs.length, 7);
  assert.equal(fibs[0].price, 1.09); // 0%
  assert.equal(fibs[3].price, 1.085); // 50%
  assert.equal(fibs[4].price, 1.08382); // 61.8%
  assert.equal(fibs[6].price, 1.08); // 100%
});

test('computeDragTradeMetrics enforces directional guardrails and computes FX/Synthetic risk & lots', () => {
  // FX LONG: $100,000 equity, 1% risk = $1,000 budget, 50 pip stop -> 2.00 lots, -$1000 risk, +$2000 reward
  const fxLong = computeDragTradeMetrics({
    spec: PAIR_SPECS['EUR/USD'],
    direction: 'LONG',
    entryPrice: 1.085,
    stopLoss: 1.08,
    takeProfit: 1.095,
    accountEquity: 100000,
    riskPerTradePct: 1.0,
  });
  assert.equal(fxLong.slPips, 50);
  assert.equal(fxLong.tpPips, 100);
  assert.equal(fxLong.riskReward, 2);
  assert.equal(fxLong.suggestedLots, 2);
  assert.equal(fxLong.riskUsd, 1000);
  assert.equal(fxLong.rewardUsd, 2000);

  // Guardrail clamping when user drags LONG SL above entry or SHORT SL below entry
  const clampedLong = computeDragTradeMetrics({
    spec: PAIR_SPECS['EUR/USD'],
    direction: 'LONG',
    entryPrice: 1.085,
    stopLoss: 1.087, // invalid above entry
    takeProfit: 1.082, // invalid below entry
    accountEquity: 100000,
    riskPerTradePct: 1.0,
  });
  assert.ok(clampedLong.stopLoss < 1.085);
  assert.ok(clampedLong.takeProfit > 1.085);

  // Deriv Synthetic V75 SHORT: $10,000 equity, 1% risk = $100 budget, 2000 pt stop -> 0.05 lots
  const synShort = computeDragTradeMetrics({
    spec: PAIR_SPECS['V75'],
    direction: 'SHORT',
    entryPrice: 368000,
    stopLoss: 370000,
    takeProfit: 364000,
    accountEquity: 10000,
    riskPerTradePct: 1.0,
  });
  assert.equal(synShort.suggestedLots, 0.05);
  assert.equal(synShort.riskReward, 2);
  assert.equal(synShort.riskUsd, 100);
  assert.equal(synShort.rewardUsd, 200);
});

test('hitTestSlTpLine and hitTestDrawing detect SL/TP handles and drawn shapes accurately', () => {
  const candles = generateInitialCandles('EUR/USD', '1H', 64);
  const bounds: ChartPlotBounds = {
    padLeft: 12,
    padRight: 84,
    padTop: 14,
    priceAreaBottom: 310,
    width: 780,
    height: 430,
    minPrice: 1.075,
    maxPrice: 1.095,
    candleCount: 64,
  };

  const slY = priceToY(1.08, bounds);
  const tpY = priceToY(1.09, bounds);
  assert.equal(hitTestSlTpLine(200, slY + 3, 1.08, 1.09, bounds), 'sl');
  assert.equal(hitTestSlTpLine(200, tpY - 4, 1.08, 1.09, bounds), 'tp');
  assert.equal(hitTestSlTpLine(200, priceToY(1.085, bounds), 1.08, 1.09, bounds), null);

  const drawings: ChartDrawing[] = [
    { id: 'h-1', pair: 'EUR/USD', type: 'hline', price: 1.082, createdAt: 1 },
    {
      id: 't-1',
      pair: 'EUR/USD',
      type: 'trendline',
      p1: { time: candles[10].time, price: 1.08 },
      p2: { time: candles[30].time, price: 1.088 },
      createdAt: 2,
    },
    {
      id: 'f-1',
      pair: 'EUR/USD',
      type: 'fib',
      p1: { time: candles[35].time, price: 1.078 },
      p2: { time: candles[55].time, price: 1.092 },
      createdAt: 3,
    },
  ];

  assert.equal(
    hitTestDrawing(150, priceToY(1.082, bounds) + 2, drawings, candles, bounds, 5),
    'h-1'
  );
  const midTrendX = timeToX(candles[20].time, candles, bounds);
  const midTrendY = priceToY(1.084, bounds);
  assert.equal(
    hitTestDrawing(midTrendX, midTrendY, drawings, candles, bounds, 5),
    't-1'
  );
  const fib50X = timeToX(candles[45].time, candles, bounds);
  const fib50Y = priceToY(1.085, bounds);
  assert.equal(
    hitTestDrawing(fib50X, fib50Y, drawings, candles, bounds, 5),
    'f-1'
  );
});

test('Walk-forward backtester enforces zero-lookahead, valid SL/TP sides, and accurate equity accounting', () => {
  const fxCandles = generateInitialCandles('EUR/USD', '1H', 96);
  const res = runStrategyBacktest({
    pair: 'EUR/USD',
    timeframe: '1H',
    candles: fxCandles,
    strategyStyle: 'Price Action',
    riskPerTradePct: 1.0,
    minRiskReward: 2.0,
    startingBalance: 10000,
  });

  assert.equal(res.startingBalance, 10000);
  assert.equal(res.equityCurve.length, res.trades.length + 1);
  assert.equal(res.equityCurve[0].equity, 10000);

  let runningBalance = 10000;
  for (const t of res.trades) {
    assert.ok(t.entryBarIndex < t.exitBarIndex || t.exitBarIndex === fxCandles.length - 1);
    assert.ok(t.entryTime <= t.exitTime);
    if (t.direction === 'LONG') {
      assert.ok(t.stopLoss < t.entryPrice);
      assert.ok(t.takeProfit > t.entryPrice);
    } else {
      assert.ok(t.stopLoss > t.entryPrice);
      assert.ok(t.takeProfit < t.entryPrice);
    }
    runningBalance = Number((runningBalance + t.pnlUsd).toFixed(2));
  }
  assert.ok(Math.abs(res.endingEquity - runningBalance) < 0.05);
  assert.equal(res.netPnlUsd, Number((res.endingEquity - 10000).toFixed(2)));
  assert.ok(res.maxDrawdownPct >= 0 && res.maxDrawdownPct <= 100);

  // Deriv synthetic backtest + multi-strategy comparison
  const v75Candles = generateInitialCandles('V75', '15m', 96);
  const comparisons = compareStrategiesOnCandles({
    pair: 'V75',
    timeframe: '15m',
    candles: v75Candles,
    riskPerTradePct: 1.0,
    minRiskReward: 2.0,
    startingBalance: 10000,
  });
  assert.equal(comparisons.length, ALL_BACKTEST_STRATEGIES.length);
  for (let idx = 1; idx < comparisons.length; idx++) {
    assert.ok(comparisons[idx - 1].netPnlUsd >= comparisons[idx].netPnlUsd);
  }
});

test('Synthetic Regime Engine detects Boom/Crash spikes, FVG fill progress, and Range Break breakout gauges', () => {
  assert.equal(classifySyntheticFamily('BOOM 500'), 'boom');
  assert.equal(classifySyntheticFamily('CRASH 1000'), 'crash');
  assert.equal(classifySyntheticFamily('RANGE 100'), 'range');
  assert.equal(classifySyntheticFamily('STEP 200'), 'step');
  assert.equal(classifySyntheticFamily('JUMP 75'), 'jump');
  assert.equal(classifySyntheticFamily('V75'), 'volatility');

  // FX returns null regime
  const fxCandles = generateInitialCandles('EUR/USD', '1H', 64);
  const fxStruct = analyzeMarketStructure(fxCandles, PAIR_SPECS['EUR/USD']);
  assert.equal(
    analyzeSyntheticRegime(fxCandles, PAIR_SPECS['EUR/USD'], '1H', fxStruct),
    null
  );

  // BOOM 500 upward spike at bar 45 followed by drift downward toward FVG fill zone
  const boomSpec = PAIR_SPECS['BOOM 500'];
  const boomCandles: Candle[] = Array.from({ length: 60 }, (_, i) => {
    const t = 1700000000 + i * 60;
    if (i < 45) {
      const p = 3800 - i * 0.6;
      return { time: t, open: p + 0.4, high: p + 0.6, low: p - 0.5, close: p - 0.2, volume: 100 };
    }
    if (i === 45) {
      return { time: t, open: 3773, high: 3828, low: 3772, close: 3825, volume: 420 };
    }
    const barsAfter = i - 45;
    const driftPrice = 3825 - barsAfter * 2.1; // drifts partway into spike FVG zone
    return {
      time: t,
      open: driftPrice + 1.0,
      high: driftPrice + 1.3,
      low: driftPrice - 1.2,
      close: driftPrice - 0.5,
      volume: 95,
    };
  });
  const boomSpikes = detectBoomCrashSpikes(boomCandles, boomSpec, 'boom');
  assert.ok(boomSpikes.some((s) => s.barIndex === 45 && s.direction === 'UP'));

  const boomStruct = analyzeMarketStructure(boomCandles, boomSpec);
  const boomBase = analyzeSyntheticRegime(boomCandles, boomSpec, '1m', boomStruct, 0);
  const boomMoreTicks = analyzeSyntheticRegime(boomCandles, boomSpec, '1m', boomStruct, 120);
  assert.ok(boomBase && boomBase.boomCrash);
  assert.equal(boomBase.boomCrash.cadenceTicks, 500);
  assert.equal(boomBase.boomCrash.barsSinceLastSpike, 14);
  assert.ok(boomBase.boomCrash.fvgFillZones.length >= 1);
  assert.ok(boomMoreTicks && boomMoreTicks.boomCrash);
  assert.equal(
    boomMoreTicks.boomCrash.ticksSinceLastSpike,
    boomBase.boomCrash.ticksSinceLastSpike + 120
  );
  assert.ok(boomMoreTicks.boomCrash.rawExhaustionPct >= boomBase.boomCrash.rawExhaustionPct);

  // CRASH 1000 overdue spike check when liveTicksOffset exceeds cadence
  const crashSpec = PAIR_SPECS['CRASH 1000'];
  const crashCandles = generateInitialCandles('CRASH 1000', '1m', 60);
  const crashStruct = analyzeMarketStructure(crashCandles, crashSpec);
  const crashOverdue = analyzeSyntheticRegime(crashCandles, crashSpec, '1m', crashStruct, 1050);
  assert.ok(crashOverdue && crashOverdue.boomCrash);
  assert.equal(crashOverdue.boomCrash.status, 'Overdue Spike Window');
  assert.equal(crashOverdue.boomCrash.exhaustionPct, 100);

  // RANGE 100 boundary breakout detection
  const rangeSpec = PAIR_SPECS['RANGE 100'];
  const rangeCandles: Candle[] = Array.from({ length: 48 }, (_, i) => {
    const t = 1700000000 + i * 300;
    const osc = Math.sin(i * 0.7) * 140;
    const mid = 50000 + osc;
    return {
      time: t,
      open: mid - 15,
      high: mid + 45,
      low: mid - 45,
      close: mid + 15,
      volume: 100,
    };
  });
  const rangeStructMid = analyzeMarketStructure(rangeCandles, rangeSpec);
  const rangeMid = analyzeSyntheticRegime(rangeCandles, rangeSpec, '5m', rangeStructMid);
  assert.ok(rangeMid && rangeMid.rangeBreak);
  assert.ok(rangeMid.rangeBreak.upperBound > rangeMid.rangeBreak.lowerBound);
  assert.ok(rangeMid.rangeBreak.boundaryTouches >= 4);

  // Push final bar clearly above upperBound -> Active Breakout Above
  const breakoutCandles = [
    ...rangeCandles.slice(0, -1),
    {
      time: 1700000000 + 47 * 300,
      open: rangeMid.rangeBreak.upperBound - 20,
      high: rangeMid.rangeBreak.upperBound + 280,
      low: rangeMid.rangeBreak.upperBound - 25,
      close: rangeMid.rangeBreak.upperBound + 240,
      volume: 260,
    },
  ];
  const rangeBreakRes = analyzeSyntheticRegime(
    breakoutCandles,
    rangeSpec,
    '5m',
    analyzeMarketStructure(breakoutCandles, rangeSpec)
  );
  assert.ok(rangeBreakRes && rangeBreakRes.rangeBreak);
  assert.equal(rangeBreakRes.rangeBreak.status, 'Active Breakout Above');
  assert.ok(rangeBreakRes.rangeBreak.positionPct > 100);
});

test('computeUpdatedPaperBalance handles set, deposit, withdraw, bounds, and open margin guardrails', () => {
  // Set exact realistic small balance
  const setRes = computeUpdatedPaperBalance({
    currentBalance: 100428.5,
    mode: 'set',
    amount: 500,
  });
  assert.deepEqual(setRes, { ok: true, nextBalance: 500 });

  // Deposit funds
  const depRes = computeUpdatedPaperBalance({
    currentBalance: 500,
    mode: 'deposit',
    amount: 250.5,
  });
  assert.deepEqual(depRes, { ok: true, nextBalance: 750.5 });

  // Withdraw funds
  const wdRes = computeUpdatedPaperBalance({
    currentBalance: 750.5,
    mode: 'withdraw',
    amount: 150.5,
  });
  assert.deepEqual(wdRes, { ok: true, nextBalance: 600 });

  // Invalid negative or below-min amounts rejected
  const negRes = computeUpdatedPaperBalance({
    currentBalance: 500,
    mode: 'set',
    amount: -50,
  });
  assert.equal(negRes.ok, false);

  const zeroDep = computeUpdatedPaperBalance({
    currentBalance: 500,
    mode: 'deposit',
    amount: 0,
  });
  assert.equal(zeroDep.ok, false);

  const overWd = computeUpdatedPaperBalance({
    currentBalance: 100,
    mode: 'withdraw',
    amount: 100, // would leave $0 < $1 min
  });
  assert.equal(overWd.ok, false);

  const overMax = computeUpdatedPaperBalance({
    currentBalance: 1000,
    mode: 'set',
    amount: MAX_PAPER_BALANCE_USD + 1,
  });
  assert.equal(overMax.ok, false);

  // Open position margin guardrail
  const marginBlocked = computeUpdatedPaperBalance({
    currentBalance: 1000,
    mode: 'set',
    amount: 200,
    usedMargin: 350,
    unrealizedPnl: 0,
  });
  assert.equal(marginBlocked.ok, false);

  const marginAllowedWithPnl = computeUpdatedPaperBalance({
    currentBalance: 1000,
    mode: 'set',
    amount: 300,
    usedMargin: 350,
    unrealizedPnl: 80, // projected equity = $380 >= $350
  });
  assert.deepEqual(marginAllowedWithPnl, { ok: true, nextBalance: 300 });

  // Custom resetTradingState respects realistic starting balance and bounds
  const customReset = resetTradingState(250);
  assert.equal(customReset.balance, 250);
  assert.equal(customReset.positions.length, 0);
  assert.equal(customReset.closedTrades.length, 0);
  assert.ok(customReset.chatMessages[0].text.includes('$250.00'));

  const clampedLowReset = resetTradingState(-10);
  assert.equal(clampedLowReset.balance, MIN_PAPER_BALANCE_USD);
});

test('AI Journal Coach scores trades against mandate, compares cohorts, and flags tilt', () => {
  const mandate: AgentConfig = {
    strategyStyle: 'Smart Money Concept',
    confluenceModes: ['Smart Money Concept', 'Price Action'],
    riskPerTradePct: 1.0,
    minRiskReward: 2.0,
    maxOpenPositions: 3,
    autoExecuteHighConviction: false,
    leverage: 30,
  };

  const baseNow = Date.now();
  const prevLoss: ClosedTrade = {
    id: 'tr-prev-loss',
    pair: 'V75',
    direction: 'LONG',
    lots: 0.05,
    entryPrice: 368000,
    exitPrice: 367200,
    stopLoss: null,
    takeProfit: null,
    openedAt: baseNow - 40 * 60 * 1000,
    closedAt: baseNow - 30 * 60 * 1000,
    pnlUsd: -400,
    pnlPips: -800,
    source: 'Manual',
    closeReason: 'Manual Close',
    thesis: 'Counter-Trend V75 scalp',
  };

  // Rapid post-loss entry (4 mins later) without SL and counter-trend -> Off-Mandate
  const rapidTiltTrade: ClosedTrade = {
    id: 'tr-tilt-1',
    pair: 'V75',
    direction: 'SHORT',
    lots: 0.05,
    entryPrice: 368500,
    exitPrice: 369100,
    stopLoss: null,
    takeProfit: null,
    openedAt: baseNow - 26 * 60 * 1000,
    closedAt: baseNow - 20 * 60 * 1000,
    pnlUsd: -300,
    pnlPips: -600,
    source: 'Manual',
    closeReason: 'Manual Close',
    thesis: 'Revenge short V75 counter-trend',
  };

  // Clean mandate-aligned EUR/USD winner with SL + >= 1:2 R:R -> Grade A
  const alignedWinner: ClosedTrade = {
    id: 'tr-aligned-win',
    pair: 'EUR/USD',
    direction: 'LONG',
    lots: 1.0,
    entryPrice: 1.08,
    exitPrice: 1.086,
    stopLoss: 1.077,
    takeProfit: 1.086,
    openedAt: baseNow - 10 * 60 * 60 * 1000,
    closedAt: baseNow - 8 * 60 * 60 * 1000,
    pnlUsd: 600,
    pnlPips: 60,
    source: 'AI Agent',
    closeReason: 'Take Profit',
    thesis: '4H/15m Smart Money Concept aligned bullish OB bounce',
  };

  const alignedScore = scoreClosedTradeAgainstMandate({
    trade: alignedWinner,
    agentConfig: mandate,
    previousClosedTrade: null,
    context: {
      timeframe: '4H/15m',
      alignment: 'Aligned',
      strategyStyle: 'Smart Money Concept',
    },
  });
  assert.equal(alignedScore.grade, 'A');
  assert.equal(alignedScore.status, 'Mandate Aligned');
  assert.ok(alignedScore.score >= 95);
  assert.equal(alignedScore.plannedRR, 2);

  const tiltScore = scoreClosedTradeAgainstMandate({
    trade: rapidTiltTrade,
    agentConfig: mandate,
    previousClosedTrade: prevLoss,
  });
  assert.equal(tiltScore.status, 'Off-Mandate');
  assert.ok(tiltScore.score < 50);
  assert.ok(tiltScore.flags.includes('No Stop Loss'));
  assert.ok(tiltScore.flags.includes('Counter-Trend'));
  assert.ok(tiltScore.flags.includes('Rapid Re-Entry (Tilt)'));

  const thirdLoss: ClosedTrade = {
    id: 'tr-third-loss',
    pair: 'BOOM 500',
    direction: 'SHORT',
    lots: 0.2,
    entryPrice: 5990,
    exitPrice: 6005,
    stopLoss: 6005,
    takeProfit: 5955,
    openedAt: baseNow - 15 * 60 * 1000,
    closedAt: baseNow - 5 * 60 * 1000,
    pnlUsd: -300,
    pnlPips: -15,
    source: 'Manual',
    closeReason: 'Stop Loss',
    thesis: 'Counter-Trend spike fade',
  };

  const report = analyzeJournalCoachReport({
    closedTrades: [thirdLoss, rapidTiltTrade, prevLoss, alignedWinner],
    agentConfig: mandate,
  });

  assert.equal(report.alignedSummary.count, 1);
  assert.equal(report.alignedSummary.winRatePct, 100);
  assert.equal(report.counterTrendSummary.count, 3);
  assert.equal(report.counterTrendSummary.winRatePct, 0);
  assert.equal(report.tilt.status, 'Tilt Alert');
  assert.equal(report.tilt.lossStreak, 3);
  assert.ok(report.tilt.rapidReEntries >= 2);
  assert.ok(report.coachInsight.includes('100% win rate on mandate-aligned setups'));
  assert.ok(report.coachInsight.includes('0% on counter-trend entries'));
});

test('computeDailyDrawdownStatus enforces daily loss cap, unrealized loss, toggle, and today override', () => {
  const fixedNoon = new Date(2026, 5, 15, 12, 0, 0, 0).getTime();
  const todayKey = getLocalDayKey(fixedNoon);

  const yesterdayLoss: ClosedTrade = {
    id: 'tr-yest',
    pair: 'EUR/USD',
    direction: 'LONG',
    lots: 1,
    entryPrice: 1.08,
    exitPrice: 1.07,
    stopLoss: 1.07,
    takeProfit: 1.1,
    openedAt: fixedNoon - 30 * 60 * 60 * 1000,
    closedAt: fixedNoon - 28 * 60 * 60 * 1000,
    pnlUsd: -5000,
    pnlPips: -100,
    source: 'Manual',
    closeReason: 'Stop Loss',
  };

  const todayLoss: ClosedTrade = {
    id: 'tr-today-1',
    pair: 'V75',
    direction: 'SHORT',
    lots: 0.1,
    entryPrice: 368000,
    exitPrice: 371500,
    stopLoss: 371500,
    takeProfit: 361000,
    openedAt: fixedNoon - 60 * 60 * 1000,
    closedAt: fixedNoon - 30 * 60 * 1000,
    pnlUsd: -3500,
    pnlPips: -3500,
    source: 'Manual',
    closeReason: 'Stop Loss',
  };

  // Start of day equity = 96500 - (-3500) = 100000 -> -3.50% exceeds 3.0% cap -> Locked
  const locked = computeDailyDrawdownStatus({
    balance: 96500,
    unrealizedPnl: 0,
    closedTrades: [todayLoss, yesterdayLoss],
    guardrailConfig: DEFAULT_GUARDRAIL_CONFIG,
    nowMs: fixedNoon,
  });
  assert.equal(locked.startOfDayEquity, 100000);
  assert.equal(locked.todayTradesCount, 1);
  assert.equal(locked.todayRealizedPnl, -3500);
  assert.equal(locked.dailyDrawdownPct, 3.5);
  assert.equal(locked.isCapHit, true);
  assert.equal(locked.isLocked, true);
  assert.ok(locked.blockReason && locked.blockReason.includes('3.0%'));

  // Disabling guardrail unlocks trading immediately
  const disabled = computeDailyDrawdownStatus({
    balance: 96500,
    unrealizedPnl: 0,
    closedTrades: [todayLoss],
    guardrailConfig: { ...DEFAULT_GUARDRAIL_CONFIG, dailyDrawdownLockEnabled: false },
    nowMs: fixedNoon,
  });
  assert.equal(disabled.isCapHit, true);
  assert.equal(disabled.isLocked, false);

  // Explicit today override unlocks without deleting today's loss stats
  const overridden = computeDailyDrawdownStatus({
    balance: 96500,
    unrealizedPnl: 0,
    closedTrades: [todayLoss],
    guardrailConfig: { ...DEFAULT_GUARDRAIL_CONFIG, unlockedDayKey: todayKey },
    nowMs: fixedNoon,
  });
  assert.equal(overridden.isOverriddenToday, true);
  assert.equal(overridden.isLocked, false);

  // Yesterday's override key no longer unlocks today; floating unrealized loss also triggers lock
  const unrealizedTriggered = computeDailyDrawdownStatus({
    balance: 100000,
    unrealizedPnl: -3200,
    closedTrades: [],
    guardrailConfig: { ...DEFAULT_GUARDRAIL_CONFIG, unlockedDayKey: '2026-06-14' },
    nowMs: fixedNoon,
  });
  assert.equal(unrealizedTriggered.dailyDrawdownPct, 3.2);
  assert.equal(unrealizedTriggered.isLocked, true);
});

test('Scanner strategy win probabilities match walk-forward Backtest results bit-for-bit', () => {
  const htfCandles = generateInitialCandles('EUR/USD', '4H', 80);
  const ltfCandles = generateInitialCandles('EUR/USD', '15m', 80);

  // Verify shared bar cache inside compareStrategiesOnCandles matches single runStrategyBacktest runs
  const compared = compareStrategiesOnCandles({
    pair: 'EUR/USD',
    timeframe: '15m',
    candles: ltfCandles,
    riskPerTradePct: 1.0,
    minRiskReward: 2.0,
    startingBalance: 10000,
    gbpUsdRate: 1.2718,
  });
  for (const res of compared) {
    const single = runStrategyBacktest({
      pair: 'EUR/USD',
      timeframe: '15m',
      candles: ltfCandles,
      strategyStyle: res.strategyStyle,
      riskPerTradePct: 1.0,
      minRiskReward: 2.0,
      startingBalance: 10000,
      gbpUsdRate: 1.2718,
    });
    assert.equal(res.winRatePct, single.winRatePct);
    assert.equal(res.totalTrades, single.totalTrades);
    assert.equal(res.wins, single.wins);
    assert.equal(res.netPnlUsd, single.netPnlUsd);
  }

  // Specific strategy selection in Scanner matches exact backtest stat
  const smcRow = scanMultiTimeframePair(
    'EUR/USD',
    '4H',
    '15m',
    htfCandles,
    ltfCandles,
    { strategyStyle: 'Smart Money Concept', minRiskReward: 2.0, riskPerTradePct: 1.0 },
    { strategyMode: 'Trend Following', startingBalance: 10000, gbpUsdRate: 1.2718 }
  );
  const tfBacktest = compared.find((b) => b.strategyStyle === 'Trend Following')!;
  assert.equal(smcRow.selectedStrategy.strategyStyle, 'Trend Following');
  assert.equal(smcRow.selectedStrategy.winRatePct, tfBacktest.winRatePct);
  assert.equal(smcRow.selectedStrategy.wins, tfBacktest.wins);
  assert.equal(smcRow.selectedStrategy.totalTrades, tfBacktest.totalTrades);
  assert.equal(smcRow.strategyStats.length, ALL_BACKTEST_STRATEGIES.length);

  // 'best' mode prefers the highest win-rate strategy with at least 2 trades
  const picked = pickScannerStrategyStat(
    [
      {
        strategyStyle: 'Candlestick Pattern',
        winRatePct: 100,
        wins: 1,
        totalTrades: 1,
        profitFactor: null,
        netPnlUsd: 200,
      },
      {
        strategyStyle: 'Smart Money Concept',
        winRatePct: 75,
        wins: 3,
        totalTrades: 4,
        profitFactor: 2.4,
        netPnlUsd: 520,
      },
      {
        strategyStyle: 'Price Action',
        winRatePct: 50,
        wins: 2,
        totalTrades: 4,
        profitFactor: 1.2,
        netPnlUsd: 120,
      },
    ],
    'best'
  );
  assert.equal(picked.strategyStyle, 'Smart Money Concept');
  assert.equal(picked.winRatePct, 75);
});





