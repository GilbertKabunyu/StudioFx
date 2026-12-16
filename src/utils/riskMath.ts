import type {
  ClosedTrade,
  OpenPosition,
  PairSpec,
  PairSymbol,
  PortfolioMetrics,
  TradeDirection,
} from '../types/trading';
import { getBidAsk, PAIR_SPECS } from './forexEngine';

export function calculatePips(
  spec: PairSpec,
  direction: TradeDirection,
  entryPrice: number,
  exitPrice: number
): number {
  const rawDiff =
    direction === 'LONG' ? exitPrice - entryPrice : entryPrice - exitPrice;
  return Number((rawDiff / spec.pipSize).toFixed(1));
}

export function pipValuePerStandardLotUsd(
  spec: PairSpec,
  currentMidPrice: number,
  gbpUsdRate = 1.2718
): number {
  if (spec.category === 'synthetic') {
    // 1.0 pipSize move * contractMultiplier per 1.00 synthetic lot
    return spec.pipSize * spec.contractMultiplier;
  }
  if (spec.quote === 'USD') {
    return spec.contractMultiplier * spec.pipSize; // $10.00 per pip per standard lot
  }
  if (spec.base === 'USD') {
    const safePrice = currentMidPrice > 0 ? currentMidPrice : spec.basePrice;
    return (spec.contractMultiplier * spec.pipSize) / safePrice;
  }
  // Cross pair like EUR/GBP
  return spec.contractMultiplier * spec.pipSize * gbpUsdRate;
}

export function calculatePositionPnl(
  position: OpenPosition,
  midPrice: number,
  spec: PairSpec,
  gbpUsdRate = 1.2718
): { pnlUsd: number; pnlPips: number; markPrice: number } {
  const { bid, ask } = getBidAsk(midPrice, spec);
  const markPrice = position.direction === 'LONG' ? bid : ask;
  const pnlPips = calculatePips(
    spec,
    position.direction,
    position.entryPrice,
    markPrice
  );

  if (spec.category === 'synthetic') {
    const priceDiff =
      position.direction === 'LONG'
        ? markPrice - position.entryPrice
        : position.entryPrice - markPrice;
    const pnlUsd = Number(
      (priceDiff * spec.contractMultiplier * position.lots).toFixed(2)
    );
    return { pnlUsd, pnlPips, markPrice };
  }

  const pipVal = pipValuePerStandardLotUsd(spec, midPrice, gbpUsdRate);
  const pnlUsd = Number((pnlPips * pipVal * position.lots).toFixed(2));
  return { pnlUsd, pnlPips, markPrice };
}

export function calculateRequiredMarginUsd(
  spec: PairSpec,
  lots: number,
  midPrice: number,
  leverage: number,
  eurUsdRate = 1.0842,
  gbpUsdRate = 1.2718,
  audUsdRate = 0.6548
): number {
  const safeLeverage = Math.max(1, leverage);

  if (spec.category === 'synthetic') {
    // Deriv synthetics typically use higher synthetic leverage (e.g. min 100x or 5x user FX leverage)
    const syntheticLeverage = Math.max(100, safeLeverage * 5);
    const notionalUsd = midPrice * lots * spec.contractMultiplier;
    return Number((notionalUsd / syntheticLeverage).toFixed(2));
  }

  const notionalBase = lots * spec.contractMultiplier;
  let notionalUsd = notionalBase;

  if (spec.base === 'USD') {
    notionalUsd = notionalBase;
  } else if (spec.base === 'EUR') {
    notionalUsd = notionalBase * (spec.quote === 'USD' ? midPrice : eurUsdRate);
  } else if (spec.base === 'GBP') {
    notionalUsd = notionalBase * (spec.quote === 'USD' ? midPrice : gbpUsdRate);
  } else if (spec.base === 'AUD') {
    notionalUsd = notionalBase * (spec.quote === 'USD' ? midPrice : audUsdRate);
  } else if (spec.quote === 'USD') {
    notionalUsd = notionalBase * midPrice;
  }

  return Number((notionalUsd / safeLeverage).toFixed(2));
}

export function roundLotToStep(lots: number, spec: PairSpec): number {
  const step = spec.lotStep;
  const stepped = Math.round(lots / step) * step;
  const clamped = Math.max(spec.minLot, Math.min(spec.maxLot, stepped));
  const decimals = step < 0.01 ? 3 : step < 0.1 ? 2 : 1;
  return Number(clamped.toFixed(decimals));
}

export function calculateSuggestedLots(
  accountEquity: number,
  riskPerTradePct: number,
  entryPrice: number,
  stopLoss: number,
  spec: PairSpec,
  gbpUsdRate = 1.2718
): number {
  const stopDistance = Math.abs(entryPrice - stopLoss);
  if (stopDistance <= 0 || accountEquity <= 0 || riskPerTradePct <= 0) {
    return spec.minLot;
  }

  const riskBudgetUsd = accountEquity * (riskPerTradePct / 100);

  if (spec.category === 'synthetic') {
    const lossPerLot = stopDistance * spec.contractMultiplier;
    if (lossPerLot <= 0) return spec.minLot;
    return roundLotToStep(riskBudgetUsd / lossPerLot, spec);
  }

  const stopDistancePips = stopDistance / spec.pipSize;
  if (stopDistancePips < 1) {
    return spec.minLot;
  }
  const pipVal = pipValuePerStandardLotUsd(spec, entryPrice, gbpUsdRate);
  const rawLots = riskBudgetUsd / (stopDistancePips * pipVal);
  return roundLotToStep(rawLots, spec);
}

export function calculateRiskReward(
  direction: TradeDirection,
  entry: number,
  stopLoss: number,
  takeProfit: number
): number {
  const risk =
    direction === 'LONG' ? entry - stopLoss : stopLoss - entry;
  const reward =
    direction === 'LONG' ? takeProfit - entry : entry - takeProfit;
  if (risk <= 0 || reward <= 0) return 0;
  return Number((reward / risk).toFixed(2));
}

export function checkStopAndTarget(
  position: OpenPosition,
  bid: number,
  ask: number
): 'Take Profit' | 'Stop Loss' | null {
  if (position.direction === 'LONG') {
    if (position.takeProfit !== null && bid >= position.takeProfit) {
      return 'Take Profit';
    }
    if (position.stopLoss !== null && bid <= position.stopLoss) {
      return 'Stop Loss';
    }
  } else {
    if (position.takeProfit !== null && ask <= position.takeProfit) {
      return 'Take Profit';
    }
    if (position.stopLoss !== null && ask >= position.stopLoss) {
      return 'Stop Loss';
    }
  }
  return null;
}

export function computePortfolioMetrics(
  balance: number,
  positions: OpenPosition[],
  closedTrades: ClosedTrade[],
  quotes: Record<PairSymbol, number>
): PortfolioMetrics {
  const gbpUsd = quotes['GBP/USD'] ?? PAIR_SPECS['GBP/USD'].basePrice;
  let unrealizedPnl = 0;
  let usedMargin = 0;

  for (const pos of positions) {
    const spec = PAIR_SPECS[pos.pair];
    const mid = quotes[pos.pair] ?? spec.basePrice;
    const { pnlUsd } = calculatePositionPnl(pos, mid, spec, gbpUsd);
    unrealizedPnl += pnlUsd;
    usedMargin += pos.marginUsed;
  }

  unrealizedPnl = Number(unrealizedPnl.toFixed(2));
  usedMargin = Number(usedMargin.toFixed(2));
  const equity = Number((balance + unrealizedPnl).toFixed(2));
  const freeMargin = Number((equity - usedMargin).toFixed(2));
  const marginLevelPct =
    usedMargin > 0 ? Number(((equity / usedMargin) * 100).toFixed(1)) : null;

  let realizedPnl = 0;
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;

  for (const t of closedTrades) {
    realizedPnl += t.pnlUsd;
    if (t.pnlUsd > 0) {
      wins += 1;
      grossProfit += t.pnlUsd;
    } else if (t.pnlUsd < 0) {
      grossLoss += Math.abs(t.pnlUsd);
    }
  }

  realizedPnl = Number(realizedPnl.toFixed(2));
  const winRatePct =
    closedTrades.length > 0
      ? Number(((wins / closedTrades.length) * 100).toFixed(1))
      : 0;
  const profitFactor =
    grossLoss > 0
      ? Number((grossProfit / grossLoss).toFixed(2))
      : null;

  return {
    balance: Number(balance.toFixed(2)),
    equity,
    usedMargin,
    freeMargin,
    marginLevelPct,
    unrealizedPnl,
    realizedPnl,
    winRatePct,
    profitFactor,
    totalClosed: closedTrades.length,
  };
}

export function formatJournalCsv(trades: ClosedTrade[]): string {
  const headers = [
    'ID',
    'Pair',
    'Direction',
    'Lots',
    'Entry Price',
    'Exit Price',
    'Pips/Pts',
    'PnL USD',
    'Source',
    'Close Reason',
    'Opened At',
    'Closed At',
  ];
  const rows = trades.map((t) => [
    t.id,
    t.pair,
    t.direction,
    t.lots,
    t.entryPrice,
    t.exitPrice,
    t.pnlPips.toFixed(1),
    t.pnlUsd.toFixed(2),
    t.source,
    t.closeReason,
    new Date(t.openedAt).toISOString(),
    new Date(t.closedAt).toISOString(),
  ]);
  return [headers, ...rows]
    .map((row) =>
      row
        .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
        .join(',')
    )
    .join('\n');
}

export type PaperBalanceAdjustmentMode = 'set' | 'deposit' | 'withdraw';

export const MIN_PAPER_BALANCE_USD = 1;
export const MAX_PAPER_BALANCE_USD = 100_000_000;
export const PAPER_BALANCE_PRESETS = [
  100,
  500,
  1_000,
  5_000,
  10_000,
  100_000,
] as const;

export function computeUpdatedPaperBalance(params: {
  currentBalance: number;
  mode: PaperBalanceAdjustmentMode;
  amount: number;
  usedMargin?: number;
  unrealizedPnl?: number;
}): { ok: true; nextBalance: number } | { ok: false; error: string } {
  const {
    currentBalance,
    mode,
    amount,
    usedMargin = 0,
    unrealizedPnl = 0,
  } = params;

  if (!Number.isFinite(amount)) {
    return { ok: false, error: 'Enter a valid dollar amount.' };
  }

  const roundedAmount = Number(amount.toFixed(2));
  if (mode === 'set' && roundedAmount < MIN_PAPER_BALANCE_USD) {
    return {
      ok: false,
      error: `Minimum paper balance is $${MIN_PAPER_BALANCE_USD.toFixed(2)}.`,
    };
  }
  if ((mode === 'deposit' || mode === 'withdraw') && roundedAmount <= 0) {
    return {
      ok: false,
      error: `Enter a ${mode === 'deposit' ? 'deposit' : 'withdrawal'} amount greater than $0.00.`,
    };
  }

  const rawNext =
    mode === 'set'
      ? roundedAmount
      : mode === 'deposit'
        ? currentBalance + roundedAmount
        : currentBalance - roundedAmount;

  const nextBalance = Number(rawNext.toFixed(2));

  if (nextBalance < MIN_PAPER_BALANCE_USD) {
    return {
      ok: false,
      error: `Balance cannot drop below $${MIN_PAPER_BALANCE_USD.toFixed(2)}.`,
    };
  }

  if (nextBalance > MAX_PAPER_BALANCE_USD) {
    return {
      ok: false,
      error: `Maximum paper balance is $${MAX_PAPER_BALANCE_USD.toLocaleString('en-US')}.`,
    };
  }

  if (usedMargin > 0) {
    const projectedEquity = nextBalance + unrealizedPnl;
    if (projectedEquity < usedMargin) {
      const minRequiredBalance = Math.max(
        MIN_PAPER_BALANCE_USD,
        Number((usedMargin - unrealizedPnl).toFixed(2))
      );
      return {
        ok: false,
        error: `Open positions require at least $${minRequiredBalance.toLocaleString('en-US', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })} to cover $${usedMargin.toFixed(2)} used margin.`,
      };
    }
  }

  return { ok: true, nextBalance };
}

