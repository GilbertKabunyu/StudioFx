import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AgentMandateView } from './components/AgentMandateView';
import { AgentPanel } from './components/AgentPanel';
import { AuthGate } from './components/AuthGate';
import { BacktestView } from './components/BacktestView';
import {
  CandlestickChart,
  type ChartTradePlan,
} from './components/CandlestickChart';
import { JournalView } from './components/JournalView';
import { PositionsView } from './components/PositionsView';
import { ScannerView } from './components/ScannerView';
import { TopBar, type NavSection } from './components/TopBar';
import { WatchlistSidebar } from './components/WatchlistSidebar';
import { auth, signInWithGoogle, signOutAccount } from './firebase';
import type {
  AgentConfig,
  AgentProposal,
  AgentStrategyStyle,
  Candle,
  ChatMessage,
  ClosedTrade,
  OpenPosition,
  PairSymbol,
  TechnicalSnapshot,
  Timeframe,
  TradeDirection,
} from './types/trading';
import {
  advanceCandleSeries,
  applyExternalTick,
  computeTechnicalSnapshot,
  FOREX_LIST,
  generateInitialCandles,
  getBidAsk,
  PAIR_LIST,
  PAIR_SPECS,
  SYNTHETIC_LIST,
  TIMEFRAME_SECONDS,
} from './utils/forexEngine';
import {
  calculatePositionPnl,
  calculateRequiredMarginUsd,
  calculateRiskReward,
  calculateSuggestedLots,
  checkStopAndTarget,
  computePortfolioMetrics,
  computeUpdatedPaperBalance,
  pipValuePerStandardLotUsd,
  type PaperBalanceAdjustmentMode,
} from './utils/riskMath';
import {
  loadTradingState,
  resetTradingState,
  saveTradingState,
  type PersistedTradingState,
} from './utils/storage';
import {
  analyzeMarketStructure,
  computeStructuralSetup,
} from './utils/structureAnalysis';
import {
  analyzeSyntheticRegime,
  classifySyntheticFamily,
  type SyntheticRegimeAnalysis,
} from './utils/syntheticRegime';
import {
  computeDailyDrawdownStatus,
  loadGuardrailConfig,
  recordTradeContext,
  saveGuardrailConfig,
  type GuardrailConfig,
} from './utils/journalCoach';
import { parseDerivCandlesResponse } from './utils/marketFeed';
import {
  ensureUserAccountAndLoadState,
  persistAccountBalance,
  persistAccountConfig,
  persistAccountReset,
  persistChatMessage,
  persistClosedTradesAndBalance,
  persistDismissProposal,
  persistNewPosition,
  persistNewProposalAndMessage,
} from './utils/firestoreSync';

type CandleBook = Record<PairSymbol, Record<Timeframe, Candle[]>>;

const ALL_TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];

function buildInitialCandleBook(): CandleBook {
  const book = {} as CandleBook;
  for (const pair of PAIR_LIST) {
    book[pair] = {} as Record<Timeframe, Candle[]>;
    for (const tf of ALL_TIMEFRAMES) {
      book[pair][tf] = generateInitialCandles(pair, tf, 96);
    }
  }
  return book;
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });
  const [isSignInModalOpen, setIsSignInModalOpen] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSyncingAccount, setIsSyncingAccount] = useState(false);

  const [section, setSection] = useState<NavSection>('desk');
  const [activePair, setActivePair] = useState<PairSymbol>('XAU/USD');
  const [timeframe, setTimeframe] = useState<Timeframe>('1H');
  const [isLiveFeedRunning, setIsLiveFeedRunning] = useState(true);
  const [fxFeedStatus, setFxFeedStatus] = useState<
    'connecting' | 'live' | 'fallback'
  >('connecting');
  const [fxFeedSource, setFxFeedSource] = useState('Yahoo FX');
  const [fxRefreshNonce, setFxRefreshNonce] = useState(0);
  const [derivFeedMode, setDerivFeedMode] = useState<'simulated' | 'deriv-ws'>(
    'deriv-ws'
  );
  const [derivWsStatus, setDerivWsStatus] = useState<
    'idle' | 'connecting' | 'connected' | 'error'
  >('idle');
  const [derivRelayLive, setDerivRelayLive] = useState(false);
  const [derivRefreshNonce, setDerivRefreshNonce] = useState(0);

  const [candleBook, setCandleBook] = useState<CandleBook>(() =>
    buildInitialCandleBook()
  );
  const [deskState, setDeskState] = useState<PersistedTradingState>(() =>
    loadTradingState()
  );
  const [guardrailConfig, setGuardrailConfig] = useState<GuardrailConfig>(() =>
    loadGuardrailConfig('guest')
  );

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [isChatLoading, setIsChatLoading] = useState(false);
  const [isSyncingScanner, setIsSyncingScanner] = useState(false);
  const syncedScannerTfsRef = useRef<Set<Timeframe>>(new Set());
  const [customTradePlan, setCustomTradePlan] = useState<ChartTradePlan | null>(null);
  const [chartSyncRevision, setChartSyncRevision] = useState(0);
  const [liveTicksSinceSpike, setLiveTicksSinceSpike] = useState<
    Record<string, number>
  >({});
  const [backtestPreset, setBacktestPreset] = useState<{
    pair: PairSymbol;
    timeframe: Timeframe;
    strategyStyle: AgentStrategyStyle;
    revision: number;
  } | null>(null);

  // Subscribe to Firebase Authentication state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setAuthReady(true);
      if (user) {
        setIsGuestMode(false);
        setIsSignInModalOpen(false);
        setAuthError(null);
      }
    });
    return unsubscribe;
  }, []);

  // Load authenticated user's Firestore trading account after Auth is ready
  useEffect(() => {
    if (!authReady || !currentUser) return;
    let cancelled = false;
    setIsSyncingAccount(true);

    ensureUserAccountAndLoadState(currentUser)
      .then((cloudState) => {
        if (!cancelled) {
          setDeskState(cloudState);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAuthError(
            err instanceof Error
              ? err.message
              : 'Failed to load synced account state.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsSyncingAccount(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, currentUser]);

  // Load scoped guardrail config whenever auth user changes
  useEffect(() => {
    const scope = currentUser?.uid ?? 'guest';
    setGuardrailConfig(loadGuardrailConfig(scope));
  }, [currentUser?.uid]);

  const handleUpdateGuardrailConfig = useCallback(
    (next: GuardrailConfig) => {
      setGuardrailConfig(next);
      saveGuardrailConfig(currentUser?.uid ?? 'guest', next);
    },
    [currentUser?.uid]
  );

  // Persist local guest copy when not authenticated
  useEffect(() => {
    if (!currentUser) {
      saveTradingState(deskState);
    }
  }, [deskState, currentUser]);

  // Derive live mid quotes & technical snapshots for every instrument
  const quotes = useMemo(() => {
    const map = {} as Record<PairSymbol, number>;
    for (const pair of PAIR_LIST) {
      const series = candleBook[pair][timeframe];
      map[pair] = series[series.length - 1]?.close ?? PAIR_SPECS[pair].basePrice;
    }
    return map;
  }, [candleBook, timeframe]);

  const snapshots = useMemo(() => {
    const map = {} as Record<PairSymbol, TechnicalSnapshot>;
    for (const pair of PAIR_LIST) {
      map[pair] = computeTechnicalSnapshot(
        candleBook[pair][timeframe],
        PAIR_SPECS[pair]
      );
    }
    return map;
  }, [candleBook, timeframe]);

  const portfolio = useMemo(
    () =>
      computePortfolioMetrics(
        deskState.balance,
        deskState.positions,
        deskState.closedTrades,
        quotes
      ),
    [deskState.balance, deskState.positions, deskState.closedTrades, quotes]
  );

  const drawdownStatus = useMemo(
    () =>
      computeDailyDrawdownStatus({
        balance: deskState.balance,
        unrealizedPnl: portfolio.unrealizedPnl,
        closedTrades: deskState.closedTrades,
        guardrailConfig,
      }),
    [
      deskState.balance,
      portfolio.unrealizedPnl,
      deskState.closedTrades,
      guardrailConfig,
    ]
  );

  const quotesRef = useRef(quotes);
  quotesRef.current = quotes;

  // Fetch real Spot FX historical OHLC candles on mount, timeframe switch, or manual sync
  useEffect(() => {
    let cancelled = false;
    setFxFeedStatus('connecting');

    fetch(`/api/market/fx?timeframe=${encodeURIComponent(timeframe)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data?.ok || !data.candlesByPair) {
          throw new Error(data?.error || 'FX feed unavailable');
        }
        if (cancelled) return;
        setCandleBook((prev) => {
          const next = { ...prev };
          for (const pair of FOREX_LIST) {
            const realSeries = data.candlesByPair[pair];
            if (Array.isArray(realSeries) && realSeries.length > 0) {
              next[pair] = {
                ...prev[pair],
                [timeframe]: realSeries,
              };
            }
          }
          return next;
        });
        setFxFeedSource(
          typeof data.source === 'string' && data.source.includes('Frankfurter')
            ? 'ECB Spot'
            : 'Yahoo Live'
        );
        setFxFeedStatus('live');
      })
      .catch(() => {
        if (!cancelled) {
          setFxFeedStatus('fallback');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [timeframe, fxRefreshNonce]);

  // Poll real live Spot FX quotes every 5 seconds while live feed is running
  useEffect(() => {
    if (!isLiveFeedRunning) return;
    let cancelled = false;

    const pollQuotes = async () => {
      try {
        const res = await fetch('/api/market/fx/quotes');
        const data = await res.json();
        if (!res.ok || !data?.ok || !data.quotes || cancelled) return;
        const nowSec = Math.floor(Date.now() / 1000);
        setCandleBook((prev) => {
          const next = { ...prev };
          for (const pair of FOREX_LIST) {
            const liveMid = Number(data.quotes[pair]);
            if (!Number.isFinite(liveMid) || liveMid <= 0) continue;
            next[pair] = {
              ...prev[pair],
              [timeframe]: applyExternalTick(
                prev[pair][timeframe],
                PAIR_SPECS[pair],
                timeframe,
                liveMid,
                nowSec
              ),
            };
          }
          return next;
        });
        setFxFeedSource(
          typeof data.source === 'string' && data.source.includes('Frankfurter')
            ? 'ECB Spot'
            : 'Yahoo Live'
        );
        setFxFeedStatus('live');
      } catch {
        // Leave existing state intact; next poll or fallback handles connectivity
      }
    };

    const timer = window.setInterval(pollQuotes, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isLiveFeedRunning, timeframe]);

  // Simulated fallback tick engine (ONLY drives instruments whose live real feed is offline/paused)
  useEffect(() => {
    if (!isLiveFeedRunning) return;
    const timer = window.setInterval(() => {
      setCandleBook((prev) => {
        const next = { ...prev };
        let mutated = false;

        for (const pair of PAIR_LIST) {
          const spec = PAIR_SPECS[pair];
          if (spec.category === 'forex' && fxFeedStatus === 'live') {
            continue;
          }
          if (
            spec.category === 'synthetic' &&
            derivFeedMode === 'deriv-ws' &&
            (derivWsStatus === 'connected' || derivRelayLive)
          ) {
            continue;
          }
          mutated = true;
          const r = Math.random();
          const updatedActiveTf = advanceCandleSeries(
            prev[pair][timeframe],
            spec,
            timeframe,
            r
          );
          next[pair] = {
            ...prev[pair],
            [timeframe]: updatedActiveTf,
          };
        }

        return mutated ? next : prev;
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [
    isLiveFeedRunning,
    timeframe,
    fxFeedStatus,
    derivFeedMode,
    derivWsStatus,
    derivRelayLive,
  ]);

  // Hydrate real Deriv Synthetic candles via server relay & fallback polling if direct browser WS is blocked
  useEffect(() => {
    if (derivFeedMode !== 'deriv-ws') {
      setDerivRelayLive(false);
      return;
    }
    let cancelled = false;

    fetch(`/api/market/deriv?timeframe=${encodeURIComponent(timeframe)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data?.ok || !data.candlesByPair || cancelled) return;
        setCandleBook((prev) => {
          const next = { ...prev };
          for (const sym of SYNTHETIC_LIST) {
            const realSeries = data.candlesByPair[sym];
            if (Array.isArray(realSeries) && realSeries.length > 0) {
              next[sym] = {
                ...prev[sym],
                [timeframe]: realSeries,
              };
            }
          }
          return next;
        });
        setDerivRelayLive(true);
      })
      .catch(() => {
        // Direct browser WS or sim fallback handles state
      });

    return () => {
      cancelled = true;
    };
  }, [derivFeedMode, timeframe, derivRefreshNonce]);

  useEffect(() => {
    if (
      derivFeedMode !== 'deriv-ws' ||
      !isLiveFeedRunning ||
      derivWsStatus === 'connected'
    ) {
      return;
    }
    let cancelled = false;

    const pollDerivQuotes = async () => {
      try {
        const res = await fetch('/api/market/deriv/quotes');
        const data = await res.json();
        if (!res.ok || !data?.ok || !data.quotes || cancelled) return;
        const nowSec = Math.floor(Date.now() / 1000);
        setCandleBook((prev) => {
          const next = { ...prev };
          for (const sym of SYNTHETIC_LIST) {
            const liveQuote = Number(data.quotes[sym]);
            if (!Number.isFinite(liveQuote) || liveQuote <= 0) continue;
            next[sym] = {
              ...prev[sym],
              [timeframe]: applyExternalTick(
                prev[sym][timeframe],
                PAIR_SPECS[sym],
                timeframe,
                liveQuote,
                nowSec
              ),
            };
          }
          return next;
        });
        setDerivRelayLive(true);
      } catch {
        if (!cancelled) setDerivRelayLive(false);
      }
    };

    const timer = window.setInterval(pollDerivQuotes, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [derivFeedMode, isLiveFeedRunning, derivWsStatus, timeframe]);

  // Real Deriv Public WebSocket feed (historical OHLC candles + live tick stream) for Synthetic Indices
  useEffect(() => {
    if (derivFeedMode !== 'deriv-ws' || !isLiveFeedRunning) {
      setDerivWsStatus('idle');
      return;
    }

    let ws: WebSocket | null = null;
    let pingTimer: number | null = null;
    let closedByCleanup = false;
    setDerivWsStatus('connecting');

    try {
      ws = new WebSocket('wss://api.derivws.com/trading/v1/options/ws/public');
      const granularity = TIMEFRAME_SECONDS[timeframe];

      ws.onopen = () => {
        if (closedByCleanup || !ws) return;
        setDerivWsStatus('connected');
        for (const sym of SYNTHETIC_LIST) {
          const derivCode = PAIR_SPECS[sym].derivSymbol;
          if (derivCode) {
            ws.send(
              JSON.stringify({
                ticks_history: derivCode,
                adjust_start_time: 1,
                count: 96,
                end: 'latest',
                granularity,
                style: 'candles',
              })
            );
            ws.send(JSON.stringify({ ticks: derivCode, subscribe: 1 }));
          }
        }
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ ping: 1 }));
          }
        }, 30_000);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data));
          if (payload.error) {
            return;
          }
          if (payload.msg_type === 'candles' && Array.isArray(payload.candles)) {
            const symbolCode = payload.echo_req?.ticks_history;
            const matchedPair = SYNTHETIC_LIST.find(
              (s) => PAIR_SPECS[s].derivSymbol === symbolCode
            );
            if (!matchedPair) return;
            const spec = PAIR_SPECS[matchedPair];
            const parsedCandles = parseDerivCandlesResponse(
              payload.candles,
              spec.decimals
            );
            if (parsedCandles.length > 0) {
              setCandleBook((prev) => ({
                ...prev,
                [matchedPair]: {
                  ...prev[matchedPair],
                  [timeframe]: parsedCandles,
                },
              }));
            }
          }
          if (payload.tick?.symbol && payload.tick.quote !== undefined) {
            const matchedPair = SYNTHETIC_LIST.find(
              (s) => PAIR_SPECS[s].derivSymbol === payload.tick.symbol
            );
            if (!matchedPair) return;
            const spec = PAIR_SPECS[matchedPair];
            const quote = Number(payload.tick.quote);
            if (!Number.isFinite(quote) || quote <= 0) return;
            const epoch = Number(payload.tick.epoch || Math.floor(Date.now() / 1000));
            const prevMid = quotesRef.current[matchedPair] ?? spec.basePrice;
            const fam = classifySyntheticFamily(matchedPair);
            if (fam === 'boom' || fam === 'crash') {
              const isSpike =
                (fam === 'boom' && quote - prevMid >= spec.volatility * 0.45) ||
                (fam === 'crash' && prevMid - quote >= spec.volatility * 0.45);
              setLiveTicksSinceSpike((prev) => ({
                ...prev,
                [matchedPair]: isSpike ? 0 : (prev[matchedPair] ?? 0) + 1,
              }));
            }
            setCandleBook((prev) => ({
              ...prev,
              [matchedPair]: {
                ...prev[matchedPair],
                [timeframe]: applyExternalTick(
                  prev[matchedPair][timeframe],
                  spec,
                  timeframe,
                  quote,
                  epoch
                ),
              },
            }));
          }
        } catch {
          // Ignore malformed ws messages
        }
      };

      ws.onerror = () => {
        if (!closedByCleanup) setDerivWsStatus('error');
      };

      ws.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closedByCleanup) setDerivWsStatus('error');
      };
    } catch {
      setDerivWsStatus('error');
    }

    return () => {
      closedByCleanup = true;
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
      }
      if (ws && ws.readyState < WebSocket.CLOSING) {
        ws.close();
      }
    };
  }, [derivFeedMode, isLiveFeedRunning, timeframe, derivRefreshNonce]);

  // Check SL / TP hits whenever quotes update
  const processedStopIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (deskState.positions.length === 0) return;
    const gbpUsd = quotes['GBP/USD'] ?? PAIR_SPECS['GBP/USD'].basePrice;
    const remaining: OpenPosition[] = [];
    const newlyClosed: ClosedTrade[] = [];
    const closedIds: string[] = [];
    let balanceDelta = 0;

    for (const pos of deskState.positions) {
      if (processedStopIdsRef.current.has(pos.id)) continue;
      const spec = PAIR_SPECS[pos.pair];
      const mid = quotes[pos.pair] ?? spec.basePrice;
      const { bid, ask } = getBidAsk(mid, spec);
      const trigger = checkStopAndTarget(pos, bid, ask);

      if (trigger) {
        processedStopIdsRef.current.add(pos.id);
        closedIds.push(pos.id);
        const { pnlUsd, pnlPips, markPrice } = calculatePositionPnl(
          pos,
          mid,
          spec,
          gbpUsd
        );
        balanceDelta += pnlUsd;
        newlyClosed.push({
          id: `trd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          pair: pos.pair,
          direction: pos.direction,
          lots: pos.lots,
          entryPrice: pos.entryPrice,
          exitPrice: markPrice,
          stopLoss: pos.stopLoss,
          takeProfit: pos.takeProfit,
          openedAt: pos.openedAt,
          closedAt: Date.now(),
          pnlUsd,
          pnlPips,
          source: pos.source,
          closeReason: trigger,
          thesis: pos.thesis,
        });
      } else {
        remaining.push(pos);
      }
    }

    if (newlyClosed.length === 0) return;
    const nextBalance = Math.max(
      0,
      Number((deskState.balance + balanceDelta).toFixed(2))
    );
    setDeskState((prev) => ({
      ...prev,
      balance: nextBalance,
      positions: prev.positions.filter((p) => !closedIds.includes(p.id)),
      closedTrades: [...newlyClosed, ...prev.closedTrades],
    }));

    if (currentUser && authReady) {
      void persistClosedTradesAndBalance(
        currentUser.uid,
        closedIds,
        newlyClosed,
        nextBalance
      );
    }
  }, [quotes, deskState.positions, deskState.balance, currentUser, authReady]);

  const activeSpec = PAIR_SPECS[activePair];
  const activeCandles = candleBook[activePair][timeframe];
  const activeSnapshot = snapshots[activePair];
  const activeStructure = useMemo(
    () => analyzeMarketStructure(activeCandles, activeSpec),
    [activeCandles, activeSpec]
  );
  const activeSyntheticRegime = useMemo(
    () =>
      analyzeSyntheticRegime(
        activeCandles,
        activeSpec,
        timeframe,
        activeStructure,
        liveTicksSinceSpike[activePair] ?? 0
      ),
    [
      activeCandles,
      activeSpec,
      timeframe,
      activeStructure,
      liveTicksSinceSpike,
      activePair,
    ]
  );
  const activeMid = quotes[activePair];
  const activeSetup = useMemo(
    () =>
      computeStructuralSetup(
        activeSpec,
        activeMid,
        activeSnapshot,
        activeStructure,
        deskState.agentConfig
      ),
    [
      activeSpec,
      activeMid,
      activeSnapshot,
      activeStructure,
      deskState.agentConfig,
    ]
  );
  const activeBidAsk = getBidAsk(activeMid, activeSpec);

  const openPositionsOnActivePair = useMemo(
    () => deskState.positions.filter((p) => p.pair === activePair),
    [deskState.positions, activePair]
  );

  const activeProposal = useMemo(
    () =>
      deskState.proposals.find(
        (p) => p.pair === activePair && !p.dismissed
      ) ?? null,
    [deskState.proposals, activePair]
  );

  useEffect(() => {
    setCustomTradePlan(null);
  }, [activePair]);

  const gbpUsdQuote = quotes['GBP/USD'] ?? PAIR_SPECS['GBP/USD'].basePrice;

  const effectiveTradePlan = useMemo<ChartTradePlan>(() => {
    if (customTradePlan && customTradePlan.pair === activePair) {
      const liveEntry =
        customTradePlan.direction === 'LONG'
          ? activeBidAsk.ask
          : activeBidAsk.bid;
      return {
        ...customTradePlan,
        entryPrice: liveEntry,
      };
    }
    if (
      activeProposal &&
      activeProposal.pair === activePair &&
      activeProposal.action !== 'WAIT' &&
      !activeProposal.executedPositionId
    ) {
      return {
        pair: activePair,
        direction: activeProposal.action,
        entryPrice: activeProposal.entryPrice,
        stopLoss: activeProposal.stopLoss,
        takeProfit: activeProposal.takeProfit,
        lots: activeProposal.suggestedLots,
        isCustom: false,
        slBasis: activeProposal.stopLossBasis,
      };
    }
    const defaultLots = calculateSuggestedLots(
      portfolio.equity,
      deskState.agentConfig.riskPerTradePct,
      activeSetup.entryPrice,
      activeSetup.stopLoss,
      activeSpec,
      gbpUsdQuote
    );
    return {
      pair: activePair,
      direction: activeSetup.direction,
      entryPrice: activeSetup.entryPrice,
      stopLoss: activeSetup.stopLoss,
      takeProfit: activeSetup.takeProfit,
      lots: defaultLots,
      isCustom: false,
      slBasis: activeSetup.stopLossBasis,
    };
  }, [
    customTradePlan,
    activePair,
    activeBidAsk.ask,
    activeBidAsk.bid,
    activeProposal,
    portfolio.equity,
    deskState.agentConfig.riskPerTradePct,
    activeSetup,
    activeSpec,
    gbpUsdQuote,
  ]);

  const handleChartUpdateTradePlan = useCallback(
    (update: {
      direction: TradeDirection;
      stopLoss: number;
      takeProfit: number;
      lots: number;
      slBasis: string;
    }) => {
      const entryPrice =
        update.direction === 'LONG' ? activeBidAsk.ask : activeBidAsk.bid;
      setCustomTradePlan({
        pair: activePair,
        direction: update.direction,
        entryPrice,
        stopLoss: update.stopLoss,
        takeProfit: update.takeProfit,
        lots: update.lots,
        isCustom: true,
        slBasis: update.slBasis,
      });
      setChartSyncRevision((r) => r + 1);
    },
    [activePair, activeBidAsk.ask, activeBidAsk.bid]
  );

  const handleResetTradePlan = useCallback(() => {
    setCustomTradePlan(null);
    setChartSyncRevision((r) => r + 1);
  }, []);

  const handleTicketPlanChange = useCallback(
    (plan: {
      direction: TradeDirection;
      stopLoss: number;
      takeProfit: number;
      lots: number;
      slBasis?: string;
    }) => {
      const entryPrice =
        plan.direction === 'LONG' ? activeBidAsk.ask : activeBidAsk.bid;
      setCustomTradePlan({
        pair: activePair,
        direction: plan.direction,
        entryPrice,
        stopLoss: plan.stopLoss,
        takeProfit: plan.takeProfit,
        lots: plan.lots,
        isCustom: true,
        slBasis: plan.slBasis ?? 'Order Ticket',
      });
    },
    [activePair, activeBidAsk.ask, activeBidAsk.bid]
  );

  const executeNewPosition = useCallback(
    (params: {
      pair: PairSymbol;
      direction: TradeDirection;
      lots: number;
      stopLoss: number | null;
      takeProfit: number | null;
      source: 'AI Agent' | 'Manual';
      thesis?: string;
      proposalId?: string;
      timeframeLabel?: string;
    }): string | null => {
      if (drawdownStatus.isLocked && drawdownStatus.blockReason) {
        return drawdownStatus.blockReason;
      }

      const spec = PAIR_SPECS[params.pair];
      const mid = quotesRef.current[params.pair] ?? spec.basePrice;
      const { bid, ask } = getBidAsk(mid, spec);
      const entryPrice = params.direction === 'LONG' ? ask : bid;

      if (deskState.positions.length >= deskState.agentConfig.maxOpenPositions) {
        return `Maximum open positions (${deskState.agentConfig.maxOpenPositions}) reached. Close a trade or raise the limit in Agent settings.`;
      }

      const marginUsed = calculateRequiredMarginUsd(
        spec,
        params.lots,
        mid,
        deskState.agentConfig.leverage,
        quotesRef.current['EUR/USD'],
        quotesRef.current['GBP/USD'],
        quotesRef.current['AUD/USD']
      );

      if (marginUsed > portfolio.freeMargin) {
        return `Insufficient free margin ($${portfolio.freeMargin.toFixed(2)} available, $${marginUsed.toFixed(2)} required).`;
      }

      const openedAt = Date.now();
      const pairSnap = snapshots[params.pair];
      const pairTrend = pairSnap?.trend ?? 'Ranging';
      const setupAlignment: 'Aligned' | 'Counter-Trend' | 'Neutral' =
        params.source === 'AI Agent'
          ? 'Aligned'
          : pairTrend === 'Ranging'
            ? 'Neutral'
            : (params.direction === 'LONG' && pairTrend === 'Bullish') ||
                (params.direction === 'SHORT' && pairTrend === 'Bearish')
              ? 'Aligned'
              : 'Counter-Trend';

      recordTradeContext(params.pair, openedAt, {
        timeframe: params.timeframeLabel ?? timeframe,
        alignment: setupAlignment,
        strategyStyle: deskState.agentConfig.strategyStyle,
      });

      const resolvedThesis =
        params.source === 'Manual' && setupAlignment === 'Counter-Trend'
          ? `${params.thesis ?? `Manual ${params.direction}`} (Counter-Trend vs ${timeframe} ${pairTrend} bias)`
          : params.source === 'Manual' && setupAlignment === 'Aligned'
            ? `${params.thesis ?? `Manual ${params.direction}`} (Aligned with ${timeframe} ${pairTrend} bias)`
            : params.thesis;

      const newPosId = `pos-${openedAt}-${Math.random().toString(36).slice(2, 6)}`;
      const newPosition: OpenPosition = {
        id: newPosId,
        pair: params.pair,
        direction: params.direction,
        lots: params.lots,
        entryPrice,
        stopLoss: params.stopLoss,
        takeProfit: params.takeProfit,
        openedAt,
        marginUsed,
        source: params.source,
        thesis: resolvedThesis,
      };

      setDeskState((prev) => ({
        ...prev,
        positions: [newPosition, ...prev.positions],
        proposals: params.proposalId
          ? prev.proposals.map((prop) =>
              prop.id === params.proposalId
                ? { ...prop, executedPositionId: newPosId }
                : prop
            )
          : prev.proposals,
      }));

      if (currentUser && authReady) {
        void persistNewPosition(currentUser.uid, newPosition, params.proposalId);
      }

      return null;
    },
    [
      drawdownStatus.isLocked,
      drawdownStatus.blockReason,
      deskState.positions.length,
      deskState.agentConfig.maxOpenPositions,
      deskState.agentConfig.leverage,
      deskState.agentConfig.strategyStyle,
      portfolio.freeMargin,
      snapshots,
      timeframe,
      currentUser,
      authReady,
    ]
  );

  const handleClosePosition = useCallback(
    (positionId: string) => {
      const target = deskState.positions.find((p) => p.id === positionId);
      if (!target) return;
      const spec = PAIR_SPECS[target.pair];
      const mid = quotesRef.current[target.pair] ?? spec.basePrice;
      const gbpUsd =
        quotesRef.current['GBP/USD'] ?? PAIR_SPECS['GBP/USD'].basePrice;
      const { pnlUsd, pnlPips, markPrice } = calculatePositionPnl(
        target,
        mid,
        spec,
        gbpUsd
      );

      const closedRecord: ClosedTrade = {
        id: `trd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        pair: target.pair,
        direction: target.direction,
        lots: target.lots,
        entryPrice: target.entryPrice,
        exitPrice: markPrice,
        stopLoss: target.stopLoss,
        takeProfit: target.takeProfit,
        openedAt: target.openedAt,
        closedAt: Date.now(),
        pnlUsd,
        pnlPips,
        source: target.source,
        closeReason: 'Manual Close',
        thesis: target.thesis,
      };

      const nextBalance = Math.max(
        0,
        Number((deskState.balance + pnlUsd).toFixed(2))
      );

      setDeskState((prev) => ({
        ...prev,
        balance: nextBalance,
        positions: prev.positions.filter((p) => p.id !== positionId),
        closedTrades: [closedRecord, ...prev.closedTrades],
      }));

      if (currentUser && authReady) {
        void persistClosedTradesAndBalance(
          currentUser.uid,
          [positionId],
          [closedRecord],
          nextBalance
        );
      }
    },
    [deskState.positions, deskState.balance, currentUser, authReady]
  );

  const handleSyncScannerTimeframes = useCallback(
    async (htf: Timeframe, ltf: Timeframe) => {
      const targets = Array.from(new Set<Timeframe>([htf, ltf]));
      setIsSyncingScanner(true);
      try {
        await Promise.all(
          targets.map(async (tf) => {
            syncedScannerTfsRef.current.add(tf);
            const [fxRes, derivRes] = await Promise.allSettled([
              fetch(`/api/market/fx?timeframe=${encodeURIComponent(tf)}`).then(
                (r) => r.json()
              ),
              derivFeedMode === 'deriv-ws'
                ? fetch(
                    `/api/market/deriv?timeframe=${encodeURIComponent(tf)}`
                  ).then((r) => r.json())
                : Promise.resolve(null),
            ]);

            setCandleBook((prev) => {
              const next = { ...prev };
              if (
                fxRes.status === 'fulfilled' &&
                fxRes.value?.ok &&
                fxRes.value.candlesByPair
              ) {
                for (const pair of FOREX_LIST) {
                  const series = fxRes.value.candlesByPair[pair];
                  if (Array.isArray(series) && series.length > 0) {
                    next[pair] = { ...next[pair], [tf]: series };
                  }
                }
              }
              if (
                derivRes.status === 'fulfilled' &&
                derivRes.value?.ok &&
                derivRes.value.candlesByPair
              ) {
                for (const sym of SYNTHETIC_LIST) {
                  const series = derivRes.value.candlesByPair[sym];
                  if (Array.isArray(series) && series.length > 0) {
                    next[sym] = { ...next[sym], [tf]: series };
                  }
                }
              }
              return next;
            });
          })
        );
      } finally {
        setIsSyncingScanner(false);
      }
    },
    [derivFeedMode]
  );

  useEffect(() => {
    if (section !== 'scanner') return;
    if (
      !syncedScannerTfsRef.current.has('4H') ||
      !syncedScannerTfsRef.current.has('15m')
    ) {
      void handleSyncScannerTimeframes('4H', '15m');
    }
  }, [section, handleSyncScannerTimeframes]);

  const handleRunAnalysis = useCallback(
    async (pairOverride?: PairSymbol, tfOverride?: Timeframe) => {
      if (isAnalyzing) return;
      const targetPair =
        typeof pairOverride === 'string' ? pairOverride : activePair;
      const targetTf = typeof tfOverride === 'string' ? tfOverride : timeframe;

      if (typeof pairOverride === 'string') setActivePair(pairOverride);
      if (typeof tfOverride === 'string') setTimeframe(tfOverride);

      setSection('desk');
      setIsAnalyzing(true);
      setAnalyzeError(null);

      const spec = PAIR_SPECS[targetPair];
      const candles = candleBook[targetPair][targetTf];
      const snap = computeTechnicalSnapshot(candles, spec);
      const struct = analyzeMarketStructure(candles, spec);
      const synRegime = analyzeSyntheticRegime(
        candles,
        spec,
        targetTf,
        struct,
        liveTicksSinceSpike[targetPair] ?? 0
      );
      const formatRegimeNote = (r: SyntheticRegimeAnalysis | null): string | undefined => {
        if (!r) return undefined;
        if (r.boomCrash) {
          return `Boom/Crash Regime (${r.boomCrash.status}): ${r.boomCrash.ticksSinceLastSpike}/${r.boomCrash.cadenceTicks} ticks since last ${r.boomCrash.spikeDirection} impulse (${r.boomCrash.rawExhaustionPct}% exhaustion); ${r.boomCrash.edgeNote}`;
        }
        if (r.rangeBreak) {
          return `Range ${r.rangeBreak.cadenceTicks} Regime (${r.rangeBreak.status}): channel ${r.rangeBreak.lowerBound}–${r.rangeBreak.upperBound}, position ${r.rangeBreak.positionPct}%, ${r.rangeBreak.boundaryTouches} boundary touches, ${r.rangeBreak.breakoutPressurePct}% breakout pressure.`;
        }
        return r.general ? `${r.general.status}: ${r.general.edgeNote}` : undefined;
      };
      const mid = candles[candles.length - 1]?.close ?? quotes[targetPair];
      const { bid, ask } = getBidAsk(mid, spec);

    try {
      const res = await fetch('/api/agent/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pair: targetPair,
          category: spec.category,
          brokerLabel: spec.brokerLabel,
          timeframe: targetTf,
          bid,
          ask,
          decimals: spec.decimals,
          pipSize: spec.pipSize,
          technicals: snap,
          structure: {
            marketStructure: struct.marketStructure,
            liquiditySweep: struct.liquiditySweep,
            swingHigh: struct.swingHigh,
            swingLow: struct.swingLow,
            orderBlocks: struct.orderBlocks,
            fairValueGaps: struct.fairValueGaps,
            patterns: struct.patterns,
            priceActionStopLong: struct.priceActionStopLong,
            priceActionStopShort: struct.priceActionStopShort,
            smcStopLong: struct.smcStopLong,
            smcStopShort: struct.smcStopShort,
          },
          syntheticRegimeNote: formatRegimeNote(synRegime),
          recentCandles: candles.slice(-16),
          agentConfig: deskState.agentConfig,
          openPositionsCount: deskState.positions.length,
          accountEquity: portfolio.equity,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setAnalyzeError(data.error || 'Failed to generate AI trade analysis.');
        setIsAnalyzing(false);
        return;
      }

      const direction: TradeDirection =
        data.action === 'SHORT' ? 'SHORT' : 'LONG';
      const entry = Number(data.entryPrice);
      const sl = Number(data.stopLoss);
      const tp = Number(data.takeProfit);
      const gbpUsd = quotes['GBP/USD'] ?? PAIR_SPECS['GBP/USD'].basePrice;

      const suggestedLots =
        data.action === 'WAIT'
          ? 0
          : calculateSuggestedLots(
              portfolio.equity,
              deskState.agentConfig.riskPerTradePct,
              entry,
              sl,
              spec,
              gbpUsd
            );

      const rr =
        data.action === 'WAIT'
          ? 0
          : calculateRiskReward(direction, entry, sl, tp);

      let riskUsd = 0;
      let rewardUsd = 0;
      if (spec.category === 'synthetic') {
        riskUsd = Number(
          (Math.abs(entry - sl) * spec.contractMultiplier * suggestedLots).toFixed(2)
        );
        rewardUsd = Number(
          (Math.abs(tp - entry) * spec.contractMultiplier * suggestedLots).toFixed(2)
        );
      } else {
        const pipVal = pipValuePerStandardLotUsd(spec, entry, gbpUsd);
        const slPips = Math.abs(entry - sl) / spec.pipSize;
        const tpPips = Math.abs(tp - entry) / spec.pipSize;
        riskUsd = Number((slPips * pipVal * suggestedLots).toFixed(2));
        rewardUsd = Number((tpPips * pipVal * suggestedLots).toFixed(2));
      }

      const proposal: AgentProposal = {
        id: `prop-${Date.now()}`,
        timestamp: Date.now(),
        pair: targetPair,
        timeframe: targetTf,
        strategyUsed: deskState.agentConfig.strategyStyle,
        action: data.action,
        confidence: data.confidence,
        entryPrice: entry,
        stopLoss: sl,
        takeProfit: tp,
        suggestedLots,
        riskReward: rr,
        riskUsd,
        rewardUsd,
        entryBasis: data.entryBasis ?? deskState.agentConfig.strategyStyle,
        stopLossBasis: data.stopLossBasis ?? 'Structural invalidation',
        summary: data.summary,
        technicalDrivers: data.technicalDrivers ?? [],
        macroDrivers: data.macroDrivers ?? [],
        invalidationRule: data.invalidationRule ?? '',
      };

      const agentScanMsg: ChatMessage = {
        id: `msg-scan-${Date.now()}`,
        role: 'agent',
        text: `${targetPair} (${targetTf} · ${proposal.strategyUsed}) scan: ${proposal.action} · ${proposal.confidence} conviction. ${proposal.summary}`,
        timestamp: Date.now(),
        proposalId: proposal.id,
      };

      setDeskState((prev) => ({
        ...prev,
        proposals: [proposal, ...prev.proposals.slice(0, 24)],
        chatMessages: [...prev.chatMessages, agentScanMsg],
      }));

      if (
        deskState.agentConfig.autoExecuteHighConviction &&
        proposal.confidence === 'High' &&
        proposal.action !== 'WAIT'
      ) {
        if (currentUser && authReady) {
          await persistNewProposalAndMessage(currentUser.uid, proposal, agentScanMsg);
        }
        executeNewPosition({
          pair: proposal.pair,
          direction: proposal.action,
          lots: proposal.suggestedLots,
          stopLoss: proposal.stopLoss,
          takeProfit: proposal.takeProfit,
          source: 'AI Agent',
          thesis: proposal.summary,
          proposalId: proposal.id,
          timeframeLabel: proposal.timeframe,
        });
      } else if (currentUser && authReady) {
        void persistNewProposalAndMessage(currentUser.uid, proposal, agentScanMsg);
      }
    } catch {
      setAnalyzeError(
        'Network error reaching the AI analysis server. Verify the server is running and try again.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  }, [
    isAnalyzing,
    activePair,
    timeframe,
    candleBook,
    snapshots,
    quotes,
    deskState.agentConfig,
    deskState.positions.length,
    portfolio.equity,
    executeNewPosition,
    currentUser,
    authReady,
  ]);

  const handleExecuteProposal = useCallback(
    (proposal: AgentProposal) => {
      if (proposal.action === 'WAIT' || proposal.executedPositionId) return;
      const err = executeNewPosition({
        pair: proposal.pair,
        direction: proposal.action,
        lots: proposal.suggestedLots,
        stopLoss: proposal.stopLoss,
        takeProfit: proposal.takeProfit,
        source: 'AI Agent',
        thesis: proposal.summary,
        proposalId: proposal.id,
        timeframeLabel: proposal.timeframe,
      });
      if (err) {
        setAnalyzeError(err);
      } else {
        setAnalyzeError(null);
      }
    },
    [executeNewPosition]
  );

  const handleDismissProposal = useCallback(
    (proposalId: string) => {
      setDeskState((prev) => ({
        ...prev,
        proposals: prev.proposals.map((p) =>
          p.id === proposalId ? { ...p, dismissed: true } : p
        ),
      }));
      if (currentUser && authReady) {
        void persistDismissProposal(currentUser.uid, proposalId);
      }
    },
    [currentUser, authReady]
  );

  const handleSendChat = useCallback(
    async (text: string) => {
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        role: 'user',
        text,
        timestamp: Date.now(),
      };

      setDeskState((prev) => ({
        ...prev,
        chatMessages: [...prev.chatMessages, userMsg],
      }));
      if (currentUser && authReady) {
        void persistChatMessage(currentUser.uid, userMsg);
      }
      setIsChatLoading(true);

      try {
        const res = await fetch('/api/agent/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
            history: deskState.chatMessages.slice(-6).map((m) => ({
              role: m.role,
              text: m.text,
            })),
            activePair,
            category: activeSpec.category,
            brokerLabel: activeSpec.brokerLabel,
            timeframe,
            marketContext: {
              bid: activeBidAsk.bid,
              ask: activeBidAsk.ask,
              ema20: activeSnapshot.ema20,
              ema50: activeSnapshot.ema50,
              rsi14: activeSnapshot.rsi14,
              atr14: activeSnapshot.atr14,
              trend: activeSnapshot.trend,
              support: activeSnapshot.support,
              resistance: activeSnapshot.resistance,
              marketStructure: activeStructure.marketStructure,
              liquiditySweep: activeStructure.liquiditySweep,
              latestPattern: activeStructure.latestPattern?.name ?? 'None',
              syntheticRegimeNote: activeSyntheticRegime?.boomCrash
                ? `${activeSyntheticRegime.boomCrash.status} (${activeSyntheticRegime.boomCrash.ticksSinceLastSpike}/${activeSyntheticRegime.boomCrash.cadenceTicks} ticks, ${activeSyntheticRegime.boomCrash.rawExhaustionPct}% exhaustion)`
                : activeSyntheticRegime?.rangeBreak
                  ? `${activeSyntheticRegime.rangeBreak.status} (channel ${activeSyntheticRegime.rangeBreak.lowerBound}–${activeSyntheticRegime.rangeBreak.upperBound}, ${activeSyntheticRegime.rangeBreak.breakoutPressurePct}% pressure)`
                  : activeSyntheticRegime?.general?.edgeNote,
            },
            agentConfig: deskState.agentConfig,
            portfolioMetrics: {
              equity: portfolio.equity,
              balance: portfolio.balance,
              unrealizedPnl: portfolio.unrealizedPnl,
              openCount: deskState.positions.length,
            },
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          setDeskState((prev) => ({
            ...prev,
            chatMessages: [
              ...prev.chatMessages,
              {
                id: `msg-err-${Date.now()}`,
                role: 'agent',
                text: data.error || 'Unable to process request.',
                timestamp: Date.now(),
                isError: true,
              },
            ],
          }));
          return;
        }

        const agentReplyMsg: ChatMessage = {
          id: `msg-a-${Date.now()}`,
          role: 'agent',
          text: data.reply,
          timestamp: Date.now(),
          sources: Array.isArray(data.sources) ? data.sources : [],
        };

        setDeskState((prev) => ({
          ...prev,
          chatMessages: [...prev.chatMessages, agentReplyMsg],
        }));
        if (currentUser && authReady) {
          void persistChatMessage(currentUser.uid, agentReplyMsg);
        }
      } catch {
        setDeskState((prev) => ({
          ...prev,
          chatMessages: [
            ...prev.chatMessages,
            {
              id: `msg-err-${Date.now()}`,
              role: 'agent',
              text: 'Network error reaching the AI agent endpoint.',
              timestamp: Date.now(),
              isError: true,
            },
          ],
        }));
      } finally {
        setIsChatLoading(false);
      }
    },
    [
      deskState.chatMessages,
      deskState.agentConfig,
      deskState.positions.length,
      activePair,
      activeSpec.category,
      activeSpec.brokerLabel,
      timeframe,
      activeBidAsk,
      activeSnapshot,
      activeStructure,
      portfolio,
      currentUser,
      authReady,
    ]
  );

  const handleUpdateConfig = useCallback(
    (nextConfig: AgentConfig) => {
      setDeskState((prev) => ({
        ...prev,
        agentConfig: nextConfig,
      }));
      if (currentUser && authReady) {
        void persistAccountConfig(currentUser.uid, nextConfig);
      }
    },
    [currentUser, authReady]
  );

  const handleChangeStrategy = useCallback(
    (strategyStyle: AgentStrategyStyle) => {
      const nextConfig: AgentConfig = {
        ...deskState.agentConfig,
        strategyStyle,
      };
      setDeskState((prev) => ({
        ...prev,
        agentConfig: nextConfig,
      }));
      if (currentUser && authReady) {
        void persistAccountConfig(currentUser.uid, nextConfig);
      }
    },
    [deskState.agentConfig, currentUser, authReady]
  );

  const handleUpdatePaperBalance = useCallback(
    (mode: PaperBalanceAdjustmentMode, amount: number): string | null => {
      const result = computeUpdatedPaperBalance({
        currentBalance: deskState.balance,
        mode,
        amount,
        usedMargin: portfolio.usedMargin,
        unrealizedPnl: portfolio.unrealizedPnl,
      });
      if (!result.ok) {
        return result.error;
      }
      setDeskState((prev) => ({
        ...prev,
        balance: result.nextBalance,
      }));
      if (currentUser && authReady) {
        void persistAccountBalance(currentUser.uid, result.nextBalance);
      }
      return null;
    },
    [
      deskState.balance,
      portfolio.usedMargin,
      portfolio.unrealizedPnl,
      currentUser,
      authReady,
    ]
  );

  const handleResetAccount = useCallback(
    (startingBalance?: number) => {
      const fresh = resetTradingState(startingBalance);
      setDeskState(fresh);
      setAnalyzeError(null);
      if (currentUser && authReady) {
        void persistAccountReset(currentUser.uid, fresh);
      }
    },
    [currentUser, authReady]
  );

  const handleGoogleSignIn = useCallback(async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
      if (message.includes('auth/popup-closed-by-user')) {
        setAuthError('Sign-in window was closed before completing authentication.');
      } else if (message.includes('auth/popup-blocked')) {
        setAuthError('Popup was blocked by the browser. Allow popups for this site and try again.');
      } else {
        setAuthError(message);
      }
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOutAccount();
      setIsGuestMode(false);
      setDeskState(loadTradingState());
      setSection('desk');
    } catch {
      setAuthError('Unable to sign out. Please try again.');
    }
  }, []);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-300 flex items-center justify-center p-6">
        <div className="text-sm font-medium tracking-wide">
          Initializing Studio FX...
        </div>
      </div>
    );
  }

  if (!currentUser && !isGuestMode) {
    return (
      <AuthGate
        onSignInGoogle={handleGoogleSignIn}
        onContinueGuest={() => {
          setAuthError(null);
          setIsGuestMode(true);
        }}
        isSigningIn={isSigningIn}
        authError={authError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      <TopBar
        activeSection={section}
        onSelectSection={setSection}
        onAnalyzePair={() => void handleRunAnalysis()}
        isAnalyzing={isAnalyzing}
        openCount={deskState.positions.length}
        user={
          currentUser
            ? {
                displayName: currentUser.displayName,
                email: currentUser.email,
                photoURL: currentUser.photoURL,
              }
            : null
        }
        isSyncingAccount={isSyncingAccount}
        onOpenSignIn={() => {
          setAuthError(null);
          setIsSignInModalOpen(true);
        }}
        onSignOut={handleSignOut}
      />

      {isSignInModalOpen && !currentUser && (
        <AuthGate
          isModal
          onSignInGoogle={handleGoogleSignIn}
          onContinueGuest={() => setIsSignInModalOpen(false)}
          onCloseModal={() => setIsSignInModalOpen(false)}
          isSigningIn={isSigningIn}
          authError={authError}
        />
      )}

      <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6">
        {section === 'desk' && (
          <div className="flex flex-col lg:flex-row gap-4 items-start">
            <WatchlistSidebar
              activePair={activePair}
              onSelectPair={setActivePair}
              quotes={quotes}
              snapshots={snapshots}
              portfolio={portfolio}
              agentConfig={deskState.agentConfig}
              isLiveFeedRunning={isLiveFeedRunning}
              onToggleLiveFeed={() => setIsLiveFeedRunning((v) => !v)}
              fxFeedStatus={fxFeedStatus}
              fxFeedSource={fxFeedSource}
              onRefreshFxFeed={() => setFxRefreshNonce((n) => n + 1)}
              derivFeedMode={derivFeedMode}
              derivWsStatus={derivWsStatus}
              derivRelayLive={derivRelayLive}
              onToggleDerivFeed={() => {
                if (derivFeedMode === 'deriv-ws' && derivWsStatus === 'error' && !derivRelayLive) {
                  setDerivRefreshNonce((n) => n + 1);
                  return;
                }
                setDerivFeedMode((m) =>
                  m === 'simulated' ? 'deriv-ws' : 'simulated'
                );
              }}
              onUpdatePaperBalance={handleUpdatePaperBalance}
            />

            <div className="order-1 lg:order-2 flex-1 min-w-0 w-full space-y-4">
              {/* Compact Mobile Instrument Switcher */}
              <div
                role="group"
                aria-label="Mobile instrument switcher"
                className="flex lg:hidden items-center gap-1.5 overflow-x-auto pb-1"
              >
                {PAIR_LIST.map((symbol) => {
                  const selected = symbol === activePair;
                  return (
                    <button
                      key={symbol}
                      type="button"
                      onClick={() => setActivePair(symbol)}
                      aria-pressed={selected}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                        selected
                          ? 'border-blue-500/60 bg-blue-600/15 text-blue-300'
                          : 'border-slate-800 bg-[#111827] text-slate-300'
                      }`}
                    >
                      {symbol}
                    </button>
                  );
                })}
              </div>

              <CandlestickChart
                candles={activeCandles}
                spec={activeSpec}
                timeframe={timeframe}
                onSelectTimeframe={setTimeframe}
                technicals={activeSnapshot}
                structure={activeStructure}
                structuralSetup={activeSetup}
                syntheticRegime={activeSyntheticRegime}
                activeProposal={activeProposal}
                openPositionsOnPair={openPositionsOnActivePair}
                tradePlan={effectiveTradePlan}
                accountEquity={portfolio.equity}
                riskPerTradePct={deskState.agentConfig.riskPerTradePct}
                gbpUsdRate={gbpUsdQuote}
                onUpdateTradePlan={handleChartUpdateTradePlan}
                onResetTradePlan={handleResetTradePlan}
                feedLabel={
                  activeSpec.category === 'forex'
                    ? fxFeedStatus === 'live'
                      ? `${fxFeedSource} OHLC`
                      : fxFeedStatus === 'connecting'
                        ? 'Connecting FX Feed...'
                        : 'Simulated FX Fallback'
                    : derivFeedMode === 'deriv-ws' && derivWsStatus === 'connected'
                      ? 'Deriv Live WS'
                      : derivFeedMode === 'deriv-ws' && derivRelayLive
                        ? 'Deriv Live Relay'
                        : derivFeedMode === 'deriv-ws' && derivWsStatus === 'connecting'
                          ? 'Connecting Deriv WS...'
                          : 'Simulated Fallback'
                }
                isRealFeed={
                  activeSpec.category === 'forex'
                    ? fxFeedStatus === 'live'
                    : derivFeedMode === 'deriv-ws' &&
                      (derivWsStatus === 'connected' || derivRelayLive)
                }
              />

              <PositionsView
                positions={deskState.positions}
                quotes={quotes}
                portfolio={portfolio}
                onClosePosition={handleClosePosition}
                onSelectPair={setActivePair}
                compact
              />
            </div>

            <div className="order-2 lg:order-3 w-full xl:w-[376px] shrink-0">
              <AgentPanel
                spec={activeSpec}
                timeframe={timeframe}
                midPrice={activeMid}
                technicals={activeSnapshot}
                structure={activeStructure}
                structuralSetup={activeSetup}
                agentConfig={deskState.agentConfig}
                onChangeStrategy={handleChangeStrategy}
                accountEquity={portfolio.equity}
                freeMargin={portfolio.freeMargin}
                activeProposal={activeProposal}
                isAnalyzing={isAnalyzing}
                analyzeError={analyzeError}
                onRunAnalysis={handleRunAnalysis}
                onExecuteProposal={handleExecuteProposal}
                onDismissProposal={handleDismissProposal}
                onPlaceManualOrder={({ direction, lots, stopLoss, takeProfit }) =>
                  executeNewPosition({
                    pair: activePair,
                    direction,
                    lots,
                    stopLoss,
                    takeProfit,
                    source: 'Manual',
                    thesis: `Manual ${direction} (${deskState.agentConfig.strategyStyle}) on ${timeframe} chart.`,
                  })
                }
                syncedPlan={{
                  pair: effectiveTradePlan.pair,
                  direction: effectiveTradePlan.direction,
                  stopLoss: effectiveTradePlan.stopLoss,
                  takeProfit: effectiveTradePlan.takeProfit,
                  lots: effectiveTradePlan.lots,
                  revision: chartSyncRevision,
                }}
                gbpUsdRate={gbpUsdQuote}
                onTicketPlanChange={handleTicketPlanChange}
                chatMessages={deskState.chatMessages}
                isChatLoading={isChatLoading}
                onSendChat={handleSendChat}
                drawdownStatus={drawdownStatus}
                onOpenJournal={() => setSection('journal')}
              />
            </div>
          </div>
        )}

        {section === 'scanner' && (
          <ScannerView
            candleBook={candleBook}
            agentConfig={deskState.agentConfig}
            accountEquity={portfolio.equity}
            gbpUsdRate={gbpUsdQuote}
            isSyncingTimeframes={isSyncingScanner}
            onSyncTimeframes={(htf, ltf) => {
              void handleSyncScannerTimeframes(htf, ltf);
            }}
            onOpenChart={(pair, tf) => {
              setActivePair(pair);
              setTimeframe(tf);
              setSection('desk');
            }}
            onAnalyzeSetup={(pair, tf) => {
              void handleRunAnalysis(pair, tf);
            }}
            onOpenBacktest={(pair, tf, strategyStyle) => {
              setBacktestPreset((prev) => ({
                pair,
                timeframe: tf,
                strategyStyle,
                revision: (prev?.revision ?? 0) + 1,
              }));
              setSection('backtest');
            }}
          />
        )}

        {section === 'backtest' && (
          <BacktestView
            candleBook={candleBook}
            activePair={activePair}
            activeTimeframe={timeframe}
            agentConfig={deskState.agentConfig}
            accountEquity={portfolio.equity}
            gbpUsdRate={gbpUsdQuote}
            isSyncingCandles={isSyncingScanner}
            presetSelection={backtestPreset}
            onSyncTimeframe={(tf) => {
              void handleSyncScannerTimeframes(tf, tf);
            }}
            onApplyMandate={({
              strategyStyle,
              riskPerTradePct,
              minRiskReward,
            }) => {
              handleUpdateConfig({
                ...deskState.agentConfig,
                strategyStyle,
                riskPerTradePct,
                minRiskReward,
              });
            }}
            onOpenDeskChart={(pair, tf) => {
              setActivePair(pair);
              setTimeframe(tf);
              setSection('desk');
            }}
          />
        )}

        {section === 'agent' && (
          <AgentMandateView
            agentConfig={deskState.agentConfig}
            onUpdateConfig={handleUpdateConfig}
            guardrailConfig={guardrailConfig}
            drawdownStatus={drawdownStatus}
            onUpdateGuardrailConfig={handleUpdateGuardrailConfig}
            proposals={deskState.proposals}
            onExecuteProposal={(prop) => {
              handleExecuteProposal(prop);
              setSection('positions');
            }}
          />
        )}

        {section === 'positions' && (
          <PositionsView
            positions={deskState.positions}
            quotes={quotes}
            portfolio={portfolio}
            onClosePosition={handleClosePosition}
            onSelectPair={(pair) => {
              setActivePair(pair);
              setSection('desk');
            }}
          />
        )}

        {section === 'journal' && (
          <JournalView
            closedTrades={deskState.closedTrades}
            portfolio={portfolio}
            agentConfig={deskState.agentConfig}
            proposals={deskState.proposals}
            guardrailConfig={guardrailConfig}
            drawdownStatus={drawdownStatus}
            onUpdateGuardrailConfig={handleUpdateGuardrailConfig}
            onResetAccount={handleResetAccount}
            onUpdatePaperBalance={handleUpdatePaperBalance}
          />
        )}
      </main>
    </div>
  );
}
