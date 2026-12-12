# Attendance Tracker

An offline-first Android & Web attendance tracking app for students built with Expo, React Native, TypeScript, Expo Router, SQLite + Drizzle ORM, Web `localStorage`, and an Express + Prisma + PostgreSQL sync/auth backend.

## Architecture (Sync v2)

```text
+----------------------------------+        +------------------------------------------+
| Mobile (expo-sqlite + Drizzle)   |        | Web (localStorage v2)                    |
|  - subjects / class_slots /      |        |  - attendance_web_db_v2                  |
|    attendance_records / holidays |        |  - attendance_pre_v2_backup_v1           |
|  - sync_outbox (same tx)         |        |  - syncOutbox (same write)               |
+----------------+-----------------+        +--------------------+---------------------+
                 |                                               |
                 +-----------------------+-----------------------+
                                         |
                             Single-flight Sync Engine
                    (600ms debounce, exponential backoff,
                     cursor persistence, slice refresh)
                                         |
          +------------------------------+------------------------------+
          | EXPO_PUBLIC_SYNC_V2 !== 'false'                             | Legacy APKs / kill switch
          v                                                             v
+----------------------------------------+             +--------------------------------+
| POST /api/sync/delta {cursor, ops<=200}|             | GET/POST /api/sync (v1 blob)   |
| GET  /api/sync/pull?cursor=N&limit=500 |             |  - derived from normalized     |
+--------------------+-------------------+             |    tables when SYNC_V2_ENABLED |
                     |                                 |  - falls back to user_data     |
                     +----------------+----------------+--------------------------------+
                                      |
                                      v
+---------------------------------------------------------------------------------------+
| Express + Prisma (Vercel serverless, gzip + Zod validation)                           |
|  - Normalized tables: subjects, class_slots, attendance_records, holidays             |
|    (@@unique([userId, clientId]), updatedAt BigInt, serverSeq BigInt, deletedAt)      |
|  - UserSyncState (monotonic seq per user), ProcessedOp (opId idempotency + TTL)       |
|  - UserData (legacy table preserved for rollback)                                     |
+---------------------------------------------------------------------------------------+
                                      |
             Runtime: DATABASE_URL (6543, pgbouncer=true, connection_limit=1)
             Migrations/Backfill: DIRECT_URL (5432, direct non-pooled)
                                      |
                                      v
                        Supabase PostgreSQL (ap-southeast-1)
```

## Sync Protocol Summary

1. **Client Identity & Timestamps**: Every entity row has a UUIDv4 `clientId`, client `updatedAt` epoch ms, and nullable `deletedAt` tombstone timestamp; FKs reference `subjectClientId` and `slotClientId` while integer `id` stays local-only PK.
2. **Soft Deletes & Purge**: Deletions set `deletedAt` and `updatedAt` (with cascading soft-delete from `subjects` to `class_slots` and `attendance_records`). All read/stats queries filter `deletedAt IS NULL`. Acked tombstones older than 60 days are purged locally after sync completes.
3. **Transactional Outbox**: Every local write atomically appends/coalesces `{ opId, entity, clientId, op, data, updatedAt }` into `sync_outbox`. Pending count equals outbox length; removing ops strictly by `ackedOpIds` prevents concurrent edits from being lost while a push is in flight.
4. **Delta Server & LWW**:
   - `POST /api/sync/delta` skips duplicate `opId`s via `ProcessedOp`, applies per-record LWW (`updatedAt`, tie-break on `opId` / `clientId`; tombstones win only when strictly newer than edits), advances `UserSyncState.seq`, and returns `{ ackedOpIds, newCursor, hasMore, changes }`.
   - `GET /api/sync/pull?cursor=N&limit=500` streams remaining `serverSeq > cursor` changes across pages until `hasMore = false`.
5. **Concurrency Deduplication**:
   - `attendance_records` with `slotClientId != null` are unique per `(subjectClientId, slotClientId, date)`; extra classes (`slotClientId = null`) are unique per `clientId`.
   - `holidays` are unique per `date`. Concurrent inserts from two devices resolve via LWW (`updatedAt`, tie-break `clientId`) with the losing row tombstoned and replicated.

## Environment Variables

### Client (`.env` / EAS)

| Variable | Description |
|----------|-------------|
| `EXPO_PUBLIC_API_URL` | Deployed backend base URL (defaults to `https://server-one-xi-21.vercel.app`) |
| `EXPO_PUBLIC_SYNC_V2` | Delta sync feature flag (`true` by default; set `"false"` to force v1 `/api/sync` blob mode) |

### Server (`server/.env`)

| Variable | Description |
|----------|-------------|
| `DATABASE_URL` | Pooled PostgreSQL URL on port `6543` with `?pgbouncer=true&connection_limit=1` for serverless runtime |
| `DIRECT_URL` | Direct non-pooled PostgreSQL URL on port `5432` for Prisma CLI migrations and backfill |
| `SYNC_V2_ENABLED` | Server kill switch (`true` by default; set `"false"` to return `503 syncV2Disabled` on `/delta` & `/pull` and route `/api/sync` back to `user_data`) |
| `JWT_SECRET` | Secret key used to sign JWT tokens |
| `JWT_EXPIRES_IN` | Token expiration duration (default: `30d`) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` | Nodemailer SMTP settings for OTP emails |
| `RESEND_API_KEY` | Optional Resend API key (used instead of SMTP if set) |
| `EMAIL_FROM` | Sender address for OTP emails |
| `PORT` | Local server port (default: `3000`) |

## Migration & Rollback Runbook

### 1. Deploy Database & Server (Backwards Compatible First)

```bash
cd server
npm install
npm run build
npx prisma generate

# Apply additive schema migration over DIRECT_URL (leaves user_data untouched)
npx prisma migrate deploy

# Preview backfill counts without modifying data
npm run db:backfill -- --dry-run

# Apply one-time natural-key deduplicated backfill into normalized tables
npm run db:backfill -- --apply
```

### 2. Deploy Server & Clients

1. Deploy `server/` first while `SYNC_V2_ENABLED="true"` (serves both `/api/sync/delta`, `/api/sync/pull`, and legacy `GET/POST /api/sync` derived from normalized tables).
2. Roll out Web (`expo export --platform web` / Vercel) and Android APK (`npx eas-cli@latest build -p android --profile preview`). Old APKs continue syncing seamlessly via `/api/sync`.

### 3. Emergency Rollback

1. **Server Kill Switch (instant, no DB drop)**: Set `SYNC_V2_ENABLED="false"` in Vercel env vars and redeploy. `/api/sync/delta` and `/api/sync/pull` respond `503 { syncV2Disabled: true }`, v2 clients automatically fall back to `/api/sync`, and `GET/POST /api/sync` reads/writes the preserved `user_data` table.
2. **Client Flag Override**: Rebuild/OTA with `EXPO_PUBLIC_SYNC_V2="false"` if needed.

## Verification Commands

```bash
# Client unit & end-to-end sync tests, typecheck, and lint
npm test
npx tsc --noEmit
npx expo lint

# Server schema validation & build
cd server
npx prisma validate
npm run build
```

## Project Structure

```text
├── app/                     # Expo Router screens
│   ├── _layout.tsx          # Root layout (DB init/migration, sync triggers, auth guard)
│   ├── (auth)/              # Auth flow + AccountSwitchGuard
│   ├── (tabs)/              # Main tabs: index, subjects, calendar, stats, profile
│   └── subject/             # Subject screens: [id], add, edit
├── src/
│   ├── __tests__/           # Jest suites (percentage, cloudSync v2, serverSyncV2, end-to-end convergence)
│   ├── db/                  # Drizzle schema, SQLite migration/backfill, SQLite & web queries, outbox
│   ├── services/            # Single-flight delta & legacy sync engine (cloudSync.ts)
│   ├── store/               # Zustand stores (auth, subjects, settings)
│   └── utils/               # UUID, dates, percentage math, notifications (background outbox), export
├── server/
│   ├── prisma/              # schema.prisma & migrations (user_data + normalized sync tables)
│   └── src/
│       ├── routes/          # auth.ts & sync.ts (/api/sync, /api/sync/delta, /api/sync/pull)
│       ├── services/        # syncV2.ts (delta processor, pull pagination, LWW dedupe, legacy bridge)
│       └── scripts/         # backfillSyncV2.ts (--dry-run / --apply)
└── drizzle.config.ts        # Drizzle Kit config for SQLite migrations
```
