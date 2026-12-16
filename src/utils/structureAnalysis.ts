import type {
  AgentConfig,
  Candle,
  DetectedPattern,
  FairValueGapZone,
  OrderBlockZone,
  PairSpec,
  StructuralSetup,
  StructureAnalysis,
  SwingPoint,
  TechnicalSnapshot,
  TradeDirection,
} from '../types/trading';
import { calculateATR, getBidAsk, roundPrice } from './forexEngine';

export function detectSwingPoints(candles: Candle[], lookback = 3): SwingPoint[] {
  const swings: SwingPoint[] = [];
  if (candles.length < lookback * 2 + 1) return swings;

  for (let i = lookback; i < candles.length - lookback; i++) {
    const cur = candles[i];
    let isSwingHigh = true;
    let isSwingLow = true;

    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= cur.high) isSwingHigh = false;
      if (candles[j].low <= cur.low) isSwingLow = false;
    }

    if (isSwingHigh) {
      swings.push({
        index: i,
        time: cur.time,
        price: cur.high,
        type: 'high',
      });
    }
    if (isSwingLow) {
      swings.push({
        index: i,
        time: cur.time,
        price: cur.low,
        type: 'low',
      });
    }
  }
  return swings;
}

export function detectCandlestickPatterns(
  candles: Candle[],
  spec: PairSpec,
  atr14: number
): DetectedPattern[] {
  const patterns: DetectedPattern[] = [];
  if (candles.length < 4) return patterns;

  const buffer = Math.max(spec.pipSize * 2, atr14 * 0.2);

  for (let i = 2; i < candles.length; i++) {
    const c2 = candles[i - 2];
    const c1 = candles[i - 1];
    const c0 = candles[i];

    const range = Math.max(spec.pipSize, c0.high - c0.low);
    const body = Math.abs(c0.close - c0.open);
    const upperWick = c0.high - Math.max(c0.open, c0.close);
    const lowerWick = Math.min(c0.open, c0.close) - c0.low;
    const isBull = c0.close > c0.open;
    const isBear = c0.close < c0.open;

    const c1Body = Math.abs(c1.close - c1.open);
    const c1Bull = c1.close > c1.open;
    const c1Bear = c1.close < c1.open;

    // 1. Pin Bar (Hammer / Shooting Star)
    if (lowerWick >= body * 2.1 && lowerWick >= range * 0.55 && upperWick <= range * 0.22) {
      patterns.push({
        id: `pat-bpin-${i}`,
        name: 'Bullish Pin Bar',
        shortLabel: 'PB+',
        bias: 'Bullish',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(c0.low - buffer, spec.decimals),
      });
      continue;
    }

    if (upperWick >= body * 2.1 && upperWick >= range * 0.55 && lowerWick <= range * 0.22) {
      patterns.push({
        id: `pat-spin-${i}`,
        name: 'Bearish Pin Bar',
        shortLabel: 'PB-',
        bias: 'Bearish',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(c0.high + buffer, spec.decimals),
      });
      continue;
    }

    // 2. Bullish / Bearish Engulfing
    if (
      c1Bear &&
      isBull &&
      c1Body > spec.pipSize &&
      c0.open <= c1.close + spec.pipSize * 2 &&
      c0.close >= c1.open
    ) {
      patterns.push({
        id: `pat-beng-${i}`,
        name: 'Bullish Engulfing',
        shortLabel: 'ENG+',
        bias: 'Bullish',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(Math.min(c0.low, c1.low) - buffer, spec.decimals),
      });
      continue;
    }

    if (
      c1Bull &&
      isBear &&
      c1Body > spec.pipSize &&
      c0.open >= c1.close - spec.pipSize * 2 &&
      c0.close <= c1.open
    ) {
      patterns.push({
        id: `pat-seng-${i}`,
        name: 'Bearish Engulfing',
        shortLabel: 'ENG-',
        bias: 'Bearish',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(Math.max(c0.high, c1.high) + buffer, spec.decimals),
      });
      continue;
    }

    // 3. Morning Star / Evening Star (3-candle reversal)
    const c2Body = Math.abs(c2.close - c2.open);
    const c2Mid = (c2.open + c2.close) / 2;
    if (
      c2.close < c2.open &&
      c2Body > atr14 * 0.4 &&
      c1Body <= c2Body * 0.45 &&
      isBull &&
      c0.close > c2Mid
    ) {
      patterns.push({
        id: `pat-mstar-${i}`,
        name: 'Morning Star',
        shortLabel: 'MS+',
        bias: 'Bullish',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(Math.min(c0.low, c1.low, c2.low) - buffer, spec.decimals),
      });
      continue;
    }

    if (
      c2.close > c2.open &&
      c2Body > atr14 * 0.4 &&
      c1Body <= c2Body * 0.45 &&
      isBear &&
      c0.close < c2Mid
    ) {
      patterns.push({
        id: `pat-estar-${i}`,
        name: 'Evening Star',
        shortLabel: 'ES-',
        bias: 'Bearish',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(Math.max(c0.high, c1.high, c2.high) + buffer, spec.decimals),
      });
      continue;
    }

    // 4. Inside Bar compression
    if (c0.high <= c1.high && c0.low >= c1.low && range < (c1.high - c1.low) * 0.85) {
      patterns.push({
        id: `pat-ib-${i}`,
        name: 'Inside Bar',
        shortLabel: 'IB',
        bias: 'Neutral',
        barIndex: i,
        time: c0.time,
        signalPrice: c0.close,
        suggestedStopLoss: roundPrice(c1.low - buffer, spec.decimals),
      });
    }
  }

  return patterns.slice(-8);
}

export function detectOrderBlocksAndFVGs(
  candles: Candle[],
  spec: PairSpec,
  atr14: number
): { orderBlocks: OrderBlockZone[]; fairValueGaps: FairValueGapZone[] } {
  const orderBlocks: OrderBlockZone[] = [];
  const fairValueGaps: FairValueGapZone[] = [];

  if (candles.length < 4) {
    return { orderBlocks, fairValueGaps };
  }

  const lastPrice = candles[candles.length - 1].close;

  // Detect Fair Value Gaps (3-candle imbalance)
  for (let i = 2; i < candles.length; i++) {
    const cLeft = candles[i - 2];
    const cRight = candles[i];

    // Bullish FVG: left.high < right.low
    if (cRight.low > cLeft.high + spec.pipSize) {
      const top = roundPrice(cRight.low, spec.decimals);
      const bottom = roundPrice(cLeft.high, spec.decimals);
      // Keep unmitigated or nearby FVG
      const filled = candles.slice(i + 1).some((c) => c.low <= bottom);
      if (!filled) {
        fairValueGaps.push({
          id: `fvg-bull-${i}`,
          type: 'Bullish FVG',
          startIndex: i - 1,
          top,
          bottom,
          midpoint: roundPrice((top + bottom) / 2, spec.decimals),
        });
      }
    }

    // Bearish FVG: left.low > right.high
    if (cLeft.low > cRight.high + spec.pipSize) {
      const top = roundPrice(cLeft.low, spec.decimals);
      const bottom = roundPrice(cRight.high, spec.decimals);
      const filled = candles.slice(i + 1).some((c) => c.high >= top);
      if (!filled) {
        fairValueGaps.push({
          id: `fvg-bear-${i}`,
          type: 'Bearish FVG',
          startIndex: i - 1,
          top,
          bottom,
          midpoint: roundPrice((top + bottom) / 2, spec.decimals),
        });
      }
    }
  }

  // Detect Order Blocks: last opposing candle prior to strong displacement (>= 1.15 * ATR14)
  for (let i = 1; i < candles.length - 2; i++) {
    const obCandle = candles[i];
    const impulse1 = candles[i + 1];
    const impulse2 = candles[i + 2];

    const moveUp = Math.max(impulse1.close, impulse2.close) - obCandle.high;
    const moveDown = obCandle.low - Math.min(impulse1.close, impulse2.close);

    // Bullish OB: bearish candle followed by strong bullish displacement
    if (obCandle.close < obCandle.open && moveUp >= atr14 * 1.1) {
      const top = roundPrice(obCandle.open, spec.decimals);
      const bottom = roundPrice(obCandle.low, spec.decimals);
      const mitigated = candles.slice(i + 3).some((c) => c.low < bottom);
      if (!mitigated && bottom <= lastPrice * 1.05) {
        orderBlocks.push({
          id: `ob-bull-${i}`,
          type: 'Bullish OB',
          startIndex: i,
          top,
          bottom,
          midpoint: roundPrice((top + bottom) / 2, spec.decimals),
          mitigated: false,
        });
      }
    }

    // Bearish OB: bullish candle followed by strong bearish displacement
    if (obCandle.close > obCandle.open && moveDown >= atr14 * 1.1) {
      const top = roundPrice(obCandle.high, spec.decimals);
      const bottom = roundPrice(obCandle.open, spec.decimals);
      const mitigated = candles.slice(i + 3).some((c) => c.high > top);
      if (!mitigated && top >= lastPrice * 0.95) {
        orderBlocks.push({
          id: `ob-bear-${i}`,
          type: 'Bearish OB',
          startIndex: i,
          top,
          bottom,
          midpoint: roundPrice((top + bottom) / 2, spec.decimals),
          mitigated: false,
        });
      }
    }
  }

  return {
    orderBlocks: orderBlocks.slice(-4),
    fairValueGaps: fairValueGaps.slice(-4),
  };
}

export function analyzeMarketStructure(
  candles: Candle[],
  spec: PairSpec
): StructureAnalysis {
  const atrSeries = calculateATR(candles, 14);
  const atr14 = atrSeries[atrSeries.length - 1] ?? spec.volatility;
  const lastCandle = candles[candles.length - 1];
  const lastClose = lastCandle?.close ?? spec.basePrice;

  const swings = detectSwingPoints(candles, 3);
  const swingHighs = swings.filter((s) => s.type === 'high');
  const swingLows = swings.filter((s) => s.type === 'low');

  const recentWindow = candles.slice(-28);
  const swingHigh = roundPrice(
    swingHighs[swingHighs.length - 1]?.price ??
      Math.max(...recentWindow.map((c) => c.high)),
    spec.decimals
  );
  const swingLow = roundPrice(
    swingLows[swingLows.length - 1]?.price ??
      Math.min(...recentWindow.map((c) => c.low)),
    spec.decimals
  );

  // Market structure BOS / CHoCH evaluation
  let marketStructure: StructureAnalysis['marketStructure'] = 'Consolidation';
  let lastBosDirection: StructureAnalysis['lastBosDirection'] = 'None';

  if (swingHighs.length >= 2 && swingLows.length >= 2) {
    const prevHigh = swingHighs[swingHighs.length - 2].price;
    const currHigh = swingHighs[swingHighs.length - 1].price;
    const prevLow = swingLows[swingLows.length - 2].price;
    const currLow = swingLows[swingLows.length - 1].price;

    if (lastClose > currHigh || (currHigh > prevHigh && currLow > prevLow)) {
      marketStructure =
        prevHigh > currHigh
          ? 'Bullish Reversal (CHoCH)'
          : 'Bullish Structure (BOS)';
      lastBosDirection = 'Bullish';
    } else if (lastClose < currLow || (currHigh < prevHigh && currLow < prevLow)) {
      marketStructure =
        prevLow < currLow
          ? 'Bearish Reversal (CHoCH)'
          : 'Bearish Structure (BOS)';
      lastBosDirection = 'Bearish';
    }
  }

  // Liquidity Sweep check on latest 3 bars
  let liquiditySweep: StructureAnalysis['liquiditySweep'] = 'None';
  const latestBars = candles.slice(-3);
  const priorHighs = swingHighs.slice(0, -1);
  const priorLows = swingLows.slice(0, -1);
  const refHigh = priorHighs[priorHighs.length - 1]?.price;
  const refLow = priorLows[priorLows.length - 1]?.price;

  if (refHigh !== undefined && latestBars.some((b) => b.high > refHigh && b.close < refHigh)) {
    liquiditySweep = 'Buy-Side Liquidity Swept';
  } else if (refLow !== undefined && latestBars.some((b) => b.low < refLow && b.close > refLow)) {
    liquiditySweep = 'Sell-Side Liquidity Swept';
  }

  const { orderBlocks, fairValueGaps } = detectOrderBlocksAndFVGs(
    candles,
    spec,
    atr14
  );
  const patterns = detectCandlestickPatterns(candles, spec, atr14);
  const latestPattern = patterns[patterns.length - 1] ?? null;

  const slBuffer = Math.max(spec.pipSize * 3, atr14 * 0.25);

  const bullOb = [...orderBlocks].reverse().find((o) => o.type === 'Bullish OB');
  const bearOb = [...orderBlocks].reverse().find((o) => o.type === 'Bearish OB');

  const priceActionStopLong = roundPrice(swingLow - slBuffer, spec.decimals);
  const priceActionStopShort = roundPrice(swingHigh + slBuffer, spec.decimals);

  const smcStopLong = roundPrice(
    (bullOb ? bullOb.bottom : swingLow) - slBuffer,
    spec.decimals
  );
  const smcStopShort = roundPrice(
    (bearOb ? bearOb.top : swingHigh) + slBuffer,
    spec.decimals
  );

  return {
    marketStructure,
    lastBosDirection,
    liquiditySweep,
    swingHigh,
    swingLow,
    orderBlocks,
    fairValueGaps,
    patterns,
    latestPattern,
    priceActionStopLong,
    priceActionStopShort,
    smcStopLong,
    smcStopShort,
  };
}

export function computeStructuralSetup(
  spec: PairSpec,
  midPrice: number,
  technicals: TechnicalSnapshot,
  structure: StructureAnalysis,
  agentConfig: Pick<AgentConfig, 'strategyStyle' | 'minRiskReward'>
): StructuralSetup {
  const { bid, ask } = getBidAsk(midPrice, spec);

  let direction: TradeDirection = midPrice >= technicals.ema20 ? 'LONG' : 'SHORT';
  if (
    agentConfig.strategyStyle === 'Candlestick Pattern' &&
    structure.latestPattern &&
    structure.latestPattern.bias !== 'Neutral'
  ) {
    direction = structure.latestPattern.bias === 'Bullish' ? 'LONG' : 'SHORT';
  } else if (structure.marketStructure.includes('Bullish')) {
    direction = 'LONG';
  } else if (structure.marketStructure.includes('Bearish')) {
    direction = 'SHORT';
  } else if (technicals.trend === 'Bullish') {
    direction = 'LONG';
  } else if (technicals.trend === 'Bearish') {
    direction = 'SHORT';
  }

  const entryPrice = direction === 'LONG' ? ask : bid;
  const minDist = Math.max(technicals.atr14 * 1.1, spec.pipSize * 10);

  let rawStop =
    direction === 'LONG'
      ? structure.priceActionStopLong
      : structure.priceActionStopShort;
  let entryBasis =
    direction === 'LONG'
      ? `${structure.marketStructure} · Support retest`
      : `${structure.marketStructure} · Resistance rejection`;
  let stopLossBasis =
    direction === 'LONG'
      ? `Below Swing Low (${roundPrice(structure.swingLow, spec.decimals)})`
      : `Above Swing High (${roundPrice(structure.swingHigh, spec.decimals)})`;

  if (agentConfig.strategyStyle === 'Smart Money Concept') {
    rawStop = direction === 'LONG' ? structure.smcStopLong : structure.smcStopShort;
    const bullOb = [...structure.orderBlocks].reverse().find((o) => o.type === 'Bullish OB');
    const bearOb = [...structure.orderBlocks].reverse().find((o) => o.type === 'Bearish OB');
    const matchingFvg = [...structure.fairValueGaps]
      .reverse()
      .find((f) =>
        direction === 'LONG' ? f.type === 'Bullish FVG' : f.type === 'Bearish FVG'
      );

    if (direction === 'LONG') {
      entryBasis = bullOb
        ? `Bullish OB (${bullOb.bottom.toFixed(spec.decimals)}–${bullOb.top.toFixed(spec.decimals)})`
        : matchingFvg
          ? `Bullish FVG (${matchingFvg.midpoint.toFixed(spec.decimals)})`
          : `${structure.marketStructure}`;
      stopLossBasis = bullOb
        ? `Below Bullish OB (${bullOb.bottom.toFixed(spec.decimals)})`
        : `Below Swing Low (${structure.swingLow.toFixed(spec.decimals)})`;
    } else {
      entryBasis = bearOb
        ? `Bearish OB (${bearOb.bottom.toFixed(spec.decimals)}–${bearOb.top.toFixed(spec.decimals)})`
        : matchingFvg
          ? `Bearish FVG (${matchingFvg.midpoint.toFixed(spec.decimals)})`
          : `${structure.marketStructure}`;
      stopLossBasis = bearOb
        ? `Above Bearish OB (${bearOb.top.toFixed(spec.decimals)})`
        : `Above Swing High (${structure.swingHigh.toFixed(spec.decimals)})`;
    }
  } else if (
    agentConfig.strategyStyle === 'Candlestick Pattern' &&
    structure.latestPattern
  ) {
    const pat = structure.latestPattern;
    const matchesBias =
      (direction === 'LONG' && pat.bias === 'Bullish') ||
      (direction === 'SHORT' && pat.bias === 'Bearish');
    if (matchesBias) {
      rawStop = pat.suggestedStopLoss;
      entryBasis = `${pat.name} signal`;
      stopLossBasis = `Beyond ${pat.name} wick`;
    }
  }

  const stopLoss =
    direction === 'LONG'
      ? roundPrice(Math.min(rawStop, entryPrice - minDist), spec.decimals)
      : roundPrice(Math.max(rawStop, entryPrice + minDist), spec.decimals);

  const slDist = Math.abs(entryPrice - stopLoss);
  const takeProfit =
    direction === 'LONG'
      ? roundPrice(entryPrice + slDist * agentConfig.minRiskReward, spec.decimals)
      : roundPrice(entryPrice - slDist * agentConfig.minRiskReward, spec.decimals);

  const stopDistanceUnits = Number((slDist / spec.pipSize).toFixed(1));

  return {
    direction,
    entryPrice,
    stopLoss,
    takeProfit,
    stopDistanceUnits,
    riskReward: agentConfig.minRiskReward,
    entryBasis,
    stopLossBasis,
  };
}
