import type {
  AgentConfig,
  AgentProposal,
  ClosedTrade,
  MarketCategory,
  PairSymbol,
} from '../types/trading';
import { PAIR_SPECS } from './forexEngine';
import { calculateRiskReward } from './riskMath';

export interface GuardrailConfig {
  dailyDrawdownLockEnabled: boolean;
  dailyLossCapPct: number;
  unlockedDayKey: string | null;
}

export const DEFAULT_GUARDRAIL_CONFIG: GuardrailConfig = {
  dailyDrawdownLockEnabled: true,
  dailyLossCapPct: 3.0,
  unlockedDayKey: null,
};

export const DAILY_LOSS_CAP_OPTIONS = [1.0, 2.0, 3.0, 5.0, 10.0] as const;

export interface TradeMandateContext {
  timeframe: string;
  alignment: 'Aligned' | 'Counter-Trend' | 'Neutral';
  strategyStyle?: string;
}

export interface ScoredClosedTrade {
  trade: ClosedTrade;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  status: 'Mandate Aligned' | 'Partial Alignment' | 'Off-Mandate';
  category: MarketCategory;
  alignmentTag: 'Aligned Setup' | 'Counter-Trend' | 'Discretionary';
  timeframeLabel: string;
  plannedRR: number | null;
  realizedR: number | null;
  flags: string[];
  positives: string[];
}

export interface CoachCohortStat {
  id: string;
  label: string;
  count: number;
  wins: number;
  winRatePct: number;
  pnlUsd: number;
}

export interface TiltAssessment {
  status: 'Disciplined' | 'Caution' | 'Tilt Alert';
  lossStreak: number;
  rapidReEntries: number;
  missingStopCount: number;
  counterTrendCount: number;
  summaryNote: string;
}

export interface JournalCoachReport {
  scoredTrades: ScoredClosedTrade[];
  overallScore: number;
  overallGrade: 'A' | 'B' | 'C' | 'D';
  alignedSummary: CoachCohortStat;
  offMandateSummary: CoachCohortStat;
  fxSummary: CoachCohortStat;
  syntheticSummary: CoachCohortStat;
  counterTrendSummary: CoachCohortStat;
  cohorts: CoachCohortStat[];
  tilt: TiltAssessment;
  coachInsight: string;
}

export interface DailyDrawdownStatus {
  dayKey: string;
  enabled: boolean;
  dailyLossCapPct: number;
  startOfDayEquity: number;
  todayRealizedPnl: number;
  unrealizedPnl: number;
  todayNetPnl: number;
  todayTradesCount: number;
  todayLossCount: number;
  dailyDrawdownPct: number;
  maxLossUsd: number;
  remainingRiskBudgetUsd: number;
  utilizationPct: number;
  isCapHit: boolean;
  isOverriddenToday: boolean;
  isLocked: boolean;
  blockReason: string | null;
}

const GUARDRAIL_STORAGE_PREFIX = 'kestrel_fx_guardrails_v1';
const TRADE_CTX_STORAGE_KEY = 'kestrel_fx_trade_context_v1';

export function getLocalDayKey(timestampMs: number = Date.now()): string {
  const d = new Date(timestampMs);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function loadGuardrailConfig(scopeKey = 'guest'): GuardrailConfig {
  if (typeof window === 'undefined') return DEFAULT_GUARDRAIL_CONFIG;
  try {
    const raw = window.localStorage.getItem(
      `${GUARDRAIL_STORAGE_PREFIX}_${scopeKey}`
    );
    if (!raw) return DEFAULT_GUARDRAIL_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GuardrailConfig>;
    return {
      dailyDrawdownLockEnabled:
        typeof parsed.dailyDrawdownLockEnabled === 'boolean'
          ? parsed.dailyDrawdownLockEnabled
          : DEFAULT_GUARDRAIL_CONFIG.dailyDrawdownLockEnabled,
      dailyLossCapPct:
        typeof parsed.dailyLossCapPct === 'number' &&
        Number.isFinite(parsed.dailyLossCapPct) &&
        parsed.dailyLossCapPct >= 0.5 &&
        parsed.dailyLossCapPct <= 25
          ? Number(parsed.dailyLossCapPct.toFixed(1))
          : DEFAULT_GUARDRAIL_CONFIG.dailyLossCapPct,
      unlockedDayKey:
        typeof parsed.unlockedDayKey === 'string' ? parsed.unlockedDayKey : null,
    };
  } catch {
    return DEFAULT_GUARDRAIL_CONFIG;
  }
}

export function saveGuardrailConfig(
  scopeKey: string,
  config: GuardrailConfig
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${GUARDRAIL_STORAGE_PREFIX}_${scopeKey}`,
      JSON.stringify(config)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function makeTradeContextKey(pair: PairSymbol, openedAt: number): string {
  return `${pair}_${openedAt}`;
}

export function loadTradeContextMap(): Record<string, TradeMandateContext> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(TRADE_CTX_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, TradeMandateContext>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordTradeContext(
  pair: PairSymbol,
  openedAt: number,
  ctx: TradeMandateContext
): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadTradeContextMap();
    const key = makeTradeContextKey(pair, openedAt);
    const entries = Object.entries({ ...existing, [key]: ctx }).slice(-200);
    window.localStorage.setItem(
      TRADE_CTX_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function gradeFromScore(score: number): 'A' | 'B' | 'C' | 'D' {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 50) return 'C';
  return 'D';
}

function extractTimeframeLabel(
  trade: ClosedTrade,
  ctx?: TradeMandateContext,
  matchedProposal?: AgentProposal
): string {
  if (ctx?.timeframe) return ctx.timeframe;
  if (matchedProposal?.timeframe) return matchedProposal.timeframe;
  const thesis = trade.thesis ?? '';
  const mtfMatch = thesis.match(/\b(4H\/15m|1H\/15m|1D\/1H|1m|5m|15m|30m|1H|4H|1D)\b/);
  if (mtfMatch) return mtfMatch[1];
  return 'Desk';
}

export function scoreClosedTradeAgainstMandate(params: {
  trade: ClosedTrade;
  agentConfig: AgentConfig;
  previousClosedTrade?: ClosedTrade | null;
  context?: TradeMandateContext;
  matchedProposal?: AgentProposal;
}): ScoredClosedTrade {
  const {
    trade,
    agentConfig,
    previousClosedTrade,
    context,
    matchedProposal,
  } = params;

  const spec = PAIR_SPECS[trade.pair];
  const category: MarketCategory = spec?.category ?? 'forex';
  const thesisLower = (trade.thesis ?? '').toLowerCase();
  const flags: string[] = [];
  const positives: string[] = [];

  let score = 0;

  // 1. Stop-Loss Protection (25 pts)
  if (trade.stopLoss !== null && Number.isFinite(trade.stopLoss)) {
    score += 25;
    positives.push('Stop-Loss Protected');
  } else {
    flags.push('No Stop Loss');
  }

  // 2. R:R Target Discipline (25 pts)
  let plannedRR: number | null = null;
  if (
    trade.stopLoss !== null &&
    trade.takeProfit !== null &&
    Number.isFinite(trade.stopLoss) &&
    Number.isFinite(trade.takeProfit)
  ) {
    plannedRR = calculateRiskReward(
      trade.direction,
      trade.entryPrice,
      trade.stopLoss,
      trade.takeProfit
    );
    if (plannedRR >= agentConfig.minRiskReward - 0.05) {
      score += 25;
      positives.push(`1:${plannedRR.toFixed(1)} Target R:R`);
    } else if (plannedRR >= agentConfig.minRiskReward * 0.75) {
      score += 15;
      flags.push(`Sub-Mandate R:R (1:${plannedRR.toFixed(1)})`);
    } else {
      score += 6;
      flags.push(`Low R:R Target (1:${plannedRR.toFixed(1)})`);
    }
  } else {
    score += 8;
    flags.push('No Take Profit');
  }

  // Realized R multiple if SL exists
  let realizedR: number | null = null;
  if (trade.stopLoss !== null) {
    const riskDist = Math.abs(trade.entryPrice - trade.stopLoss);
    if (riskDist > 0) {
      const move =
        trade.direction === 'LONG'
          ? trade.exitPrice - trade.entryPrice
          : trade.entryPrice - trade.exitPrice;
      realizedR = Number((move / riskDist).toFixed(2));
    }
  }

  // 3. Mandate & Trend Alignment (30 pts)
  const explicitlyCounterTrend =
    context?.alignment === 'Counter-Trend' ||
    thesisLower.includes('counter-trend') ||
    thesisLower.includes('counter trend');
  const explicitlyAligned =
    context?.alignment === 'Aligned' ||
    thesisLower.includes('aligned') ||
    trade.source === 'AI Agent';

  let alignmentTag: 'Aligned Setup' | 'Counter-Trend' | 'Discretionary' =
    'Discretionary';

  if (explicitlyCounterTrend) {
    alignmentTag = 'Counter-Trend';
    score += 8;
    flags.push('Counter-Trend');
  } else if (explicitlyAligned) {
    alignmentTag = 'Aligned Setup';
    const styleMatch =
      !context?.strategyStyle ||
      context.strategyStyle === agentConfig.strategyStyle ||
      !matchedProposal?.strategyUsed ||
      matchedProposal.strategyUsed === agentConfig.strategyStyle ||
      thesisLower.includes(agentConfig.strategyStyle.toLowerCase());
    if (styleMatch) {
      score += 30;
      positives.push('Mandate Aligned');
    } else {
      score += 22;
      flags.push('Different Mandate Style');
    }
  } else if (thesisLower.includes(agentConfig.strategyStyle.toLowerCase())) {
    alignmentTag = 'Aligned Setup';
    score += 28;
    positives.push(`${agentConfig.strategyStyle} Setup`);
  } else {
    score += 16;
  }

  // 4. Behavioral / Tilt Hygiene (20 pts)
  const isRapidAfterLoss =
    Boolean(previousClosedTrade) &&
    (previousClosedTrade?.pnlUsd ?? 0) < 0 &&
    trade.openedAt >= (previousClosedTrade?.closedAt ?? 0) &&
    trade.openedAt - (previousClosedTrade?.closedAt ?? 0) <= 15 * 60 * 1000;

  if (isRapidAfterLoss) {
    score += 4;
    flags.push('Rapid Re-Entry (Tilt)');
  } else {
    score += 20;
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const status: ScoredClosedTrade['status'] =
    clampedScore >= 75
      ? 'Mandate Aligned'
      : clampedScore >= 50
        ? 'Partial Alignment'
        : 'Off-Mandate';

  return {
    trade,
    score: clampedScore,
    grade: gradeFromScore(clampedScore),
    status,
    category,
    alignmentTag,
    timeframeLabel: extractTimeframeLabel(trade, context, matchedProposal),
    plannedRR,
    realizedR,
    flags,
    positives,
  };
}

function summarizeCohort(
  id: string,
  label: string,
  items: ScoredClosedTrade[]
): CoachCohortStat {
  const count = items.length;
  const wins = items.filter((i) => i.trade.pnlUsd > 0).length;
  const pnlUsd = Number(
    items.reduce((acc, i) => acc + i.trade.pnlUsd, 0).toFixed(2)
  );
  const winRatePct = count > 0 ? Number(((wins / count) * 100).toFixed(0)) : 0;
  return { id, label, count, wins, winRatePct, pnlUsd };
}

export function analyzeJournalCoachReport(params: {
  closedTrades: ClosedTrade[];
  agentConfig: AgentConfig;
  proposals?: AgentProposal[];
  tradeContexts?: Record<string, TradeMandateContext>;
}): JournalCoachReport {
  const {
    closedTrades,
    agentConfig,
    proposals = [],
    tradeContexts = {},
  } = params;

  // Chronological order (oldest -> newest) so rapid post-loss detection works accurately
  const chrono = [...closedTrades].sort((a, b) => a.closedAt - b.closedAt);

  const scoredChrono: ScoredClosedTrade[] = chrono.map((trade, idx) => {
    const prev = idx > 0 ? chrono[idx - 1] : null;
    const ctxKey = makeTradeContextKey(trade.pair, trade.openedAt);
    const context = tradeContexts[ctxKey];
    const matchedProposal = proposals.find(
      (p) =>
        p.pair === trade.pair &&
        p.action === trade.direction &&
        Math.abs(p.timestamp - trade.openedAt) <= 45 * 60 * 1000
    );

    return scoreClosedTradeAgainstMandate({
      trade,
      agentConfig,
      previousClosedTrade: prev,
      context,
      matchedProposal,
    });
  });

  // Return scoredTrades in newest-first order matching ledger display
  const scoredById = new Map(scoredChrono.map((s) => [s.trade.id, s]));
  const scoredTrades = closedTrades.map(
    (t) =>
      scoredById.get(t.id) ??
      scoreClosedTradeAgainstMandate({ trade: t, agentConfig })
  );

  const overallScore =
    scoredTrades.length > 0
      ? Math.round(
          scoredTrades.reduce((sum, s) => sum + s.score, 0) /
            scoredTrades.length
        )
      : 100;

  const alignedSummary = summarizeCohort(
    'aligned',
    'Mandate Aligned',
    scoredTrades.filter((s) => s.status === 'Mandate Aligned')
  );
  const offMandateSummary = summarizeCohort(
    'off-mandate',
    'Off-Mandate / Partial',
    scoredTrades.filter((s) => s.status !== 'Mandate Aligned')
  );
  const fxSummary = summarizeCohort(
    'fx',
    'Spot FX & Metals',
    scoredTrades.filter((s) => s.category === 'forex')
  );
  const syntheticSummary = summarizeCohort(
    'synthetic',
    'Deriv Synthetics',
    scoredTrades.filter((s) => s.category === 'synthetic')
  );
  const counterTrendSummary = summarizeCohort(
    'counter-trend',
    'Counter-Trend',
    scoredTrades.filter((s) => s.alignmentTag === 'Counter-Trend')
  );

  const candidateCohorts: CoachCohortStat[] = [
    summarizeCohort(
      'aligned-fx',
      'Aligned FX Setups',
      scoredTrades.filter(
        (s) => s.category === 'forex' && s.alignmentTag === 'Aligned Setup'
      )
    ),
    summarizeCohort(
      'aligned-deriv',
      'Aligned Deriv Setups',
      scoredTrades.filter(
        (s) => s.category === 'synthetic' && s.alignmentTag === 'Aligned Setup'
      )
    ),
    summarizeCohort(
      'counter-fx',
      'Counter-Trend FX',
      scoredTrades.filter(
        (s) => s.category === 'forex' && s.alignmentTag === 'Counter-Trend'
      )
    ),
    summarizeCohort(
      'counter-deriv',
      'Counter-Trend Deriv',
      scoredTrades.filter(
        (s) => s.category === 'synthetic' && s.alignmentTag === 'Counter-Trend'
      )
    ),
    summarizeCohort(
      'ai-setups',
      'AI Agent Executions',
      scoredTrades.filter((s) => s.trade.source === 'AI Agent')
    ),
    summarizeCohort(
      'manual-setups',
      'Manual Executions',
      scoredTrades.filter((s) => s.trade.source === 'Manual')
    ),
  ].filter((c) => c.count > 0);

  // Tilt assessment from chronological tail
  let lossStreak = 0;
  for (let i = scoredChrono.length - 1; i >= 0; i--) {
    if (scoredChrono[i].trade.pnlUsd < 0) lossStreak += 1;
    else break;
  }
  const rapidReEntries = scoredTrades.filter((s) =>
    s.flags.includes('Rapid Re-Entry (Tilt)')
  ).length;
  const missingStopCount = scoredTrades.filter((s) =>
    s.flags.includes('No Stop Loss')
  ).length;
  const counterTrendCount = counterTrendSummary.count;

  let tiltStatus: TiltAssessment['status'] = 'Disciplined';
  let tiltNote =
    'Execution spacing, stop-loss protection, and mandate adherence are clean.';

  if (lossStreak >= 3 || rapidReEntries >= 2 || missingStopCount >= 2) {
    tiltStatus = 'Tilt Alert';
    tiltNote =
      lossStreak >= 3
        ? `${lossStreak} consecutive losses detected. Step back or enforce your Daily Drawdown Lock before placing another trade.`
        : rapidReEntries >= 2
          ? `${rapidReEntries} rapid post-loss re-entries flagged (<15m cooldown). Pause before clicking back in.`
          : `${missingStopCount} trades executed without a Stop Loss. Mandate requires hard SL protection on every entry.`;
  } else if (lossStreak >= 2 || rapidReEntries >= 1 || missingStopCount >= 1) {
    tiltStatus = 'Caution';
    tiltNote =
      rapidReEntries >= 1
        ? 'Rapid post-loss re-entry detected. Wait for the next candle close before re-entering.'
        : missingStopCount >= 1
          ? 'Stop-loss omission detected on at least one trade. Anchor SL before execution.'
          : `${lossStreak} losses in a row — monitor position sizing and stick strictly to ${agentConfig.strategyStyle}.`;
  }

  // Deterministic quantitative headline
  let coachInsight =
    'Execute and close trades across FX or Deriv Synthetics to unlock mandate win-rate diagnostics.';

  if (scoredTrades.length > 0) {
    const plural = (n: number, word = 'trade') =>
      `${n} ${word}${n === 1 ? '' : 's'}`;
    if (alignedSummary.count > 0 && counterTrendSummary.count > 0) {
      coachInsight = `${alignedSummary.winRatePct}% win rate on mandate-aligned setups (${plural(
        alignedSummary.count
      )}, ${alignedSummary.pnlUsd >= 0 ? '+' : '-'}$${Math.abs(
        alignedSummary.pnlUsd
      ).toFixed(0)}) vs. ${
        counterTrendSummary.winRatePct
      }% on counter-trend entries (${plural(counterTrendSummary.count)}, ${
        counterTrendSummary.pnlUsd >= 0 ? '+' : '-'
      }$${Math.abs(counterTrendSummary.pnlUsd).toFixed(0)}).`;
    } else if (alignedSummary.count > 0 && offMandateSummary.count > 0) {
      coachInsight = `${alignedSummary.winRatePct}% win rate on mandate-aligned trades (${alignedSummary.count}) vs. ${offMandateSummary.winRatePct}% on off-mandate / partial setups (${offMandateSummary.count}).`;
    } else if (fxSummary.count > 0 && syntheticSummary.count > 0) {
      coachInsight = `Spot FX: ${fxSummary.winRatePct}% win rate (${plural(
        fxSummary.count
      )}) vs. Deriv Synthetics: ${syntheticSummary.winRatePct}% win rate (${plural(
        syntheticSummary.count
      )}).`;
    } else {
      const top = candidateCohorts[0];
      coachInsight = top
        ? `${top.winRatePct}% win rate across ${plural(
            top.count
          )} (${top.label.toLowerCase()}, avg mandate score ${overallScore}/100).`
        : `Average mandate discipline score is ${overallScore}/100 across ${plural(
            scoredTrades.length,
            'closed trade'
          )}.`;
    }
  }

  return {
    scoredTrades,
    overallScore,
    overallGrade: gradeFromScore(overallScore),
    alignedSummary,
    offMandateSummary,
    fxSummary,
    syntheticSummary,
    counterTrendSummary,
    cohorts: candidateCohorts,
    tilt: {
      status: tiltStatus,
      lossStreak,
      rapidReEntries,
      missingStopCount,
      counterTrendCount,
      summaryNote: tiltNote,
    },
    coachInsight,
  };
}

export function computeDailyDrawdownStatus(params: {
  balance: number;
  unrealizedPnl: number;
  closedTrades: ClosedTrade[];
  guardrailConfig: GuardrailConfig;
  nowMs?: number;
}): DailyDrawdownStatus {
  const {
    balance,
    unrealizedPnl,
    closedTrades,
    guardrailConfig,
    nowMs = Date.now(),
  } = params;

  const dayKey = getLocalDayKey(nowMs);
  const startOfDay = new Date(nowMs);
  startOfDay.setHours(0, 0, 0, 0);
  const dayStartMs = startOfDay.getTime();
  const dayEndMs = dayStartMs + 24 * 60 * 60 * 1000;

  let todayRealizedPnl = 0;
  let todayTradesCount = 0;
  let todayLossCount = 0;

  for (const t of closedTrades) {
    if (t.closedAt >= dayStartMs && t.closedAt < dayEndMs) {
      todayRealizedPnl += t.pnlUsd;
      todayTradesCount += 1;
      if (t.pnlUsd < 0) todayLossCount += 1;
    }
  }

  todayRealizedPnl = Number(todayRealizedPnl.toFixed(2));
  const cleanUnrealized = Number(unrealizedPnl.toFixed(2));
  const todayNetPnl = Number((todayRealizedPnl + cleanUnrealized).toFixed(2));
  const startOfDayEquity = Math.max(
    1,
    Number((balance - todayRealizedPnl).toFixed(2))
  );

  const dailyDrawdownPct =
    todayNetPnl < 0
      ? Number(((Math.abs(todayNetPnl) / startOfDayEquity) * 100).toFixed(2))
      : 0;

  const maxLossUsd = Number(
    (startOfDayEquity * (guardrailConfig.dailyLossCapPct / 100)).toFixed(2)
  );
  const remainingRiskBudgetUsd = Math.max(
    0,
    Number((maxLossUsd + todayNetPnl).toFixed(2))
  );
  const utilizationPct =
    guardrailConfig.dailyLossCapPct > 0
      ? Math.min(
          100,
          Math.round((dailyDrawdownPct / guardrailConfig.dailyLossCapPct) * 100)
        )
      : 0;

  const isCapHit =
    guardrailConfig.dailyLossCapPct > 0 &&
    dailyDrawdownPct >= guardrailConfig.dailyLossCapPct;
  const isOverriddenToday = guardrailConfig.unlockedDayKey === dayKey;
  const isLocked =
    guardrailConfig.dailyDrawdownLockEnabled && isCapHit && !isOverriddenToday;

  const blockReason = isLocked
    ? `Daily Drawdown Lock active: -${dailyDrawdownPct.toFixed(2)}% today (-$${Math.abs(
        todayNetPnl
      ).toFixed(2)}) reached your ${guardrailConfig.dailyLossCapPct.toFixed(
        1
      )}% ($${maxLossUsd.toFixed(2)}) daily loss cap.`
    : null;

  return {
    dayKey,
    enabled: guardrailConfig.dailyDrawdownLockEnabled,
    dailyLossCapPct: guardrailConfig.dailyLossCapPct,
    startOfDayEquity,
    todayRealizedPnl,
    unrealizedPnl: cleanUnrealized,
    todayNetPnl,
    todayTradesCount,
    todayLossCount,
    dailyDrawdownPct,
    maxLossUsd,
    remainingRiskBudgetUsd,
    utilizationPct,
    isCapHit,
    isOverriddenToday,
    isLocked,
    blockReason,
  };
}
