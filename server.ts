import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-4-hydrogen';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message:
        'Gemini API key was rejected or is invalid. Please check your GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Gemini API quota exceeded. Please wait a moment or check your billing quota in Settings > Secrets.',
    };
  }
  return {
    status: 502,
    message: `AI agent request failed: ${raw}`,
  };
}

interface AnalyzeRequestBody {
  pair: string;
  category?: 'forex' | 'synthetic';
  brokerLabel?: string;
  timeframe: string;
  bid: number;
  ask: number;
  decimals: number;
  pipSize: number;
  technicals: {
    ema20: number;
    ema50: number;
    rsi14: number;
    atr14: number;
    trend: string;
    support: number;
    resistance: number;
    changePct24h: number;
    high24h: number;
    low24h: number;
  };
  structure?: {
    marketStructure: string;
    liquiditySweep: string;
    swingHigh: number;
    swingLow: number;
    orderBlocks: Array<{ type: string; top: number; bottom: number }>;
    fairValueGaps: Array<{ type: string; top: number; bottom: number }>;
    patterns: Array<{ name: string; bias: string; signalPrice: number; suggestedStopLoss: number }>;
    priceActionStopLong: number;
    priceActionStopShort: number;
    smcStopLong: number;
    smcStopShort: number;
  };
  recentCandles: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
  }>;
  agentConfig: {
    strategyStyle: string;
    confluenceModes?: string[];
    riskPerTradePct: number;
    minRiskReward: number;
    maxOpenPositions: number;
  };
  openPositionsCount: number;
  accountEquity: number;
  syntheticRegimeNote?: string;
}

interface ChatRequestBody {
  message: string;
  history: Array<{ role: 'user' | 'agent'; text: string }>;
  activePair: string;
  category?: 'forex' | 'synthetic';
  brokerLabel?: string;
  timeframe: string;
  marketContext: {
    bid: number;
    ask: number;
    ema20: number;
    ema50: number;
    rsi14: number;
    atr14: number;
    trend: string;
    support: number;
    resistance: number;
    marketStructure?: string;
    liquiditySweep?: string;
    latestPattern?: string;
    syntheticRegimeNote?: string;
  };
  agentConfig: {
    strategyStyle: string;
    confluenceModes?: string[];
    riskPerTradePct: number;
    minRiskReward: number;
  };
  portfolioMetrics: {
    equity: number;
    balance: number;
    unrealizedPnl: number;
    openCount: number;
  };
}

const FX_SYMBOLS: Record<
  string,
  { yahoo: string; decimals: number }
> = {
  'XAU/USD': { yahoo: 'GC=F', decimals: 2 },
  'EUR/USD': { yahoo: 'EURUSD=X', decimals: 5 },
  'GBP/USD': { yahoo: 'GBPUSD=X', decimals: 5 },
  'USD/JPY': { yahoo: 'USDJPY=X', decimals: 3 },
  'AUD/USD': { yahoo: 'AUDUSD=X', decimals: 5 },
  'USD/CHF': { yahoo: 'USDCHF=X', decimals: 5 },
  'EUR/GBP': { yahoo: 'EURGBP=X', decimals: 5 },
};

const DERIV_PUBLIC_WS_URL = 'wss://api.derivws.com/trading/v1/options/ws/public';

const DERIV_SYMBOLS: Record<
  string,
  { derivCode: string; decimals: number }
> = {
  V75: { derivCode: 'R_75', decimals: 4 },
  V100: { derivCode: 'R_100', decimals: 2 },
  V50: { derivCode: 'R_50', decimals: 4 },
  V25: { derivCode: 'R_25', decimals: 3 },
  V10: { derivCode: 'R_10', decimals: 3 },
  'V75 (1s)': { derivCode: '1HZ75V', decimals: 2 },
  'V100 (1s)': { derivCode: '1HZ100V', decimals: 2 },
  'V50 (1s)': { derivCode: '1HZ50V', decimals: 2 },
  'V10 (1s)': { derivCode: '1HZ10V', decimals: 2 },
  'BOOM 1000': { derivCode: 'BOOM1000', decimals: 3 },
  'BOOM 500': { derivCode: 'BOOM500', decimals: 3 },
  'BOOM 300': { derivCode: 'BOOM300N', decimals: 3 },
  'CRASH 1000': { derivCode: 'CRASH1000', decimals: 3 },
  'CRASH 500': { derivCode: 'CRASH500', decimals: 3 },
  'CRASH 300': { derivCode: 'CRASH300N', decimals: 3 },
  'STEP IDX': { derivCode: 'stpRNG', decimals: 1 },
  'JUMP 75': { derivCode: 'JD75', decimals: 2 },
  'JUMP 100': { derivCode: 'JD100', decimals: 2 },
  'JUMP 25': { derivCode: 'JD25', decimals: 2 },
  'RANGE 100': { derivCode: 'RB100', decimals: 1 },
  'V15 (1s)': { derivCode: '1HZ15V', decimals: 3 },
  'V25 (1s)': { derivCode: '1HZ25V', decimals: 2 },
  'V30 (1s)': { derivCode: '1HZ30V', decimals: 3 },
  'V90 (1s)': { derivCode: '1HZ90V', decimals: 3 },
  'BOOM 600': { derivCode: 'BOOM600', decimals: 3 },
  'CRASH 600': { derivCode: 'CRASH600', decimals: 3 },
  'STEP 200': { derivCode: 'stpRNG2', decimals: 1 },
  'STEP 500': { derivCode: 'stpRNG5', decimals: 1 },
  'JUMP 10': { derivCode: 'JD10', decimals: 2 },
  'JUMP 50': { derivCode: 'JD50', decimals: 2 },
  'RANGE 200': { derivCode: 'RB200', decimals: 1 },
  'BULL IDX': { derivCode: 'RDBULL', decimals: 4 },
  'BEAR IDX': { derivCode: 'RDBEAR', decimals: 4 },
};

const DERIV_TIMEFRAME_GRANULARITY: Record<string, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1H': 3600,
  '4H': 14400,
  '1D': 86400,
};

interface ServerCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

const fxCandlesCache = new Map<
  string,
  {
    expiresAt: number;
    payload: {
      ok: true;
      source: string;
      timeframe: string;
      updatedAt: number;
      candlesByPair: Record<string, ServerCandle[]>;
      quotes: Record<string, number>;
    };
  }
>();

let fxQuotesCache: {
  expiresAt: number;
  payload: {
    ok: true;
    source: string;
    updatedAt: number;
    quotes: Record<string, number>;
  };
} | null = null;

const derivCandlesCache = new Map<
  string,
  {
    expiresAt: number;
    payload: {
      ok: true;
      source: string;
      timeframe: string;
      updatedAt: number;
      candlesByPair: Record<string, ServerCandle[]>;
      quotes: Record<string, number>;
    };
  }
>();

const derivLiveQuotes: Record<string, number> = {};
let derivLiveUpdatedAt = 0;
let derivStreamSocket: WebSocket | null = null;
let derivStreamConnecting = false;
let derivPingTimer: ReturnType<typeof setInterval> | null = null;
let derivReconnectTimer: ReturnType<typeof setTimeout> | null = null;

function ensureDerivQuotesStream(): void {
  if (
    derivStreamConnecting ||
    (derivStreamSocket && derivStreamSocket.readyState <= WebSocket.OPEN)
  ) {
    return;
  }
  derivStreamConnecting = true;
  try {
    const ws = new WebSocket(DERIV_PUBLIC_WS_URL);
    derivStreamSocket = ws;

    ws.addEventListener('open', () => {
      derivStreamConnecting = false;
      for (const cfg of Object.values(DERIV_SYMBOLS)) {
        ws.send(JSON.stringify({ ticks: cfg.derivCode, subscribe: 1 }));
      }
      if (derivPingTimer) clearInterval(derivPingTimer);
      derivPingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ ping: 1 }));
        }
      }, 30_000);
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(String(event.data)) as {
          tick?: { symbol?: string; quote?: number | string };
        };
        if (msg.tick?.symbol && msg.tick.quote !== undefined) {
          const entry = Object.entries(DERIV_SYMBOLS).find(
            ([, cfg]) => cfg.derivCode === msg.tick?.symbol
          );
          const q = Number(msg.tick.quote);
          if (entry && Number.isFinite(q)) {
            const [pair, cfg] = entry;
            derivLiveQuotes[pair] = roundServerPrice(q, cfg.decimals);
            derivLiveUpdatedAt = Date.now();
          }
        }
      } catch {
        // Ignore malformed WS message
      }
    });

    const handleDisconnect = () => {
      derivStreamConnecting = false;
      derivStreamSocket = null;
      if (derivPingTimer) {
        clearInterval(derivPingTimer);
        derivPingTimer = null;
      }
      if (!derivReconnectTimer) {
        derivReconnectTimer = setTimeout(() => {
          derivReconnectTimer = null;
          ensureDerivQuotesStream();
        }, 4000);
      }
    };

    ws.addEventListener('close', handleDisconnect);
    ws.addEventListener('error', handleDisconnect);
  } catch {
    derivStreamConnecting = false;
  }
}

async function fetchDerivCandlesBatch(tf: string): Promise<{
  candlesByPair: Record<string, ServerCandle[]>;
  quotes: Record<string, number>;
}> {
  const granularity = DERIV_TIMEFRAME_GRANULARITY[tf] ?? 3600;
  const targetEntries = Object.entries(DERIV_SYMBOLS);

  return new Promise((resolve, reject) => {
    const candlesByPair: Record<string, ServerCandle[]> = {};
    const quotes: Record<string, number> = {};
    let settled = false;
    let ws: WebSocket | null = null;

    const finish = (isTimeout = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (ws && ws.readyState <= WebSocket.OPEN) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
      if (Object.keys(candlesByPair).length > 0) {
        resolve({ candlesByPair, quotes });
      } else {
        reject(
          new Error(
            isTimeout
              ? 'Deriv WebSocket request timed out.'
              : 'Unable to fetch Deriv historical candles.'
          )
        );
      }
    };

    const timeoutId = setTimeout(() => finish(true), 6500);

    try {
      ws = new WebSocket(DERIV_PUBLIC_WS_URL);
      ws.addEventListener('open', () => {
        for (const [, cfg] of targetEntries) {
          ws?.send(
            JSON.stringify({
              ticks_history: cfg.derivCode,
              adjust_start_time: 1,
              count: 96,
              end: 'latest',
              granularity,
              style: 'candles',
            })
          );
        }
      });

      ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            msg_type?: string;
            echo_req?: { ticks_history?: string };
            candles?: Array<{
              epoch?: number;
              open?: number | string;
              high?: number | string;
              low?: number | string;
              close?: number | string;
            }>;
          };
          if (msg.msg_type === 'candles' && Array.isArray(msg.candles)) {
            const derivCode = msg.echo_req?.ticks_history;
            const match = targetEntries.find(
              ([, cfg]) => cfg.derivCode === derivCode
            );
            if (!match) return;
            const [pair, cfg] = match;
            const parsed: ServerCandle[] = [];
            for (const row of msg.candles) {
              const t = Number(row.epoch);
              const o = Number(row.open);
              const h = Number(row.high);
              const l = Number(row.low);
              const c = Number(row.close);
              if (
                !Number.isFinite(t) ||
                !Number.isFinite(o) ||
                !Number.isFinite(h) ||
                !Number.isFinite(l) ||
                !Number.isFinite(c)
              ) {
                continue;
              }
              parsed.push({
                time: t,
                open: roundServerPrice(o, cfg.decimals),
                high: roundServerPrice(Math.max(h, o, c), cfg.decimals),
                low: roundServerPrice(Math.min(l, o, c), cfg.decimals),
                close: roundServerPrice(c, cfg.decimals),
                volume: 1200,
              });
            }
            parsed.sort((a, b) => a.time - b.time);
            if (parsed.length > 0) {
              candlesByPair[pair] = parsed;
              const lastClose = parsed[parsed.length - 1].close;
              quotes[pair] = lastClose;
              derivLiveQuotes[pair] = lastClose;
              derivLiveUpdatedAt = Date.now();
            }
            if (Object.keys(candlesByPair).length >= targetEntries.length) {
              finish(false);
            }
          }
        } catch {
          // Ignore parse error
        }
      });

      ws.addEventListener('error', () => finish(false));
      ws.addEventListener('close', () => finish(false));
    } catch (err) {
      clearTimeout(timeoutId);
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function roundServerPrice(val: number, decimals: number): number {
  const f = Math.pow(10, decimals);
  return Math.round(val * f) / f;
}

async function fetchYahooChart(
  yahooSymbol: string,
  interval: string,
  range: string,
  decimals: number
): Promise<{ candles: ServerCandle[]; latestPrice: number | null }> {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastError: Error | null = null;

  for (const host of hosts) {
    try {
      const url = `https://${host}/v8/finance/chart/${encodeURIComponent(
        yahooSymbol
      )}?interval=${interval}&range=${range}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(7000),
      });
      if (!res.ok) {
        lastError = new Error(`Yahoo HTTP ${res.status}`);
        continue;
      }
      const data = (await res.json()) as {
        chart?: {
          result?: Array<{
            meta?: { regularMarketPrice?: number };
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
          }>;
        };
      };
      const result = data.chart?.result?.[0];
      if (!result || !Array.isArray(result.timestamp)) {
        lastError = new Error('Malformed Yahoo chart response');
        continue;
      }
      const q = result.indicators?.quote?.[0];
      const opens = q?.open ?? [];
      const highs = q?.high ?? [];
      const lows = q?.low ?? [];
      const closes = q?.close ?? [];
      const volumes = q?.volume ?? [];

      const candles: ServerCandle[] = [];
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
        const rOpen = roundServerPrice(o, decimals);
        const rClose = roundServerPrice(c, decimals);
        candles.push({
          time: t,
          open: rOpen,
          high: roundServerPrice(Math.max(h, o, c), decimals),
          low: roundServerPrice(Math.min(l, o, c), decimals),
          close: rClose,
          volume:
            typeof volumes[i] === 'number' && Number.isFinite(volumes[i]) && (volumes[i] as number) > 0
              ? Math.round(volumes[i] as number)
              : 1000,
        });
      }

      candles.sort((a, b) => a.time - b.time);

      const rawPrice = result.meta?.regularMarketPrice;
      const latestPrice =
        typeof rawPrice === 'number' && Number.isFinite(rawPrice)
          ? roundServerPrice(rawPrice, decimals)
          : candles.length > 0
            ? candles[candles.length - 1].close
            : null;

      if (latestPrice !== null && candles.length > 0) {
        const last = candles[candles.length - 1];
        candles[candles.length - 1] = {
          ...last,
          close: latestPrice,
          high: roundServerPrice(Math.max(last.high, latestPrice), decimals),
          low: roundServerPrice(Math.min(last.low, latestPrice), decimals),
        };
      }

      return { candles, latestPrice };
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError ?? new Error('Failed to fetch Yahoo Finance FX data');
}

function aggregate4H(hourly: ServerCandle[]): ServerCandle[] {
  const bucketSec = 4 * 3600;
  const map = new Map<number, ServerCandle>();
  for (const c of hourly) {
    const bucket = Math.floor(c.time / bucketSec) * bucketSec;
    const prev = map.get(bucket);
    if (!prev) {
      map.set(bucket, { ...c, time: bucket });
    } else {
      prev.high = Math.max(prev.high, c.high);
      prev.low = Math.min(prev.low, c.low);
      prev.close = c.close;
      prev.volume += c.volume;
    }
  }
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

async function fetchFrankfurterSpotQuotes(): Promise<Record<string, number>> {
  const res = await fetch(
    'https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,JPY,AUD,CHF',
    { signal: AbortSignal.timeout(6000) }
  );
  if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`);
  const data = (await res.json()) as { rates?: Record<string, number> };
  const r = data.rates ?? {};
  const quotes: Record<string, number> = {};
  if (r.EUR) quotes['EUR/USD'] = roundServerPrice(1 / r.EUR, 5);
  if (r.GBP) quotes['GBP/USD'] = roundServerPrice(1 / r.GBP, 5);
  if (r.JPY) quotes['USD/JPY'] = roundServerPrice(r.JPY, 3);
  if (r.AUD) quotes['AUD/USD'] = roundServerPrice(1 / r.AUD, 5);
  if (r.CHF) quotes['USD/CHF'] = roundServerPrice(r.CHF, 5);
  if (r.EUR && r.GBP) quotes['EUR/GBP'] = roundServerPrice(r.GBP / r.EUR, 5);
  return quotes;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  app.get('/api/market/fx', async (req, res) => {
    const rawTf = String(req.query.timeframe || '1H');
    const tf = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'].includes(rawTf)
      ? rawTf
      : '1H';
    const now = Date.now();
    const cached = fxCandlesCache.get(tf);
    if (cached && cached.expiresAt > now) {
      res.json(cached.payload);
      return;
    }

    const yahooQuery =
      tf === '1m'
        ? { interval: '1m', range: '1d' }
        : tf === '5m'
          ? { interval: '5m', range: '5d' }
          : tf === '15m'
            ? { interval: '15m', range: '5d' }
            : tf === '30m'
              ? { interval: '30m', range: '5d' }
              : tf === '1D'
                ? { interval: '1d', range: '6mo' }
                : { interval: '1h', range: '1mo' };

    try {
      const entries = await Promise.all(
        Object.entries(FX_SYMBOLS).map(async ([pair, cfg]) => {
          const { candles, latestPrice } = await fetchYahooChart(
            cfg.yahoo,
            yahooQuery.interval,
            yahooQuery.range,
            cfg.decimals
          );
          const finalCandles = (
            tf === '4H' ? aggregate4H(candles) : candles
          ).slice(-96);
          return [
            pair,
            {
              candles: finalCandles,
              quote:
                latestPrice ??
                finalCandles[finalCandles.length - 1]?.close ??
                null,
            },
          ] as const;
        })
      );

      const candlesByPair: Record<string, ServerCandle[]> = {};
      const quotes: Record<string, number> = {};
      for (const [pair, val] of entries) {
        if (val.candles.length > 0) candlesByPair[pair] = val.candles;
        if (val.quote !== null) quotes[pair] = val.quote;
      }

      const ttl =
        tf === '1m' || tf === '5m'
          ? 6_000
          : tf === '15m' || tf === '30m' || tf === '1H'
            ? 12_000
            : 30_000;
      const payload = {
        ok: true as const,
        source: 'Yahoo Finance Live FX',
        timeframe: tf,
        updatedAt: Date.now(),
        candlesByPair,
        quotes,
      };
      fxCandlesCache.set(tf, { expiresAt: now + ttl, payload });
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to fetch real FX market data.',
      });
    }
  });

  app.get('/api/market/fx/quotes', async (_req, res) => {
    const now = Date.now();
    if (fxQuotesCache && fxQuotesCache.expiresAt > now) {
      res.json(fxQuotesCache.payload);
      return;
    }

    try {
      const results = await Promise.all(
        Object.entries(FX_SYMBOLS).map(async ([pair, cfg]) => {
          const { latestPrice } = await fetchYahooChart(
            cfg.yahoo,
            '15m',
            '1d',
            cfg.decimals
          );
          return [pair, latestPrice] as const;
        })
      );
      const quotes: Record<string, number> = {};
      for (const [pair, price] of results) {
        if (price !== null) quotes[pair] = price;
      }
      const payload = {
        ok: true as const,
        source: 'Yahoo Finance Live FX',
        updatedAt: Date.now(),
        quotes,
      };
      fxQuotesCache = { expiresAt: now + 5000, payload };
      res.json(payload);
    } catch {
      try {
        const quotes = await fetchFrankfurterSpotQuotes();
        const payload = {
          ok: true as const,
          source: 'ECB / Frankfurter Spot FX',
          updatedAt: Date.now(),
          quotes,
        };
        fxQuotesCache = { expiresAt: now + 15000, payload };
        res.json(payload);
      } catch (err) {
        res.status(502).json({
          ok: false,
          error:
            err instanceof Error ? err.message : 'Unable to fetch FX quotes.',
        });
      }
    }
  });

  app.get('/api/market/deriv', async (req, res) => {
    ensureDerivQuotesStream();
    const rawTf = String(req.query.timeframe || '1H');
    const tf = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'].includes(rawTf)
      ? rawTf
      : '1H';
    const now = Date.now();
    const cached = derivCandlesCache.get(tf);
    if (cached && cached.expiresAt > now) {
      res.json(cached.payload);
      return;
    }

    try {
      const { candlesByPair, quotes } = await fetchDerivCandlesBatch(tf);
      const ttl =
        tf === '1m' || tf === '5m'
          ? 6_000
          : tf === '15m' || tf === '30m' || tf === '1H'
            ? 12_000
            : 30_000;
      const payload = {
        ok: true as const,
        source: 'Deriv Live WS Relay',
        timeframe: tf,
        updatedAt: Date.now(),
        candlesByPair,
        quotes,
      };
      derivCandlesCache.set(tf, { expiresAt: now + ttl, payload });
      res.json(payload);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to fetch real Deriv market data.',
      });
    }
  });

  app.get('/api/market/deriv/quotes', async (_req, res) => {
    ensureDerivQuotesStream();
    if (Object.keys(derivLiveQuotes).length === 0) {
      try {
        const { quotes } = await fetchDerivCandlesBatch('1H');
        res.json({
          ok: true as const,
          source: 'Deriv Live WS Relay',
          updatedAt: Date.now(),
          quotes,
        });
        return;
      } catch (err) {
        res.status(502).json({
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Unable to fetch live Deriv quotes.',
        });
        return;
      }
    }
    res.json({
      ok: true as const,
      source: 'Deriv Live WS Relay',
      updatedAt: derivLiveUpdatedAt || Date.now(),
      quotes: { ...derivLiveQuotes },
    });
  });

  app.post('/api/agent/analyze', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to enable AI trade analysis.',
      });
      return;
    }

    const body = req.body as AnalyzeRequestBody;
    if (!body?.pair || !body?.technicals || !Array.isArray(body?.recentCandles)) {
      res.status(400).json({ error: 'Missing required market context for analysis.' });
      return;
    }

    try {
      const candleSummary = body.recentCandles
        .slice(-16)
        .map(
          (c) =>
            `O:${c.open.toFixed(body.decimals)} H:${c.high.toFixed(body.decimals)} L:${c.low.toFixed(body.decimals)} C:${c.close.toFixed(body.decimals)}`
        )
        .join(' | ');

      const isSynthetic = body.category === 'synthetic';
      const struct = body.structure;
      const obSummary =
        struct?.orderBlocks?.length
          ? struct.orderBlocks
              .map((ob) => `${ob.type} [${ob.bottom.toFixed(body.decimals)}-${ob.top.toFixed(body.decimals)}]`)
              .join(', ')
          : 'None detected';
      const fvgSummary =
        struct?.fairValueGaps?.length
          ? struct.fairValueGaps
              .map((f) => `${f.type} [${f.bottom.toFixed(body.decimals)}-${f.top.toFixed(body.decimals)}]`)
              .join(', ')
          : 'None detected';
      const patSummary =
        struct?.patterns?.length
          ? struct.patterns
              .slice(-3)
              .map(
                (p) =>
                  `${p.name} (${p.bias}) @ ${p.signalPrice.toFixed(body.decimals)} [Pattern SL: ${p.suggestedStopLoss.toFixed(body.decimals)}]`
              )
              .join(', ')
          : 'No recent reversal/continuation pattern';

      const confluenceList =
        body.agentConfig.confluenceModes?.length
          ? body.agentConfig.confluenceModes.join(' + ')
          : body.agentConfig.strategyStyle;

      const prompt = [
        `Evaluate ${body.pair} (${isSynthetic ? 'Deriv Synthetic Index — 24/7 algorithmic price engine' : 'Spot FX'}) on the ${body.timeframe} timeframe.`,
        `Current Market: Bid ${body.bid.toFixed(body.decimals)}, Ask ${body.ask.toFixed(body.decimals)}, 24h Change ${body.technicals.changePct24h}%, 24h Range ${body.technicals.low24h.toFixed(body.decimals)} - ${body.technicals.high24h.toFixed(body.decimals)}.`,
        `Indicators: Trend=${body.technicals.trend}, EMA20=${body.technicals.ema20.toFixed(body.decimals)}, EMA50=${body.technicals.ema50.toFixed(body.decimals)}, RSI(14)=${body.technicals.rsi14}, ATR(14)=${body.technicals.atr14.toFixed(body.decimals)}, Support=${body.technicals.support.toFixed(body.decimals)}, Resistance=${body.technicals.resistance.toFixed(body.decimals)}.`,
        struct
          ? `Price Action & Smart Money Structure: MarketStructure=${struct.marketStructure}, Liquidity=${struct.liquiditySweep}, SwingHigh=${struct.swingHigh.toFixed(body.decimals)}, SwingLow=${struct.swingLow.toFixed(body.decimals)}, OrderBlocks=[${obSummary}], FairValueGaps=[${fvgSummary}], CandlestickPatterns=[${patSummary}], SuggestedPAStops=(Long:${struct.priceActionStopLong.toFixed(body.decimals)}, Short:${struct.priceActionStopShort.toFixed(body.decimals)}), SuggestedSMCStops=(Long:${struct.smcStopLong.toFixed(body.decimals)}, Short:${struct.smcStopShort.toFixed(body.decimals)}).`
          : '',
        body.syntheticRegimeNote ? `Synthetic Regime Telemetry: ${body.syntheticRegimeNote}` : '',
        `Recent 16 Candles: ${candleSummary}`,
        `Agent Mandate: PrimaryStrategy=${body.agentConfig.strategyStyle}, ConfluenceFilters=[${confluenceList}], RiskPerTrade=${body.agentConfig.riskPerTradePct}%, Minimum R:R=${body.agentConfig.minRiskReward}, OpenPositions=${body.openPositionsCount}/${body.agentConfig.maxOpenPositions}, AccountEquity=$${body.accountEquity.toFixed(2)}.`,
        `Provide an actionable LONG, SHORT, or WAIT proposal using ${body.agentConfig.strategyStyle} (anchored by Price Action swings, Smart Money Concept Order Blocks / FVGs / Liquidity Sweeps, and Candlestick Pattern confirmation).`,
        `Entry & Stop Loss Rule: For LONG, entryPrice should equal Ask (${body.ask.toFixed(body.decimals)}) and stopLoss must sit strictly below the active Bullish Order Block, Swing Low, or Bullish Candlestick Pattern low. For SHORT, entryPrice should equal Bid (${body.bid.toFixed(body.decimals)}) and stopLoss must sit strictly above the active Bearish Order Block, Swing High, or Bearish Candlestick Pattern high. Ensure takeProfit satisfies at least ${body.agentConfig.minRiskReward} R:R. If structure is conflicting or R:R is unfavorable, return WAIT with exact trigger levels.`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are Studio FX, an institutional Price Action, Smart Money Concepts (SMC), and Candlestick Pattern analyst covering both Spot FX and Deriv Synthetic Indices. Always ground entries and stop losses in concrete structural anchors (BOS/CHoCH, Order Blocks, Fair Value Gaps, Liquidity Sweeps, Swing Highs/Lows, Pin Bars, Engulfing, Morning/Evening Stars). For Deriv Synthetics (V75, V100, Boom/Crash, Step, Jump), discuss volatility regime, spike asymmetry, and pure technical/SMC structure rather than central banks. Keep prose concise and analytical.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              action: {
                type: Type.STRING,
                description: 'Must be exactly LONG, SHORT, or WAIT.',
              },
              confidence: {
                type: Type.STRING,
                description: 'Must be High, Moderate, or Low.',
              },
              entryPrice: {
                type: Type.NUMBER,
                description: 'Proposed entry price aligned with current bid/ask.',
              },
              stopLoss: {
                type: Type.NUMBER,
                description: 'Structural stop loss anchored beyond OB, swing, or pattern wick.',
              },
              takeProfit: {
                type: Type.NUMBER,
                description: 'Target take profit level.',
              },
              entryBasis: {
                type: Type.STRING,
                description: 'Short label of the entry trigger (e.g., Bullish OB + Pin Bar retest).',
              },
              stopLossBasis: {
                type: Type.STRING,
                description: 'Short label of stop loss anchor (e.g., Below 1H Swing Low / OB bottom).',
              },
              summary: {
                type: Type.STRING,
                description: 'Concise 2-sentence trade thesis covering structure, entry, and SL.',
              },
              technicalDrivers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 4 brief Price Action, SMC, and Candlestick observations.',
              },
              macroDrivers: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '2 to 3 brief session, liquidity, or volatility-regime drivers.',
              },
              invalidationRule: {
                type: Type.STRING,
                description: 'Specific price or candle close condition that invalidates the setup.',
              },
            },
            required: [
              'action',
              'confidence',
              'entryPrice',
              'stopLoss',
              'takeProfit',
              'entryBasis',
              'stopLossBasis',
              'summary',
              'technicalDrivers',
              'macroDrivers',
              'invalidationRule',
            ],
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      const action =
        parsed.action === 'LONG' || parsed.action === 'SHORT' ? parsed.action : 'WAIT';
      const confidence =
        parsed.confidence === 'High' || parsed.confidence === 'Low'
          ? parsed.confidence
          : 'Moderate';

      const factor = Math.pow(10, body.decimals);
      const round = (n: number) => Math.round(n * factor) / factor;

      const defaultEntry = action === 'SHORT' ? body.bid : body.ask;
      const atrFloor = Math.max(body.technicals.atr14 * 1.4, body.pipSize * 12);
      let entryPrice = Number.isFinite(parsed.entryPrice)
        ? round(parsed.entryPrice)
        : defaultEntry;
      if (Math.abs(entryPrice - defaultEntry) > atrFloor * 2.5) {
        entryPrice = defaultEntry;
      }

      let stopLoss = Number.isFinite(parsed.stopLoss)
        ? round(parsed.stopLoss)
        : action === 'SHORT'
          ? round(entryPrice + atrFloor)
          : round(entryPrice - atrFloor);
      let takeProfit = Number.isFinite(parsed.takeProfit)
        ? round(parsed.takeProfit)
        : action === 'SHORT'
          ? round(entryPrice - atrFloor * body.agentConfig.minRiskReward)
          : round(entryPrice + atrFloor * body.agentConfig.minRiskReward);

      if (action === 'LONG') {
        if (stopLoss >= entryPrice) stopLoss = round(entryPrice - atrFloor);
        if (takeProfit <= entryPrice) {
          takeProfit = round(entryPrice + (entryPrice - stopLoss) * body.agentConfig.minRiskReward);
        }
      } else if (action === 'SHORT') {
        if (stopLoss <= entryPrice) stopLoss = round(entryPrice + atrFloor);
        if (takeProfit >= entryPrice) {
          takeProfit = round(entryPrice - (stopLoss - entryPrice) * body.agentConfig.minRiskReward);
        }
      }

      res.json({
        action,
        confidence,
        entryPrice,
        stopLoss,
        takeProfit,
        entryBasis: String(parsed.entryBasis || `${body.agentConfig.strategyStyle} trigger`),
        stopLossBasis: String(parsed.stopLossBasis || 'Structural swing / OB invalidation'),
        summary: String(parsed.summary || 'Analysis completed.'),
        technicalDrivers: Array.isArray(parsed.technicalDrivers)
          ? parsed.technicalDrivers.slice(0, 4).map(String)
          : [],
        macroDrivers: Array.isArray(parsed.macroDrivers)
          ? parsed.macroDrivers.slice(0, 3).map(String)
          : [],
        invalidationRule: String(parsed.invalidationRule || 'Close beyond stop loss invalidates setup.'),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/agent/chat', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to chat with the AI agent.',
      });
      return;
    }

    const body = req.body as ChatRequestBody;
    if (!body?.message?.trim()) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }

    try {
      const historyContext = (body.history || [])
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'Trader' : 'Agent'}: ${m.text}`)
        .join('\n');

      const isSynthetic = body.category === 'synthetic';
      const prompt = [
        `Active Instrument: ${body.activePair} (${isSynthetic ? 'Deriv Synthetic Index' : 'Spot FX'}, ${body.timeframe}), Bid=${body.marketContext.bid}, Ask=${body.marketContext.ask}, Trend=${body.marketContext.trend}, Structure=${body.marketContext.marketStructure ?? 'N/A'}, Liquidity=${body.marketContext.liquiditySweep ?? 'None'}, LatestPattern=${body.marketContext.latestPattern ?? 'None'}, EMA20=${body.marketContext.ema20}, EMA50=${body.marketContext.ema50}, RSI(14)=${body.marketContext.rsi14}, ATR(14)=${body.marketContext.atr14}, Support=${body.marketContext.support}, Resistance=${body.marketContext.resistance}.`,
        body.marketContext.syntheticRegimeNote
          ? `Synthetic Regime Telemetry: ${body.marketContext.syntheticRegimeNote}`
          : '',
        `Portfolio & Strategy Mandate: Equity=$${body.portfolioMetrics.equity.toFixed(2)}, Balance=$${body.portfolioMetrics.balance.toFixed(2)}, UnrealizedPnL=$${body.portfolioMetrics.unrealizedPnl.toFixed(2)}, OpenPositions=${body.portfolioMetrics.openCount}, PrimaryStrategy=${body.agentConfig.strategyStyle}, Confluence=[${(body.agentConfig.confluenceModes ?? []).join(', ')}], RiskPerTrade=${body.agentConfig.riskPerTradePct}%, MinRR=${body.agentConfig.minRiskReward}.`,
        historyContext ? `Recent Conversation:\n${historyContext}` : '',
        `Trader Query: ${body.message.trim()}`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are Studio FX, an institutional trading assistant specializing in Price Action, Smart Money Concepts (Order Blocks, FVGs, BOS/CHoCH, Liquidity Sweeps), and Candlestick Patterns across Spot FX and Deriv Synthetic Indices. Ground answers in the exact levels and portfolio metrics provided. Use Google Search only when macro/news catalysts for Spot FX are requested.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          tools: isSynthetic ? undefined : [{ googleSearch: {} }],
        },
      });

      const chunks =
        response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = chunks
        .filter((c) => c.web?.uri && c.web?.title)
        .slice(0, 4)
        .map((c) => ({
          title: c.web?.title ?? 'Source',
          uri: c.web?.uri ?? '',
        }));

      res.json({
        reply: (response.text ?? 'No response generated.').trim(),
        sources,
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/agent/journal-coach', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add your key in Settings > Secrets to generate AI Journal Coaching.',
      });
      return;
    }

    const body = req.body as {
      overallScore?: number;
      overallGrade?: string;
      coachInsight?: string;
      tilt?: {
        status?: string;
        lossStreak?: number;
        rapidReEntries?: number;
        missingStopCount?: number;
      };
      cohorts?: Array<{
        label: string;
        count: number;
        wins: number;
        winRatePct: number;
        pnlUsd: number;
      }>;
      mandate?: {
        strategyStyle?: string;
        riskPerTradePct?: number;
        minRiskReward?: number;
        dailyLossCapPct?: number;
      };
      recentTrades?: Array<{
        pair: string;
        direction: string;
        pnlUsd: number;
        score: number;
        grade: string;
        alignmentTag: string;
        timeframeLabel: string;
        flags: string[];
      }>;
    };

    if (!Array.isArray(body?.recentTrades) || body.recentTrades.length === 0) {
      res.status(400).json({ error: 'At least one closed trade is needed for AI coaching.' });
      return;
    }

    try {
      const cohortSummary = (body.cohorts ?? [])
        .map(
          (c) =>
            `${c.label}: ${c.winRatePct}% win rate (${c.wins}/${c.count}, PnL $${c.pnlUsd.toFixed(2)})`
        )
        .join(' | ');

      const tradeLines = body.recentTrades
        .slice(0, 12)
        .map(
          (t, idx) =>
            `${idx + 1}. ${t.pair} ${t.direction} (${t.timeframeLabel}, ${t.alignmentTag}) -> $${t.pnlUsd.toFixed(2)}, Mandate Score ${t.score}/100 (${t.grade})${
              t.flags.length ? ` [Flags: ${t.flags.join(', ')}]` : ''
            }`
        )
        .join('\n');

      const prompt = [
        `Trader Mandate: Strategy=${body.mandate?.strategyStyle ?? 'Smart Money Concept'}, Risk/Trade=${body.mandate?.riskPerTradePct ?? 1}%, Min R:R=1:${body.mandate?.minRiskReward ?? 2}, Daily Loss Cap=${body.mandate?.dailyLossCapPct ?? 3}%.`,
        `Overall Mandate Discipline Score: ${body.overallScore ?? 0}/100 (Grade ${body.overallGrade ?? 'C'}).`,
        `Tilt Status: ${body.tilt?.status ?? 'Disciplined'} (LossStreak=${body.tilt?.lossStreak ?? 0}, RapidReEntries=${body.tilt?.rapidReEntries ?? 0}, MissingSL=${body.tilt?.missingStopCount ?? 0}).`,
        cohortSummary ? `Cohort Breakdown: ${cohortSummary}` : '',
        body.coachInsight ? `Quantitative Pattern: ${body.coachInsight}` : '',
        `Recent Scored Closed Trades:\n${tradeLines}`,
        'Provide a direct, data-grounded performance review comparing where the trader follows their mandate vs where tilt or off-mandate entries leak capital.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You are Studio FX Performance Coach, an institutional trading psychologist and risk manager reviewing Spot FX and Deriv Synthetic executions. Cite exact percentages, pairs, and dollar figures from the provided ledger. Never fabricate statistics.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description:
                  'One sharp sentence summarizing the core mandate win-rate contrast or edge.',
              },
              edgeFinding: {
                type: Type.STRING,
                description:
                  'What setup or instrument cohort is performing best and should be prioritized.',
              },
              leakWarning: {
                type: Type.STRING,
                description:
                  'Specific behavioral leak, off-mandate setup, or tilt pattern costing money.',
              },
              nextSessionRule: {
                type: Type.STRING,
                description:
                  'Concrete executable rule for the next 5 trades and daily risk cap discipline.',
              },
            },
            required: ['headline', 'edgeFinding', 'leakWarning', 'nextSessionRule'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        headline?: string;
        edgeFinding?: string;
        leakWarning?: string;
        nextSessionRule?: string;
      };

      res.json({
        headline: String(parsed.headline || body.coachInsight || 'Review completed.'),
        edgeFinding: String(parsed.edgeFinding || 'Prioritize mandate-aligned setups.'),
        leakWarning: String(parsed.leakWarning || 'Watch counter-trend and unanchored entries.'),
        nextSessionRule: String(parsed.nextSessionRule || 'Respect stop-loss and daily drawdown limits.'),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Studio FX server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
