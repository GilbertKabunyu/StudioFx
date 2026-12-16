import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Minus,
  MousePointer,
  Percent,
  RotateCcw,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  AgentProposal,
  Candle,
  OpenPosition,
  PairSpec,
  PairSymbol,
  StructuralSetup,
  StructureAnalysis,
  TechnicalSnapshot,
  Timeframe,
  TradeDirection,
} from '../types/trading';
import {
  calculateEMA,
  calculateRSI,
  formatPrice,
  getBidAsk,
} from '../utils/forexEngine';
import {
  computeDragTradeMetrics,
  computeFibLevels,
  hitTestDrawing,
  hitTestSlTpLine,
  loadChartDrawings,
  priceToY,
  saveChartDrawings,
  timeToX,
  xToTime,
  yToPrice,
  type ChartDrawing,
  type ChartPlotBounds,
  type ChartPoint,
  type DrawingTool,
} from '../utils/chartDrawings';
import type { SyntheticRegimeAnalysis } from '../utils/syntheticRegime';
import { SyntheticRegimeStrip } from './SyntheticRegimeStrip';

export interface ChartTradePlan {
  pair: PairSymbol;
  direction: TradeDirection;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  lots: number;
  isCustom: boolean;
  slBasis: string;
}

interface CandlestickChartProps {
  candles: Candle[];
  spec: PairSpec;
  timeframe: Timeframe;
  onSelectTimeframe: (tf: Timeframe) => void;
  technicals: TechnicalSnapshot;
  structure: StructureAnalysis;
  structuralSetup?: StructuralSetup;
  syntheticRegime?: SyntheticRegimeAnalysis | null;
  activeProposal: AgentProposal | null;
  openPositionsOnPair: OpenPosition[];
  tradePlan?: ChartTradePlan;
  accountEquity: number;
  riskPerTradePct: number;
  gbpUsdRate?: number;
  onUpdateTradePlan?: (update: {
    direction: TradeDirection;
    stopLoss: number;
    takeProfit: number;
    lots: number;
    slBasis: string;
  }) => void;
  onResetTradePlan?: () => void;
  feedLabel?: string;
  isRealFeed?: boolean;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];

const TOOL_BUTTONS: Array<{
  id: DrawingTool;
  label: string;
  title: string;
}> = [
  { id: 'select', label: 'Select', title: 'Inspect candles & drag SL/TP lines' },
  { id: 'trendline', label: 'Trendline', title: 'Draw trendline (click two points)' },
  { id: 'hline', label: 'H-Line', title: 'Place horizontal support/resistance level' },
  { id: 'fib', label: 'Fib', title: 'Draw Fibonacci retracement levels' },
];

export function CandlestickChart({
  candles,
  spec,
  timeframe,
  onSelectTimeframe,
  technicals,
  structure,
  structuralSetup,
  syntheticRegime = null,
  activeProposal,
  openPositionsOnPair,
  tradePlan,
  accountEquity,
  riskPerTradePct,
  gbpUsdRate = 1.2718,
  onUpdateTradePlan,
  onResetTradePlan,
  feedLabel,
  isRealFeed = false,
}: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 780, height: 430 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showSmcOverlays, setShowSmcOverlays] = useState(true);
  const [showRegimeOverlay, setShowRegimeOverlay] = useState(true);

  // Drawing & interactive SL/TP state
  const [drawings, setDrawings] = useState<ChartDrawing[]>(() =>
    loadChartDrawings()
  );
  const [activeTool, setActiveTool] = useState<DrawingTool>('select');
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(
    null
  );
  const [hoveredDrawingId, setHoveredDrawingId] = useState<string | null>(null);
  const [pendingAnchor, setPendingAnchor] = useState<ChartPoint | null>(null);
  const [cursorPoint, setCursorPoint] = useState<{
    x: number;
    y: number;
    time: number;
    price: number;
  } | null>(null);

  const [hoveredHandle, setHoveredHandle] = useState<'sl' | 'tp' | null>(null);
  const [draggingTarget, setDraggingTarget] = useState<'sl' | 'tp' | null>(
    null
  );

  const plotBoundsRef = useRef<ChartPlotBounds | null>(null);
  const dragLockedBoundsRef = useRef<ChartPlotBounds | null>(null);
  const dragStartPxRef = useRef<{ x: number; y: number } | null>(null);

  const pairDrawings = useMemo(
    () => drawings.filter((d) => d.pair === spec.symbol),
    [drawings, spec.symbol]
  );

  // Persist drawings whenever list changes
  useEffect(() => {
    saveChartDrawings(drawings);
  }, [drawings]);

  // Reset transient drawing/selection state when switching symbol
  useEffect(() => {
    setPendingAnchor(null);
    setSelectedDrawingId(null);
    setHoveredDrawingId(null);
    setHoveredHandle(null);
    setDraggingTarget(null);
    dragLockedBoundsRef.current = null;
  }, [spec.symbol]);

  const visibleCandles = useMemo(() => candles.slice(-64), [candles]);
  const ema20All = useMemo(
    () => calculateEMA(candles.map((c) => c.close), 20),
    [candles]
  );
  const ema50All = useMemo(
    () => calculateEMA(candles.map((c) => c.close), 50),
    [candles]
  );
  const rsiAll = useMemo(
    () => calculateRSI(candles.map((c) => c.close), 14),
    [candles]
  );

  const offset = Math.max(0, candles.length - visibleCandles.length);
  const ema20 = ema20All.slice(offset);
  const ema50 = ema50All.slice(offset);
  const rsi14 = rsiAll.slice(offset);

  const lastCandle = visibleCandles[visibleCandles.length - 1];
  const inspectedIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCandles.length
      ? hoverIdx
      : visibleCandles.length - 1;
  const inspectedCandle = visibleCandles[inspectedIdx] ?? lastCandle;
  const inspectedEma20 = ema20[inspectedIdx] ?? technicals.ema20;
  const inspectedEma50 = ema50[inspectedIdx] ?? technicals.ema50;
  const inspectedRsi = rsi14[inspectedIdx] ?? technicals.rsi14;

  const { bid, ask } = getBidAsk(lastCandle?.close ?? spec.basePrice, spec);

  // Resolve active draggable plan (or fallback to activeProposal / structuralSetup)
  const resolvedPlan = useMemo(() => {
    if (tradePlan && tradePlan.pair === spec.symbol) {
      return tradePlan;
    }
    if (
      activeProposal &&
      activeProposal.pair === spec.symbol &&
      activeProposal.action !== 'WAIT'
    ) {
      return {
        pair: spec.symbol,
        direction: activeProposal.action,
        entryPrice: activeProposal.entryPrice,
        stopLoss: activeProposal.stopLoss,
        takeProfit: activeProposal.takeProfit,
        lots: activeProposal.suggestedLots,
        isCustom: false,
        slBasis: activeProposal.stopLossBasis,
      } satisfies ChartTradePlan;
    }
    if (structuralSetup) {
      return {
        pair: spec.symbol,
        direction: structuralSetup.direction,
        entryPrice: structuralSetup.entryPrice,
        stopLoss: structuralSetup.stopLoss,
        takeProfit: structuralSetup.takeProfit,
        lots: spec.minLot,
        isCustom: false,
        slBasis: structuralSetup.stopLossBasis,
      } satisfies ChartTradePlan;
    }
    return null;
  }, [tradePlan, spec.symbol, spec.minLot, activeProposal, structuralSetup]);

  const showDraggablePlan =
    Boolean(resolvedPlan) &&
    (openPositionsOnPair.length === 0 ||
      Boolean(resolvedPlan?.isCustom) ||
      Boolean(
        activeProposal &&
          activeProposal.pair === spec.symbol &&
          activeProposal.action !== 'WAIT' &&
          !activeProposal.executedPositionId
      ));

  const planMetrics = useMemo(() => {
    if (!resolvedPlan) return null;
    return computeDragTradeMetrics({
      spec,
      direction: resolvedPlan.direction,
      entryPrice: resolvedPlan.entryPrice,
      stopLoss: resolvedPlan.stopLoss,
      takeProfit: resolvedPlan.takeProfit,
      accountEquity,
      riskPerTradePct,
      gbpUsdRate,
      fixedLots: resolvedPlan.lots,
    });
  }, [resolvedPlan, spec, accountEquity, riskPerTradePct, gbpUsdRate]);

  // Delete selected drawing with Delete/Backspace or cancel with Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        setPendingAnchor(null);
        setSelectedDrawingId(null);
        setActiveTool('select');
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedDrawingId
      ) {
        setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
        setSelectedDrawingId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedDrawingId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const nextHeight = rect.width < 560 ? 340 : 430;
        setSize({ width: Math.floor(rect.width), height: nextHeight });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || visibleCandles.length === 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = size;
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padLeft = 12;
    const padRight = width < 520 ? 72 : 84;
    const padTop = 14;
    const priceAreaBottom = Math.floor(height * 0.72);
    const rsiTop = priceAreaBottom + 18;
    const rsiBottom = height - 24;
    const plotWidth = Math.max(80, width - padLeft - padRight);
    const plotHeight = Math.max(80, priceAreaBottom - padTop);

    ctx.fillStyle = '#0D131F';
    ctx.fillRect(0, 0, width, height);

    let minPrice = Math.min(...visibleCandles.map((c) => c.low));
    let maxPrice = Math.max(...visibleCandles.map((c) => c.high));

    const overlayLevels: Array<{
      price: number;
      label: string;
      rightTag?: string;
      color: string;
      dashed: boolean;
      kind?: 'entry' | 'sl' | 'tp' | 'pos';
    }> = [];

    if (showDraggablePlan && resolvedPlan && planMetrics) {
      const hasAi =
        activeProposal &&
        activeProposal.pair === spec.symbol &&
        activeProposal.action !== 'WAIT' &&
        !resolvedPlan.isCustom;
      overlayLevels.push(
        {
          price: resolvedPlan.entryPrice,
          label: `${hasAi ? 'AI Entry' : 'Entry'} (${resolvedPlan.direction})`,
          color: '#60A5FA',
          dashed: true,
          kind: 'entry',
        },
        {
          price: resolvedPlan.stopLoss,
          label: 'SL',
          rightTag: `-$${planMetrics.riskUsd.toFixed(0)} · ${planMetrics.effectiveLots} lots`,
          color: '#F87171',
          dashed: true,
          kind: 'sl',
        },
        {
          price: resolvedPlan.takeProfit,
          label: 'TP',
          rightTag: `+$${planMetrics.rewardUsd.toFixed(0)} · 1:${planMetrics.riskReward.toFixed(1)}`,
          color: '#34D399',
          dashed: true,
          kind: 'tp',
        }
      );
    }

    for (const pos of openPositionsOnPair) {
      overlayLevels.push({
        price: pos.entryPrice,
        label: `${pos.direction} ${pos.lots}`,
        color: '#3B82F6',
        dashed: false,
        kind: 'pos',
      });
      if (pos.stopLoss !== null) {
        overlayLevels.push({
          price: pos.stopLoss,
          label: 'Open SL',
          color: '#EF4444',
          dashed: false,
          kind: 'pos',
        });
      }
      if (pos.takeProfit !== null) {
        overlayLevels.push({
          price: pos.takeProfit,
          label: 'Open TP',
          color: '#10B981',
          dashed: false,
          kind: 'pos',
        });
      }
    }

    for (const lvl of overlayLevels) {
      if (Math.abs(lvl.price - lastCandle.close) < (maxPrice - minPrice) * 2.5) {
        minPrice = Math.min(minPrice, lvl.price);
        maxPrice = Math.max(maxPrice, lvl.price);
      }
    }

    if (showRegimeOverlay && syntheticRegime?.rangeBreak) {
      const rb = syntheticRegime.rangeBreak;
      if (Math.abs(rb.upperBound - lastCandle.close) < (maxPrice - minPrice) * 2.5) {
        maxPrice = Math.max(maxPrice, rb.upperBound);
      }
      if (Math.abs(rb.lowerBound - lastCandle.close) < (maxPrice - minPrice) * 2.5) {
        minPrice = Math.min(minPrice, rb.lowerBound);
      }
    }

    const span = Math.max(spec.pipSize * 10, maxPrice - minPrice);
    minPrice -= span * 0.09;
    maxPrice += span * 0.09;

    // Lock Y-axis range during an active SL/TP drag so line tracks pointer smoothly without scale jitter
    if (draggingTarget && dragLockedBoundsRef.current) {
      minPrice = dragLockedBoundsRef.current.minPrice;
      maxPrice = dragLockedBoundsRef.current.maxPrice;
    }

    const bounds: ChartPlotBounds = {
      padLeft,
      padRight,
      padTop,
      priceAreaBottom,
      width,
      height,
      minPrice,
      maxPrice,
      candleCount: visibleCandles.length,
    };
    plotBoundsRef.current = bounds;

    const totalSpan = maxPrice - minPrice;
    const toY = (p: number) => priceToY(p, bounds);

    // Horizontal grid & right axis price labels
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    const gridRows = 5;
    for (let i = 0; i <= gridRows; i++) {
      const ratio = i / gridRows;
      const y = padTop + ratio * plotHeight;
      const p = maxPrice - ratio * totalSpan;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'left';
      ctx.fillText(formatPrice(p, spec.decimals), width - padRight + 6, y);
    }

    const step = plotWidth / visibleCandles.length;
    const bodyWidth = Math.max(3, Math.min(11, step * 0.64));

    // SMC Order Blocks & Fair Value Gaps (underneath candles)
    if (showSmcOverlays) {
      for (const ob of structure.orderBlocks) {
        const visStart = Math.max(0, ob.startIndex - offset);
        const startX = padLeft + visStart * step;
        const yTop = Math.max(padTop, Math.min(priceAreaBottom, toY(ob.top)));
        const yBottom = Math.max(
          padTop,
          Math.min(priceAreaBottom, toY(ob.bottom))
        );
        const boxH = Math.max(4, yBottom - yTop);
        const isBullOb = ob.type === 'Bullish OB';

        ctx.fillStyle = isBullOb
          ? 'rgba(16, 185, 129, 0.10)'
          : 'rgba(239, 68, 68, 0.10)';
        ctx.fillRect(startX, yTop, width - padRight - startX, boxH);

        ctx.strokeStyle = isBullOb
          ? 'rgba(16, 185, 129, 0.45)'
          : 'rgba(239, 68, 68, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(startX, yTop, width - padRight - startX, boxH);

        ctx.fillStyle = isBullOb ? '#34D399' : '#F87171';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(isBullOb ? 'OB+' : 'OB-', startX + 4, yTop + 7);
      }

      for (const fvg of structure.fairValueGaps) {
        const visStart = Math.max(0, fvg.startIndex - offset);
        const startX = padLeft + visStart * step;
        const yTop = Math.max(padTop, Math.min(priceAreaBottom, toY(fvg.top)));
        const yBottom = Math.max(
          padTop,
          Math.min(priceAreaBottom, toY(fvg.bottom))
        );
        const boxH = Math.max(3, yBottom - yTop);
        const isBullFvg = fvg.type === 'Bullish FVG';

        ctx.fillStyle = isBullFvg
          ? 'rgba(56, 189, 248, 0.12)'
          : 'rgba(245, 158, 11, 0.12)';
        ctx.fillRect(startX, yTop, width - padRight - startX, boxH);

        if (!(showRegimeOverlay && syntheticRegime?.boomCrash)) {
          ctx.fillStyle = isBullFvg ? '#38BDF8' : '#FBBF24';
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(
            isBullFvg ? 'FVG+' : 'FVG-',
            width - padRight - 6,
            yTop + boxH / 2
          );
        }
      }
    }

    // Synthetic Regime Overlays (Range Break Channel & Boom/Crash FVG Fill Zones)
    if (showRegimeOverlay && syntheticRegime?.rangeBreak) {
      const rb = syntheticRegime.rangeBreak;
      const yUpper = Math.max(padTop, Math.min(priceAreaBottom, toY(rb.upperBound)));
      const yLower = Math.max(padTop, Math.min(priceAreaBottom, toY(rb.lowerBound)));
      const yMid = Math.max(padTop, Math.min(priceAreaBottom, toY(rb.midpoint)));

      ctx.fillStyle = 'rgba(56, 189, 248, 0.045)';
      ctx.fillRect(padLeft, yUpper, plotWidth, Math.max(2, yLower - yUpper));

      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.72)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(padLeft, yUpper);
      ctx.lineTo(width - padRight, yUpper);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.beginPath();
      ctx.moveTo(padLeft, yLower);
      ctx.lineTo(width - padRight, yLower);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, yMid);
      ctx.lineTo(width - padRight, yMid);
      ctx.stroke();
      ctx.restore();

      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FBBF24';
      ctx.fillText(
        `RB High ${formatPrice(rb.upperBound, spec.decimals)}`,
        padLeft + 6,
        Math.max(padTop + 9, yUpper - 6)
      );
      ctx.fillStyle = '#38BDF8';
      ctx.fillText(
        `RB Low ${formatPrice(rb.lowerBound, spec.decimals)}`,
        padLeft + 6,
        Math.min(priceAreaBottom - 6, yLower + 10)
      );
    }

    if (showRegimeOverlay && syntheticRegime?.boomCrash) {
      for (const zone of syntheticRegime.boomCrash.fvgFillZones.slice(0, 3)) {
        const visStart = Math.max(0, zone.startIndex - offset);
        const startX = padLeft + visStart * step;
        const yTop = Math.max(padTop, Math.min(priceAreaBottom, toY(zone.top)));
        const yBottom = Math.max(
          padTop,
          Math.min(priceAreaBottom, toY(zone.bottom))
        );
        const yMid = toY(zone.midpoint);
        const boxH = Math.max(3, yBottom - yTop);
        const isBull = zone.type === 'Bullish FVG';

        ctx.fillStyle = isBull
          ? 'rgba(56, 189, 248, 0.14)'
          : 'rgba(245, 158, 11, 0.14)';
        ctx.fillRect(startX, yTop, width - padRight - startX, boxH);

        ctx.save();
        ctx.strokeStyle = isBull
          ? 'rgba(56, 189, 248, 0.55)'
          : 'rgba(245, 158, 11, 0.55)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(startX, yMid);
        ctx.lineTo(width - padRight, yMid);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = isBull ? '#38BDF8' : '#FBBF24';
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(
          `FVG ${zone.fillProgressPct}%`,
          width - padRight - 6,
          yMid - 4
        );
      }
    }

    // Clip price area drawings cleanly
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotWidth, plotHeight);
    ctx.clip();

    // Render User Chart Drawings (H-Lines, Trendlines, Fib Zones)
    const renderFibZone = (
      p1: ChartPoint,
      p2: ChartPoint,
      isSelected: boolean,
      isPreview = false
    ) => {
      const rawX1 = timeToX(p1.time, visibleCandles, bounds);
      const rawX2 = timeToX(p2.time, visibleCandles, bounds);
      const leftX = Math.max(padLeft, Math.min(rawX1, rawX2));
      const rightX = Math.min(
        width - padRight,
        Math.max(leftX + 90, Math.max(rawX1, rawX2))
      );

      const levels = computeFibLevels(p1.price, p2.price, spec.decimals);
      const lvl382 = levels.find((l) => l.ratio === 0.382);
      const lvl618 = levels.find((l) => l.ratio === 0.618);
      if (lvl382 && lvl618) {
        const yA = toY(lvl382.price);
        const yB = toY(lvl618.price);
        ctx.fillStyle = isPreview
          ? 'rgba(251, 191, 36, 0.06)'
          : 'rgba(251, 191, 36, 0.10)';
        ctx.fillRect(leftX, Math.min(yA, yB), rightX - leftX, Math.abs(yB - yA));
      }

      // Diagonal anchor guide
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(rawX1, toY(p1.price));
      ctx.lineTo(rawX2, toY(p2.price));
      ctx.stroke();
      ctx.restore();

      for (const lvl of levels) {
        const ly = toY(lvl.price);
        const isGolden = lvl.ratio === 0.5 || lvl.ratio === 0.618;
        ctx.save();
        ctx.strokeStyle = isSelected
          ? '#FDE047'
          : isGolden
            ? '#FBBF24'
            : 'rgba(148, 163, 184, 0.55)';
        ctx.lineWidth = isGolden ? 1.4 : 1;
        if (lvl.ratio !== 0 && lvl.ratio !== 1) {
          ctx.setLineDash([4, 3]);
        }
        ctx.beginPath();
        ctx.moveTo(leftX, ly);
        ctx.lineTo(rightX, ly);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = isGolden ? '#FCD34D' : '#94A3B8';
        ctx.font = '10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(
          `${lvl.label} · ${formatPrice(lvl.price, spec.decimals)}`,
          leftX + 4,
          ly - 6
        );
      }

      // Endpoint anchors
      [
        { x: rawX1, y: toY(p1.price) },
        { x: rawX2, y: toY(p2.price) },
      ].forEach((pt) => {
        ctx.fillStyle = isSelected ? '#FDE047' : '#FBBF24';
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, isSelected ? 4.5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    for (const d of pairDrawings) {
      const isSelected = d.id === selectedDrawingId;
      const isHovered = d.id === hoveredDrawingId;

      if (d.type === 'hline') {
        const ly = toY(d.price);
        ctx.save();
        ctx.strokeStyle = isSelected
          ? '#FDE047'
          : isHovered
            ? '#7DD3FC'
            : '#38BDF8';
        ctx.lineWidth = isSelected || isHovered ? 2 : 1.4;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(padLeft, ly);
        ctx.lineTo(width - padRight, ly);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = isSelected ? '#FDE047' : '#38BDF8';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText(`S/R ${formatPrice(d.price, spec.decimals)}`, padLeft + 6, ly - 7);
      } else if (d.type === 'trendline') {
        const x1 = timeToX(d.p1.time, visibleCandles, bounds);
        const y1 = toY(d.p1.price);
        const x2 = timeToX(d.p2.time, visibleCandles, bounds);
        const y2 = toY(d.p2.price);

        ctx.save();
        ctx.strokeStyle = isSelected
          ? '#FDE047'
          : isHovered
            ? '#C4B5FD'
            : '#A78BFA';
        ctx.lineWidth = isSelected || isHovered ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();

        [
          { x: x1, y: y1 },
          { x: x2, y: y2 },
        ].forEach((pt) => {
          ctx.fillStyle = isSelected ? '#FDE047' : '#A78BFA';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, isSelected ? 4.5 : 3.5, 0, Math.PI * 2);
          ctx.fill();
        });
      } else if (d.type === 'fib') {
        renderFibZone(d.p1, d.p2, isSelected);
      }
    }

    // Active in-progress drawing preview
    if (pendingAnchor && cursorPoint) {
      const previewEnd: ChartPoint = {
        time: cursorPoint.time,
        price: cursorPoint.price,
      };
      if (activeTool === 'trendline') {
        const x1 = timeToX(pendingAnchor.time, visibleCandles, bounds);
        const y1 = toY(pendingAnchor.price);
        const x2 = timeToX(previewEnd.time, visibleCandles, bounds);
        const y2 = toY(previewEnd.price);
        ctx.save();
        ctx.strokeStyle = '#C4B5FD';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
        ctx.fillStyle = '#C4B5FD';
        ctx.beginPath();
        ctx.arc(x1, y1, 4, 0, Math.PI * 2);
        ctx.fill();
      } else if (activeTool === 'fib') {
        renderFibZone(pendingAnchor, previewEnd, false, true);
      }
    }

    // Candlesticks
    visibleCandles.forEach((c, i) => {
      const cx = padLeft + (i + 0.5) * step;
      const isBull = c.close >= c.open;
      const color = isBull ? '#10B981' : '#EF4444';

      const yHigh = toY(c.high);
      const yLow = toY(c.low);
      const yOpen = toY(c.open);
      const yClose = toY(c.close);

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();

      const top = Math.min(yOpen, yClose);
      const barH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyWidth / 2, top, bodyWidth, barH);
    });

    // Candlestick Pattern Markers
    if (showSmcOverlays) {
      for (const pat of structure.patterns) {
        const visIdx = pat.barIndex - offset;
        if (visIdx < 0 || visIdx >= visibleCandles.length) continue;
        const candle = visibleCandles[visIdx];
        const cx = padLeft + (visIdx + 0.5) * step;
        const isBullPat = pat.bias === 'Bullish';
        const isBearPat = pat.bias === 'Bearish';
        const yPos = isBullPat
          ? Math.min(priceAreaBottom - 8, toY(candle.low) + 12)
          : Math.max(padTop + 8, toY(candle.high) - 12);

        ctx.fillStyle = isBullPat
          ? '#34D399'
          : isBearPat
            ? '#F87171'
            : '#94A3B8';
        ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(pat.shortLabel, cx, yPos);
      }
    }

    // Boom/Crash Spike & Drop Impulse Markers
    if (showRegimeOverlay && syntheticRegime?.boomCrash) {
      for (const sp of syntheticRegime.boomCrash.recentSpikes) {
        const visIdx = sp.barIndex - offset;
        if (visIdx < 0 || visIdx >= visibleCandles.length) continue;
        const bar = visibleCandles[visIdx];
        const cx = padLeft + (visIdx + 0.5) * step;
        const isUp = sp.direction === 'UP';
        const yPos = isUp
          ? Math.max(padTop + 10, toY(bar.high) - 11)
          : Math.min(priceAreaBottom - 10, toY(bar.low) + 11);

        ctx.fillStyle = isUp ? '#34D399' : '#F87171';
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(isUp ? 'SPK↑' : 'DRP↓', cx, yPos);
      }
    }

    // EMA 20 and EMA 50 curves
    const drawLine = (series: number[], stroke: string) => {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      series.forEach((val, i) => {
        const cx = padLeft + (i + 0.5) * step;
        const y = toY(val);
        if (i === 0) ctx.moveTo(cx, y);
        else ctx.lineTo(cx, y);
      });
      ctx.stroke();
    };
    drawLine(ema50, '#F59E0B');
    drawLine(ema20, '#3B82F6');

    // Overlay Entry / Draggable SL / Draggable TP / Open Position lines
    for (const lvl of overlayLevels) {
      if (lvl.price < minPrice || lvl.price > maxPrice) continue;
      const y = toY(lvl.price);
      const isInteractiveHandle =
        (lvl.kind === 'sl' || lvl.kind === 'tp') && showDraggablePlan;
      const isActiveHandle =
        isInteractiveHandle &&
        (hoveredHandle === lvl.kind || draggingTarget === lvl.kind);

      ctx.save();
      ctx.strokeStyle = lvl.color;
      ctx.lineWidth = isActiveHandle ? 2.2 : 1.3;
      if (lvl.dashed) ctx.setLineDash(isActiveHandle ? [7, 3] : [5, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.restore();

      // Left label tag
      ctx.font = 'bold 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      const badgeWidth = Math.ceil(ctx.measureText(lvl.label).width) + 10;
      ctx.fillStyle = lvl.color;
      ctx.fillRect(padLeft + 4, y - 9, badgeWidth, 16);
      ctx.fillStyle = '#0B0F17';
      ctx.fillText(lvl.label, padLeft + 9, y - 1);

      // Right-side draggable handle with live Risk $ / Reward $ / Lots
      if (isInteractiveHandle && lvl.rightTag) {
        const handleText = `≡ ${lvl.rightTag}`;
        ctx.font = 'bold 10px "JetBrains Mono", monospace';
        const tagW = Math.ceil(ctx.measureText(handleText).width) + 14;
        const tagX = width - padRight - tagW - 6;
        const tagY = Math.max(padTop + 2, Math.min(priceAreaBottom - 20, y - 9));
        ctx.fillStyle = isActiveHandle ? lvl.color : '#111827';
        ctx.fillRect(tagX, tagY, tagW, 18);
        ctx.strokeStyle = lvl.color;
        ctx.lineWidth = isActiveHandle ? 1.5 : 1;
        ctx.strokeRect(tagX, tagY, tagW, 18);
        ctx.fillStyle = isActiveHandle ? '#0B0F17' : lvl.color;
        ctx.textAlign = 'left';
        ctx.fillText(handleText, tagX + 7, tagY + 9);
      }
    }

    ctx.restore(); // End price area clip

    // Current market price line
    if (lastCandle) {
      const curY = toY(lastCandle.close);
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft, curY);
      ctx.lineTo(width - padRight, curY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(width - padRight + 2, curY - 9, padRight - 6, 18);
      ctx.fillStyle = '#0B0F17';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        formatPrice(lastCandle.close, spec.decimals),
        width - padRight + 5,
        curY
      );
    }

    // Horizontal axis badges for user H-Lines
    for (const d of pairDrawings) {
      if (d.type !== 'hline') continue;
      if (d.price < minPrice || d.price > maxPrice) continue;
      const ly = toY(d.price);
      ctx.fillStyle = d.id === selectedDrawingId ? '#FDE047' : '#38BDF8';
      ctx.fillRect(width - padRight + 2, ly - 8, padRight - 6, 16);
      ctx.fillStyle = '#0B0F17';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        formatPrice(d.price, spec.decimals),
        width - padRight + 5,
        ly
      );
    }

    // Separator above RSI panel
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padLeft, priceAreaBottom + 8);
    ctx.lineTo(width - padRight, priceAreaBottom + 8);
    ctx.stroke();

    // RSI(14)
    const rsiHeight = Math.max(36, rsiBottom - rsiTop);
    const rsiToY = (val: number) => rsiTop + ((100 - val) / 100) * rsiHeight;

    [70, 30].forEach((level) => {
      const y = rsiToY(level);
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(width - padRight, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#64748B';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText(String(level), width - padRight + 8, y);
    });

    ctx.fillStyle = '#94A3B8';
    ctx.font = '10px "Public Sans", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('RSI(14)', padLeft + 2, rsiTop + 6);

    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    rsi14.forEach((val, i) => {
      const cx = padLeft + (i + 0.5) * step;
      const y = rsiToY(val);
      if (i === 0) ctx.moveTo(cx, y);
      else ctx.lineTo(cx, y);
    });
    ctx.stroke();

    // Time labels along bottom
    ctx.fillStyle = '#64748B';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    const labelEvery = width < 520 ? 16 : 10;
    visibleCandles.forEach((c, i) => {
      if (i % labelEvery !== 0 && i !== visibleCandles.length - 1) return;
      const cx = padLeft + (i + 0.5) * step;
      if (cx > width - padRight - 22) return;
      const d = new Date(c.time * 1000);
      const label =
        timeframe === '1D'
          ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          : d.toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
      ctx.fillText(label, cx, height - 10);
    });

    // Hover crosshair (vertical + horizontal price line)
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < visibleCandles.length) {
      const cx = padLeft + (hoverIdx + 0.5) * step;
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, rsiBottom);
      if (
        cursorPoint &&
        cursorPoint.y >= padTop &&
        cursorPoint.y <= priceAreaBottom
      ) {
        ctx.moveTo(padLeft, cursorPoint.y);
        ctx.lineTo(width - padRight, cursorPoint.y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }, [
    visibleCandles,
    ema20,
    ema50,
    rsi14,
    size,
    spec,
    timeframe,
    hoverIdx,
    cursorPoint,
    activeProposal,
    openPositionsOnPair,
    lastCandle,
    structure,
    offset,
    showSmcOverlays,
    showRegimeOverlay,
    syntheticRegime,
    showDraggablePlan,
    resolvedPlan,
    planMetrics,
    pairDrawings,
    selectedDrawingId,
    hoveredDrawingId,
    hoveredHandle,
    draggingTarget,
    pendingAnchor,
    activeTool,
  ]);

  const getLocalCoords = useCallback(
    (e: ReactPointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    },
    []
  );

  const commitSlTpDrag = useCallback(
    (target: 'sl' | 'tp', nextPrice: number) => {
      if (!resolvedPlan || !onUpdateTradePlan) return;
      const candidateSl =
        target === 'sl' ? nextPrice : resolvedPlan.stopLoss;
      const candidateTp =
        target === 'tp' ? nextPrice : resolvedPlan.takeProfit;

      const metrics = computeDragTradeMetrics({
        spec,
        direction: resolvedPlan.direction,
        entryPrice: resolvedPlan.entryPrice,
        stopLoss: candidateSl,
        takeProfit: candidateTp,
        accountEquity,
        riskPerTradePct,
        gbpUsdRate,
        fixedLots: target === 'tp' ? resolvedPlan.lots : null,
      });

      onUpdateTradePlan({
        direction: resolvedPlan.direction,
        stopLoss: metrics.stopLoss,
        takeProfit: metrics.takeProfit,
        lots: target === 'sl' ? metrics.suggestedLots : resolvedPlan.lots,
        slBasis:
          target === 'sl' ? 'Chart Drag (SL)' : resolvedPlan.slBasis,
      });
    },
    [
      resolvedPlan,
      onUpdateTradePlan,
      spec,
      accountEquity,
      riskPerTradePct,
      gbpUsdRate,
    ]
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const coords = getLocalCoords(e);
    const bounds = plotBoundsRef.current;
    if (!coords || !bounds || visibleCandles.length === 0) return;
    const { x, y } = coords;

    if (
      x < bounds.padLeft ||
      x > bounds.width - bounds.padRight ||
      y < bounds.padTop ||
      y > bounds.priceAreaBottom
    ) {
      return;
    }

    const clickPrice = yToPrice(y, bounds, spec.decimals);
    const clickTime = xToTime(x, visibleCandles, bounds);

    if (activeTool === 'hline') {
      const newDrawing: ChartDrawing = {
        id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pair: spec.symbol,
        type: 'hline',
        price: clickPrice,
        createdAt: Date.now(),
      };
      setDrawings((prev) => [...prev, newDrawing]);
      setSelectedDrawingId(newDrawing.id);
      setActiveTool('select');
      return;
    }

    if (activeTool === 'trendline' || activeTool === 'fib') {
      if (!pendingAnchor) {
        setPendingAnchor({ time: clickTime, price: clickPrice });
        dragStartPxRef.current = { x, y };
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Synthetic events in tests may not support pointer capture
        }
      } else {
        const newDrawing: ChartDrawing = {
          id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pair: spec.symbol,
          type: activeTool,
          p1: pendingAnchor,
          p2: { time: clickTime, price: clickPrice },
          createdAt: Date.now(),
        };
        setDrawings((prev) => [...prev, newDrawing]);
        setSelectedDrawingId(newDrawing.id);
        setPendingAnchor(null);
        dragStartPxRef.current = null;
        setActiveTool('select');
      }
      return;
    }

    // Select mode: first check draggable SL / TP handles
    if (showDraggablePlan && resolvedPlan && onUpdateTradePlan) {
      const hitHandle = hitTestSlTpLine(
        x,
        y,
        resolvedPlan.stopLoss,
        resolvedPlan.takeProfit,
        bounds,
        10
      );
      if (hitHandle) {
        dragLockedBoundsRef.current = bounds;
        setDraggingTarget(hitHandle);
        setHoveredHandle(hitHandle);
        setSelectedDrawingId(null);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if synthetic
        }
        return;
      }
    }

    // Otherwise hit-test saved drawings
    const hitId = hitTestDrawing(
      x,
      y,
      pairDrawings,
      visibleCandles,
      bounds,
      spec.decimals,
      8
    );
    setSelectedDrawingId(hitId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const coords = getLocalCoords(e);
    const bounds = plotBoundsRef.current;
    if (!coords || visibleCandles.length === 0) return;

    const { x, y } = coords;
    const padLeft = bounds?.padLeft ?? 12;
    const padRight = bounds?.padRight ?? (size.width < 520 ? 72 : 84);
    const plotWidth = Math.max(80, size.width - padLeft - padRight);
    const rel = x - padLeft;

    if (rel >= 0 && rel <= plotWidth) {
      const idx = Math.min(
        visibleCandles.length - 1,
        Math.max(0, Math.floor((rel / plotWidth) * visibleCandles.length))
      );
      setHoverIdx(idx);
    } else {
      setHoverIdx(null);
    }

    if (bounds) {
      const price = yToPrice(y, bounds, spec.decimals);
      const time = xToTime(x, visibleCandles, bounds);
      setCursorPoint({ x, y, time, price });
    }

    if (draggingTarget && (dragLockedBoundsRef.current ?? bounds)) {
      const activeBounds = dragLockedBoundsRef.current ?? bounds!;
      const nextPrice = yToPrice(y, activeBounds, spec.decimals);
      commitSlTpDrag(draggingTarget, nextPrice);
      return;
    }

    if (activeTool === 'select' && bounds) {
      if (showDraggablePlan && resolvedPlan && onUpdateTradePlan) {
        const hitHandle = hitTestSlTpLine(
          x,
          y,
          resolvedPlan.stopLoss,
          resolvedPlan.takeProfit,
          bounds,
          10
        );
        setHoveredHandle(hitHandle);
        if (hitHandle) {
          setHoveredDrawingId(null);
          return;
        }
      } else {
        setHoveredHandle(null);
      }

      const hitId = hitTestDrawing(
        x,
        y,
        pairDrawings,
        visibleCandles,
        bounds,
        spec.decimals,
        8
      );
      setHoveredDrawingId(hitId);
    } else {
      setHoveredHandle(null);
      setHoveredDrawingId(null);
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (draggingTarget) {
      setDraggingTarget(null);
      dragLockedBoundsRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if synthetic
      }
      return;
    }

    // Support press-drag-release for trendline and fib tools
    if (
      (activeTool === 'trendline' || activeTool === 'fib') &&
      pendingAnchor &&
      dragStartPxRef.current &&
      plotBoundsRef.current
    ) {
      const coords = getLocalCoords(e);
      if (coords) {
        const dist = Math.hypot(
          coords.x - dragStartPxRef.current.x,
          coords.y - dragStartPxRef.current.y
        );
        if (dist >= 14) {
          const endPoint: ChartPoint = {
            time: xToTime(coords.x, visibleCandles, plotBoundsRef.current),
            price: yToPrice(coords.y, plotBoundsRef.current, spec.decimals),
          };
          const newDrawing: ChartDrawing = {
            id: `drw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pair: spec.symbol,
            type: activeTool,
            p1: pendingAnchor,
            p2: endPoint,
            createdAt: Date.now(),
          };
          setDrawings((prev) => [...prev, newDrawing]);
          setSelectedDrawingId(newDrawing.id);
          setPendingAnchor(null);
          dragStartPxRef.current = null;
          setActiveTool('select');
        }
      }
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore if synthetic
      }
    }
  };

  const handleClearPairDrawings = () => {
    setDrawings((prev) => prev.filter((d) => d.pair !== spec.symbol));
    setSelectedDrawingId(null);
    setPendingAnchor(null);
  };

  const handleDeleteSelected = () => {
    if (!selectedDrawingId) return;
    setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
    setSelectedDrawingId(null);
  };

  const changePositive = technicals.changePct24h >= 0;
  const activeOb = structure.orderBlocks[structure.orderBlocks.length - 1] ?? null;
  const activeFvg =
    structure.fairValueGaps[structure.fairValueGaps.length - 1] ?? null;

  const canvasCursorClass =
    draggingTarget || hoveredHandle
      ? 'cursor-ns-resize'
      : activeTool !== 'select'
        ? 'cursor-crosshair'
        : hoveredDrawingId
          ? 'cursor-pointer'
          : 'cursor-crosshair';

  const toolHint =
    activeTool === 'hline'
      ? 'Click price level on chart to place S/R line'
      : activeTool === 'trendline'
        ? pendingAnchor
          ? 'Click end point to complete trendline'
          : 'Click or drag start point on chart'
        : activeTool === 'fib'
          ? pendingAnchor
            ? 'Click swing end to complete Fib levels'
            : 'Click or drag swing start for Fib zone'
          : selectedDrawingId
            ? 'Drawing selected · Press Delete or click Trash to remove'
            : showDraggablePlan
              ? 'Drag SL or TP lines on chart to preview risk & lot size'
              : 'Select a tool to draw levels on chart';

  return (
    <section
      aria-label={`${spec.symbol} price chart`}
      className="border border-slate-800/90 bg-[#111827] rounded-xl overflow-hidden"
    >
      {/* Top Quote & Timeframe Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 px-4 py-3">
        <div>
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h1 className="font-display text-lg font-bold text-slate-50 tracking-tight">
              {spec.symbol}
            </h1>
            <span className="text-xs text-slate-400">{spec.name}</span>
            <span className="text-xs text-slate-500" aria-hidden="true">·</span>
            <span className="text-xs text-slate-400">{spec.sessionNote}</span>
            {feedLabel && (
              <>
                <span className="text-xs text-slate-500" aria-hidden="true">·</span>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    isRealFeed ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {feedLabel}
                </span>
              </>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
            <span className="text-slate-200">
              <span className="text-slate-500 mr-1">Bid</span>
              {formatPrice(bid, spec.decimals)}
            </span>
            <span className="text-slate-200">
              <span className="text-slate-500 mr-1">Ask</span>
              {formatPrice(ask, spec.decimals)}
            </span>
            <span className="text-slate-400">
              Spread {spec.spreadPips.toFixed(1)}{spec.unitLabel}
            </span>
            <span className={changePositive ? 'text-emerald-400' : 'text-rose-400'}>
              {changePositive ? '+' : ''}
              {technicals.changePct24h.toFixed(2)}% (24h)
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {spec.category === 'synthetic' && (
            <button
              type="button"
              onClick={() => setShowRegimeOverlay((v) => !v)}
              aria-pressed={showRegimeOverlay}
              data-testid="toggle-regime-btn"
              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showRegimeOverlay
                  ? 'border-emerald-500/50 bg-emerald-600/15 text-emerald-300'
                  : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
              }`}
            >
              Regime Edge
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSmcOverlays((v) => !v)}
            aria-pressed={showSmcOverlays}
            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showSmcOverlays
                ? 'border-blue-500/50 bg-blue-600/15 text-blue-300'
                : 'border-slate-800 bg-[#0B0F17] text-slate-400 hover:text-slate-200'
            }`}
          >
            SMC &amp; Patterns
          </button>

          <div
            role="group"
            aria-label="Chart timeframe"
            className="flex flex-wrap items-center gap-1 rounded-lg bg-[#0B0F17] p-1 border border-slate-800"
          >
            {TIMEFRAMES.map((tf) => {
              const active = tf === timeframe;
              return (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onSelectTimeframe(tf)}
                  aria-pressed={active}
                  className={`px-2 py-1 text-xs font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    active
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Drawing Tools & Risk Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/70 bg-[#0F1523] px-4 py-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <div
            role="group"
            aria-label="Chart drawing tools"
            className="flex items-center gap-1 rounded-md border border-slate-800 bg-[#0B0F17] p-0.5"
          >
            {TOOL_BUTTONS.map((btn) => {
              const active = activeTool === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  title={btn.title}
                  aria-pressed={active}
                  onClick={() => {
                    setActiveTool(btn.id);
                    setPendingAnchor(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-slate-800 text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {btn.id === 'select' && (
                    <MousePointer className="h-3 w-3" aria-hidden="true" />
                  )}
                  {btn.id === 'trendline' && (
                    <TrendingUp className="h-3 w-3" aria-hidden="true" />
                  )}
                  {btn.id === 'hline' && (
                    <Minus className="h-3 w-3" aria-hidden="true" />
                  )}
                  {btn.id === 'fib' && (
                    <Percent className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>{btn.label}</span>
                </button>
              );
            })}
          </div>

          {selectedDrawingId && (
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}

          <button
            type="button"
            disabled={pairDrawings.length === 0}
            onClick={handleClearPairDrawings}
            data-testid="clear-drawings-btn"
            className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-[#0B0F17] px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-slate-700 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>
              Clear{pairDrawings.length > 0 ? ` (${pairDrawings.length})` : ''}
            </span>
          </button>

          {resolvedPlan?.isCustom && onResetTradePlan && (
            <button
              type="button"
              onClick={onResetTradePlan}
              data-testid="reset-sltp-btn"
              className="inline-flex items-center gap-1 rounded-md border border-blue-500/40 bg-blue-600/10 px-2 py-1 text-[11px] font-medium text-blue-300 hover:bg-blue-600/20 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset SL/TP</span>
            </button>
          )}
        </div>

        <div className="text-[11px] text-slate-400 truncate">{toolHint}</div>
      </div>

      {/* OHLCV + Indicator Inspection Readout */}
      {inspectedCandle && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-800/60 bg-[#0D131F] px-4 py-1.5 text-[11px] font-mono tabular-nums text-slate-300">
          <span>
            <span className="text-slate-500 mr-1">O</span>
            {formatPrice(inspectedCandle.open, spec.decimals)}
          </span>
          <span>
            <span className="text-slate-500 mr-1">H</span>
            {formatPrice(inspectedCandle.high, spec.decimals)}
          </span>
          <span>
            <span className="text-slate-500 mr-1">L</span>
            {formatPrice(inspectedCandle.low, spec.decimals)}
          </span>
          <span>
            <span className="text-slate-500 mr-1">C</span>
            {formatPrice(inspectedCandle.close, spec.decimals)}
          </span>
          <span className="text-blue-400">
            EMA20 {formatPrice(inspectedEma20, spec.decimals)}
          </span>
          <span className="text-amber-400">
            EMA50 {formatPrice(inspectedEma50, spec.decimals)}
          </span>
          <span className="text-sky-400">
            RSI14 {inspectedRsi.toFixed(1)}
          </span>
          <span className="text-slate-400">
            ATR14 {formatPrice(technicals.atr14, spec.decimals)}
          </span>
        </div>
      )}

      {/* Canvas Plot */}
      <div ref={containerRef} className="w-full bg-[#0D131F] select-none">
        <canvas
          ref={canvasRef}
          data-testid="fx-chart"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            if (!draggingTarget) {
              setHoverIdx(null);
              setCursorPoint(null);
              setHoveredHandle(null);
              setHoveredDrawingId(null);
            }
          }}
          style={{ width: `${size.width}px`, height: `${size.height}px` }}
          className={`block touch-none ${canvasCursorClass}`}
        />
      </div>

      {/* Live Entry, Draggable SL/TP & Dollar Risk Summary Strip */}
      {resolvedPlan && planMetrics && (
        <div
          data-testid="chart-trade-summary"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-800/80 bg-[#0D131F] px-4 py-2 text-xs font-mono tabular-nums"
        >
          <div className="flex flex-wrap items-center gap-3">
            <span
              className={`font-semibold ${
                resolvedPlan.direction === 'LONG'
                  ? 'text-emerald-400'
                  : 'text-rose-400'
              }`}
            >
              {resolvedPlan.isCustom
                ? 'Ticket'
                : activeProposal &&
                    activeProposal.pair === spec.symbol &&
                    activeProposal.action !== 'WAIT'
                  ? 'AI Plan'
                  : 'Setup'}{' '}
              · {resolvedPlan.direction}
            </span>
            <span className="text-slate-200">
              <span className="text-slate-400 mr-1">Entry</span>
              {formatPrice(resolvedPlan.entryPrice, spec.decimals)}
            </span>
            <span className="text-rose-400" data-testid="chart-sl-readout">
              <span className="text-slate-400 mr-1">SL</span>
              {formatPrice(resolvedPlan.stopLoss, spec.decimals)} (-$
              {planMetrics.riskUsd.toFixed(0)} · {planMetrics.slPips}
              {spec.unitLabel})
            </span>
            <span className="text-emerald-400" data-testid="chart-tp-readout">
              <span className="text-slate-400 mr-1">TP</span>
              {formatPrice(resolvedPlan.takeProfit, spec.decimals)} (+$
              {planMetrics.rewardUsd.toFixed(0)})
            </span>
            <span className="text-slate-200" data-testid="chart-lots-readout">
              {planMetrics.effectiveLots} lots · 1:
              {planMetrics.riskReward.toFixed(2)}
            </span>
          </div>
          {resolvedPlan.slBasis && (
            <span className="text-[11px] font-sans text-slate-400 truncate">
              SL Anchor: {resolvedPlan.slBasis}
            </span>
          )}
        </div>
      )}

      {/* Synthetic Regime Telemetry (Boom/Crash Exhaustion, FVG Fill Zones, Range Break Gauges) */}
      {spec.category === 'synthetic' && syntheticRegime && (
        <SyntheticRegimeStrip spec={spec} regime={syntheticRegime} />
      )}

      {/* Price Action, SMC & Pattern Structure Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-800/80 border-t border-slate-800/80 bg-[#0F1523] text-xs">
        <div className="px-4 py-2.5">
          <div className="text-slate-400">Price Action Structure</div>
          <div className="mt-0.5 font-medium text-slate-100 truncate">
            {structure.marketStructure}
          </div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-slate-400">SMC Zones (OB / FVG)</div>
          <div className="mt-0.5 font-mono tabular-nums text-slate-200 truncate">
            {activeOb
              ? `${activeOb.type} ${formatPrice(activeOb.bottom, spec.decimals)}`
              : activeFvg
                ? `${activeFvg.type} ${formatPrice(activeFvg.midpoint, spec.decimals)}`
                : 'No unmitigated zone'}
          </div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-slate-400">Candlestick Signal</div>
          <div className="mt-0.5 font-medium text-slate-200 truncate">
            {structure.latestPattern ? (
              <>
                <span>{structure.latestPattern.name}</span>
                <span className="text-slate-400 font-mono text-[11px] ml-1.5">
                  SL {formatPrice(structure.latestPattern.suggestedStopLoss, spec.decimals)}
                </span>
              </>
            ) : (
              'No recent signal'
            )}
          </div>
        </div>
        <div className="px-4 py-2.5">
          <div className="text-slate-400">Liquidity / Swings</div>
          <div className="mt-0.5 font-mono tabular-nums text-slate-200 truncate">
            {structure.liquiditySweep !== 'None'
              ? structure.liquiditySweep
              : `${formatPrice(structure.swingLow, spec.decimals)} – ${formatPrice(structure.swingHigh, spec.decimals)}`}
          </div>
        </div>
      </div>
    </section>
  );
}
