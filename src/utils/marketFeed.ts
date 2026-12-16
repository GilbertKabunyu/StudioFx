import type { Candle, ForexSymbol, Timeframe } from '../types/trading';
import { roundPrice, TIMEFRAME_SECONDS } from './forexEngine';

export const FX_YAHOO_SYMBOLS: Record<ForexSymbol, string> = {
  'XAU/USD': 'GC=F',
  'EUR/USD': 'EURUSD=X',
  'GBP/USD': 'GBPUSD=X',
  'USD/JPY': 'USDJPY=X',
  'AUD/USD': 'AUDUSD=X',
  'USD/CHF': 'USDCHF=X',
  'EUR/GBP': 'EURGBP=X',
};

interface YahooChartResult {
  meta?: {
    regularMarketPrice?: number;
    regularMarketTime?: number;
  };
  timestamp?: number[];
  indicators?: {
    quote?: Array<{
      open?: Array<number | null>;
      high?: Array<number | null>;
      low?: Array<number | null>;
      close?: Array<number | null>;
      volume?: Array<number | null>;
    }>;
  };
}

export function parseYahooChartResponse(
  rawJson: unknown,
  decimals: number
): { candles: Candle[]; latestPrice: number | null; latestTime: number | null } {
  const root = rawJson as { chart?: { result?: YahooChartResult[] } };
  const result = root?.chart?.result?.[0];
  if (!result || !Array.isArray(result.timestamp)) {
    return { candles: [], latestPrice: null, latestTime: null };
  }

  const quote = result.indicators?.quote?.[0];
  const opens = quote?.open ?? [];
  const highs = quote?.high ?? [];
  const lows = quote?.low ?? [];
  const closes = quote?.close ?? [];
  const volumes = quote?.volume ?? [];

  const candles: Candle[] = [];
  for (let i = 0; i < result.timestamp.length; i++) {
    const t = result.timestamp[i];
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (
      typeof t !== 'number' ||
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c)
    ) {
      continue;
    }

    const rOpen = roundPrice(o, decimals);
    const rClose = roundPrice(c, decimals);
    const rHigh = roundPrice(Math.max(h, o, c), decimals);
    const rLow = roundPrice(Math.min(l, o, c), decimals);
    const vol =
      typeof volumes[i] === 'number' && Number.isFinite(volumes[i]) && (volumes[i] as number) > 0
        ? Math.round(volumes[i] as number)
        : 1000;

    candles.push({
      time: t,
      open: rOpen,
      high: rHigh,
      low: rLow,
      close: rClose,
      volume: vol,
    });
  }

  candles.sort((a, b) => a.time - b.time);

  const rawPrice = result.meta?.regularMarketPrice;
  const latestPrice =
    typeof rawPrice === 'number' && Number.isFinite(rawPrice)
      ? roundPrice(rawPrice, decimals)
      : candles.length > 0
        ? candles[candles.length - 1].close
        : null;

  const latestTime =
    typeof result.meta?.regularMarketTime === 'number'
      ? result.meta.regularMarketTime
      : candles.length > 0
        ? candles[candles.length - 1].time
        : null;

  if (latestPrice !== null && candles.length > 0) {
    const last = candles[candles.length - 1];
    candles[candles.length - 1] = {
      ...last,
      close: latestPrice,
      high: roundPrice(Math.max(last.high, latestPrice), decimals),
      low: roundPrice(Math.min(last.low, latestPrice), decimals),
    };
  }

  return { candles, latestPrice, latestTime };
}

export function aggregateCandlesToTimeframe(
  sourceCandles: Candle[],
  targetTimeframe: Timeframe
): Candle[] {
  if (sourceCandles.length === 0) return [];
  const bucketSec = TIMEFRAME_SECONDS[targetTimeframe];
  const buckets = new Map<number, Candle>();

  for (const c of sourceCandles) {
    const bucketStart = Math.floor(c.time / bucketSec) * bucketSec;
    const existing = buckets.get(bucketStart);
    if (!existing) {
      buckets.set(bucketStart, {
        time: bucketStart,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

export function parseDerivCandlesResponse(
  rawCandles: unknown,
  decimals: number
): Candle[] {
  if (!Array.isArray(rawCandles)) return [];
  const result: Candle[] = [];
  for (const item of rawCandles) {
    const row = item as {
      epoch?: number;
      open?: number | string;
      high?: number | string;
      low?: number | string;
      close?: number | string;
    };
    const epoch = Number(row.epoch);
    const open = Number(row.open);
    const high = Number(row.high);
    const low = Number(row.low);
    const close = Number(row.close);
    if (
      !Number.isFinite(epoch) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }
    result.push({
      time: epoch,
      open: roundPrice(open, decimals),
      high: roundPrice(Math.max(high, open, close), decimals),
      low: roundPrice(Math.min(low, open, close), decimals),
      close: roundPrice(close, decimals),
      volume: 1200,
    });
  }
  return result.sort((a, b) => a.time - b.time);
}
