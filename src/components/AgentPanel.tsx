import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
  Send,
  Sparkles,
} from 'lucide-react';
import type { DailyDrawdownStatus } from '../utils/journalCoach';
import type {
  AgentConfig,
  AgentProposal,
  AgentStrategyStyle,
  ChatMessage,
  PairSpec,
  StructuralSetup,
  StructureAnalysis,
  TechnicalSnapshot,
  Timeframe,
  TradeDirection,
} from '../types/trading';
import { formatPrice, getBidAsk, roundPrice } from '../utils/forexEngine';
import {
  calculateRequiredMarginUsd,
  calculateRiskReward,
  calculateSuggestedLots,
  pipValuePerStandardLotUsd,
} from '../utils/riskMath';
import { computeDragTradeMetrics } from '../utils/chartDrawings';

interface AgentPanelProps {
  spec: PairSpec;
  timeframe: Timeframe;
  midPrice: number;
  technicals: TechnicalSnapshot;
  structure: StructureAnalysis;
  structuralSetup: StructuralSetup;
  agentConfig: AgentConfig;
  onChangeStrategy: (strategy: AgentStrategyStyle) => void;
  accountEquity: number;
  freeMargin: number;
  activeProposal: AgentProposal | null;
  isAnalyzing: boolean;
  analyzeError: string | null;
  onRunAnalysis: () => void;
  onExecuteProposal: (proposal: AgentProposal) => void;
  onDismissProposal: (proposalId: string) => void;
  onPlaceManualOrder: (params: {
    direction: TradeDirection;
    lots: number;
    stopLoss: number | null;
    takeProfit: number | null;
  }) => string | null;
  syncedPlan?: {
    pair: PairSpec['symbol'];
    direction: TradeDirection;
    stopLoss: number;
    takeProfit: number;
    lots: number;
    revision: number;
  } | null;
  gbpUsdRate?: number;
  onTicketPlanChange?: (plan: {
    direction: TradeDirection;
    stopLoss: number;
    takeProfit: number;
    lots: number;
    slBasis?: string;
  }) => void;
  chatMessages: ChatMessage[];
  isChatLoading: boolean;
  onSendChat: (message: string) => void;
  drawdownStatus: DailyDrawdownStatus;
  onOpenJournal: () => void;
}

const DESK_STRATEGIES: AgentStrategyStyle[] = [
  'Price Action',
  'Smart Money Concept',
  'Candlestick Pattern',
  'Trend Following',
  'Mean Reversion',
  'Macro Catalyst',
];

export function AgentPanel({
  spec,
  timeframe,
  midPrice,
  technicals,
  structure,
  structuralSetup,
  agentConfig,
  onChangeStrategy,
  accountEquity,
  freeMargin,
  activeProposal,
  isAnalyzing,
  analyzeError,
  onRunAnalysis,
  onExecuteProposal,
  onDismissProposal,
  onPlaceManualOrder,
  syncedPlan,
  gbpUsdRate = 1.2718,
  onTicketPlanChange,
  chatMessages,
  isChatLoading,
  onSendChat,
  drawdownStatus,
  onOpenJournal,
}: AgentPanelProps) {
  const [activeTab, setActiveTab] = useState<'agent' | 'ticket'>('agent');
  const [chatInput, setChatInput] = useState('');

  // Manual ticket state
  const [direction, setDirection] = useState<TradeDirection>('LONG');
  const [lotsStr, setLotsStr] = useState(
    spec.minLot < 0.01 ? '0.01' : Math.max(0.5, spec.minLot).toFixed(2)
  );
  const [slStr, setSlStr] = useState('');
  const [tpStr, setTpStr] = useState('');
  const [orderFeedback, setOrderFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const skipNextTicketSyncRef = useRef<string | null>(null);
  const lastAppliedRevisionRef = useRef<number>(-1);
  const { bid, ask } = getBidAsk(midPrice, spec);
  const entryMarket = direction === 'LONG' ? ask : bid;

  const lotDecimals = spec.lotStep < 0.01 ? 3 : spec.lotStep < 0.1 ? 2 : 1;

  // Apply external chart-dragged or reset SL/TP/Lots immediately into Order Ticket
  useEffect(() => {
    if (!syncedPlan || syncedPlan.pair !== spec.symbol) return;
    if (syncedPlan.revision === lastAppliedRevisionRef.current) return;
    lastAppliedRevisionRef.current = syncedPlan.revision;

    if (direction !== syncedPlan.direction) {
      skipNextTicketSyncRef.current = spec.symbol;
      setDirection(syncedPlan.direction);
    }
    setSlStr(formatPrice(syncedPlan.stopLoss, spec.decimals));
    setTpStr(formatPrice(syncedPlan.takeProfit, spec.decimals));
    setLotsStr(syncedPlan.lots.toFixed(lotDecimals));
    setOrderFeedback(null);
  }, [syncedPlan, spec.symbol, spec.decimals, direction, lotDecimals]);

  // Populate sensible defaults & lot size whenever symbol or direction changes
  useEffect(() => {
    if (skipNextTicketSyncRef.current === spec.symbol) {
      skipNextTicketSyncRef.current = null;
      return;
    }
    const defaultLot =
      spec.minLot < 0.01
        ? '0.01'
        : spec.minLot >= 0.5
          ? spec.minLot.toFixed(1)
          : '0.50';
    setLotsStr(defaultLot);

    const slFromStrategy =
      agentConfig.strategyStyle === 'Smart Money Concept'
        ? direction === 'LONG'
          ? structure.smcStopLong
          : structure.smcStopShort
        : agentConfig.strategyStyle === 'Candlestick Pattern' &&
            structure.latestPattern &&
            ((direction === 'LONG' && structure.latestPattern.bias === 'Bullish') ||
              (direction === 'SHORT' && structure.latestPattern.bias === 'Bearish'))
          ? structure.latestPattern.suggestedStopLoss
          : direction === 'LONG'
            ? structure.priceActionStopLong
            : structure.priceActionStopShort;

    const minDist = Math.max(technicals.atr14 * 1.2, spec.pipSize * 12);
    const validSl =
      direction === 'LONG'
        ? Math.min(slFromStrategy, roundPrice(entryMarket - minDist, spec.decimals))
        : Math.max(slFromStrategy, roundPrice(entryMarket + minDist, spec.decimals));

    const slDist = Math.abs(entryMarket - validSl);
    const defaultTp =
      direction === 'LONG'
        ? roundPrice(entryMarket + slDist * agentConfig.minRiskReward, spec.decimals)
        : roundPrice(entryMarket - slDist * agentConfig.minRiskReward, spec.decimals);

    setSlStr(formatPrice(validSl, spec.decimals));
    setTpStr(formatPrice(defaultTp, spec.decimals));
    setOrderFeedback(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec.symbol, direction]);

  const parsedLots = Number.parseFloat(lotsStr);
  const validLots =
    Number.isFinite(parsedLots) &&
    parsedLots >= spec.minLot &&
    parsedLots <= spec.maxLot
      ? parsedLots
      : 0;
  const parsedSl = Number.parseFloat(slStr);
  const parsedTp = Number.parseFloat(tpStr);

  const emitTicketPlan = (
    nextDir: TradeDirection,
    nextLots: number,
    nextSl: number,
    nextTp: number,
    slBasis?: string
  ) => {
    if (
      !onTicketPlanChange ||
      !Number.isFinite(nextSl) ||
      !Number.isFinite(nextTp) ||
      nextLots < spec.minLot
    ) {
      return;
    }
    if (nextDir === 'LONG' && (nextSl >= entryMarket || nextTp <= entryMarket)) {
      return;
    }
    if (nextDir === 'SHORT' && (nextSl <= entryMarket || nextTp >= entryMarket)) {
      return;
    }
    onTicketPlanChange({
      direction: nextDir,
      lots: nextLots,
      stopLoss: nextSl,
      takeProfit: nextTp,
      slBasis,
    });
  };

  const estMargin = calculateRequiredMarginUsd(
    spec,
    validLots,
    midPrice,
    agentConfig.leverage
  );
  const unitValue = pipValuePerStandardLotUsd(spec, midPrice, gbpUsdRate) * validLots;
  const manualRr =
    Number.isFinite(parsedSl) && Number.isFinite(parsedTp)
      ? calculateRiskReward(direction, entryMarket, parsedSl, parsedTp)
      : 0;

  const ticketRiskMetrics =
    Number.isFinite(parsedSl) && Number.isFinite(parsedTp) && validLots > 0
      ? computeDragTradeMetrics({
          spec,
          direction,
          entryPrice: entryMarket,
          stopLoss: parsedSl,
          takeProfit: parsedTp,
          accountEquity,
          riskPerTradePct: agentConfig.riskPerTradePct,
          gbpUsdRate,
          fixedLots: validLots,
        })
      : null;

  const handleAutoSize = () => {
    if (!Number.isFinite(parsedSl)) return;
    const suggested = calculateSuggestedLots(
      accountEquity,
      agentConfig.riskPerTradePct,
      entryMarket,
      parsedSl,
      spec,
      gbpUsdRate
    );
    setLotsStr(suggested.toFixed(lotDecimals));
    emitTicketPlan(direction, suggested, parsedSl, parsedTp, 'Ticket Auto-Size');
  };

  const applyStructuralStop = (mode: 'pa' | 'smc' | 'pattern') => {
    let targetSl =
      direction === 'LONG'
        ? structure.priceActionStopLong
        : structure.priceActionStopShort;
    let basis = 'PA Swing';
    if (mode === 'smc') {
      targetSl =
        direction === 'LONG' ? structure.smcStopLong : structure.smcStopShort;
      basis = 'SMC OB';
    } else if (mode === 'pattern' && structure.latestPattern) {
      targetSl = structure.latestPattern.suggestedStopLoss;
      basis = structure.latestPattern.name;
    }
    setSlStr(formatPrice(targetSl, spec.decimals));
    const dist = Math.abs(entryMarket - targetSl);
    let targetTp = parsedTp;
    if (dist > 0) {
      targetTp =
        direction === 'LONG'
          ? roundPrice(entryMarket + dist * agentConfig.minRiskReward, spec.decimals)
          : roundPrice(entryMarket - dist * agentConfig.minRiskReward, spec.decimals);
      setTpStr(formatPrice(targetTp, spec.decimals));
    }
    emitTicketPlan(direction, validLots || spec.minLot, targetSl, targetTp, basis);
  };

  const handleLoadSetupToTicket = () => {
    const suggested = calculateSuggestedLots(
      accountEquity,
      agentConfig.riskPerTradePct,
      structuralSetup.entryPrice,
      structuralSetup.stopLoss,
      spec,
      gbpUsdRate
    );
    if (direction !== structuralSetup.direction) {
      skipNextTicketSyncRef.current = spec.symbol;
    }
    setDirection(structuralSetup.direction);
    setLotsStr(suggested.toFixed(lotDecimals));
    setSlStr(formatPrice(structuralSetup.stopLoss, spec.decimals));
    setTpStr(formatPrice(structuralSetup.takeProfit, spec.decimals));
    setOrderFeedback(null);
    setActiveTab('ticket');
    emitTicketPlan(
      structuralSetup.direction,
      suggested,
      structuralSetup.stopLoss,
      structuralSetup.takeProfit,
      structuralSetup.stopLossBasis
    );
  };

  const handleSelectDirection = (nextDir: TradeDirection) => {
    if (nextDir === direction) return;
    const nextEntry = nextDir === 'LONG' ? ask : bid;
    const slFromStrategy =
      agentConfig.strategyStyle === 'Smart Money Concept'
        ? nextDir === 'LONG'
          ? structure.smcStopLong
          : structure.smcStopShort
        : agentConfig.strategyStyle === 'Candlestick Pattern' &&
            structure.latestPattern &&
            ((nextDir === 'LONG' && structure.latestPattern.bias === 'Bullish') ||
              (nextDir === 'SHORT' && structure.latestPattern.bias === 'Bearish'))
          ? structure.latestPattern.suggestedStopLoss
          : nextDir === 'LONG'
            ? structure.priceActionStopLong
            : structure.priceActionStopShort;
    const minDist = Math.max(technicals.atr14 * 1.2, spec.pipSize * 12);
    const validSl =
      nextDir === 'LONG'
        ? Math.min(slFromStrategy, roundPrice(nextEntry - minDist, spec.decimals))
        : Math.max(slFromStrategy, roundPrice(nextEntry + minDist, spec.decimals));
    const slDist = Math.abs(nextEntry - validSl);
    const defaultTp =
      nextDir === 'LONG'
        ? roundPrice(nextEntry + slDist * agentConfig.minRiskReward, spec.decimals)
        : roundPrice(nextEntry - slDist * agentConfig.minRiskReward, spec.decimals);

    skipNextTicketSyncRef.current = spec.symbol;
    setDirection(nextDir);
    setSlStr(formatPrice(validSl, spec.decimals));
    setTpStr(formatPrice(defaultTp, spec.decimals));
    setOrderFeedback(null);

    const suggested = calculateSuggestedLots(
      accountEquity,
      agentConfig.riskPerTradePct,
      nextEntry,
      validSl,
      spec,
      gbpUsdRate
    );
    setLotsStr(suggested.toFixed(lotDecimals));
    if (onTicketPlanChange) {
      onTicketPlanChange({
        direction: nextDir,
        lots: suggested,
        stopLoss: validSl,
        takeProfit: defaultTp,
        slBasis: `${agentConfig.strategyStyle} (${nextDir})`,
      });
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOrderFeedback(null);
    if (validLots < spec.minLot) {
      setOrderFeedback({
        type: 'error',
        text: `Enter a valid lot size between ${spec.minLot} and ${spec.maxLot}.`,
      });
      return;
    }
    const sl = slStr.trim() === '' ? null : Number(slStr);
    const tp = tpStr.trim() === '' ? null : Number(tpStr);

    if (sl !== null && !Number.isFinite(sl)) {
      setOrderFeedback({ type: 'error', text: 'Stop Loss must be a valid price.' });
      return;
    }
    if (tp !== null && !Number.isFinite(tp)) {
      setOrderFeedback({ type: 'error', text: 'Take Profit must be a valid price.' });
      return;
    }
    if (sl !== null) {
      if (direction === 'LONG' && sl >= entryMarket) {
        setOrderFeedback({
          type: 'error',
          text: 'For a Buy order, Stop Loss must be below the Ask entry price.',
        });
        return;
      }
      if (direction === 'SHORT' && sl <= entryMarket) {
        setOrderFeedback({
          type: 'error',
          text: 'For a Sell order, Stop Loss must be above the Bid entry price.',
        });
        return;
      }
    }
    if (tp !== null) {
      if (direction === 'LONG' && tp <= entryMarket) {
        setOrderFeedback({
          type: 'error',
          text: 'For a Buy order, Take Profit must be above the Ask entry price.',
        });
        return;
      }
      if (direction === 'SHORT' && tp >= entryMarket) {
        setOrderFeedback({
          type: 'error',
          text: 'For a Sell order, Take Profit must be below the Bid entry price.',
        });
        return;
      }
    }
    if (estMargin > freeMargin) {
      setOrderFeedback({
        type: 'error',
        text: `Insufficient free margin ($${freeMargin.toFixed(2)} available, $${estMargin.toFixed(2)} required).`,
      });
      return;
    }

    const err = onPlaceManualOrder({
      direction,
      lots: validLots,
      stopLoss: sl,
      takeProfit: tp,
    });
    if (err) {
      setOrderFeedback({ type: 'error', text: err });
    } else {
      setOrderFeedback({
        type: 'success',
        text: `${direction === 'LONG' ? 'Buy' : 'Sell'} ${validLots} lots ${spec.symbol} executed at ${formatPrice(entryMarket, spec.decimals)}.`,
      });
    }
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || isChatLoading) return;
    setChatInput('');
    onSendChat(trimmed);
  };

  const lotPresets =
    spec.minLot < 0.01
      ? ['0.001', '0.01', '0.05', '0.10']
      : spec.minLot >= 0.5
        ? ['0.5', '1.0', '2.0', '5.0']
        : ['0.10', '0.50', '1.00', '2.00'];

  return (
    <aside
      aria-label="AI trading agent and order execution"
      className="w-full xl:w-[376px] shrink-0 flex flex-col border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden"
    >
      {/* Segmented Mode Switch */}
      <div className="grid grid-cols-2 border-b border-slate-800/80 bg-[#0F1523] p-1.5 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('agent')}
          aria-pressed={activeTab === 'agent'}
          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            activeTab === 'agent'
              ? 'bg-slate-800 text-slate-50'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          AI Agent Desk
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ticket')}
          aria-pressed={activeTab === 'ticket'}
          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
            activeTab === 'ticket'
              ? 'bg-slate-800 text-slate-50'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Order Ticket
        </button>
      </div>

      {activeTab === 'agent' ? (
        <div className="flex flex-col flex-1 min-h-[540px] max-h-[760px]">
          {/* Active Pair Scan & Quick Strategy Selector */}
          <div className="px-4 py-3 border-b border-slate-800/80 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100 truncate">
                  {spec.symbol} · {timeframe} · {spec.brokerLabel}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {agentConfig.riskPerTradePct}% risk · 1:{agentConfig.minRiskReward} min R:R
                </div>
              </div>
              <button
                type="button"
                onClick={onRunAnalysis}
                disabled={isAnalyzing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-xs font-semibold text-blue-300 hover:bg-blue-600/25 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                {isAnalyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isAnalyzing ? 'Scanning...' : 'Run Scan'}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="desk-strategy-select"
                className="text-[11px] font-medium text-slate-400 whitespace-nowrap shrink-0"
              >
                Strategy
              </label>
              <select
                id="desk-strategy-select"
                value={agentConfig.strategyStyle}
                onChange={(e) =>
                  onChangeStrategy(e.target.value as AgentStrategyStyle)
                }
                className="flex-1 min-w-0 rounded-md border border-slate-800 bg-[#0B0F17] px-2.5 py-1 text-xs text-slate-100 focus:border-blue-500 focus:outline-none"
              >
                {DESK_STRATEGIES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Daily Drawdown Lock Banner */}
          {drawdownStatus.isLocked && (
            <div
              role="alert"
              data-testid="drawdown-lock-banner"
              className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-lg border border-rose-500/45 bg-rose-500/12 p-3 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2 min-w-0">
                <Lock className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold text-rose-300">
                    Daily Drawdown Lock Active
                  </div>
                  <p className="text-[11px] leading-snug text-rose-200 mt-0.5">
                    -{drawdownStatus.dailyDrawdownPct.toFixed(2)}% hit today (cap -
                    {drawdownStatus.dailyLossCapPct.toFixed(1)}%). New entries paused.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenJournal}
                className="text-[11px] font-semibold text-rose-200 underline underline-offset-2 hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Journal
              </button>
            </div>
          )}

          {/* Error Banner */}
          {analyzeError && (
            <div
              role="alert"
              className="mx-4 mt-3 flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
              <span>{analyzeError}</span>
            </div>
          )}

          {/* Active Proposal Card */}
          {activeProposal && !activeProposal.dismissed ? (
            <div className="border-b border-slate-800/80 p-4 bg-[#0F1523]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {activeProposal.action === 'LONG' ? (
                    <ArrowUpRight className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  ) : activeProposal.action === 'SHORT' ? (
                    <ArrowDownRight className="h-4 w-4 text-rose-400" aria-hidden="true" />
                  ) : null}
                  <span
                    className={`text-sm font-bold ${
                      activeProposal.action === 'LONG'
                        ? 'text-emerald-400'
                        : activeProposal.action === 'SHORT'
                          ? 'text-rose-400'
                          : 'text-amber-300'
                    }`}
                  >
                    {activeProposal.action} {activeProposal.pair}
                  </span>
                </div>
                <span className="text-xs text-slate-400">
                  {activeProposal.confidence} · {activeProposal.strategyUsed}
                </span>
              </div>

              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                {activeProposal.summary}
              </p>

              {(activeProposal.entryBasis || activeProposal.stopLossBasis) && (
                <div className="mt-2.5 space-y-1 text-[11px] text-slate-400 border-t border-slate-800/70 pt-2">
                  <div>
                    <span className="text-slate-300 font-medium">Entry Trigger:</span>{' '}
                    {activeProposal.entryBasis}
                  </div>
                  <div>
                    <span className="text-slate-300 font-medium">SL Anchor:</span>{' '}
                    {activeProposal.stopLossBasis}
                  </div>
                </div>
              )}

              {activeProposal.action !== 'WAIT' && (
                <>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs border-t border-slate-800/80 pt-3">
                    <div>
                      <div className="text-slate-400">Entry</div>
                      <div className="font-mono font-medium text-slate-100 tabular-nums">
                        {formatPrice(activeProposal.entryPrice, spec.decimals)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Size · R:R</div>
                      <div className="font-mono font-medium text-slate-100 tabular-nums">
                        {activeProposal.suggestedLots} lots · 1:{activeProposal.riskReward.toFixed(1)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Stop Loss</div>
                      <div className="font-mono font-medium text-rose-400 tabular-nums">
                        {formatPrice(activeProposal.stopLoss, spec.decimals)} (-${activeProposal.riskUsd.toFixed(0)})
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Take Profit</div>
                      <div className="font-mono font-medium text-emerald-400 tabular-nums">
                        {formatPrice(activeProposal.takeProfit, spec.decimals)} (+${activeProposal.rewardUsd.toFixed(0)})
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center gap-2">
                    {activeProposal.executedPositionId ? (
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Executed to paper portfolio</span>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onExecuteProposal(activeProposal)}
                          disabled={drawdownStatus.isLocked}
                          className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                        >
                          {drawdownStatus.isLocked
                            ? 'Locked by Daily Cap'
                            : `Execute ${activeProposal.action} (${activeProposal.suggestedLots} lots)`}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDismissProposal(activeProposal.id)}
                          className="rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}

              {activeProposal.technicalDrivers.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-800/70">
                  <div className="text-[11px] font-semibold text-slate-400 mb-1">
                    Confluence Drivers
                  </div>
                  <ul className="space-y-1 text-[11px] text-slate-300">
                    {activeProposal.technicalDrivers.slice(0, 3).map((d, idx) => (
                      <li key={idx}>• {d}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="border-b border-slate-800/80 p-4 bg-[#0F1523]">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-bold ${
                    structuralSetup.direction === 'LONG'
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  Live {structuralSetup.direction} Setup · {spec.symbol}
                </span>
                <span className="text-[11px] text-slate-400">
                  {agentConfig.strategyStyle}
                </span>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[11px] text-slate-400">Entry</div>
                  <div className="font-mono font-semibold text-slate-100 tabular-nums">
                    {formatPrice(structuralSetup.entryPrice, spec.decimals)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">
                    Stop Loss ({structuralSetup.stopDistanceUnits}{spec.unitLabel})
                  </div>
                  <div className="font-mono font-semibold text-rose-400 tabular-nums">
                    {formatPrice(structuralSetup.stopLoss, spec.decimals)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">
                    Target (1:{structuralSetup.riskReward})
                  </div>
                  <div className="font-mono font-semibold text-emerald-400 tabular-nums">
                    {formatPrice(structuralSetup.takeProfit, spec.decimals)}
                  </div>
                </div>
              </div>

              <div className="mt-2 space-y-0.5 text-[11px] text-slate-400">
                <div className="truncate">
                  <span className="text-slate-300 font-medium">Trigger:</span>{' '}
                  {structuralSetup.entryBasis}
                </div>
                <div className="truncate">
                  <span className="text-slate-300 font-medium">SL Anchor:</span>{' '}
                  {structuralSetup.stopLossBasis}
                </div>
              </div>

              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleLoadSetupToTicket}
                  className="flex-1 rounded-lg border border-slate-700 bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-blue-500/60 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  Load to Order Ticket
                </button>
              </div>
            </div>
          )}

          {/* Chat Feed */}
          <div
            aria-label="Agent conversation"
            className="flex-1 overflow-y-auto px-4 py-3 space-y-3"
          >
            {chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`text-xs leading-relaxed ${
                  msg.role === 'user'
                    ? 'ml-6 rounded-lg bg-blue-600/20 border border-blue-500/30 p-3 text-slate-100'
                    : msg.isError
                      ? 'mr-2 rounded-lg bg-rose-500/10 border border-rose-500/30 p-3 text-rose-200'
                      : 'mr-2 rounded-lg bg-[#0D131F] border border-slate-800 p-3 text-slate-200'
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                  <span className="font-medium text-slate-300">
                    {msg.role === 'user' ? 'Trader' : 'Studio FX Agent'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {new Date(msg.timestamp).toLocaleTimeString('en-US', {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })}
                  </span>
                </div>
                <div className="whitespace-pre-wrap">{msg.text}</div>

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-slate-800/80 flex flex-wrap gap-2">
                    {msg.sources.map((src, i) => (
                      <a
                        key={i}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300 underline underline-offset-2"
                      >
                        <span className="max-w-[160px] truncate">{src.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {isChatLoading && (
              <div className="flex items-center gap-2 text-xs text-slate-400 px-1">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" aria-hidden="true" />
                <span>Evaluating market context...</span>
              </div>
            )}
          </div>

          {/* Quick Prompts + Chat Input */}
          <div className="border-t border-slate-800/80 p-3 bg-[#0F1523]">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              {[
                {
                  label: 'SMC / OB levels',
                  query: `Identify the best Price Action and Smart Money Concept Order Block / FVG entry and stop loss levels on ${spec.symbol}.`,
                },
                {
                  label: 'Pattern signal',
                  query: `Evaluate any active Candlestick Patterns on ${spec.symbol} and where stop loss should sit.`,
                },
                {
                  label: 'Risk check',
                  query: 'Check my current open position risk and margin exposure.',
                },
              ].map((item) => (
                <button
                  key={item.label}
                  type="button"
                  disabled={isChatLoading}
                  onClick={() => onSendChat(item.query)}
                  className="rounded-md border border-slate-800 bg-[#111827] px-2.5 py-1 text-[11px] text-slate-300 hover:border-slate-700 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {item.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleChatSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={`Ask agent about ${spec.symbol}...`}
                aria-label="Ask AI trading agent"
                className="flex-1 min-w-0 rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isChatLoading || chatInput.trim().length === 0}
                aria-label="Send message to AI agent"
                className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* Manual Order Ticket */
        <form onSubmit={handleManualSubmit} className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                {spec.symbol} Market Order
              </h2>
              <p className="text-xs text-slate-400">
                {spec.brokerLabel} · Instant paper fill
              </p>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              {spec.spreadPips.toFixed(1)}{spec.unitLabel} spread
            </span>
          </div>

          {drawdownStatus.isLocked && (
            <div
              role="alert"
              data-testid="ticket-drawdown-lock-banner"
              className="flex items-start justify-between gap-2 rounded-lg border border-rose-500/45 bg-rose-500/12 p-3 text-xs text-rose-200"
            >
              <div className="flex items-start gap-2 min-w-0">
                <Lock className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
                <div className="text-[11px] leading-snug">
                  <span className="font-semibold text-rose-300">Daily Lock Active: </span>
                  -{drawdownStatus.dailyDrawdownPct.toFixed(2)}% today reached your -
                  {drawdownStatus.dailyLossCapPct.toFixed(1)}% cap.
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenJournal}
                className="text-[11px] font-semibold text-rose-200 underline hover:text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Adjust
              </button>
            </div>
          )}

          {/* Direction Segmented Control */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleSelectDirection('LONG')}
              aria-pressed={direction === 'LONG'}
              className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                direction === 'LONG'
                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
              }`}
            >
              <div className="text-[11px] font-medium">BUY / LONG</div>
              <div className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                {formatPrice(ask, spec.decimals)}
              </div>
            </button>
            <button
              type="button"
              onClick={() => handleSelectDirection('SHORT')}
              aria-pressed={direction === 'SHORT'}
              className={`rounded-lg border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                direction === 'SHORT'
                  ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
                  : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
              }`}
            >
              <div className="text-[11px] font-medium">SELL / SHORT</div>
              <div className="font-mono text-sm font-semibold tabular-nums mt-0.5">
                {formatPrice(bid, spec.decimals)}
              </div>
            </button>
          </div>

          {/* Lot Size */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="manual-lots" className="text-xs font-medium text-slate-300">
                Position Size (Min {spec.minLot})
              </label>
              <button
                type="button"
                onClick={handleAutoSize}
                className="text-[11px] font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                Auto-Size ({agentConfig.riskPerTradePct}% risk)
              </button>
            </div>
            <input
              id="manual-lots"
              type="number"
              step={spec.lotStep}
              min={spec.minLot}
              max={spec.maxLot}
              value={lotsStr}
              onChange={(e) => {
                const val = e.target.value;
                setLotsStr(val);
                const nextLots = Number.parseFloat(val);
                if (Number.isFinite(nextLots) && nextLots >= spec.minLot) {
                  emitTicketPlan(direction, nextLots, parsedSl, parsedTp, 'Manual Ticket');
                }
              }}
              className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
            />
            <div className="mt-2 flex items-center gap-1.5">
              {lotPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setLotsStr(preset);
                    const nextLots = Number.parseFloat(preset);
                    if (Number.isFinite(nextLots)) {
                      emitTicketPlan(direction, nextLots, parsedSl, parsedTp, 'Manual Ticket');
                    }
                  }}
                  className="flex-1 rounded-md border border-slate-800 bg-[#0F1523] py-1 font-mono text-[11px] text-slate-300 hover:border-slate-700 cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Structural Stop Loss Anchors */}
          <div>
            <div className="text-[11px] font-medium text-slate-400 mb-1.5">
              Snap Stop Loss to Structure
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => applyStructuralStop('pa')}
                className="rounded-md border border-slate-800 bg-[#0F1523] px-2 py-1 text-[11px] text-slate-300 hover:border-blue-500/50 hover:text-white whitespace-nowrap cursor-pointer"
              >
                PA Swing
              </button>
              <button
                type="button"
                onClick={() => applyStructuralStop('smc')}
                className="rounded-md border border-slate-800 bg-[#0F1523] px-2 py-1 text-[11px] text-slate-300 hover:border-blue-500/50 hover:text-white whitespace-nowrap cursor-pointer"
              >
                SMC OB
              </button>
              <button
                type="button"
                disabled={!structure.latestPattern}
                onClick={() => applyStructuralStop('pattern')}
                className="rounded-md border border-slate-800 bg-[#0F1523] px-2 py-1 text-[11px] text-slate-300 hover:border-blue-500/50 hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                Pattern Wick
              </button>
            </div>
          </div>

          {/* SL / TP Inputs */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="manual-sl" className="block text-xs font-medium text-slate-300 mb-1.5">
                Stop Loss
              </label>
              <input
                id="manual-sl"
                type="number"
                step={spec.pipSize}
                value={slStr}
                onChange={(e) => {
                  const val = e.target.value;
                  setSlStr(val);
                  const nextSl = Number.parseFloat(val);
                  if (Number.isFinite(nextSl)) {
                    emitTicketPlan(direction, validLots || spec.minLot, nextSl, parsedTp, 'Manual Ticket');
                  }
                }}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="manual-tp" className="block text-xs font-medium text-slate-300 mb-1.5">
                Take Profit
              </label>
              <input
                id="manual-tp"
                type="number"
                step={spec.pipSize}
                value={tpStr}
                onChange={(e) => {
                  const val = e.target.value;
                  setTpStr(val);
                  const nextTp = Number.parseFloat(val);
                  if (Number.isFinite(nextTp)) {
                    emitTicketPlan(direction, validLots || spec.minLot, parsedSl, nextTp, 'Manual Ticket');
                  }
                }}
                className="w-full rounded-lg border border-slate-800 bg-[#0B0F17] px-3 py-2 font-mono text-xs text-slate-100 tabular-nums focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Pre-Trade Risk Preview */}
          <div className="rounded-lg border border-slate-800/80 bg-[#0D131F] p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Est. Risk / Reward</span>
              <span className="font-mono tabular-nums" data-testid="ticket-risk-reward-usd">
                {ticketRiskMetrics ? (
                  <>
                    <span className="text-rose-400">-${ticketRiskMetrics.riskUsd.toFixed(2)}</span>
                    <span className="text-slate-500 mx-1">/</span>
                    <span className="text-emerald-400">+${ticketRiskMetrics.rewardUsd.toFixed(2)}</span>
                  </>
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Required Margin</span>
              <span className="font-mono text-slate-200 tabular-nums">
                ${estMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">
                {spec.category === 'synthetic' ? 'Point Value' : 'Pip Value'}
              </span>
              <span className="font-mono text-slate-200 tabular-nums">
                ${unitValue > 0 && unitValue < 0.05 ? unitValue.toFixed(3) : unitValue.toFixed(2)} / {spec.category === 'synthetic' ? 'pt' : 'pip'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Planned Risk : Reward</span>
              <span className="font-mono text-slate-200 tabular-nums">
                {manualRr > 0 ? `1 : ${manualRr.toFixed(2)}` : '—'}
              </span>
            </div>
          </div>

          {orderFeedback && (
            <div
              role="alert"
              className={`rounded-lg border p-2.5 text-xs ${
                orderFeedback.type === 'error'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
              }`}
            >
              {orderFeedback.text}
            </div>
          )}

          <button
            type="submit"
            disabled={drawdownStatus.isLocked}
            data-testid="place-manual-order-btn"
            className={`w-full rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 ${
              direction === 'LONG'
                ? 'bg-emerald-600 hover:bg-emerald-500 focus-visible:ring-emerald-400'
                : 'bg-rose-600 hover:bg-rose-500 focus-visible:ring-rose-400'
            }`}
          >
            {drawdownStatus.isLocked
              ? 'Blocked by Daily Drawdown Lock'
              : direction === 'LONG'
                ? `Place Buy Order (${validLots} lots)`
                : `Place Sell Order (${validLots} lots)`}
          </button>
        </form>
      )}
    </aside>
  );
}
