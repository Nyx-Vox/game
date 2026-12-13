# 08 — Backend, Database and Administration

**BREAKLINE · v0.1.0 · Proposed**  
Persistence and service contract. Use PostgreSQL constraints and reviewed Prisma migrations; schema below is logical, not executable migration. 07 owns protocol, 04 economy, 09 access/security. No database created or payment enabled.

## 1. Data model and invariants

Use UUID internal IDs except stable content IDs, UTC `timestamptz`, integer coins, `bigint` payment minor units with checked conversion to provider-safe integers; ISO currency allowlist. Avoid float money. Include created/updated timestamps where relevant. Soft disable accounts, immutable transaction history, pseudonymize per retention. FK delete rules RESTRICT for financial ledger; no cascading deletion of financial records. Index all FK/high-frequency query columns. Enforce constraints in SQL, not only Prisma validation.

| Table | Key fields / constraints |
|---|---|
| Account | id PK, identityProviderSubject unique, email normalized if needed, alias unique normalized, status, eligibilityVersion, region, createdAt; no password material if managed identity |
| GuestSession | id PK, tokenHash unique, eligibilityVersion, expiresAt, claimedBy nullable, status; short TTL, no email |
| Release | id PK, simVersion, manifestHash unique, assetBundle, status, publishedAt, approvedBy, rollbackOf; immutable payload |
| LevelRevision | (releaseId,levelId) PK, dataHash, data JSON, requiredPreviousLevel, tier; immutable |
| WeaponRevision | (releaseId,weaponId) PK, stats, unlockLevel; immutable |
| CatalogPrice | id PK, version, weaponId, currency, amountMinor>0, region, validFrom/To, enabled; immutable quote source |
| Wallet | accountId PK, balance>=0 bigint, version; materialized balance reconciled to ledger |
| CoinLedger | id, accountId, delta!=0, kind, sourceType, sourceId, createdAt, balanceAfter>=0; unique(accountId,kind,sourceType,sourceId); append-only |
| OwnershipGrant | id, accountId, weaponId, sourceType, sourceId, status ACTIVE/REVOKED, acquiredAt, revokedAt; unique(sourceType,sourceId,weaponId); derive active entitlement |
| Loadout | accountId PK, equippedWeaponId, updatedAt; validate active grant when reading/starting run |
| LevelProgress | (accountId,levelId) PK, firstWinRunId, firstLossRewardRunId, bestScore, maxStars, wins, updatedAt |
| RewardDay | (accountId,utcDay) PK, repeatWinsRewarded 0..5, challengeAwarded bool |
| Run | id, accountId XOR guestId, releaseId, levelId, weaponId, mode, challengeDay, seed, issuedAt, expiresAt, status, replayHash, result, validationVersion, settledAt; owner indexes, partial unique outstanding per owner |
| RunReplay | runId PK, canonical payload bounded, sha256, receivedAt, expiresAt; retention cleanup, no raw device identifiers |
| VerificationJob | id, runId unique, state, attempt, nextAt, leaseUntil, lastErrorCode; due index |
| GuestClaim | guestId PK, accountId, claimedAt, settledRunCount; unique claim prevents replays across accounts |
| DailyChallenge | utcDay PK, releaseId, levelId, seed, fixedWeaponId, status; immutable after open |
| LeaderboardBest | (utcDay,accountId) PK, runId unique, score, acceptedAt; order index day/score DESC/acceptedAt/runId |
| Quote | id, accountId, catalogPriceId, amountMinor, currency, expiresAt; immutable price snapshot |
| Order | id, accountId, weaponId, quoteId, reference unique, provider, environment, amountMinor, currency, status, providerTransactionId unique per provider/env, createdAt, expiresAt, fulfilledAt |
| PurchaseReservation | (accountId,weaponId) PK, orderId unique, expiresAt; transactional expiration; no competing live reservation |
| PaymentEvent | id, provider, environment, dedupeKey unique per provider/env, type, payloadDigest, reference, receivedAt, processedAt, status; encrypted/minimized payload only where necessary |
| ReconciliationJob | id, orderId, type, dueAt, state, attempts, leaseUntil; unique active job per order/type |
| RefundDispute | id, orderId, providerRef unique, type, amountMinor, status, reasonCode, reviewedBy; support workflow |
| Idempotency | (actorScope,action,key) PK, bodyHash, resultRef, expiresAt; no secrets |
| AdminRoleAssignment | accountId, role, grantedBy, grantedAt, revokedAt; unique active role |
| AuditEvent | id, actor, action, targetType/id, before/after minimized JSON, reason, requestId, createdAt; append-only restricted |
| SupportCase | id, accountId, orderId nullable, category, status, assignedTo, encrypted/minimized message, createdAt |
| Outbox | id, eventType, entityId, dedupeKey unique, payload, state, attempts, nextAt, leaseUntil; durable jobs |

Run statuses ISSUED→SUBMITTED→VALIDATING→VERIFIED_WIN/VERIFIED_LOSS; REJECTED, ABANDONED, EXPIRED terminal. VALIDATING can lease/retry without new replay; terminal validation and settlement atomic for account. Guest verified status separate from claimed grant. An accepted replay can be settled after ticket expiry if received before expiry. If verification fails due to system error, preserve pending state and retry, not classify cheating. Partial unique index for active `ISSUED/SUBMITTED/VALIDATING` per owner; expired issued runs transitioned before new issuance; limit pending workers and abandoned tickets.

## 2. API contract (minimum)

All `/api/v1`, JSON unless raw webhook. Authenticate and enforce object ownership. `Idempotency-Key` required on mutating requests except provider callback; body hash conflict returns 409. Public reads do not expose account data. Cursor pagination max 50.

| Method/path | Auth | Request / response semantics |
|---|---|---|
| GET /release | public | Active release, manifest/hash, public flags |
| POST /guest/session | guest eligibility | Confirmation, returns HttpOnly session, no raw token in UI |
| POST /guest/claim | account + guest | Bind guest session once, settle verified runs, result summary |
| GET /me | account | Eligibility, wallet, loadout, progress summary |
| GET /campaign | account/guest | Unlocks, version, stars; guest limit |
| GET /catalog | account | Eligible SKUs, ownership, coins, stats; no private provider data |
| POST /inventory/equip | account | weaponId; verify active grant; return loadout |
| POST /inventory/coins | account | weaponId, catalog/release reference; atomically spend/grant |
| POST /runs/start | account/guest | levelId, weaponId, mode; return pinned ticket/manifest/expiry |
| POST /runs/{id}/submit | owner | ticket, replay, endTick; 202 pending or verified result |
| POST /runs/{id}/abandon | owner | Only issued run, no reward |
| GET /runs/{id} | owner | Sanitized status/result, no raw replay |
| GET /challenge | account | day, level, W05, availability |
| GET /leaderboard?day=&cursor= | eligible | alias, score, rank; no email or raw account ID |
| POST /quotes | account | SKU/currency; authoritative amount and expiry |
| POST /orders | account | quoteId; orderId, safe provider checkout URL/status |
| GET /orders/{id} | owner | status, charged amount/currency, entitlement status |
| GET /orders | account | history paginated |
| POST /webhooks/paystack | provider signature | raw bounded body, durable receipt then 2xx |
| POST /support | account | category, orderId optional, limited message |
| POST /privacy/export or /delete | account recent auth | ticket/status, reviewed privacy workflow |
| /admin/releases, /orders, /users, /audit | role | explicit scoped verbs/actions, no arbitrary SQL |

Error codes e.g. LEVEL_LOCKED, WEAPON_NOT_OWNED, INSUFFICIENT_COINS, PURCHASE_PENDING, QUOTE_EXPIRED, REGION_UNAVAILABLE, RUN_EXPIRED, VALIDATION_PENDING, VERSION_UNAVAILABLE, PAYMENT_PENDING, DEPENDENCY_UNAVAILABLE. Return retryability and request ID. Never return another user's object even by guessed ID; 404 or generic 403 by policy.

## 3. Atomic economy workflows

Use transaction with explicit consistent lock order (Account/Guest → Wallet → Progress/RewardDay → Run/Order/Reservation/grant) and bounded retry for deadlock/serialization failures. Where acquiring run/order first in read, re-read under proper locks before mutation. Unique keys enforce idempotency even if worker restarts. No external provider HTTP calls inside DB transaction. `settleRun` locks account and run; if already terminal return result. Compute award from server result and progress under lock; update first-win/loss flags, daily cap, wallet and ledger, unlock next level implicitly from previous win, max stars/best score, challenge score if fixed verified run; mark terminal in same commit. Ledger source ID runId unique award. Use integer arithmetic and bounded balances. Valid repeat campaign win beyond 5 updates stats but grants zero. Guest claim locks guest and account, validates unclaimed/session owner, processes verified runs in chronological issue order, reruns eligibility/reward caps using original server UTC start day (reject invalid level order), unique claim atomic; limit guest runs ≤20 verified within 24h guest TTL; no transfer of local state. If already claimed by same account return result, other account reject. Guest pending submissions must finish before claim or be explicitly abandoned; no orphan late rewards. Coin unlock locks wallet and reservation, verifies unlock level, no active grant, enough coins; debit and grant atomic, update loadout only explicit equip. No direct wallet update endpoints; compensating entries for approved corrections only.

## 4. Paid order lifecycle and reconciliation

`CREATED` → `PENDING` after provider init → `VERIFIED_PAID` → `FULFILLED` (last two logically atomic for entitlement); `INIT_UNKNOWN`, `FAILED`, `EXPIRED`, `CANCELLED` can later reconcile verified success. Separate `REFUND_PENDING`, `REFUNDED`, `DISPUTED`, `CHARGEBACK_CONFIRMED` operational status/history; maintain provider payment status and entitlement grant separately. Create order/reference and reservation in transaction first; call provider initialize with immutable amount/currency, account email/customer binding, reference and allowlisted return URL. If timeout, mark INIT_UNKNOWN and verify/reconcile same reference, do not create new reference automatically. Do not assume provider initialize endpoint idempotency; investigate ambiguous init. Redirect only approved provider host. Use test/live explicit environment.

Webhook: limit raw body size (e.g. 256 KiB), verify signature on exact raw bytes per configured Paystack integration. Documentation describes `X-Paystack-Signature` HMAC-SHA512 with secret key; provider may offer newer dedicated signing secret/header, verify actual dashboard mode and docs in integration spike, reject unknown/incorrect signatures, use constant-time equal-length compare. Never parse/reserialize before signature. Store durable event digest/dedupe identity (provider event ID if reliable else canonical type+reference+transaction ID+status; preserve distinct disputes) and reconciliation job before acknowledging. If DB unavailable return retryable 5xx. Signed event is signal, not entitlement proof. Reconciler calls Verify Transaction, checks success, exact reference, amount in minor units, currency, expected customer/metadata binding, provider transaction ID, intended environment. Unknown reference/mismatch quarantined; never grant. Refund and dispute via provider-supported events/API and manual finance review if not supported. No assumption all failures emit webhooks; poll stale pending orders via scheduled bounded job. Rate limit verification, backoff, dead-letter. On verified success transaction rechecks current order under account lock, unique transaction ref, creates PAID source grant, releases reservation, sets fulfilled, writes audit and receipt outbox; duplicates return existing state. If late success after expiry/coin purchase, preserve paid grant and flag for support resolution (04). Provider callback just navigates to authenticated status, no query parameter authority.

Reconcile daily: provider settled/verified successful payments vs local orders vs PAID grants; flag missing, mismatch, duplicate, refund/dispute. Finance operator cannot mark arbitrary order paid; verified provider evidence required. Refund approval with reason, dual review for live discretionary credits/refunds, revoke only paid source when confirmed according to policy. No auto-revocation for unconfirmed support claim. Log all manual decisions and correlation ID. Recovery: retry durable event, replay settlement idempotently, restore DB on disposable branch first; if data restored behind payments, reverify provider transactions before enabling checkout.

## 5. Admin roles and screens

Roles least privilege: `SUPPORT_READ` (masked user/order, cases), `CONTENT_EDITOR` (draft validated content, no publish), `CONTENT_PUBLISHER` (founder-approved publish), `FINANCE_REVIEWER` (reconciliation/refund proposals), `FINANCE_APPROVER` (distinct approver), `SECURITY_OPERATOR` (session revoke, suspicious runs, reversible suspension), `OWNER` (role management, launch flags, final release). No shared admin accounts. MFA and recent auth required for sensitive actions; role changes audited; no self-grant. Founder sole approval for publish/live payment/budget; execution may be delegated after explicit approval. Admin screens: KPI overview, player search masked, run status/replay diagnostic, content version/diff/validation, catalog draft price/currency, payment/order timeline/reconcile, support cases, flags, audit. CSV exports limited, audited, expiring; no raw payment data or arbitrary query editor. Suspensions reversible and reason recorded; users have appeal/support. Draft edits not mutate released manifests. Test role matrix, object IDs and action endpoints independent of UI hiding.

## 6. Operations and data lifecycle

Separate local/test/preview/prod DB projects or isolated branches with synthetic data; production data not copied to preview without approved minimization. Runtime DB role no DDL; migrations via controlled role, backup/restore rehearsal. Retention proposal: guest sessions/replays 24h after expiry or claim unless unresolved; regular replay 30 days, rejected/fraud evidence 90 days with documented hold; app logs 30 days; security/audit 180 days minimum operational target subject to legal review; financial records according to approved jurisdiction schedule (not invented legal period). Retain financial minimal IDs, pseudonymize account where lawful. Delete stale jobs/quotes/idempotency after safe retry window (at least 30 days for orders, 48h for ordinary run keys); preserve unique permanent financial references. Backup RPO 24h / RTO 4h target, verify provider restore window and cost, more frequent order reconciliation to recover financial events. Run migration rehearsal with rollback or forward fix, test concurrent grants on real Postgres. 10 defines acceptance; 09 privacy/security. Source references: https://paystack.com/docs/payments/verify-payments/ ; https://paystack.com/docs/v2/developer-tools/integration/webhooks ; https://support.paystack.com/en/articles/11633026 (signing secret configuration). Checked 13 Dec 2026.
