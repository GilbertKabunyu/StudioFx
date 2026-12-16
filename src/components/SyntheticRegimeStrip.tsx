import type { PairSpec } from '../types/trading';
import { formatPrice } from '../utils/forexEngine';
import type { SyntheticRegimeAnalysis } from '../utils/syntheticRegime';

interface SyntheticRegimeStripProps {
  spec: PairSpec;
  regime: SyntheticRegimeAnalysis;
}

export function SyntheticRegimeStrip({
  spec,
  regime,
}: SyntheticRegimeStripProps) {
  if (regime.boomCrash) {
    const bc = regime.boomCrash;
    const isBoom = bc.family === 'boom';
    const isOverdue = bc.rawExhaustionPct >= 100;
    const isHot = bc.rawExhaustionPct >= 75;

    const statusColor = isOverdue
      ? isBoom
        ? 'text-emerald-400'
        : 'text-rose-400'
      : isHot
        ? 'text-amber-400'
        : 'text-sky-400';

    const barColor = isOverdue
      ? isBoom
        ? 'bg-emerald-500'
        : 'bg-rose-500'
      : isHot
        ? 'bg-amber-400'
        : 'bg-sky-500';

    return (
      <div
        data-testid="synthetic-regime-panel"
        className="grid grid-cols-1 lg:grid-cols-12 gap-px bg-slate-800/80 border-t border-slate-800/80 text-xs"
      >
        {/* Left: Spike / Drop Exhaustion Meter */}
        <div className="lg:col-span-7 bg-[#0F1523] px-4 py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-100">
                {isBoom
                  ? 'Boom Spike Exhaustion Meter'
                  : 'Crash Drop Exhaustion Meter'}
              </span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="regime-status-label"
                className={`font-medium ${statusColor}`}
              >
                {bc.status}
              </span>
            </div>

            <div
              data-testid="spike-tick-counter"
              className="font-mono tabular-nums text-slate-200"
            >
              <span className="font-semibold text-slate-50">
                {bc.ticksSinceLastSpike}
              </span>
              <span className="text-slate-400">
                {' '}
                / {bc.cadenceTicks} ticks ({bc.rawExhaustionPct}%)
              </span>
            </div>
          </div>

          {/* Segmented Exhaustion Progress Track */}
          <div className="relative h-2.5 w-full rounded bg-[#0B0F17] border border-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${barColor}`}
              style={{ width: `${bc.exhaustionPct}%` }}
            />
            <span
              aria-hidden="true"
              className="absolute top-0 bottom-0 left-[40%] w-px bg-slate-700/80"
            />
            <span
              aria-hidden="true"
              className="absolute top-0 bottom-0 left-[75%] w-px bg-slate-600"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span className="font-mono tabular-nums">
              {bc.barsSinceLastSpike} bars since last{' '}
              {isBoom ? 'spike' : 'drop'} · Avg cycle {bc.avgBarsBetweenSpikes}{' '}
              bars · {bc.recentSpikes.length} impulses in window
            </span>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            {bc.edgeNote}
          </p>
        </div>

        {/* Right: FVG Fill Zones */}
        <div className="lg:col-span-5 bg-[#0F1523] px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100">
              FVG Fill Zones ({bc.fvgFillZones.length})
            </span>
            <span className="text-[11px] text-slate-400">
              Post-impulse retrace targets
            </span>
          </div>

          {bc.fvgFillZones.length === 0 ? (
            <div className="py-2 text-[11px] text-slate-400">
              All recent spike imbalances are mitigated — awaiting next{' '}
              {isBoom ? 'upward spike' : 'downward drop'}.
            </div>
          ) : (
            <div className="space-y-1.5" data-testid="fvg-fill-zones">
              {bc.fvgFillZones.slice(0, 3).map((zone) => {
                const isBull = zone.type === 'Bullish FVG';
                return (
                  <div
                    key={zone.id}
                    className="flex items-center justify-between gap-3 text-[11px] font-mono tabular-nums"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate ${
                            isBull
                              ? 'font-semibold text-sky-400'
                              : 'font-semibold text-amber-400'
                          }`}
                        >
                          {isBull ? 'FVG+' : 'FVG-'} ·{' '}
                          {formatPrice(zone.bottom, spec.decimals)}–
                          {formatPrice(zone.top, spec.decimals)}
                        </span>
                        <span className="text-slate-300 shrink-0">
                          {zone.status === 'Inside Zone'
                            ? `${zone.fillProgressPct}% filled`
                            : `${zone.distancePts}pt away`}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full rounded bg-[#0B0F17] overflow-hidden">
                        <div
                          className={isBull ? 'h-full bg-sky-500' : 'h-full bg-amber-400'}
                          style={{ width: `${Math.max(4, zone.fillProgressPct)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (regime.rangeBreak) {
    const rb = regime.rangeBreak;
    const clampedPos = Math.max(0, Math.min(100, rb.positionPct));
    const isBreakout =
      rb.status === 'Active Breakout Above' ||
      rb.status === 'Active Breakout Below';
    const isEdge =
      rb.status === 'Testing Upper Bound' ||
      rb.status === 'Testing Lower Bound';

    const statusColor = isBreakout
      ? rb.status === 'Active Breakout Above'
        ? 'text-emerald-400'
        : 'text-rose-400'
      : isEdge
        ? 'text-amber-400'
        : 'text-sky-400';

    return (
      <div
        data-testid="synthetic-regime-panel"
        className="grid grid-cols-1 lg:grid-cols-12 gap-px bg-slate-800/80 border-t border-slate-800/80 text-xs"
      >
        {/* Left: Range Boundary Position Gauge */}
        <div className="lg:col-span-7 bg-[#0F1523] px-4 py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-slate-100">
                Range {rb.cadenceTicks} Boundary Breakout Gauge
              </span>
              <span className="text-slate-500" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="regime-status-label"
                className={`font-medium ${statusColor}`}
              >
                {rb.status}
              </span>
            </div>

            <span className="font-mono tabular-nums text-slate-200">
              Channel Pos{' '}
              <span className="font-semibold text-slate-50">
                {rb.positionPct.toFixed(1)}%
              </span>
            </span>
          </div>

          {/* Channel Range Gauge Track */}
          <div className="relative h-3 w-full rounded bg-[#0B0F17] border border-slate-800 overflow-hidden">
            {/* Lower & Upper Boundary Test Zones */}
            <div className="absolute inset-y-0 left-0 w-[18%] bg-sky-500/15" />
            <div className="absolute inset-y-0 right-0 w-[18%] bg-amber-500/15" />
            <span
              aria-hidden="true"
              className="absolute top-0 bottom-0 left-1/2 w-px bg-slate-700"
            />
            {/* Current Price Position Marker */}
            <span
              aria-hidden="true"
              className={`absolute top-0.5 bottom-0.5 w-1.5 -ml-[3px] rounded-sm ${
                isBreakout
                  ? 'bg-emerald-400'
                  : isEdge
                    ? 'bg-amber-400'
                    : 'bg-blue-400'
              }`}
              style={{ left: `${clampedPos}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
            <span>
              Low {formatPrice(rb.lowerBound, spec.decimals)} (
              {rb.distanceToLowerPts >= 0 ? '+' : ''}
              {rb.distanceToLowerPts}pt)
            </span>
            <span>Mid {formatPrice(rb.midpoint, spec.decimals)}</span>
            <span>
              High {formatPrice(rb.upperBound, spec.decimals)} (
              {rb.distanceToUpperPts >= 0 ? '+' : ''}
              {rb.distanceToUpperPts}pt)
            </span>
          </div>

          <p className="text-[11px] text-slate-400 leading-relaxed">
            {rb.edgeNote}
          </p>
        </div>

        {/* Right: Breakout Pressure & Compression Metrics */}
        <div className="lg:col-span-5 bg-[#0F1523] px-4 py-3 flex flex-col justify-between space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-100">
              Breakout Pressure
            </span>
            <span className="font-mono font-semibold tabular-nums text-amber-400">
              {rb.breakoutPressurePct}%
            </span>
          </div>

          <div className="h-2 w-full rounded bg-[#0B0F17] border border-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                rb.breakoutPressurePct >= 75
                  ? 'bg-amber-400'
                  : 'bg-blue-500'
              }`}
              style={{ width: `${rb.breakoutPressurePct}%` }}
            />
          </div>

          <div className="grid grid-cols-3 gap-2 pt-0.5 text-[11px] font-mono tabular-nums">
            <div>
              <div className="font-sans text-slate-400">Touches</div>
              <div className="text-slate-100 font-semibold mt-0.5">
                {rb.boundaryTouches} tests
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-400">Compression</div>
              <div className="text-slate-100 font-semibold mt-0.5">
                {rb.compressionRatio.toFixed(2)}x
              </div>
            </div>
            <div>
              <div className="font-sans text-slate-400">Width</div>
              <div className="text-slate-100 font-semibold mt-0.5">
                {rb.rangeWidthPts}pt
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (regime.general) {
    const g = regime.general;
    return (
      <div
        data-testid="synthetic-regime-panel"
        className="border-t border-slate-800/80 bg-[#0F1523] px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-100">
            Synthetic Regime
          </span>
          <span className="text-slate-500" aria-hidden="true">
            ·
          </span>
          <span
            data-testid="regime-status-label"
            className="font-medium text-blue-400"
          >
            {g.status}
          </span>
          <span className="text-slate-500" aria-hidden="true">
            ·
          </span>
          <span className="text-[11px] text-slate-400">{g.edgeNote}</span>
        </div>

        <div className="flex items-center gap-4 font-mono text-[11px] tabular-nums text-slate-300 shrink-0">
          <span>
            Streak {g.streakCount} {g.streakDirection}
          </span>
          <span>Vol {g.volatilityExpansionPct}%</span>
          {g.family === 'jump' && <span>Jumps {g.jumpEventsCount}</span>}
        </div>
      </div>
    );
  }

  return null;
}
