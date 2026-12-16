import type {
  Candle,
  PairSpec,
  PairSymbol,
  TradeDirection,
} from '../types/trading';
import { roundPrice } from './forexEngine';
import {
  calculateRiskReward,
  calculateSuggestedLots,
  pipValuePerStandardLotUsd,
} from './riskMath';

export type DrawingTool = 'select' | 'trendline' | 'hline' | 'fib';

export interface ChartPoint {
  time: number; // Unix seconds
  price: number;
}

export interface HLineDrawing {
  id: string;
  pair: PairSymbol;
  type: 'hline';
  price: number;
  createdAt: number;
}

export interface TrendlineDrawing {
  id: string;
  pair: PairSymbol;
  type: 'trendline';
  p1: ChartPoint;
  p2: ChartPoint;
  createdAt: number;
}

export interface FibDrawing {
  id: string;
  pair: PairSymbol;
  type: 'fib';
  p1: ChartPoint;
  p2: ChartPoint;
  createdAt: number;
}

export type ChartDrawing = HLineDrawing | TrendlineDrawing | FibDrawing;

export interface ChartPlotBounds {
  padLeft: number;
  padRight: number;
  padTop: number;
  priceAreaBottom: number;
  width: number;
  height: number;
  minPrice: number;
  maxPrice: number;
  candleCount: number;
}

export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;

export const CHART_DRAWINGS_STORAGE_KEY = 'studio_fx_drawings_v1';

export function priceToY(price: number, bounds: ChartPlotBounds): number {
  const plotHeight = Math.max(80, bounds.priceAreaBottom - bounds.padTop);
  const totalSpan = Math.max(1e-9, bounds.maxPrice - bounds.minPrice);
  return bounds.padTop + ((bounds.maxPrice - price) / totalSpan) * plotHeight;
}

export function yToPrice(
  y: number,
  bounds: ChartPlotBounds,
  decimals: number
): number {
  const plotHeight = Math.max(80, bounds.priceAreaBottom - bounds.padTop);
  const clampedY = Math.max(bounds.padTop, Math.min(bounds.priceAreaBottom, y));
  const ratio = (clampedY - bounds.padTop) / plotHeight;
  const rawPrice = bounds.maxPrice - ratio * (bounds.maxPrice - bounds.minPrice);
  return roundPrice(rawPrice, decimals);
}

function getAverageBarSeconds(visibleCandles: Candle[]): number {
  if (visibleCandles.length < 2) return 3600;
  const span =
    visibleCandles[visibleCandles.length - 1].time - visibleCandles[0].time;
  const avg = span / (visibleCandles.length - 1);
  return avg > 0 ? avg : 3600;
}

export function timeToX(
  time: number,
  visibleCandles: Candle[],
  bounds: ChartPlotBounds
): number {
  const plotWidth = Math.max(80, bounds.width - bounds.padLeft - bounds.padRight);
  const n = visibleCandles.length;
  if (n === 0) return bounds.padLeft;
  const step = plotWidth / n;
  const avgBarSec = getAverageBarSeconds(visibleCandles);

  if (time <= visibleCandles[0].time) {
    const barOffset = (time - visibleCandles[0].time) / avgBarSec;
    return bounds.padLeft + (barOffset + 0.5) * step;
  }

  const lastIdx = n - 1;
  if (time >= visibleCandles[lastIdx].time) {
    const barOffset = (time - visibleCandles[lastIdx].time) / avgBarSec;
    return bounds.padLeft + (lastIdx + barOffset + 0.5) * step;
  }

  for (let i = 0; i < lastIdx; i++) {
    const t0 = visibleCandles[i].time;
    const t1 = visibleCandles[i + 1].time;
    if (time >= t0 && time <= t1) {
      const frac = t1 > t0 ? (time - t0) / (t1 - t0) : 0;
      return bounds.padLeft + (i + frac + 0.5) * step;
    }
  }

  return bounds.padLeft + (lastIdx + 0.5) * step;
}

export function xToTime(
  x: number,
  visibleCandles: Candle[],
  bounds: ChartPlotBounds
): number {
  const plotWidth = Math.max(80, bounds.width - bounds.padLeft - bounds.padRight);
  const n = visibleCandles.length;
  if (n === 0) return Math.floor(Date.now() / 1000);
  const step = plotWidth / n;
  const avgBarSec = getAverageBarSeconds(visibleCandles);

  const floatIdx = (x - bounds.padLeft) / step - 0.5;
  if (floatIdx <= 0) {
    return Math.round(visibleCandles[0].time + floatIdx * avgBarSec);
  }
  const lastIdx = n - 1;
  if (floatIdx >= lastIdx) {
    return Math.round(
      visibleCandles[lastIdx].time + (floatIdx - lastIdx) * avgBarSec
    );
  }

  const lo = Math.floor(floatIdx);
  const hi = Math.min(lastIdx, lo + 1);
  const frac = floatIdx - lo;
  const t0 = visibleCandles[lo].time;
  const t1 = visibleCandles[hi].time;
  return Math.round(t0 + frac * (t1 - t0));
}

export interface FibLevel {
  ratio: number;
  label: string;
  price: number;
}

export function computeFibLevels(
  startPrice: number,
  endPrice: number,
  decimals: number
): FibLevel[] {
  const diff = startPrice - endPrice;
  return FIB_RATIOS.map((ratio) => ({
    ratio,
    label: ratio === 0 ? '0%' : ratio === 1 ? '100%' : `${(ratio * 100).toFixed(1)}%`,
    price: roundPrice(endPrice + diff * ratio, decimals),
  }));
}

export function clampSlTpForDirection(
  spec: PairSpec,
  direction: TradeDirection,
  entryPrice: number,
  stopLoss: number,
  takeProfit: number
): { stopLoss: number; takeProfit: number } {
  const minBuffer = spec.pipSize * 2;
  if (direction === 'LONG') {
    return {
      stopLoss: roundPrice(Math.min(stopLoss, entryPrice - minBuffer), spec.decimals),
      takeProfit: roundPrice(
        Math.max(takeProfit, entryPrice + minBuffer),
        spec.decimals
      ),
    };
  }
  return {
    stopLoss: roundPrice(Math.max(stopLoss, entryPrice + minBuffer), spec.decimals),
    takeProfit: roundPrice(
      Math.min(takeProfit, entryPrice - minBuffer),
      spec.decimals
    ),
  };
}

export interface DragTradeMetrics {
  stopLoss: number;
  takeProfit: number;
  slPips: number;
  tpPips: number;
  riskReward: number;
  suggestedLots: number;
  effectiveLots: number;
  riskUsd: number;
  rewardUsd: number;
}

export function computeDragTradeMetrics(params: {
  spec: PairSpec;
  direction: TradeDirection;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  accountEquity: number;
  riskPerTradePct: number;
  gbpUsdRate?: number;
  fixedLots?: number | null;
}): DragTradeMetrics {
  const {
    spec,
    direction,
    entryPrice,
    accountEquity,
    riskPerTradePct,
    gbpUsdRate = 1.2718,
    fixedLots = null,
  } = params;

  const { stopLoss, takeProfit } = clampSlTpForDirection(
    spec,
    direction,
    entryPrice,
    params.stopLoss,
    params.takeProfit
  );

  const slDist = Math.abs(entryPrice - stopLoss);
  const tpDist = Math.abs(takeProfit - entryPrice);
  const slPips = Number((slDist / spec.pipSize).toFixed(1));
  const tpPips = Number((tpDist / spec.pipSize).toFixed(1));
  const riskReward = calculateRiskReward(
    direction,
    entryPrice,
    stopLoss,
    takeProfit
  );

  const suggestedLots = calculateSuggestedLots(
    accountEquity,
    riskPerTradePct,
    entryPrice,
    stopLoss,
    spec,
    gbpUsdRate
  );

  const effectiveLots =
    fixedLots !== null &&
    Number.isFinite(fixedLots) &&
    fixedLots >= spec.minLot &&
    fixedLots <= spec.maxLot
      ? fixedLots
      : suggestedLots;

  let riskUsd = 0;
  let rewardUsd = 0;

  if (spec.category === 'synthetic') {
    riskUsd = Number(
      (slDist * spec.contractMultiplier * effectiveLots).toFixed(2)
    );
    rewardUsd = Number(
      (tpDist * spec.contractMultiplier * effectiveLots).toFixed(2)
    );
  } else {
    const pipVal = pipValuePerStandardLotUsd(spec, entryPrice, gbpUsdRate);
    riskUsd = Number((slPips * pipVal * effectiveLots).toFixed(2));
    rewardUsd = Number((tpPips * pipVal * effectiveLots).toFixed(2));
  }

  return {
    stopLoss,
    takeProfit,
    slPips,
    tpPips,
    riskReward,
    suggestedLots,
    effectiveLots,
    riskUsd,
    rewardUsd,
  };
}

export function hitTestSlTpLine(
  x: number,
  y: number,
  slPrice: number | null,
  tpPrice: number | null,
  bounds: ChartPlotBounds,
  thresholdPx = 9
): 'sl' | 'tp' | null {
  if (
    x < bounds.padLeft ||
    x > bounds.width - bounds.padRight ||
    y < bounds.padTop - thresholdPx ||
    y > bounds.priceAreaBottom + thresholdPx
  ) {
    return null;
  }

  const slDist =
    slPrice !== null && slPrice >= bounds.minPrice && slPrice <= bounds.maxPrice
      ? Math.abs(y - priceToY(slPrice, bounds))
      : Infinity;
  const tpDist =
    tpPrice !== null && tpPrice >= bounds.minPrice && tpPrice <= bounds.maxPrice
      ? Math.abs(y - priceToY(tpPrice, bounds))
      : Infinity;

  if (slDist > thresholdPx && tpDist > thresholdPx) return null;
  return slDist <= tpDist ? 'sl' : 'tp';
}

function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function hitTestDrawing(
  x: number,
  y: number,
  drawings: ChartDrawing[],
  visibleCandles: Candle[],
  bounds: ChartPlotBounds,
  decimals: number,
  thresholdPx = 8
): string | null {
  if (x < bounds.padLeft || x > bounds.width - bounds.padRight) return null;
  if (y < bounds.padTop || y > bounds.priceAreaBottom) return null;

  for (let i = drawings.length - 1; i >= 0; i--) {
    const d = drawings[i];
    if (d.type === 'hline') {
      const ly = priceToY(d.price, bounds);
      if (Math.abs(y - ly) <= thresholdPx) return d.id;
    } else if (d.type === 'trendline') {
      const x1 = timeToX(d.p1.time, visibleCandles, bounds);
      const y1 = priceToY(d.p1.price, bounds);
      const x2 = timeToX(d.p2.time, visibleCandles, bounds);
      const y2 = priceToY(d.p2.price, bounds);
      if (pointToSegmentDistance(x, y, x1, y1, x2, y2) <= thresholdPx) {
        return d.id;
      }
    } else if (d.type === 'fib') {
      const x1 = timeToX(d.p1.time, visibleCandles, bounds);
      const x2 = timeToX(d.p2.time, visibleCandles, bounds);
      const minX = Math.min(x1, x2) - thresholdPx;
      const maxX = Math.max(x1, x2) + thresholdPx;
      if (x >= minX && x <= maxX) {
        const levels = computeFibLevels(d.p1.price, d.p2.price, decimals);
        for (const lvl of levels) {
          const ly = priceToY(lvl.price, bounds);
          if (Math.abs(y - ly) <= thresholdPx) {
            return d.id;
          }
        }
      }
    }
  }
  return null;
}

export function loadChartDrawings(): ChartDrawing[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CHART_DRAWINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChartDrawing =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.pair === 'string' &&
        (item.type === 'hline' || item.type === 'trendline' || item.type === 'fib')
    );
  } catch {
    return [];
  }
}

export function saveChartDrawings(drawings: ChartDrawing[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CHART_DRAWINGS_STORAGE_KEY,
      JSON.stringify(drawings.slice(-200))
    );
  } catch {
    // Ignore storage quota errors
  }
}
