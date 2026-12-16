import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Lock,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Unlock,
  Wallet,
} from 'lucide-react';
import type {
  AgentConfig,
  AgentProposal,
  ClosedTrade,
  PortfolioMetrics,
} from '../types/trading';
import { formatPrice, PAIR_SPECS } from '../utils/forexEngine';
import {
  analyzeJournalCoachReport,
  DAILY_LOSS_CAP_OPTIONS,
  loadTradeContextMap,
  type DailyDrawdownStatus,
  type GuardrailConfig,
  type ScoredClosedTrade,
} from '../utils/journalCoach';
import {
  formatJournalCsv,
  MAX_PAPER_BALANCE_USD,
  MIN_PAPER_BALANCE_USD,
  type PaperBalanceAdjustmentMode,
} from '../utils/riskMath';
import { PaperFundsControl } from './PaperFundsControl';

interface AiCoachReview {
  headline: string;
  edgeFinding: string;
  leakWarning: string;
  nextSessionRule: string;
}

interface JournalViewProps {
  closedTrades: ClosedTrade[];
  portfolio: PortfolioMetrics;
  agentConfig: AgentConfig;
  proposals: AgentProposal[];
  guardrailConfig: GuardrailConfig;
  drawdownStatus: DailyDrawdownStatus;
  onUpdateGuardrailConfig: (next: GuardrailConfig) => void;
  onResetAccount: (startingBalance?: number) => void;
  onUpdatePaperBalance: (
    mode: PaperBalanceAdjustmentMode,
    amount: number
  ) => string | null;
}

const RESET_PRESETS = [100, 500, 1000, 5000, 100000] as const;

export function JournalView({
  closedTrades,
  portfolio,
  agentConfig,
  proposals,
  guardrailConfig,
  drawdownStatus,
  onUpdateGuardrailConfig,
  onResetAccount,
  onUpdatePaperBalance,
}: JournalViewProps) {
  const [filter, setFilter] = useState<
    'all' | 'winners' | 'losers' | 'off-mandate'
  >('all');
  const [search, setSearch] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetAmountStr, setResetAmountStr] = useState(() =>
    portfolio.balance > 0 ? String(Number(portfolio.balance.toFixed(2))) : '1000'
  );
  const [resetError, setResetError] = useState<string | null>(null);
  const [showFundsDrawer, setShowFundsDrawer] = useState(false);
  const [confirmOverrideLock, setConfirmOverrideLock] = useState(false);

  const [aiReview, setAiReview] = useState<AiCoachReview | null>(null);
  const [isCoaching, setIsCoaching] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const coachReport = useMemo(() => {
    const tradeContexts = loadTradeContextMap();
    return analyzeJournalCoachReport({
      closedTrades,
      agentConfig,
      proposals,
      tradeContexts,
    });
  }, [closedTrades, agentConfig, proposals]);

  const filteredRows = useMemo<ScoredClosedTrade[]>(() => {
    const q = search.trim().toLowerCase();
    return coachReport.scoredTrades.filter((row) => {
      const t = row.trade;
      if (filter === 'winners' && t.pnlUsd <= 0) return false;
      if (filter === 'losers' && t.pnlUsd >= 0) return false;
      if (filter === 'off-mandate' && row.status === 'Mandate Aligned')
        return false;
      if (!q) return true;
      return (
        t.pair.toLowerCase().includes(q) ||
        t.source.toLowerCase().includes(q) ||
        row.alignmentTag.toLowerCase().includes(q) ||
        row.flags.some((f) => f.toLowerCase().includes(q)) ||
        (t.thesis ?? '').toLowerCase().includes(q)
      );
    });
  }, [coachReport.scoredTrades, filter, search]);

  const handleDownloadCsv = () => {
    const csv = formatJournalCsv(filteredRows.map((r) => r.trade));
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'studio-fx-trade-journal.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleOpenReset = () => {
    setResetAmountStr(
      portfolio.balance > 0 ? String(Number(portfolio.balance.toFixed(2))) : '1000'
    );
    setResetError(null);
    setShowFundsDrawer(false);
    setConfirmReset(true);
  };

  const handleConfirmReset = () => {
    const numeric = Number(resetAmountStr);
    if (
      !resetAmountStr.trim() ||
      !Number.isFinite(numeric) ||
      numeric < MIN_PAPER_BALANCE_USD ||
      numeric > MAX_PAPER_BALANCE_USD
    ) {
      setResetError(
        `Enter a starting balance between $${MIN_PAPER_BALANCE_USD} and $${MAX_PAPER_BALANCE_USD.toLocaleString('en-US')}.`
      );
      return;
    }
    onResetAccount(Number(numeric.toFixed(2)));
    setConfirmReset(false);
    setResetError(null);
  };

  const handleRunAiCoach = async () => {
    if (isCoaching || coachReport.scoredTrades.length === 0) return;
    setIsCoaching(true);
    setCoachError(null);
    try {
      const res = await fetch('/api/agent/journal-coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          overallScore: coachReport.overallScore,
          overallGrade: coachReport.overallGrade,
          coachInsight: coachReport.coachInsight,
          tilt: coachReport.tilt,
          cohorts: coachReport.cohorts,
          mandate: {
            strategyStyle: agentConfig.strategyStyle,
            riskPerTradePct: agentConfig.riskPerTradePct,
            minRiskReward: agentConfig.minRiskReward,
            dailyLossCapPct: guardrailConfig.dailyLossCapPct,
          },
          recentTrades: coachReport.scoredTrades.slice(0, 12).map((r) => ({
            pair: r.trade.pair,
            direction: r.trade.direction,
            pnlUsd: r.trade.pnlUsd,
            score: r.score,
            grade: r.grade,
            alignmentTag: r.alignmentTag,
            timeframeLabel: r.timeframeLabel,
            flags: r.flags,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCoachError(data.error || 'Unable to generate AI Journal Coach review.');
        return;
      }
      setAiReview(data as AiCoachReview);
    } catch {
      setCoachError('Network error reaching the AI Journal Coach endpoint.');
    } finally {
      setIsCoaching(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* AI Journal Coach & Daily Drawdown Guardrail Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* AI Journal Coach */}
        <section
          aria-label="AI Journal Coach and Mandate Scorecard"
          className="lg:col-span-7 border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden flex flex-col"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-100">
                AI Journal Coach · Mandate Adherence
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Scores every closed trade against {agentConfig.strategyStyle} · 1:
                {agentConfig.minRiskReward} min R:R · SL discipline
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunAiCoach()}
              disabled={isCoaching || coachReport.scoredTrades.length === 0}
              data-testid="run-journal-coach-btn"
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-600/25 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isCoaching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isCoaching ? 'Reviewing...' : 'AI Deep Review'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-px bg-slate-800/80 border-b border-slate-800/80 text-xs">
            <div className="bg-[#0F1523] p-3.5">
              <div className="text-slate-400">Mandate Discipline Score</div>
              <div
                data-testid="journal-mandate-score"
                className="mt-1 font-mono text-base font-semibold text-slate-50 tabular-nums"
              >
                {coachReport.overallScore}/100{' '}
                <span
                  className={`text-xs font-semibold ${
                    coachReport.overallScore >= 80
                      ? 'text-emerald-400'
                      : coachReport.overallScore >= 60
                        ? 'text-amber-300'
                        : 'text-rose-400'
                  }`}
                >
                  · Grade {coachReport.overallGrade}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                {coachReport.alignedSummary.count}/{coachReport.scoredTrades.length} mandate-aligned
              </div>
            </div>

            <div className="bg-[#0F1523] p-3.5">
              <div className="text-slate-400">Tilt &amp; Impulse Status</div>
              <div
                data-testid="journal-tilt-status"
                className={`mt-1 text-base font-semibold ${
                  coachReport.tilt.status === 'Disciplined'
                    ? 'text-emerald-400'
                    : coachReport.tilt.status === 'Caution'
                      ? 'text-amber-300'
                      : 'text-rose-400'
                }`}
              >
                {coachReport.tilt.status}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                {coachReport.tilt.rapidReEntries}{' '}
                {coachReport.tilt.rapidReEntries === 1
                  ? 'rapid re-entry'
                  : 'rapid re-entries'}{' '}
                · {coachReport.tilt.missingStopCount} no-SL
              </div>
            </div>

            <div className="bg-[#0F1523] p-3.5">
              <div className="text-slate-400">Aligned vs Counter-Trend</div>
              <div className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-100">
                <span className="text-emerald-400">
                  {coachReport.alignedSummary.winRatePct}%
                </span>
                <span className="text-slate-500 mx-1.5">vs</span>
                <span
                  className={
                    coachReport.counterTrendSummary.count > 0
                      ? 'text-rose-400'
                      : 'text-slate-400'
                  }
                >
                  {coachReport.counterTrendSummary.count > 0
                    ? `${coachReport.counterTrendSummary.winRatePct}%`
                    : `${coachReport.offMandateSummary.winRatePct}%`}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                {coachReport.alignedSummary.count} aligned ·{' '}
                {coachReport.counterTrendSummary.count > 0
                  ? `${coachReport.counterTrendSummary.count} counter-trend`
                  : `${coachReport.offMandateSummary.count} partial/off`}
              </div>
            </div>
          </div>

          <div className="p-4 sm:px-5 space-y-3 flex-1 flex flex-col justify-between">
            <div className="space-y-2">
              <p
                data-testid="journal-coach-insight"
                className="text-xs leading-relaxed text-slate-200"
              >
                <span className="font-semibold text-blue-300">Coach Diagnosis: </span>
                {aiReview?.headline ?? coachReport.coachInsight}
              </p>

              {coachReport.tilt.status !== 'Disciplined' && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
                  <span>{coachReport.tilt.summaryNote}</span>
                </div>
              )}

              {coachError && (
                <p role="alert" className="text-[11px] text-rose-400">
                  {coachError}
                </p>
              )}

              {aiReview && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-800/80 text-[11px]">
                  <div>
                    <div className="font-semibold text-emerald-400">Strongest Edge</div>
                    <p className="mt-0.5 text-slate-300 leading-relaxed">
                      {aiReview.edgeFinding}
                    </p>
                  </div>
                  <div>
                    <div className="font-semibold text-rose-400">Leak to Cut</div>
                    <p className="mt-0.5 text-slate-300 leading-relaxed">
                      {aiReview.leakWarning}
                    </p>
                  </div>
                  <div>
                    <div className="font-semibold text-blue-300">Next-Session Rule</div>
                    <p className="mt-0.5 text-slate-300 leading-relaxed">
                      {aiReview.nextSessionRule}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {coachReport.cohorts.length > 0 && (
              <div className="pt-2.5 border-t border-slate-800/80">
                <div className="text-[11px] font-medium text-slate-400 mb-2">
                  Setup Cohort Breakdown
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                  {coachReport.cohorts.slice(0, 6).map((c) => {
                    const pos = c.pnlUsd >= 0;
                    return (
                      <div
                        key={c.id}
                        className="rounded-lg border border-slate-800/80 bg-[#0B0F17] px-2.5 py-2"
                      >
                        <div className="text-slate-300 font-medium truncate">
                          {c.label}
                        </div>
                        <div className="mt-0.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                          <span className="text-slate-100 font-semibold">
                            {c.winRatePct}%{' '}
                            <span className="text-slate-500 font-normal">
                              ({c.wins}/{c.count})
                            </span>
                          </span>
                          <span className={pos ? 'text-emerald-400' : 'text-rose-400'}>
                            {pos ? '+' : '-'}${Math.abs(c.pnlUsd).toFixed(0)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Daily Drawdown Lock & Discipline Guardrail */}
        <section
          aria-label="Daily Drawdown Lock Guardrail"
          className="lg:col-span-5 border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden flex flex-col"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-3.5">
            <div className="flex items-center gap-2">
              {drawdownStatus.isLocked ? (
                <Lock className="h-4 w-4 text-rose-400" aria-hidden="true" />
              ) : (
                <ShieldCheck
                  className={`h-4 w-4 ${
                    guardrailConfig.dailyDrawdownLockEnabled
                      ? 'text-emerald-400'
                      : 'text-slate-500'
                  }`}
                  aria-hidden="true"
                />
              )}
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-100">
                  Daily Drawdown Lock
                </h2>
                <p className="text-[11px] text-slate-400">
                  Blocks new entries once daily loss hits your cap
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setConfirmOverrideLock(false);
                onUpdateGuardrailConfig({
                  ...guardrailConfig,
                  dailyDrawdownLockEnabled:
                    !guardrailConfig.dailyDrawdownLockEnabled,
                });
              }}
              aria-pressed={guardrailConfig.dailyDrawdownLockEnabled}
              data-testid="daily-lock-toggle"
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                guardrailConfig.dailyDrawdownLockEnabled
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-slate-700 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
              }`}
            >
              {guardrailConfig.dailyDrawdownLockEnabled ? 'Armed' : 'Off'}
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-4 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-800/80 bg-[#0F1523] p-3">
                  <div className="text-slate-400">Today Net P&amp;L</div>
                  <div
                    data-testid="daily-net-pnl"
                    className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                      drawdownStatus.todayNetPnl >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {drawdownStatus.todayNetPnl >= 0 ? '+' : '-'}$
                    {Math.abs(drawdownStatus.todayNetPnl).toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    {drawdownStatus.todayTradesCount} closed today
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800/80 bg-[#0F1523] p-3">
                  <div className="text-slate-400">Daily Budget Left</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-100 tabular-nums">
                    ${drawdownStatus.remainingRiskBudgetUsd.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 font-mono tabular-nums">
                    Cap: -$
                    {Math.round(drawdownStatus.maxLossUsd).toLocaleString('en-US')}{' '}
                    ({guardrailConfig.dailyLossCapPct.toFixed(1)}%)
                  </div>
                </div>
              </div>

              {/* Drawdown Utilization Meter */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-400">Daily Drawdown Used</span>
                  <span className="font-mono font-medium text-slate-200 tabular-nums">
                    {drawdownStatus.dailyDrawdownPct > 0 ? '-' : ''}
                    {drawdownStatus.dailyDrawdownPct.toFixed(2)}% / -
                    {guardrailConfig.dailyLossCapPct.toFixed(1)}%
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#0B0F17] border border-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      drawdownStatus.isLocked
                        ? 'bg-rose-500'
                        : drawdownStatus.utilizationPct >= 65
                          ? 'bg-amber-400'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${drawdownStatus.utilizationPct}%` }}
                  />
                </div>
              </div>

              {/* Cap Selector */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <label
                  htmlFor="journal-daily-cap"
                  className="text-xs font-medium text-slate-300"
                >
                  Max Daily Loss Cap
                </label>
                <select
                  id="journal-daily-cap"
                  data-testid="daily-cap-select"
                  value={guardrailConfig.dailyLossCapPct}
                  onChange={(e) =>
                    onUpdateGuardrailConfig({
                      ...guardrailConfig,
                      dailyLossCapPct: Number(e.target.value),
                    })
                  }
                  className="rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  {DAILY_LOSS_CAP_OPTIONS.map((cap) => (
                    <option key={cap} value={cap}>
                      -{cap.toFixed(1)}% Equity
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {drawdownStatus.isLocked ? (
              <div
                role="alert"
                data-testid="journal-lock-alert"
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 space-y-2.5"
              >
                <div className="text-xs font-semibold text-rose-300">
                  Overtrading Protection Active
                </div>
                <p className="text-[11px] leading-relaxed text-rose-200">
                  {drawdownStatus.blockReason}
                </p>
                {confirmOverrideLock ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-testid="confirm-override-lock-btn"
                      onClick={() => {
                        onUpdateGuardrailConfig({
                          ...guardrailConfig,
                          unlockedDayKey: drawdownStatus.dayKey,
                        });
                        setConfirmOverrideLock(false);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500 cursor-pointer"
                    >
                      <Unlock className="h-3 w-3" aria-hidden="true" />
                      <span>Confirm Unlock Today</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmOverrideLock(false)}
                      className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
                    >
                      Keep Locked
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="override-daily-lock-btn"
                    onClick={() => setConfirmOverrideLock(true)}
                    className="text-[11px] font-medium text-rose-200 underline underline-offset-2 hover:text-white cursor-pointer"
                  >
                    Override Lock for Today
                  </button>
                )}
              </div>
            ) : drawdownStatus.isOverriddenToday && drawdownStatus.isCapHit ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                <span>Daily loss lock overridden for today.</span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateGuardrailConfig({
                      ...guardrailConfig,
                      unlockedDayKey: null,
                    })
                  }
                  className="font-semibold text-amber-300 hover:text-white underline cursor-pointer whitespace-nowrap"
                >
                  Re-Arm Lock
                </button>
              </div>
            ) : (
              <div className="text-[11px] text-slate-400 border-t border-slate-800/80 pt-3">
                {guardrailConfig.dailyDrawdownLockEnabled
                  ? `Armed at -${guardrailConfig.dailyLossCapPct.toFixed(1)}% daily loss. Both manual tickets and AI executions pause automatically if triggered.`
                  : 'Guardrail is currently off. Arm it to block tilt re-entries after hitting your daily drawdown cap.'}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Performance Summary & Scored Execution Ledger */}
      <section className="border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-6 py-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-50">
              Trade Journal &amp; Execution Ledger
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              Cash balance{' '}
              <span className="font-mono text-slate-200 tabular-nums">
                ${portfolio.balance.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>{' '}
              · Scored execution history across AI and manual trades
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Download CSV</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setConfirmReset(false);
                setShowFundsDrawer((v) => !v);
              }}
              data-testid="journal-edit-funds-btn"
              aria-expanded={showFundsDrawer}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-blue-300 hover:border-blue-500/60 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Wallet className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />
              <span>{showFundsDrawer ? 'Close Funds' : 'Edit Funds'}</span>
            </button>

            {!confirmReset && (
              <button
                type="button"
                onClick={handleOpenReset}
                data-testid="reset-account-btn"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-300 hover:border-rose-500/50 hover:text-rose-300 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Paper Account</span>
              </button>
            )}
          </div>
        </div>

        {showFundsDrawer && (
          <div className="border-b border-slate-800/80 bg-[#0F1523]/75 px-6 py-4">
            <div className="max-w-xs space-y-2">
              <div className="text-xs font-semibold text-slate-200">
                Adjust Paper Account Funds
              </div>
              <PaperFundsControl
                currentBalance={portfolio.balance}
                usedMargin={portfolio.usedMargin}
                unrealizedPnl={portfolio.unrealizedPnl}
                onApply={onUpdatePaperBalance}
                onCancel={() => setShowFundsDrawer(false)}
                testIdPrefix="journal-funds"
              />
            </div>
          </div>
        )}

        {confirmReset && (
          <div className="border-b border-slate-800/80 bg-[#0F1523]/80 px-6 py-4">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-200">
                  Reset account &amp; choose starting paper balance
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-36">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400"
                    >
                      $
                    </span>
                    <input
                      type="number"
                      step="any"
                      value={resetAmountStr}
                      onChange={(e) => {
                        setResetAmountStr(e.target.value);
                        if (resetError) setResetError(null);
                      }}
                      aria-label="Starting reset balance"
                      data-testid="reset-balance-input"
                      className="w-full rounded-lg border border-slate-700 bg-[#0B0F17] pl-6 pr-2.5 py-1.5 font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {RESET_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setResetAmountStr(String(preset));
                          setResetError(null);
                        }}
                        className="rounded-md border border-slate-800 bg-[#0B0F17] px-2.5 py-1 text-[11px] font-mono text-slate-300 hover:border-blue-500/50 hover:text-white transition-colors tabular-nums cursor-pointer"
                      >
                        {preset >= 1000 ? `$${preset / 1000}k` : `$${preset}`}
                      </button>
                    ))}
                  </div>
                </div>
                {resetError && (
                  <p role="alert" className="text-[11px] text-rose-400">
                    {resetError}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleConfirmReset}
                  data-testid="confirm-reset-btn"
                  className="rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap cursor-pointer"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    setResetError(null);
                  }}
                  className="rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 bg-[#0F1523] text-xs">
          <div className="p-4">
            <div className="text-slate-400">Realized P&amp;L</div>
            <div
              className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                portfolio.realizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {portfolio.realizedPnl >= 0 ? '+' : '-'}$
              {Math.abs(portfolio.realizedPnl).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
          </div>
          <div className="p-4">
            <div className="text-slate-400">Win Rate</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              {portfolio.winRatePct.toFixed(1)}%
            </div>
          </div>
          <div className="p-4">
            <div className="text-slate-400">Profit Factor</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              {portfolio.profitFactor !== null
                ? portfolio.profitFactor.toFixed(2)
                : '—'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-slate-400">Closed Trades</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              {portfolio.totalClosed}
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 px-6 py-3">
          <div
            role="group"
            aria-label="Filter closed trades"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0B0F17] p-1 border border-slate-800"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'winners', label: 'Winners' },
                { id: 'losers', label: 'Losers' },
                { id: 'off-mandate', label: 'Off-Mandate' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                aria-pressed={filter === item.id}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filter === item.id
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by pair, alignment, or flag..."
            aria-label="Filter closed trades"
            className="w-full sm:w-64 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {/* Ledger Table */}
        {filteredRows.length === 0 ? (
          <div className="px-6 py-10 text-center border-t border-slate-800/80">
            <p className="text-sm font-medium text-slate-300">
              No matching closed trades
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Closed positions and triggered stops/targets are automatically scored and logged here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto border-t border-slate-800/80">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800/80 bg-[#0F1523] text-slate-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Closed</th>
                  <th className="px-4 py-2.5 font-medium">Pair</th>
                  <th className="px-4 py-2.5 font-medium">Side</th>
                  <th className="px-4 py-2.5 font-medium">Mandate Score</th>
                  <th className="px-4 py-2.5 font-medium text-right">Lots</th>
                  <th className="px-4 py-2.5 font-medium text-right">Entry</th>
                  <th className="px-4 py-2.5 font-medium text-right">Exit</th>
                  <th className="px-4 py-2.5 font-medium text-right">Pips</th>
                  <th className="px-4 py-2.5 font-medium text-right">Realized P&amp;L</th>
                  <th className="px-4 py-2.5 font-medium">Outcome</th>
                  <th className="px-4 py-2.5 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredRows.map((row) => {
                  const t = row.trade;
                  const spec = PAIR_SPECS[t.pair];
                  const win = t.pnlUsd >= 0;
                  const lotDecimals =
                    spec.lotStep < 0.01 ? 3 : spec.lotStep < 0.1 ? 2 : 1;
                  const scoreTone =
                    row.score >= 80
                      ? 'text-emerald-400'
                      : row.score >= 60
                        ? 'text-amber-300'
                        : 'text-rose-400';

                  return (
                    <tr key={t.id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-3 font-mono text-slate-400 whitespace-nowrap tabular-nums">
                        {new Date(t.closedAt).toLocaleString('en-US', {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}
                      </td>
                      <td className="px-4 py-3 font-semibold text-slate-100 whitespace-nowrap">
                        <div>{t.pair}</div>
                        <div className="text-[11px] font-normal text-slate-400">
                          {row.timeframeLabel} · {row.alignmentTag}
                        </div>
                      </td>
                      <td
                        className={`px-4 py-3 font-semibold whitespace-nowrap ${
                          t.direction === 'LONG'
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {t.direction}
                      </td>
                      <td
                        className="px-4 py-3 whitespace-nowrap"
                        data-testid={`trade-mandate-score-${t.id}`}
                      >
                        <div className={`font-mono font-semibold tabular-nums ${scoreTone}`}>
                          {row.score}/100 · {row.grade}
                        </div>
                        <div className="text-[11px] text-slate-400 max-w-[180px] truncate">
                          {row.flags.length > 0
                            ? row.flags.join(' · ')
                            : row.positives[0] ?? row.status}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                        {t.lots.toFixed(lotDecimals)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-300">
                        {formatPrice(t.entryPrice, spec.decimals)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                        {formatPrice(t.exitPrice, spec.decimals)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-medium ${
                          win ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {t.pnlPips >= 0 ? '+' : ''}
                        {t.pnlPips.toFixed(1)}
                        {spec.unitLabel}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-mono tabular-nums font-semibold ${
                          win ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {win ? '+' : '-'}$
                        {Math.abs(t.pnlUsd).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-4 py-3 text-slate-300 whitespace-nowrap">
                        {t.closeReason} · {t.source}
                      </td>
                      <td className="px-4 py-3 text-slate-400 max-w-[240px] truncate">
                        {t.thesis ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
