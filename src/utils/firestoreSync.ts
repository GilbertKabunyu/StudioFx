import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type FieldValue,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AgentConfig,
  AgentProposal,
  ChatMessage,
  ClosedTrade,
  OpenPosition,
} from '../types/trading';
import {
  createInitialSeedState,
  DEFAULT_AGENT_CONFIG,
  type PersistedTradingState,
} from './storage';
import {
  clampText,
  normalizeConfluenceModes,
  sanitizeFirestoreId,
} from './payloadSanitizers';

export interface UserProfileDocPayload {
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  createdAt?: FieldValue;
  updatedAt: FieldValue;
}

export function buildUserProfilePayload(
  user: Pick<User, 'uid' | 'email' | 'displayName' | 'photoURL'>,
  isNew: boolean
): UserProfileDocPayload {
  const base: UserProfileDocPayload = {
    uid: sanitizeFirestoreId(user.uid, 'user'),
    email: clampText(user.email ?? 'trader@studiofx.local', 254),
    displayName: clampText(user.displayName ?? '', 120),
    photoUrl: clampText(user.photoURL ?? '', 512),
    updatedAt: serverTimestamp(),
  };
  if (isNew) {
    base.createdAt = serverTimestamp();
  }
  return base;
}

export function buildTradingAccountPayload(
  uid: string,
  balance: number,
  config: AgentConfig,
  isNew: boolean
) {
  const clampedBalance = Math.min(1_000_000_000, Math.max(0, Number(balance.toFixed(2))));
  const payload: Record<string, unknown> = {
    balance: clampedBalance,
    strategyStyle: config.strategyStyle,
    confluenceModes: normalizeConfluenceModes(config.confluenceModes),
    riskPerTradePct: Math.min(10, Math.max(0.1, Number(config.riskPerTradePct))),
    minRiskReward: Math.min(20, Math.max(0.5, Number(config.minRiskReward))),
    maxOpenPositions: Math.min(25, Math.max(1, Math.round(config.maxOpenPositions))),
    autoExecuteHighConviction: Boolean(config.autoExecuteHighConviction),
    leverage: Math.min(500, Math.max(1, Math.round(config.leverage))),
    updatedAt: serverTimestamp(),
  };
  if (isNew) {
    payload.ownerId = uid;
    payload.createdAt = serverTimestamp();
  }
  return payload;
}

export function buildOpenPositionPayload(uid: string, pos: OpenPosition) {
  const id = sanitizeFirestoreId(pos.id, 'pos');
  return {
    id,
    ownerId: uid,
    pair: clampText(pos.pair, 24),
    direction: pos.direction,
    lots: Number(pos.lots),
    entryPrice: Number(pos.entryPrice),
    stopLoss:
      pos.stopLoss != null && Number.isFinite(Number(pos.stopLoss)) && Number(pos.stopLoss) > 0 && Number(pos.stopLoss) <= 10_000_000
        ? Number(pos.stopLoss)
        : null,
    takeProfit:
      pos.takeProfit != null && Number.isFinite(Number(pos.takeProfit)) && Number(pos.takeProfit) > 0 && Number(pos.takeProfit) <= 10_000_000
        ? Number(pos.takeProfit)
        : null,
    openedAt: Number(pos.openedAt),
    marginUsed: Math.max(0, Number(pos.marginUsed)),
    source: pos.source,
    thesis: clampText(pos.thesis, 600),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function buildClosedTradePayload(uid: string, trade: ClosedTrade) {
  const id = sanitizeFirestoreId(trade.id, 'trd');
  return {
    id,
    ownerId: uid,
    pair: clampText(trade.pair, 24),
    direction: trade.direction,
    lots: Number(trade.lots),
    entryPrice: Number(trade.entryPrice),
    exitPrice: Number(trade.exitPrice),
    stopLoss:
      trade.stopLoss != null && Number.isFinite(Number(trade.stopLoss)) && Number(trade.stopLoss) > 0 && Number(trade.stopLoss) <= 10_000_000
        ? Number(trade.stopLoss)
        : null,
    takeProfit:
      trade.takeProfit != null && Number.isFinite(Number(trade.takeProfit)) && Number(trade.takeProfit) > 0 && Number(trade.takeProfit) <= 10_000_000
        ? Number(trade.takeProfit)
        : null,
    openedAt: Number(trade.openedAt),
    closedAt: Number(trade.closedAt),
    pnlUsd: Number(trade.pnlUsd),
    pnlPips: Number(trade.pnlPips),
    source: trade.source,
    closeReason: trade.closeReason,
    thesis: clampText(trade.thesis, 600),
    createdAt: serverTimestamp(),
  };
}

export function buildProposalPayload(uid: string, proposal: AgentProposal) {
  const id = sanitizeFirestoreId(proposal.id, 'prop');
  return {
    id,
    ownerId: uid,
    timestamp: Number(proposal.timestamp),
    pair: clampText(proposal.pair, 24),
    timeframe: proposal.timeframe,
    strategyUsed: proposal.strategyUsed,
    action: proposal.action,
    confidence: proposal.confidence,
    entryPrice: Math.max(0, Number(proposal.entryPrice)),
    stopLoss: Math.max(0, Number(proposal.stopLoss)),
    takeProfit: Math.max(0, Number(proposal.takeProfit)),
    suggestedLots: Math.max(0, Math.min(1000, Number(proposal.suggestedLots))),
    riskReward: Math.max(0, Number(proposal.riskReward)),
    riskUsd: Math.max(0, Number(proposal.riskUsd)),
    rewardUsd: Math.max(0, Number(proposal.rewardUsd)),
    entryBasis: clampText(proposal.entryBasis, 240),
    stopLossBasis: clampText(proposal.stopLossBasis, 240),
    summary: clampText(proposal.summary, 1000),
    invalidationRule: clampText(proposal.invalidationRule, 400),
    dismissed: Boolean(proposal.dismissed),
    executedPositionId: clampText(proposal.executedPositionId ?? '', 128),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export function buildChatMessagePayload(uid: string, msg: ChatMessage) {
  const id = sanitizeFirestoreId(msg.id, 'msg');
  return {
    id,
    ownerId: uid,
    role: msg.role,
    text: clampText(msg.text.trim() || 'Message', 4000),
    timestamp: Number(msg.timestamp),
    proposalId: clampText(msg.proposalId ?? '', 128),
    isError: Boolean(msg.isError),
    createdAt: serverTimestamp(),
  };
}

export async function ensureUserAccountAndLoadState(
  user: User
): Promise<PersistedTradingState> {
  const uid = sanitizeFirestoreId(user.uid, 'user');
  const userPath = `users/${uid}`;
  const accountPath = `tradingAccounts/${uid}`;

  const userRef = doc(db, 'users', uid);
  try {
    const existingProfile = await getDoc(userRef);
    if (!existingProfile.exists()) {
      await setDoc(userRef, buildUserProfilePayload(user, true));
    } else {
      await updateDoc(userRef, {
        email: clampText((user.email ?? '').trim() || 'trader@studiofx.local', 254),
        displayName: clampText(user.displayName ?? '', 120),
        photoUrl: clampText(user.photoURL ?? '', 512),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  const accountRef = doc(db, 'tradingAccounts', uid);
  let accountSnap;
  try {
    accountSnap = await getDoc(accountRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, accountPath);
  }

  if (!accountSnap.exists()) {
    const seed = createInitialSeedState();
    try {
      await setDoc(
        accountRef,
        buildTradingAccountPayload(uid, seed.balance, seed.agentConfig, true)
      );

      const batch = writeBatch(db);
      for (const trade of seed.closedTrades) {
        const tradeId = sanitizeFirestoreId(trade.id, 'trd');
        batch.set(
          doc(db, 'tradingAccounts', uid, 'closedTrades', tradeId),
          buildClosedTradePayload(uid, trade)
        );
      }
      for (const msg of seed.chatMessages) {
        const msgId = sanitizeFirestoreId(msg.id, 'msg');
        batch.set(
          doc(db, 'tradingAccounts', uid, 'chatMessages', msgId),
          buildChatMessagePayload(uid, msg)
        );
      }
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, accountPath);
    }
    return seed;
  }

  const accountData = accountSnap.data();
  const agentConfig: AgentConfig = {
    strategyStyle: accountData.strategyStyle ?? DEFAULT_AGENT_CONFIG.strategyStyle,
    confluenceModes: normalizeConfluenceModes(accountData.confluenceModes),
    riskPerTradePct: Number(accountData.riskPerTradePct ?? DEFAULT_AGENT_CONFIG.riskPerTradePct),
    minRiskReward: Number(accountData.minRiskReward ?? DEFAULT_AGENT_CONFIG.minRiskReward),
    maxOpenPositions: Number(accountData.maxOpenPositions ?? DEFAULT_AGENT_CONFIG.maxOpenPositions),
    autoExecuteHighConviction: Boolean(
      accountData.autoExecuteHighConviction ?? DEFAULT_AGENT_CONFIG.autoExecuteHighConviction
    ),
    leverage: Number(accountData.leverage ?? DEFAULT_AGENT_CONFIG.leverage),
  };

  const positionsPath = `${accountPath}/positions`;
  const closedPath = `${accountPath}/closedTrades`;
  const proposalsPath = `${accountPath}/proposals`;
  const chatPath = `${accountPath}/chatMessages`;

  const [posDocs, closedDocs, propDocs, chatDocs] = await Promise.all([
    getDocs(
      query(
        collection(db, 'tradingAccounts', uid, 'positions'),
        where('ownerId', '==', uid),
        orderBy('openedAt', 'desc'),
        limit(50)
      )
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, positionsPath)),
    getDocs(
      query(
        collection(db, 'tradingAccounts', uid, 'closedTrades'),
        where('ownerId', '==', uid),
        orderBy('closedAt', 'desc'),
        limit(50)
      )
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, closedPath)),
    getDocs(
      query(
        collection(db, 'tradingAccounts', uid, 'proposals'),
        where('ownerId', '==', uid),
        orderBy('timestamp', 'desc'),
        limit(25)
      )
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, proposalsPath)),
    getDocs(
      query(
        collection(db, 'tradingAccounts', uid, 'chatMessages'),
        where('ownerId', '==', uid),
        orderBy('timestamp', 'asc'),
        limit(50)
      )
    ).catch((e) => handleFirestoreError(e, OperationType.LIST, chatPath)),
  ]);

  const positions: OpenPosition[] = posDocs.docs.map((d) => {
    const v = d.data();
    return {
      id: String(v.id),
      pair: v.pair,
      direction: v.direction,
      lots: Number(v.lots),
      entryPrice: Number(v.entryPrice),
      stopLoss: v.stopLoss === null ? null : Number(v.stopLoss),
      takeProfit: v.takeProfit === null ? null : Number(v.takeProfit),
      openedAt: Number(v.openedAt),
      marginUsed: Number(v.marginUsed),
      source: v.source,
      thesis: v.thesis ? String(v.thesis) : undefined,
    };
  });

  const closedTrades: ClosedTrade[] = closedDocs.docs.map((d) => {
    const v = d.data();
    return {
      id: String(v.id),
      pair: v.pair,
      direction: v.direction,
      lots: Number(v.lots),
      entryPrice: Number(v.entryPrice),
      exitPrice: Number(v.exitPrice),
      stopLoss: v.stopLoss === null ? null : Number(v.stopLoss),
      takeProfit: v.takeProfit === null ? null : Number(v.takeProfit),
      openedAt: Number(v.openedAt),
      closedAt: Number(v.closedAt),
      pnlUsd: Number(v.pnlUsd),
      pnlPips: Number(v.pnlPips),
      source: v.source,
      closeReason: v.closeReason,
      thesis: v.thesis ? String(v.thesis) : undefined,
    };
  });

  const proposals: AgentProposal[] = propDocs.docs.map((d) => {
    const v = d.data();
    return {
      id: String(v.id),
      timestamp: Number(v.timestamp),
      pair: v.pair,
      timeframe: v.timeframe,
      strategyUsed: v.strategyUsed,
      action: v.action,
      confidence: v.confidence,
      entryPrice: Number(v.entryPrice),
      stopLoss: Number(v.stopLoss),
      takeProfit: Number(v.takeProfit),
      suggestedLots: Number(v.suggestedLots),
      riskReward: Number(v.riskReward),
      riskUsd: Number(v.riskUsd),
      rewardUsd: Number(v.rewardUsd),
      entryBasis: String(v.entryBasis ?? ''),
      stopLossBasis: String(v.stopLossBasis ?? ''),
      summary: String(v.summary ?? ''),
      technicalDrivers: [],
      macroDrivers: [],
      invalidationRule: String(v.invalidationRule ?? ''),
      dismissed: Boolean(v.dismissed),
      executedPositionId: v.executedPositionId ? String(v.executedPositionId) : undefined,
    };
  });

  const defaultWelcome = createInitialSeedState().chatMessages;
  const chatMessages: ChatMessage[] =
    chatDocs.docs.length > 0
      ? chatDocs.docs.map((d) => {
          const v = d.data();
          return {
            id: String(v.id),
            role: v.role,
            text: String(v.text),
            timestamp: Number(v.timestamp),
            proposalId: v.proposalId ? String(v.proposalId) : undefined,
            isError: Boolean(v.isError),
          };
        })
      : defaultWelcome;

  return {
    balance: Number(accountData.balance ?? 100428.5),
    positions,
    closedTrades,
    agentConfig,
    proposals,
    chatMessages,
  };
}

export async function persistAccountConfig(
  uid: string,
  config: AgentConfig
): Promise<void> {
  const path = `tradingAccounts/${uid}`;
  try {
    await updateDoc(doc(db, 'tradingAccounts', uid), {
      strategyStyle: config.strategyStyle,
      confluenceModes: normalizeConfluenceModes(config.confluenceModes),
      riskPerTradePct: Math.min(10, Math.max(0.1, Number(config.riskPerTradePct))),
      minRiskReward: Math.min(20, Math.max(0.5, Number(config.minRiskReward))),
      maxOpenPositions: Math.min(25, Math.max(1, Math.round(config.maxOpenPositions))),
      autoExecuteHighConviction: Boolean(config.autoExecuteHighConviction),
      leverage: Math.min(500, Math.max(1, Math.round(config.leverage))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function persistAccountBalance(
  uid: string,
  nextBalance: number
): Promise<void> {
  const path = `tradingAccounts/${uid}`;
  try {
    await updateDoc(doc(db, 'tradingAccounts', uid), {
      balance: Math.min(1_000_000_000, Math.max(0, Number(nextBalance.toFixed(2)))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function persistNewPosition(
  uid: string,
  pos: OpenPosition,
  proposalId?: string
): Promise<void> {
  const posId = sanitizeFirestoreId(pos.id, 'pos');
  const path = `tradingAccounts/${uid}/positions/${posId}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'tradingAccounts', uid, 'positions', posId),
      buildOpenPositionPayload(uid, pos)
    );
    if (proposalId) {
      const propId = sanitizeFirestoreId(proposalId, 'prop');
      batch.update(doc(db, 'tradingAccounts', uid, 'proposals', propId), {
        executedPositionId: posId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function persistClosedTradesAndBalance(
  uid: string,
  closedPositionIds: string[],
  closedTrades: ClosedTrade[],
  nextBalance: number
): Promise<void> {
  const path = `tradingAccounts/${uid}`;
  try {
    const batch = writeBatch(db);
    for (const posId of closedPositionIds) {
      batch.delete(
        doc(db, 'tradingAccounts', uid, 'positions', sanitizeFirestoreId(posId, 'pos'))
      );
    }
    for (const trade of closedTrades) {
      const trdId = sanitizeFirestoreId(trade.id, 'trd');
      batch.set(
        doc(db, 'tradingAccounts', uid, 'closedTrades', trdId),
        buildClosedTradePayload(uid, trade)
      );
    }
    batch.update(doc(db, 'tradingAccounts', uid), {
      balance: Math.min(1_000_000_000, Math.max(0, Number(nextBalance.toFixed(2)))),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function persistNewProposalAndMessage(
  uid: string,
  proposal: AgentProposal,
  agentMsg: ChatMessage
): Promise<void> {
  const propId = sanitizeFirestoreId(proposal.id, 'prop');
  const msgId = sanitizeFirestoreId(agentMsg.id, 'msg');
  const path = `tradingAccounts/${uid}/proposals/${propId}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'tradingAccounts', uid, 'proposals', propId),
      buildProposalPayload(uid, proposal)
    );
    batch.set(
      doc(db, 'tradingAccounts', uid, 'chatMessages', msgId),
      buildChatMessagePayload(uid, agentMsg)
    );
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function persistDismissProposal(
  uid: string,
  proposalId: string
): Promise<void> {
  const propId = sanitizeFirestoreId(proposalId, 'prop');
  const path = `tradingAccounts/${uid}/proposals/${propId}`;
  try {
    await updateDoc(doc(db, 'tradingAccounts', uid, 'proposals', propId), {
      dismissed: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function persistChatMessage(
  uid: string,
  message: ChatMessage
): Promise<void> {
  const msgId = sanitizeFirestoreId(message.id, 'msg');
  const path = `tradingAccounts/${uid}/chatMessages/${msgId}`;
  try {
    await setDoc(
      doc(db, 'tradingAccounts', uid, 'chatMessages', msgId),
      buildChatMessagePayload(uid, message)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function persistAccountReset(
  uid: string,
  fresh: PersistedTradingState
): Promise<void> {
  const path = `tradingAccounts/${uid}`;
  try {
    const [posSnap, trdSnap, propSnap, msgSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'tradingAccounts', uid, 'positions'),
          where('ownerId', '==', uid),
          limit(50)
        )
      ),
      getDocs(
        query(
          collection(db, 'tradingAccounts', uid, 'closedTrades'),
          where('ownerId', '==', uid),
          limit(50)
        )
      ),
      getDocs(
        query(
          collection(db, 'tradingAccounts', uid, 'proposals'),
          where('ownerId', '==', uid),
          limit(50)
        )
      ),
      getDocs(
        query(
          collection(db, 'tradingAccounts', uid, 'chatMessages'),
          where('ownerId', '==', uid),
          limit(50)
        )
      ),
    ]);

    const batch = writeBatch(db);
    for (const d of [...posSnap.docs, ...trdSnap.docs, ...propSnap.docs, ...msgSnap.docs]) {
      batch.delete(d.ref);
    }
    batch.update(
      doc(db, 'tradingAccounts', uid),
      buildTradingAccountPayload(uid, fresh.balance, fresh.agentConfig, false)
    );
    for (const msg of fresh.chatMessages) {
      batch.set(
        doc(db, 'tradingAccounts', uid, 'chatMessages', sanitizeFirestoreId(msg.id, 'msg')),
        buildChatMessagePayload(uid, msg)
      );
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
