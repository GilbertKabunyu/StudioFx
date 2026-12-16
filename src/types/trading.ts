export type MarketCategory = 'forex' | 'synthetic';

export type ForexSymbol =
  | 'XAU/USD'
  | 'EUR/USD'
  | 'GBP/USD'
  | 'USD/JPY'
  | 'AUD/USD'
  | 'USD/CHF'
  | 'EUR/GBP';

export type SyntheticSymbol =
  | 'V10'
  | 'V25'
  | 'V50'
  | 'V75'
  | 'V100'
  | 'V10 (1s)'
  | 'V15 (1s)'
  | 'V25 (1s)'
  | 'V30 (1s)'
  | 'V50 (1s)'
  | 'V75 (1s)'
  | 'V90 (1s)'
  | 'V100 (1s)'
  | 'BOOM 300'
  | 'BOOM 500'
  | 'BOOM 600'
  | 'BOOM 1000'
  | 'CRASH 300'
  | 'CRASH 500'
  | 'CRASH 600'
  | 'CRASH 1000'
  | 'STEP IDX'
  | 'STEP 200'
  | 'STEP 500'
  | 'JUMP 10'
  | 'JUMP 25'
  | 'JUMP 50'
  | 'JUMP 75'
  | 'JUMP 100'
  | 'RANGE 100'
  | 'RANGE 200'
  | 'BULL IDX'
  | 'BEAR IDX';

export type PairSymbol = ForexSymbol | SyntheticSymbol;

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1H' | '4H' | '1D';

export interface Candle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface PairSpec {
  symbol: PairSymbol;
  derivSymbol?: string; // Deriv WebSocket API symbol code
  category: MarketCategory;
  brokerLabel: string;
  name: string;
  base: string;
  quote: string;
  decimals: number;
  pipSize: number; // 1 pip for FX, 1 index point or tick step for synthetics
  unitLabel: 'p' | 'pt';
  spreadPips: number;
  basePrice: number;
  volatility: number;
  minLot: number;
  maxLot: number;
  lotStep: number;
  contractMultiplier: number; // USD value per 1.0 price move per 1.0 lot (synthetics) or 100k units (FX)
  sessionNote: string;
}

export interface TechnicalSnapshot {
  ema20: number;
  ema50: number;
  rsi14: number;
  atr14: number;
  trend: 'Bullish' | 'Bearish' | 'Ranging';
  support: number;
  resistance: number;
  changePct24h: number;
  high24h: number;
  low24h: number;
}

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  type: 'high' | 'low';
}

export interface OrderBlockZone {
  id: string;
  type: 'Bullish OB' | 'Bearish OB';
  startIndex: number;
  top: number;
  bottom: number;
  midpoint: number;
  mitigated: boolean;
}

export interface FairValueGapZone {
  id: string;
  type: 'Bullish FVG' | 'Bearish FVG';
  startIndex: number;
  top: number;
  bottom: number;
  midpoint: number;
}

export interface DetectedPattern {
  id: string;
  name:
    | 'Bullish Pin Bar'
    | 'Bearish Pin Bar'
    | 'Bullish Engulfing'
    | 'Bearish Engulfing'
    | 'Morning Star'
    | 'Evening Star'
    | 'Inside Bar';
  shortLabel: string;
  bias: 'Bullish' | 'Bearish' | 'Neutral';
  barIndex: number;
  time: number;
  signalPrice: number;
  suggestedStopLoss: number;
}

export interface StructureAnalysis {
  marketStructure: 'Bullish Structure (BOS)' | 'Bearish Structure (BOS)' | 'Bullish Reversal (CHoCH)' | 'Bearish Reversal (CHoCH)' | 'Consolidation';
  lastBosDirection: 'Bullish' | 'Bearish' | 'None';
  liquiditySweep: 'Buy-Side Liquidity Swept' | 'Sell-Side Liquidity Swept' | 'None';
  swingHigh: number;
  swingLow: number;
  orderBlocks: OrderBlockZone[];
  fairValueGaps: FairValueGapZone[];
  patterns: DetectedPattern[];
  latestPattern: DetectedPattern | null;
  priceActionStopLong: number;
  priceActionStopShort: number;
  smcStopLong: number;
  smcStopShort: number;
}

export interface StructuralSetup {
  direction: TradeDirection;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  stopDistanceUnits: number;
  riskReward: number;
  entryBasis: string;
  stopLossBasis: string;
}

export type AgentStrategyStyle =
  | 'Price Action'
  | 'Smart Money Concept'
  | 'Candlestick Pattern'
  | 'Trend Following'
  | 'Mean Reversion'
  | 'Macro Catalyst';

export interface AgentConfig {
  strategyStyle: AgentStrategyStyle;
  confluenceModes: Array<'Price Action' | 'Smart Money Concept' | 'Candlestick Pattern'>;
  riskPerTradePct: number;
  minRiskReward: number;
  maxOpenPositions: number;
  autoExecuteHighConviction: boolean;
  leverage: number;
}

export type TradeDirection = 'LONG' | 'SHORT';
export type AgentAction = 'LONG' | 'SHORT' | 'WAIT';

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface AgentProposal {
  id: string;
  timestamp: number;
  pair: PairSymbol;
  timeframe: Timeframe;
  strategyUsed: AgentStrategyStyle;
  action: AgentAction;
  confidence: 'High' | 'Moderate' | 'Low';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  suggestedLots: number;
  riskReward: number;
  riskUsd: number;
  rewardUsd: number;
  entryBasis: string;
  stopLossBasis: string;
  summary: string;
  technicalDrivers: string[];
  macroDrivers: string[];
  invalidationRule: string;
  groundingSources?: GroundingSource[];
  executedPositionId?: string;
  dismissed?: boolean;
}

export interface OpenPosition {
  id: string;
  pair: PairSymbol;
  direction: TradeDirection;
  lots: number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
  marginUsed: number;
  source: 'AI Agent' | 'Manual';
  thesis?: string;
}

export interface ClosedTrade {
  id: string;
  pair: PairSymbol;
  direction: TradeDirection;
  lots: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: number;
  closedAt: number;
  pnlUsd: number;
  pnlPips: number;
  source: 'AI Agent' | 'Manual';
  closeReason: 'Manual Close' | 'Take Profit' | 'Stop Loss';
  thesis?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'agent';
  text: string;
  timestamp: number;
  proposalId?: string;
  sources?: GroundingSource[];
  isError?: boolean;
}

export interface PortfolioMetrics {
  balance: number;
  equity: number;
  usedMargin: number;
  freeMargin: number;
  marginLevelPct: number | null;
  unrealizedPnl: number;
  realizedPnl: number;
  winRatePct: number;
  profitFactor: number | null;
  totalClosed: number;
}

