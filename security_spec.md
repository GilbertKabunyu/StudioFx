# Security Specification — Kestrel FX Firestore Rules

## 1. Data Invariants
1. **User Profile PII Isolation**: `/users/{userId}` holds email and display name and may only be read, created, or updated by `request.auth.uid == userId` with verified email (`request.auth.token.email_verified == true`). Blanket `list` is denied.
2. **Account Ownership**: `/tradingAccounts/{accountId}` must have `accountId == request.auth.uid` and `ownerId == request.auth.uid`. `ownerId` and `createdAt` are immutable after creation.
3. **Master Gate Subcollections**: Every document under `positions`, `closedTrades`, `proposals`, and `chatMessages` requires `accountId == request.auth.uid`, `ownerId == request.auth.uid`, and parent account ownership verified via `get(/databases/$(database)/documents/tradingAccounts/$(accountId)).data.ownerId == request.auth.uid` on single-document operations (`get`, `create`, `update`, `delete`).
4. **Query Enforcer**: Every `allow list` on subcollections explicitly requires `isSignedIn() && accountId == request.auth.uid && resource.data.ownerId == request.auth.uid`.
5. **Temporal Integrity**: `createdAt == request.time` on create; `updatedAt == request.time` on create and update; client-supplied arbitrary timestamps are rejected.
6. **Strict Schema & Bounds**: Every string validates `.size() <= maxLength`, IDs match `^[a-zA-Z0-9_\\-]+$`, `confluenceModes` enforces bounded list size `1..3` and allowlisted values, and `keys().hasAll(...)` + `keys().hasOnly(...)` block shadow fields.

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Shadow Field Injection on Profile**: Create `/users/{uid}` including `"isAdmin": true`.
2. **Cross-User PII Read**: Authenticated User B attempts `get` on `/users/{userA}`.
3. **Unverified Email Spoof**: Write `/users/{uid}` with `token.email_verified == false`.
4. **Owner Spoofing on Account**: Create `/tradingAccounts/{uid}` with `ownerId: "victim-uid"`.
5. **Balance Negative/Type Poisoning**: Update `/tradingAccounts/{uid}` setting `balance: "1000000"`.
6. **Unbounded Confluence Array Attack**: Update `/tradingAccounts/{uid}` with `confluenceModes: ["Price Action", "X", "Y", "Z"]`.
7. **Oversized ID Poisoning**: Create `/tradingAccounts/{uid}/positions/{1500_char_id}`.
8. **Client Timestamp Forgery**: Create `/tradingAccounts/{uid}/positions/pos-1` with `createdAt` != `request.time`.
9. **Orphan Subcollection Write**: Create `/tradingAccounts/{uid}/positions/pos-1` when `/tradingAccounts/{uid}` does not exist.
10. **Immutable Position Mutation**: Attempt `update` on `/tradingAccounts/{uid}/positions/pos-1` changing `entryPrice`.
11. **Terminal Proposal Re-Execution**: Update `/tradingAccounts/{uid}/proposals/prop-1` changing `executedPositionId` after it is already non-empty.
12. **Blanket List Scraping**: Attempt `list` on `/tradingAccounts` or `/users`.
