import type {
  Candle,
  FairValueGapZone,
  PairSpec,
  PairSymbol,
  StructureAnalysis,
  Timeframe,
} from '../types/trading';
import { calculateATR, roundPrice, TIMEFRAME_SECONDS } from './forexEngine';

export type SyntheticFamily =
  | 'boom'
  | 'crash'
  | 'range'
  | 'step'
  | 'jump'
  | 'volatility';

export interface SpikeEvent {
  barIndex: number;
  time: number;
  direction: 'UP' | 'DOWN';
  magnitude: number;
  startPrice: number;
  endPrice: number;
}

export interface FvgFillZone {
  id: string;
  type: 'Bullish FVG' | 'Bearish FVG';
  startIndex: number;
  top: number;
  bottom: number;
  midpoint: number;
  fillProgressPct: number; // 0 = completely unfilled, 100 = touched opposite edge
  distancePts: number;
  status: 'Inside Zone' | 'Partial Fill' | 'Unfilled';
}

export interface BoomCrashRegime {
  family: 'boom' | 'crash';
  cadenceTicks: number; // 300 | 500 | 600 | 1000
  spikeDirection: 'UP' | 'DOWN';
  ticksSinceLastSpike: number;
  barsSinceLastSpike: number;
  avgBarsBetweenSpikes: number;
  exhaustionPct: number; // 0-100 clamped gauge meter
  rawExhaustionPct: number; // can exceed 100 when overdue
  status:
    | 'Post-Spike Cooling'
    | 'Mid-Cycle Drift'
    | 'High Exhaustion Zone'
    | 'Overdue Spike Window';
  recentSpikes: SpikeEvent[];
  fvgFillZones: FvgFillZone[];
  edgeNote: string;
}

export interface RangeBreakRegime {
  family: 'range';
  cadenceTicks: number; // 100 | 200
  upperBound: number;
  lowerBound: number;
  midpoint: number;
  rangeWidthPts: number;
  positionPct: number; // 0 = lower bound, 100 = upper bound (can exceed 0..100 on breakout)
  boundaryTouches: number;
  barsInChannel: number;
  compressionRatio: number; // < 1.0 indicates volatility squeeze
  breakoutPressurePct: number; // 0-100
  distanceToUpperPts: number;
  distanceToLowerPts: number;
  status:
    | 'Active Breakout Above'
    | 'Active Breakout Below'
    | 'Testing Upper Bound'
    | 'Testing Lower Bound'
    | 'Compression Squeeze'
    | 'Mid-Range Equilibrium';
  edgeNote: string;
}

export interface GeneralSyntheticRegime {
  family: 'step' | 'jump' | 'volatility';
  streakCount: number;
  streakDirection: 'Bullish' | 'Bearish' | 'Flat';
  volatilityExpansionPct: number; // ATR(7) / ATR(28) * 100
  jumpEventsCount: number;
  recentJumpIndex: number | null;
  status: string;
  edgeNote: string;
}

export interface SyntheticRegimeAnalysis {
  symbol: PairSymbol;
  family: SyntheticFamily;
  boomCrash: BoomCrashRegime | null;
  rangeBreak: RangeBreakRegime | null;
  general: GeneralSyntheticRegime | null;
}

export function classifySyntheticFamily(symbol: PairSymbol): SyntheticFamily {
  if (symbol.startsWith('BOOM ')) return 'boom';
  if (symbol.startsWith('CRASH ')) return 'crash';
  if (symbol.startsWith('RANGE ')) return 'range';
  if (symbol.startsWith('STEP ')) return 'step';
  if (symbol.startsWith('JUMP ')) return 'jump';
  return 'volatility';
}

function parseCadenceNumber(symbol: PairSymbol, fallback: number): number {
  const match = symbol.match(/\d+/);
  return match ? Number(match[0]) : fallback;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

/**
 * Estimates Deriv ticks per candle based on timeframe.
 * Deriv Boom/Crash indices generate 1 tick every ~1s (1s indices) or ~1s–2s (standard).
 * For higher chart timeframes (15m, 1H, 4H, 1D), multiple spike cycles happen inside each bar,
 * so we normalize tick density proportionally to timeframe while still tracking intra-bar impulses.
 */
export function estimateTicksPerBar(timeframe: Timeframe): number {
  const sec = TIMEFRAME_SECONDS[timeframe];
  // Boom/Crash ticks arrive ~1 per second on 1m/5m; cap scaling on HTFs so candle exhaustion stays meaningful
  if (sec <= 60) return 60;
  if (sec <= 300) return 150;
  if (sec <= 900) return 220;
  if (sec <= 1800) return 260;
  return 300;
}

export function detectBoomCrashSpikes(
  candles: Candle[],
  spec: PairSpec,
  family: 'boom' | 'crash'
): SpikeEvent[] {
  if (candles.length < 6) return [];
  const atrSeries = calculateATR(candles, 14);
  const latestAtr = atrSeries[atrSeries.length - 1] ?? spec.volatility;
  const bodies = candles.map((c) => Math.abs(c.close - c.open));
  const medBody = Math.max(spec.pipSize * 2, median(bodies));
  const impulseFloor = Math.max(medBody * 2.2, latestAtr * 1.05);

  const events: SpikeEvent[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    if (family === 'boom') {
      const upBody = c.close - c.open;
      const upImpulse = c.high - Math.min(c.open, candles[i - 1].close);
      if (upBody >= impulseFloor || (c.close > c.open && upImpulse >= impulseFloor * 1.15)) {
        events.push({
          barIndex: i,
          time: c.time,
          direction: 'UP',
          magnitude: Math.max(upBody, upImpulse),
          startPrice: roundPrice(c.open, spec.decimals),
          endPrice: roundPrice(Math.max(c.close, c.high), spec.decimals),
        });
      }
    } else {
      const downBody = c.open - c.close;
      const downImpulse = Math.max(c.open, candles[i - 1].close) - c.low;
      if (downBody >= impulseFloor || (c.close < c.open && downImpulse >= impulseFloor * 1.15)) {
        events.push({
          barIndex: i,
          time: c.time,
          direction: 'DOWN',
          magnitude: Math.max(downBody, downImpulse),
          startPrice: roundPrice(c.open, spec.decimals),
          endPrice: roundPrice(Math.min(c.close, c.low), spec.decimals),
        });
      }
    }
  }

  return events;
}

export function computeFvgFillZones(
  candles: Candle[],
  spec: PairSpec,
  structureFvgs: FairValueGapZone[],
  spikes: SpikeEvent[]
): FvgFillZone[] {
  if (candles.length === 0) return [];
  const lastPrice = candles[candles.length - 1].close;

  // Merge structural FVGs with spike-origin imbalance zones if not already captured
  const combined: FairValueGapZone[] = [...structureFvgs];
  for (const sp of spikes.slice(-4)) {
    const idx = sp.barIndex;
    if (idx < 1 || idx >= candles.length) continue;
    const prev = candles[idx - 1];
    const bar = candles[idx];
    const top =
      sp.direction === 'UP'
        ? roundPrice(Math.max(bar.open, bar.close) - sp.magnitude * 0.15, spec.decimals)
        : roundPrice(Math.min(prev.low, bar.open), spec.decimals);
    const bottom =
      sp.direction === 'UP'
        ? roundPrice(Math.max(prev.high, bar.open), spec.decimals)
        : roundPrice(Math.min(bar.open, bar.close) + sp.magnitude * 0.15, spec.decimals);

    if (top <= bottom + spec.pipSize) continue;
    const fvgType = sp.direction === 'UP' ? 'Bullish FVG' : 'Bearish FVG';
    const alreadyExists = combined.some(
      (z) =>
        z.type === fvgType &&
        Math.abs(z.midpoint - (top + bottom) / 2) <= spec.volatility * 0.5
    );
    if (alreadyExists) continue;

    // Only keep if price hasn't completely blown past the far edge since creation
    const farFilled = candles.slice(idx + 1).some((c) =>
      fvgType === 'Bullish FVG' ? c.low <= bottom : c.high >= top
    );
    if (!farFilled) {
      combined.push({
        id: `spike-fvg-${idx}`,
        type: fvgType,
        startIndex: idx,
        top,
        bottom,
        midpoint: roundPrice((top + bottom) / 2, spec.decimals),
      });
    }
  }

  return combined
    .slice(-4)
    .reverse()
    .map((z) => {
      const height = Math.max(spec.pipSize, z.top - z.bottom);
      let fillProgressPct = 0;
      let status: FvgFillZone['status'] = 'Unfilled';
      let distancePts = 0;

      if (z.type === 'Bullish FVG') {
        // Price approaches from above into [bottom, top]
        if (lastPrice >= z.top) {
          fillProgressPct = 0;
          distancePts = Number(((lastPrice - z.top) / spec.pipSize).toFixed(1));
          status = 'Unfilled';
        } else if (lastPrice > z.bottom) {
          fillProgressPct = Math.min(
            100,
            Math.max(0, Math.round(((z.top - lastPrice) / height) * 100))
          );
          distancePts = 0;
          status = 'Inside Zone';
        } else {
          fillProgressPct = 100;
          distancePts = Number(((z.bottom - lastPrice) / spec.pipSize).toFixed(1));
          status = 'Partial Fill';
        }
      } else {
        // Bearish FVG: price approaches from below into [bottom, top]
        if (lastPrice <= z.bottom) {
          fillProgressPct = 0;
          distancePts = Number(((z.bottom - lastPrice) / spec.pipSize).toFixed(1));
          status = 'Unfilled';
        } else if (lastPrice < z.top) {
          fillProgressPct = Math.min(
            100,
            Math.max(0, Math.round(((lastPrice - z.bottom) / height) * 100))
          );
          distancePts = 0;
          status = 'Inside Zone';
        } else {
          fillProgressPct = 100;
          distancePts = Number(((lastPrice - z.top) / spec.pipSize).toFixed(1));
          status = 'Partial Fill';
        }
      }

      if (fillProgressPct > 0 && status === 'Unfilled') {
        status = 'Partial Fill';
      }

      return {
        id: z.id,
        type: z.type,
        startIndex: z.startIndex,
        top: z.top,
        bottom: z.bottom,
        midpoint: z.midpoint,
        fillProgressPct,
        distancePts,
        status,
      };
    });
}

export function analyzeBoomCrashRegime(
  candles: Candle[],
  spec: PairSpec,
  timeframe: Timeframe,
  structureFvgs: FairValueGapZone[],
  liveTicksOffset = 0
): BoomCrashRegime {
  const family: 'boom' | 'crash' = spec.symbol.startsWith('BOOM ')
    ? 'boom'
    : 'crash';
  const cadenceTicks = parseCadenceNumber(spec.symbol, 500);
  const spikeDirection = family === 'boom' ? 'UP' : 'DOWN';
  const spikes = detectBoomCrashSpikes(candles, spec, family);

  const lastIdx = Math.max(0, candles.length - 1);
  const lastSpike = spikes[spikes.length - 1];
  const barsSinceLastSpike = lastSpike
    ? Math.max(0, lastIdx - lastSpike.barIndex)
    : Math.min(candles.length, Math.max(6, Math.round(candles.length * 0.45)));

  let avgBarsBetweenSpikes = 0;
  if (spikes.length >= 2) {
    let totalGap = 0;
    for (let i = 1; i < spikes.length; i++) {
      totalGap += spikes[i].barIndex - spikes[i - 1].barIndex;
    }
    avgBarsBetweenSpikes = Number((totalGap / (spikes.length - 1)).toFixed(1));
  } else {
    avgBarsBetweenSpikes = Math.max(8, barsSinceLastSpike);
  }

  // Convert bars since last spike + live intra-bar ticks into estimated tick count
  const ticksPerBar = estimateTicksPerBar(timeframe);
  const normalizedFromBars = Math.round(barsSinceLastSpike * (ticksPerBar * 0.65));
  const ticksSinceLastSpike = Math.max(0, normalizedFromBars + Math.max(0, liveTicksOffset));

  const rawExhaustionPct = Math.round((ticksSinceLastSpike / cadenceTicks) * 100);
  const exhaustionPct = Math.min(100, Math.max(0, rawExhaustionPct));

  let status: BoomCrashRegime['status'] = 'Post-Spike Cooling';
  if (rawExhaustionPct >= 100) {
    status = 'Overdue Spike Window';
  } else if (rawExhaustionPct >= 75) {
    status = 'High Exhaustion Zone';
  } else if (rawExhaustionPct >= 40) {
    status = 'Mid-Cycle Drift';
  }

  const fvgFillZones = computeFvgFillZones(
    candles,
    spec,
    structureFvgs,
    spikes
  );

  const nearestFvg = fvgFillZones[0];
  let edgeNote: string;
  if (family === 'boom') {
    edgeNote =
      rawExhaustionPct >= 75
        ? `Drift exhaustion high (${rawExhaustionPct}% of ${cadenceTicks}-tick cycle); favor spike-catch LONG triggers${nearestFvg ? ` near FVG ${roundPrice(nearestFvg.midpoint, spec.decimals)}` : ''}.`
        : `Post-spike cooling (${ticksSinceLastSpike}/${cadenceTicks} ticks); scalping drift requires tight SL above last spike high.`;
  } else {
    edgeNote =
      rawExhaustionPct >= 75
        ? `Rally exhaustion high (${rawExhaustionPct}% of ${cadenceTicks}-tick cycle); favor drop-catch SHORT triggers${nearestFvg ? ` near FVG ${roundPrice(nearestFvg.midpoint, spec.decimals)}` : ''}.`
        : `Post-drop cooling (${ticksSinceLastSpike}/${cadenceTicks} ticks); fading upward drift carries sudden drop risk.`;
  }

  return {
    family,
    cadenceTicks,
    spikeDirection,
    ticksSinceLastSpike,
    barsSinceLastSpike,
    avgBarsBetweenSpikes,
    exhaustionPct,
    rawExhaustionPct,
    status,
    recentSpikes: spikes.slice(-6),
    fvgFillZones,
    edgeNote,
  };
}

export function analyzeRangeBreakRegime(
  candles: Candle[],
  spec: PairSpec
): RangeBreakRegime {
  const cadenceTicks = parseCadenceNumber(spec.symbol, 100);
  const window = candles.slice(-42);
  const coreWindow = window.length > 8 ? window.slice(0, -1) : window;
  const lastPrice = candles[candles.length - 1]?.close ?? spec.basePrice;

  // Use 90th / 10th percentile-like trimmed extremes so a single breakout candle doesn't distort the channel
  const highs = coreWindow.map((c) => c.high).sort((a, b) => a - b);
  const lows = coreWindow.map((c) => c.low).sort((a, b) => a - b);
  const trimIdxHigh = Math.max(0, Math.floor(highs.length * 0.9) - 1);
  const trimIdxLow = Math.min(lows.length - 1, Math.floor(lows.length * 0.1));

  const upperBound = roundPrice(
    highs[trimIdxHigh] ?? spec.basePrice + spec.volatility,
    spec.decimals
  );
  const lowerBound = roundPrice(
    Math.min(
      lows[trimIdxLow] ?? spec.basePrice - spec.volatility,
      upperBound - spec.pipSize * 5
    ),
    spec.decimals
  );
  const midpoint = roundPrice((upperBound + lowerBound) / 2, spec.decimals);
  const width = Math.max(spec.pipSize * 5, upperBound - lowerBound);
  const rangeWidthPts = Number((width / spec.pipSize).toFixed(1));

  const positionPct = Number((((lastPrice - lowerBound) / width) * 100).toFixed(1));
  const upperBand = upperBound - width * 0.14;
  const lowerBand = lowerBound + width * 0.14;

  let boundaryTouches = 0;
  let barsInChannel = 0;
  for (const c of window) {
    if (c.close <= upperBound && c.close >= lowerBound) {
      barsInChannel += 1;
    }
    if (c.high >= upperBand || c.low <= lowerBand) {
      boundaryTouches += 1;
    }
  }

  const atrFast = calculateATR(candles.slice(-14), 5);
  const atrSlow = calculateATR(candles, 21);
  const recentAtr = atrFast[atrFast.length - 1] ?? spec.volatility;
  const baseAtr = atrSlow[atrSlow.length - 1] ?? spec.volatility;
  const compressionRatio = Number(
    (recentAtr / Math.max(spec.pipSize, baseAtr)).toFixed(2)
  );

  // Combine channel touch density + volatility squeeze + proximity to edge
  const edgeProximity = Math.min(
    100,
    Math.max(0, Math.abs(positionPct - 50) * 2)
  );
  const touchDensity = Math.min(100, (boundaryTouches / Math.max(6, window.length * 0.35)) * 100);
  const squeezeBoost = compressionRatio < 0.88 ? 22 : compressionRatio < 1.0 ? 10 : 0;
  const breakoutPressurePct = Math.min(
    100,
    Math.max(
      10,
      Math.round(edgeProximity * 0.45 + touchDensity * 0.4 + squeezeBoost)
    )
  );

  const distanceToUpperPts = Number(
    ((upperBound - lastPrice) / spec.pipSize).toFixed(1)
  );
  const distanceToLowerPts = Number(
    ((lastPrice - lowerBound) / spec.pipSize).toFixed(1)
  );

  let status: RangeBreakRegime['status'] = 'Mid-Range Equilibrium';
  if (lastPrice > upperBound) {
    status = 'Active Breakout Above';
  } else if (lastPrice < lowerBound) {
    status = 'Active Breakout Below';
  } else if (positionPct >= 82) {
    status = 'Testing Upper Bound';
  } else if (positionPct <= 18) {
    status = 'Testing Lower Bound';
  } else if (compressionRatio <= 0.85) {
    status = 'Compression Squeeze';
  }

  const edgeNote =
    status === 'Active Breakout Above' || status === 'Active Breakout Below'
      ? `Price broke ${status === 'Active Breakout Above' ? 'above upper' : 'below lower'} bound; watch retest of ${status === 'Active Breakout Above' ? upperBound : lowerBound} for continuation.`
      : status === 'Testing Upper Bound' || status === 'Testing Lower Bound'
        ? `Near ${status === 'Testing Upper Bound' ? 'upper' : 'lower'} boundary (${boundaryTouches} touches in ${cadenceTicks}-touch engine); high breakout or rejection inflection.`
        : `Price centered inside ${rangeWidthPts}pt channel (${breakoutPressurePct}% breakout pressure); wait for boundary test.`;

  return {
    family: 'range',
    cadenceTicks,
    upperBound,
    lowerBound,
    midpoint,
    rangeWidthPts,
    positionPct,
    boundaryTouches,
    barsInChannel,
    compressionRatio,
    breakoutPressurePct,
    distanceToUpperPts,
    distanceToLowerPts,
    status,
    edgeNote,
  };
}

export function analyzeGeneralSyntheticRegime(
  candles: Candle[],
  spec: PairSpec,
  family: 'step' | 'jump' | 'volatility'
): GeneralSyntheticRegime {
  const lastIdx = candles.length - 1;
  const lastClose = candles[lastIdx]?.close ?? spec.basePrice;
  const prevClose = candles[Math.max(0, lastIdx - 1)]?.close ?? lastClose;
  const streakDir: GeneralSyntheticRegime['streakDirection'] =
    lastClose > prevClose
      ? 'Bullish'
      : lastClose < prevClose
        ? 'Bearish'
        : 'Flat';

  let streakCount = 0;
  for (let i = lastIdx; i >= 1; i--) {
    const dir =
      candles[i].close > candles[i - 1].close
        ? 'Bullish'
        : candles[i].close < candles[i - 1].close
          ? 'Bearish'
          : 'Flat';
    if (dir === streakDir && dir !== 'Flat') {
      streakCount += 1;
    } else {
      break;
    }
  }

  const atrShort = calculateATR(candles.slice(-16), 7);
  const atrLong = calculateATR(candles, 28);
  const sVal = atrShort[atrShort.length - 1] ?? spec.volatility;
  const lVal = atrLong[atrLong.length - 1] ?? spec.volatility;
  const volatilityExpansionPct = Math.round((sVal / Math.max(spec.pipSize, lVal)) * 100);

  let jumpEventsCount = 0;
  let recentJumpIndex: number | null = null;
  for (let i = 1; i < candles.length; i++) {
    const move = Math.abs(candles[i].close - candles[i].open);
    if (move >= lVal * 1.9) {
      jumpEventsCount += 1;
      recentJumpIndex = i;
    }
  }

  let status = 'Balanced Volatility';
  let edgeNote = `Volatility running at ${volatilityExpansionPct}% of 28-bar baseline.`;

  if (family === 'step') {
    status = `${streakCount}-Bar ${streakDir} Step Run`;
    edgeNote = `Symmetric ${spec.pipSize}pt step algorithm (${streakCount} consecutive ${streakDir.toLowerCase()} closes); mean reversion sharpens after 5+ steps.`;
  } else if (family === 'jump') {
    status =
      recentJumpIndex !== null && lastIdx - recentJumpIndex <= 3
        ? 'Post-Jump Impulse'
        : volatilityExpansionPct >= 120
          ? 'Elevated Jump Regime'
          : 'Quiet Pre-Jump Drift';
    edgeNote = `${jumpEventsCount} jump impulses detected in window; volatility at ${volatilityExpansionPct}% baseline.`;
  } else {
    status =
      volatilityExpansionPct >= 120
        ? 'Volatility Expansion'
        : volatilityExpansionPct <= 82
          ? 'Volatility Compression'
          : 'Normal Regime';
    edgeNote = `${spec.symbol} algorithmic volatility running at ${volatilityExpansionPct}% of baseline (${streakCount}-bar ${streakDir.toLowerCase()} streak).`;
  }

  return {
    family,
    streakCount,
    streakDirection: streakDir,
    volatilityExpansionPct,
    jumpEventsCount,
    recentJumpIndex,
    status,
    edgeNote,
  };
}

export function analyzeSyntheticRegime(
  candles: Candle[],
  spec: PairSpec,
  timeframe: Timeframe,
  structure: StructureAnalysis,
  liveTicksOffset = 0
): SyntheticRegimeAnalysis | null {
  if (spec.category !== 'synthetic' || candles.length === 0) {
    return null;
  }

  const family = classifySyntheticFamily(spec.symbol);

  if (family === 'boom' || family === 'crash') {
    return {
      symbol: spec.symbol,
      family,
      boomCrash: analyzeBoomCrashRegime(
        candles,
        spec,
        timeframe,
        structure.fairValueGaps,
        liveTicksOffset
      ),
      rangeBreak: null,
      general: null,
    };
  }

  if (family === 'range') {
    return {
      symbol: spec.symbol,
      family,
      boomCrash: null,
      rangeBreak: analyzeRangeBreakRegime(candles, spec),
      general: null,
    };
  }

  return {
    symbol: spec.symbol,
    family,
    boomCrash: null,
    rangeBreak: null,
    general: analyzeGeneralSyntheticRegime(candles, spec, family),
  };
}
