import { Lock, ShieldCheck } from 'lucide-react';
import type {
  AgentConfig,
  AgentProposal,
  AgentStrategyStyle,
} from '../types/trading';
import { formatPrice, PAIR_SPECS } from '../utils/forexEngine';
import {
  DAILY_LOSS_CAP_OPTIONS,
  type DailyDrawdownStatus,
  type GuardrailConfig,
} from '../utils/journalCoach';

interface AgentMandateViewProps {
  agentConfig: AgentConfig;
  onUpdateConfig: (next: AgentConfig) => void;
  guardrailConfig: GuardrailConfig;
  drawdownStatus: DailyDrawdownStatus;
  onUpdateGuardrailConfig: (next: GuardrailConfig) => void;
  proposals: AgentProposal[];
  onExecuteProposal: (proposal: AgentProposal) => void;
}

const STRATEGIES: Array<{
  id: AgentStrategyStyle;
  description: string;
}> = [
  {
    id: 'Smart Money Concept',
    description:
      'Targets Order Blocks, Fair Value Gaps (FVG), BOS/CHoCH, and liquidity sweeps for high R:R entries and OB-anchored stops.',
  },
  {
    id: 'Price Action',
    description:
      'Trades pure swing structure, support/resistance break-and-retests, and swing-high/low stop invalidation.',
  },
  {
    id: 'Candlestick Pattern',
    description:
      'Confirms entries on Pin Bars, Engulfing, Morning/Evening Stars, and Inside Bars with wick-anchored stop losses.',
  },
  {
    id: 'Trend Following',
    description:
      'Aligns entries with 20/50 EMA directional structure and momentum pullbacks.',
  },
  {
    id: 'Mean Reversion',
    description:
      'Targets overextended RSI extremes fading back toward intraday equilibrium.',
  },
  {
    id: 'Macro Catalyst',
    description:
      'Emphasizes yield differentials, session overlaps, and volatility expansion.',
  },
];

const CONFLUENCE_FILTERS: Array<
  'Price Action' | 'Smart Money Concept' | 'Candlestick Pattern'
> = ['Price Action', 'Smart Money Concept', 'Candlestick Pattern'];

export function AgentMandateView({
  agentConfig,
  onUpdateConfig,
  guardrailConfig,
  drawdownStatus,
  onUpdateGuardrailConfig,
  proposals,
  onExecuteProposal,
}: AgentMandateViewProps) {
  const toggleConfluence = (
    mode: 'Price Action' | 'Smart Money Concept' | 'Candlestick Pattern'
  ) => {
    const current = agentConfig.confluenceModes ?? [];
    const exists = current.includes(mode);
    const next = exists
      ? current.filter((m) => m !== mode)
      : [...current, mode];
    onUpdateConfig({ ...agentConfig, confluenceModes: next });
  };

  return (
    <div className="space-y-6">
      {/* Mandate Configuration */}
      <section className="border border-slate-800/90 bg-[#111827] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-50">
              AI Agent Mandate &amp; Entry / Stop Loss Strategy
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Configure how the AI evaluates Spot FX and Deriv Synthetics for entry triggers, structural stop losses, and position sizing.
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Strategy Selector + Confluence Checklist */}
          <div className="lg:col-span-2 space-y-5">
            <div>
              <div className="text-xs font-semibold text-slate-300 mb-3">
                Primary Entry &amp; Stop Loss Strategy
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {STRATEGIES.map((s) => {
                  const active = agentConfig.strategyStyle === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        onUpdateConfig({ ...agentConfig, strategyStyle: s.id })
                      }
                      aria-pressed={active}
                      className={`rounded-lg border p-3.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-blue-500/70 bg-blue-600/12'
                          : 'border-slate-800 bg-[#0D131F] hover:border-slate-700'
                      }`}
                    >
                      <div className="text-sm font-semibold text-slate-100">
                        {s.id}
                      </div>
                      <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                        {s.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-slate-800/80 pt-4">
              <div className="text-xs font-semibold text-slate-300 mb-2">
                Required Entry &amp; Stop Loss Confluence Layers
              </div>
              <div className="flex flex-wrap gap-2">
                {CONFLUENCE_FILTERS.map((mode) => {
                  const checked = (agentConfig.confluenceModes ?? []).includes(mode);
                  return (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => toggleConfluence(mode)}
                      aria-pressed={checked}
                      className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        checked
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-slate-800 bg-[#0D131F] text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {checked ? '✓ ' : ''}
                      {mode}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Numeric Risk Controls */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="risk-per-trade"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                Risk Per Trade (% Equity)
              </label>
              <select
                id="risk-per-trade"
                value={agentConfig.riskPerTradePct}
                onChange={(e) =>
                  onUpdateConfig({
                    ...agentConfig,
                    riskPerTradePct: Number(e.target.value),
                  })
                }
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {[0.5, 1.0, 1.5, 2.0, 2.5, 3.0].map((v) => (
                  <option key={v} value={v}>
                    {v.toFixed(1)}%
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="min-rr"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Minimum R:R
                </label>
                <select
                  id="min-rr"
                  value={agentConfig.minRiskReward}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...agentConfig,
                      minRiskReward: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  {[1.5, 2.0, 2.5, 3.0].map((v) => (
                    <option key={v} value={v}>
                      1 : {v.toFixed(1)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="account-leverage"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  FX Leverage
                </label>
                <select
                  id="account-leverage"
                  value={agentConfig.leverage}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...agentConfig,
                      leverage: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  {[10, 20, 30, 50].map((v) => (
                    <option key={v} value={v}>
                      {v}:1
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#0D131F] px-3 py-2.5">
              <div>
                <label
                  htmlFor="auto-execute-toggle"
                  className="text-xs font-medium text-slate-200 cursor-pointer"
                >
                  Auto-Execute High Conviction
                </label>
                <p className="text-[11px] text-slate-400">
                  Opens paper position automatically on High conviction scans
                </p>
              </div>
              <input
                id="auto-execute-toggle"
                type="checkbox"
                checked={agentConfig.autoExecuteHighConviction}
                onChange={(e) =>
                  onUpdateConfig({
                    ...agentConfig,
                    autoExecuteHighConviction: e.target.checked,
                  })
                }
                className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500 cursor-pointer"
              />
            </div>

            <div className="rounded-lg border border-slate-800 bg-[#0D131F] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  {drawdownStatus.isLocked ? (
                    <Lock className="h-3.5 w-3.5 text-rose-400" aria-hidden="true" />
                  ) : (
                    <ShieldCheck
                      className={`h-3.5 w-3.5 ${
                        guardrailConfig.dailyDrawdownLockEnabled
                          ? 'text-emerald-400'
                          : 'text-slate-500'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <label
                    htmlFor="mandate-daily-lock-toggle"
                    className="text-xs font-medium text-slate-200 cursor-pointer"
                  >
                    Daily Drawdown Lock
                  </label>
                </div>
                <input
                  id="mandate-daily-lock-toggle"
                  type="checkbox"
                  checked={guardrailConfig.dailyDrawdownLockEnabled}
                  onChange={(e) =>
                    onUpdateGuardrailConfig({
                      ...guardrailConfig,
                      dailyDrawdownLockEnabled: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between gap-2 text-xs">
                <label htmlFor="mandate-daily-cap" className="text-slate-400">
                  Daily Loss Cap
                </label>
                <select
                  id="mandate-daily-cap"
                  value={guardrailConfig.dailyLossCapPct}
                  onChange={(e) =>
                    onUpdateGuardrailConfig({
                      ...guardrailConfig,
                      dailyLossCapPct: Number(e.target.value),
                    })
                  }
                  className="rounded-md border border-slate-800 bg-[#0B0F17] px-2 py-1 font-mono text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
                >
                  {DAILY_LOSS_CAP_OPTIONS.map((cap) => (
                    <option key={cap} value={cap}>
                      -{cap.toFixed(1)}%
                    </option>
                  ))}
                </select>
              </div>

              <div className="text-[11px] font-mono tabular-nums text-slate-400">
                Today: -{drawdownStatus.dailyDrawdownPct.toFixed(2)}% used · $
                {drawdownStatus.remainingRiskBudgetUsd.toFixed(0)} risk left
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* AI Decision Log */}
      <section className="border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden">
        <div className="border-b border-slate-800/80 px-6 py-4">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Agent Decision Log ({proposals.length})
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Recorded AI evaluations with Entry triggers, Stop Loss anchors, and invalidation rules
          </p>
        </div>

        {proposals.length === 0 ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-300">
              No AI evaluations recorded yet
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Click Analyze Pair in the header to generate your first Price Action, SMC, or Candlestick Pattern setup.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {proposals.map((prop) => {
              const spec = PAIR_SPECS[prop.pair];
              return (
                <div key={prop.id} className="p-6 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 text-sm">
                      <span
                        className={`font-bold ${
                          prop.action === 'LONG'
                            ? 'text-emerald-400'
                            : prop.action === 'SHORT'
                              ? 'text-rose-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {prop.action}
                      </span>
                      <span className="font-semibold text-slate-100">
                        {prop.pair}
                      </span>
                      <span className="text-xs text-slate-400">
                        {prop.timeframe} · {prop.strategyUsed} · {prop.confidence}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-slate-400 tabular-nums">
                        {new Date(prop.timestamp).toLocaleString()}
                      </span>
                      {prop.action !== 'WAIT' && !prop.executedPositionId && (
                        <button
                          type="button"
                          onClick={() => onExecuteProposal(prop)}
                          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Execute ({prop.suggestedLots} lots)
                        </button>
                      )}
                      {prop.executedPositionId && (
                        <span className="text-xs font-medium text-emerald-400">
                          Executed
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {prop.summary}
                  </p>

                  {prop.action !== 'WAIT' && (
                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-400">
                      <span>Entry {formatPrice(prop.entryPrice, spec.decimals)}</span>
                      <span>SL {formatPrice(prop.stopLoss, spec.decimals)}</span>
                      <span>TP {formatPrice(prop.takeProfit, spec.decimals)}</span>
                      <span>R:R 1:{prop.riskReward.toFixed(1)}</span>
                    </div>
                  )}

                  <div className="text-[11px] text-slate-400">
                    Entry: {prop.entryBasis} · SL: {prop.stopLossBasis} · Invalidation:{' '}
                    {prop.invalidationRule}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
