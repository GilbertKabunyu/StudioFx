import { useState } from 'react';
import { Pause, Play, Radio, Wallet } from 'lucide-react';
import type {
  AgentConfig,
  PairSymbol,
  PortfolioMetrics,
  TechnicalSnapshot,
} from '../types/trading';
import {
  FOREX_LIST,
  formatPrice,
  getBidAsk,
  PAIR_LIST,
  PAIR_SPECS,
  SYNTHETIC_LIST,
} from '../utils/forexEngine';
import type { PaperBalanceAdjustmentMode } from '../utils/riskMath';
import { PaperFundsControl } from './PaperFundsControl';

interface WatchlistSidebarProps {
  activePair: PairSymbol;
  onSelectPair: (pair: PairSymbol) => void;
  quotes: Record<PairSymbol, number>;
  snapshots: Record<PairSymbol, TechnicalSnapshot>;
  portfolio: PortfolioMetrics;
  agentConfig: AgentConfig;
  isLiveFeedRunning: boolean;
  onToggleLiveFeed: () => void;
  fxFeedStatus: 'connecting' | 'live' | 'fallback';
  fxFeedSource: string;
  onRefreshFxFeed: () => void;
  derivFeedMode: 'simulated' | 'deriv-ws';
  derivWsStatus: 'idle' | 'connecting' | 'connected' | 'error';
  derivRelayLive: boolean;
  onToggleDerivFeed: () => void;
  onUpdatePaperBalance: (
    mode: PaperBalanceAdjustmentMode,
    amount: number
  ) => string | null;
}

type MarketFilter = 'all' | 'forex' | 'synthetic';

export function WatchlistSidebar({
  activePair,
  onSelectPair,
  quotes,
  snapshots,
  portfolio,
  agentConfig,
  isLiveFeedRunning,
  onToggleLiveFeed,
  fxFeedStatus,
  fxFeedSource,
  onRefreshFxFeed,
  derivFeedMode,
  derivWsStatus,
  derivRelayLive,
  onToggleDerivFeed,
  onUpdatePaperBalance,
}: WatchlistSidebarProps) {
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('all');
  const [isEditingFunds, setIsEditingFunds] = useState(false);
  const pnlPositive = portfolio.unrealizedPnl >= 0;

  const visibleSymbols: PairSymbol[] =
    marketFilter === 'forex'
      ? FOREX_LIST
      : marketFilter === 'synthetic'
        ? SYNTHETIC_LIST
        : PAIR_LIST;

  return (
    <aside
      aria-label="Market watchlist and account summary"
      className="order-3 lg:order-1 w-full lg:w-[258px] shrink-0 flex flex-col border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden"
    >
      {/* Account Equity Summary */}
      <div className="p-4 border-b border-slate-800/80">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-medium text-slate-400">
            Account Equity
          </span>
          <button
            type="button"
            onClick={() => setIsEditingFunds((open) => !open)}
            data-testid="edit-paper-funds-btn"
            aria-expanded={isEditingFunds}
            className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
          >
            <Wallet className="h-3 w-3" aria-hidden="true" />
            <span>{isEditingFunds ? 'Close' : 'Edit Funds'}</span>
          </button>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div
            data-testid="account-equity"
            className="font-mono text-xl font-semibold text-slate-50 tabular-nums tracking-tight"
          >
            ${portfolio.equity.toLocaleString('en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap">
            {agentConfig.leverage}:1
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          <div>
            <div className="text-slate-400">Unrealized P&amp;L</div>
            <div
              className={`font-mono font-medium tabular-nums ${
                pnlPositive ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {pnlPositive ? '+' : '-'}$
              {Math.abs(portfolio.unrealizedPnl).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Free Margin</div>
            <div className="font-mono font-medium text-slate-200 tabular-nums">
              ${portfolio.freeMargin.toLocaleString('en-US', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 0,
              })}
            </div>
          </div>
        </div>

        {isEditingFunds && (
          <div className="mt-3 pt-3 border-t border-slate-800/80">
            <PaperFundsControl
              currentBalance={portfolio.balance}
              usedMargin={portfolio.usedMargin}
              unrealizedPnl={portfolio.unrealizedPnl}
              onApply={onUpdatePaperBalance}
              onCancel={() => setIsEditingFunds(false)}
              testIdPrefix="paper-funds"
            />
          </div>
        )}
      </div>

      {/* Watchlist Header & Market Broker Filter */}
      <div className="px-4 py-2.5 border-b border-slate-800/80 bg-[#0F1523] space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wide text-slate-300">
            Markets
          </h2>
          <button
            type="button"
            onClick={onToggleLiveFeed}
            aria-label={isLiveFeedRunning ? 'Pause live market ticks' : 'Resume live market ticks'}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm px-1.5 py-0.5"
          >
            {isLiveFeedRunning ? (
              <>
                <Pause className="h-3 w-3 text-emerald-400" aria-hidden="true" />
                <span>Live</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 text-amber-400" aria-hidden="true" />
                <span>Paused</span>
              </>
            )}
          </button>
        </div>

        <div
          role="group"
          aria-label="Filter markets by broker"
          className="grid grid-cols-3 gap-1 rounded-lg bg-[#0B0F17] p-0.5 border border-slate-800"
        >
          {(
            [
              { id: 'all', label: `All (${PAIR_LIST.length})` },
              { id: 'forex', label: `FX (${FOREX_LIST.length})` },
              { id: 'synthetic', label: `Deriv (${SYNTHETIC_LIST.length})` },
            ] as const
          ).map((tab) => {
            const active = marketFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMarketFilter(tab.id)}
                aria-pressed={active}
                className={`py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-slate-800 text-slate-50'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Live Data Feed Controls */}
        <div className="space-y-1 pt-0.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400 whitespace-nowrap truncate">
              FX:{' '}
              <span
                className={`font-medium ${
                  fxFeedStatus === 'live'
                    ? 'text-emerald-400'
                    : fxFeedStatus === 'connecting'
                      ? 'text-slate-300'
                      : 'text-amber-400'
                }`}
              >
                {fxFeedStatus === 'live'
                  ? fxFeedSource
                  : fxFeedStatus === 'connecting'
                    ? 'Connecting...'
                    : 'Sim Fallback'}
              </span>
            </span>
            <button
              type="button"
              onClick={onRefreshFxFeed}
              className="text-[11px] font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sync FX
            </button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-400 whitespace-nowrap truncate">
              Deriv:{' '}
              <span
                className={`font-medium ${
                  derivFeedMode === 'deriv-ws' &&
                  (derivWsStatus === 'connected' || derivRelayLive)
                    ? 'text-emerald-400'
                    : derivFeedMode === 'deriv-ws' && derivWsStatus === 'connecting'
                      ? 'text-slate-300'
                      : 'text-amber-400'
                }`}
              >
                {derivFeedMode === 'deriv-ws'
                  ? derivWsStatus === 'connected'
                    ? 'Live WS'
                    : derivRelayLive
                      ? 'Live Relay'
                      : derivWsStatus === 'connecting'
                        ? 'Connecting...'
                        : 'Sim Fallback'
                  : 'Simulated'}
              </span>
            </span>
            <button
              type="button"
              onClick={onToggleDerivFeed}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Radio className="h-3 w-3" aria-hidden="true" />
              <span>
                {derivFeedMode === 'deriv-ws'
                  ? derivWsStatus === 'error' && !derivRelayLive
                    ? 'Retry'
                    : 'Use Sim'
                  : 'Connect'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Instruments List */}
      <div className="divide-y divide-slate-800/60 max-h-[460px] overflow-y-auto">
        {visibleSymbols.map((symbol) => {
          const spec = PAIR_SPECS[symbol];
          const mid = quotes[symbol] ?? spec.basePrice;
          const { bid, ask } = getBidAsk(mid, spec);
          const snap = snapshots[symbol];
          const change = snap?.changePct24h ?? 0;
          const isUp = change >= 0;
          const isSelected = symbol === activePair;

          return (
            <button
              key={symbol}
              type="button"
              onClick={() => onSelectPair(symbol)}
              aria-pressed={isSelected}
              aria-label={`Select ${symbol}, Bid ${formatPrice(bid, spec.decimals)}, Ask ${formatPrice(ask, spec.decimals)}, 24h change ${isUp ? '+' : ''}${change.toFixed(2)}%`}
              className={`w-full text-left px-4 py-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                isSelected ? 'bg-blue-600/12' : 'hover:bg-slate-800/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-sm font-semibold whitespace-nowrap ${
                    isSelected ? 'text-blue-300' : 'text-slate-100'
                  }`}
                >
                  {symbol}
                </span>
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    isUp ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {isUp ? '+' : ''}
                  {change.toFixed(2)}%
                </span>
              </div>

              <div className="mt-1 flex items-center justify-between text-xs font-mono tabular-nums text-slate-300">
                <span>
                  <span className="text-slate-500 mr-1">B</span>
                  {formatPrice(bid, spec.decimals)}
                </span>
                <span>
                  <span className="text-slate-500 mr-1">A</span>
                  {formatPrice(ask, spec.decimals)}
                </span>
              </div>

              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400">
                <span>{spec.category === 'synthetic' ? 'Deriv' : 'FX'}</span>
                <span aria-hidden="true">·</span>
                <span>{snap?.trend ?? 'Ranging'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {spec.spreadPips.toFixed(1)}{spec.unitLabel}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Mandate Summary Footer */}
      <div className="mt-auto border-t border-slate-800/80 p-4 bg-[#0F1523]">
        <div className="text-xs font-medium text-slate-300 mb-1">
          Active Agent Mandate
        </div>
        <div className="text-[11px] text-slate-400 leading-relaxed whitespace-nowrap truncate">
          <span>{agentConfig.strategyStyle}</span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums">{agentConfig.riskPerTradePct}%</span>
          <span aria-hidden="true"> · </span>
          <span className="font-mono tabular-nums">1:{agentConfig.minRiskReward} R:R</span>
        </div>
      </div>
    </aside>
  );
}
