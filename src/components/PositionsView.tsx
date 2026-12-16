import { X } from 'lucide-react';
import type {
  OpenPosition,
  PairSymbol,
  PortfolioMetrics,
} from '../types/trading';
import { formatPrice, PAIR_SPECS } from '../utils/forexEngine';
import { calculatePositionPnl } from '../utils/riskMath';

interface PositionsViewProps {
  positions: OpenPosition[];
  quotes: Record<PairSymbol, number>;
  portfolio: PortfolioMetrics;
  onClosePosition: (positionId: string) => void;
  onSelectPair?: (pair: PairSymbol) => void;
  compact?: boolean;
}

export function PositionsView({
  positions,
  quotes,
  portfolio,
  onClosePosition,
  onSelectPair,
  compact = false,
}: PositionsViewProps) {
  const gbpUsd = quotes['GBP/USD'] ?? PAIR_SPECS['GBP/USD'].basePrice;

  return (
    <section
      aria-label="Open positions"
      className="border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-4 py-3">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Open Positions ({positions.length})
          </h2>
          {!compact && (
            <p className="text-xs text-slate-400 mt-0.5">
              Live mark-to-market exposure across active currency pairs
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
          <span className="text-slate-400">
            Margin Used:{' '}
            <span className="text-slate-200">
              ${portfolio.usedMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </span>
          <span className="text-slate-400">
            Margin Level:{' '}
            <span className="text-slate-200">
              {portfolio.marginLevelPct !== null
                ? `${portfolio.marginLevelPct.toFixed(1)}%`
                : '—'}
            </span>
          </span>
        </div>
      </div>

      {!compact && (
        <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 border-b border-slate-800/80 bg-[#0F1523] text-xs">
          <div className="p-4">
            <div className="text-slate-400">Account Balance</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              ${portfolio.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
          <div className="p-4">
            <div className="text-slate-400">Account Equity</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              ${portfolio.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
          <div className="p-4">
            <div className="text-slate-400">Unrealized P&amp;L</div>
            <div
              className={`mt-1 font-mono text-base font-semibold tabular-nums ${
                portfolio.unrealizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {portfolio.unrealizedPnl >= 0 ? '+' : '-'}$
              {Math.abs(portfolio.unrealizedPnl).toLocaleString('en-US', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </div>
          </div>
          <div className="p-4">
            <div className="text-slate-400">Free Margin</div>
            <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
              ${portfolio.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
        </div>
      )}

      {positions.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <p className="text-sm text-slate-300 font-medium">
            No open positions
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Execute an AI Agent trade proposal or place a manual market order to open a position.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800/80 bg-[#0F1523] text-slate-400">
              <tr>
                <th className="px-3 py-2.5 font-medium whitespace-nowrap">Pair</th>
                <th className="px-3 py-2.5 font-medium whitespace-nowrap">Side</th>
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Lots</th>
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Entry</th>
                {!compact && (
                  <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Mark</th>
                )}
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">SL / TP</th>
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Pips</th>
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">P&amp;L (USD)</th>
                {!compact && (
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Source</th>
                )}
                <th className="px-3 py-2.5 font-medium text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {positions.map((pos) => {
                const spec = PAIR_SPECS[pos.pair];
                const mid = quotes[pos.pair] ?? spec.basePrice;
                const { pnlUsd, pnlPips, markPrice } = calculatePositionPnl(
                  pos,
                  mid,
                  spec,
                  gbpUsd
                );
                const isProfit = pnlUsd >= 0;

                const lotDecimals =
                  spec.lotStep < 0.01 ? 3 : spec.lotStep < 0.1 ? 2 : 1;

                return (
                  <tr
                    key={pos.id}
                    className="hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="px-3 py-2.5 font-semibold text-slate-100 whitespace-nowrap">
                      {onSelectPair ? (
                        <button
                          type="button"
                          onClick={() => onSelectPair(pos.pair)}
                          className="hover:text-blue-400 transition-colors cursor-pointer"
                        >
                          {pos.pair}
                        </button>
                      ) : (
                        pos.pair
                      )}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`font-semibold ${
                          pos.direction === 'LONG'
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}
                      >
                        {pos.direction}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                      {pos.lots.toFixed(lotDecimals)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-300 whitespace-nowrap">
                      {formatPrice(pos.entryPrice, spec.decimals)}
                    </td>
                    {!compact && (
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-200 whitespace-nowrap">
                        {formatPrice(markPrice, spec.decimals)}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                      {pos.stopLoss !== null
                        ? formatPrice(pos.stopLoss, spec.decimals)
                        : '—'}{' '}
                      /{' '}
                      {pos.takeProfit !== null
                        ? formatPrice(pos.takeProfit, spec.decimals)
                        : '—'}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                        isProfit ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {pnlPips >= 0 ? '+' : ''}
                      {pnlPips.toFixed(1)}
                      {spec.unitLabel}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        isProfit ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {isProfit ? '+' : '-'}$
                      {Math.abs(pnlUsd).toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    {!compact && (
                      <td className="px-3 py-2.5 text-slate-400 whitespace-nowrap">
                        {pos.source}
                      </td>
                    )}
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onClosePosition(pos.id)}
                        aria-label={`Close ${pos.pair} ${pos.direction} position`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0B0F17] px-2.5 py-1 text-xs font-medium text-slate-200 hover:border-rose-500/60 hover:text-rose-300 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Close</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
