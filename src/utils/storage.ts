import type {
  AgentConfig,
  AgentProposal,
  ChatMessage,
  ClosedTrade,
  OpenPosition,
} from '../types/trading';
import { MAX_PAPER_BALANCE_USD, MIN_PAPER_BALANCE_USD } from './riskMath';

const STORAGE_KEY = 'kestrel_fx_state_v1';
export const DEFAULT_PAPER_BALANCE = 100000.0;

export interface PersistedTradingState {
  balance: number;
  positions: OpenPosition[];
  closedTrades: ClosedTrade[];
  agentConfig: AgentConfig;
  proposals: AgentProposal[];
  chatMessages: ChatMessage[];
}

export const DEFAULT_AGENT_CONFIG: AgentConfig = {
  strategyStyle: 'Smart Money Concept',
  confluenceModes: ['Price Action', 'Smart Money Concept', 'Candlestick Pattern'],
  riskPerTradePct: 1.0,
  minRiskReward: 2.0,
  maxOpenPositions: 4,
  autoExecuteHighConviction: false,
  leverage: 30,
};

export function createInitialSeedState(): PersistedTradingState {
  const now = Date.now();
  return {
    balance: 100428.5,
    positions: [],
    closedTrades: [
      {
        id: 'trd-seed-1',
        pair: 'EUR/USD',
        direction: 'LONG',
        lots: 0.8,
        entryPrice: 1.0804,
        exitPrice: 1.0849,
        stopLoss: 1.0782,
        takeProfit: 1.0849,
        openedAt: now - 26 * 60 * 60 * 1000,
        closedAt: now - 18 * 60 * 60 * 1000,
        pnlUsd: 360.0,
        pnlPips: 45.0,
        source: 'AI Agent',
        closeReason: 'Take Profit',
        thesis: 'Higher-low bounce off 1H support and rising RSI momentum.',
      },
      {
        id: 'trd-seed-2',
        pair: 'USD/JPY',
        direction: 'SHORT',
        lots: 0.5,
        entryPrice: 151.92,
        exitPrice: 151.71,
        stopLoss: 152.25,
        takeProfit: 151.35,
        openedAt: now - 14 * 60 * 60 * 1000,
        closedAt: now - 9 * 60 * 60 * 1000,
        pnlUsd: 68.5,
        pnlPips: 21.0,
        source: 'Manual',
        closeReason: 'Manual Close',
        thesis: 'Partial profit locked ahead of US Treasury auction.',
      },
    ],
    agentConfig: DEFAULT_AGENT_CONFIG,
    proposals: [],
    chatMessages: [
      {
        id: 'msg-welcome',
        role: 'agent',
        text: 'Ready on the FX desk. Click "Analyze Pair" to generate a structured trade plan on the active chart, or ask about key levels, position sizing, and macro catalysts.',
        timestamp: now - 60_000,
      },
    ],
  };
}

export function loadTradingState(): PersistedTradingState {
  const seed = createInitialSeedState();
  if (typeof window === 'undefined') return seed;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return seed;
    const parsed = JSON.parse(raw) as Partial<PersistedTradingState>;
    return {
      balance:
        typeof parsed.balance === 'number' &&
        Number.isFinite(parsed.balance) &&
        parsed.balance >= 0 &&
        parsed.balance <= MAX_PAPER_BALANCE_USD
          ? parsed.balance
          : seed.balance,
      positions: Array.isArray(parsed.positions) ? parsed.positions : seed.positions,
      closedTrades: Array.isArray(parsed.closedTrades)
        ? parsed.closedTrades
        : seed.closedTrades,
      agentConfig: {
        ...DEFAULT_AGENT_CONFIG,
        ...(parsed.agentConfig ?? {}),
      },
      proposals: Array.isArray(parsed.proposals) ? parsed.proposals : [],
      chatMessages:
        Array.isArray(parsed.chatMessages) && parsed.chatMessages.length > 0
          ? parsed.chatMessages
          : seed.chatMessages,
    };
  } catch {
    return seed;
  }
}

export function saveTradingState(state: PersistedTradingState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function resetTradingState(
  startingBalance: number = DEFAULT_PAPER_BALANCE
): PersistedTradingState {
  const safeBalance =
    typeof startingBalance === 'number' && Number.isFinite(startingBalance)
      ? Math.min(
          MAX_PAPER_BALANCE_USD,
          Math.max(MIN_PAPER_BALANCE_USD, Number(startingBalance.toFixed(2)))
        )
      : DEFAULT_PAPER_BALANCE;
  const formattedBalance = safeBalance.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const fresh: PersistedTradingState = {
    balance: safeBalance,
    positions: [],
    closedTrades: [],
    agentConfig: DEFAULT_AGENT_CONFIG,
    proposals: [],
    chatMessages: [
      {
        id: `msg-reset-${Date.now()}`,
        role: 'agent',
        text: `Paper account reset to $${formattedBalance}. Select any pair and run an AI analysis or place a manual order.`,
        timestamp: Date.now(),
      },
    ],
  };
  saveTradingState(fresh);
  return fresh;
}

