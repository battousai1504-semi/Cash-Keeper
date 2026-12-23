# CashKeeper

Personal, photo-first expense tracker (Vietnamese and English) shipped as a PWA.

The frontend is React 19, TypeScript and Vite. The backend is a Cloudflare Worker using Hono (`basePath('/api')`), with D1 for data and R2 for photos. Data lives offline-first in IndexedDB and syncs through an outbox.

## Map

| Area | Where |
|---|---|
| App shell, tabs, URL intents (`?add=1`, `?tab=budget`) | `src/App.tsx` |
| Screens (Home, Stats, Budget, Accounts, Profile, Auth, QuickPage, Install) | `src/screens/` |
| Profile sub-pages (Account, Data/Excel, Notifications, Shortcut = combined guide for the quick-scan shortcut and the after-banking-app automation, Scan = switch for reading photos with AI, Theme) | `src/screens/profile/` |
| Bottom sheets (EntrySheet = add/edit entry, CategoryEditor, Browse, ...) | `src/sheets/` |
| Tools (Debts, Savings, Investments, Recurring) | `src/tools/` |
| Shared UI: `ui.tsx` (Toggle, `useToast`), Sheet, Keypad, entries | `src/components/` |
| Local store: `store.ts` (IndexedDB, outbox sync, photos, recurring catch-up), `hooks.ts` (`useStore`, budget warnings, quick amounts), `undo.ts` | `src/store/` |
| Browser helpers: `api.ts`, `push.ts`, `passkey.ts` (WebAuthn create/get), `scan.ts` (AI reading, null = fall back), `ocr.ts` (on-device Tesseract fallback), `xlsx.ts`, `theme.ts`, `platform.ts` | `src/lib/` |
| Pure logic used by both client and worker: types, dates (streak, previous period), money, budget (alerts), notes (note suggestions), receipt parsing, recurring, validation | `shared/` |
| Worker: `index.ts` (all routes and the cron `scheduled`), `data.ts` (sync), `photos.ts` (R2), `push.ts` (VAPID and aes128gcm), `reminders.ts` (hourly cron), `nudge.ts` (rules for the after-banking-app reminder), `extract.ts` (reads payment photos with Workers AI Gemma 4: prompt, answer checks, daily limits; the prompt was scored on 54 real receipts, so re-measure after changing it), `webauthn.ts` (passkey verification: CBOR, COSE→JWK, signatures), `lib.ts` (HttpError, auth helpers) | `worker/` |
| D1 schema (0004: `budget_checked` + `records_entry_date` index for the hourly job; 0005: `passkeys`, `webauthn_challenges`; 0006: `nudges`, `nudge_called_at`, `nudged_at` on users; 0007: `nudge_token_hash`, `nudge_token_at`; 0008: `ai_scan` on users) | `migrations/0001`–`0008` |
| Push service worker (imported into the generated Workbox service worker) | `public/push-sw.js` |
| Vendored Tesseract OCR (do not read; ignored by graphify) | `public/ocr/` |

## API routes

The client calls `api('/api/x')` in `src/lib/api.ts`. The worker defines the matching route as `app.<method>('/x')` in `worker/index.ts`. The graph does not link these two sides, so use this table.

| Route (worker/index.ts) | Called from |
|---|---|
| POST `/auth/signup`, `/auth/signin`, `/auth/recover` | `screens/Auth.tsx` |
| POST `/auth/signout` | `App.tsx` |
| POST `/auth/passkey/options`, `/auth/passkey` (sign in with a passkey) | `lib/passkey.ts` ← `screens/Auth.tsx` |
| GET `/passkeys`; POST `/passkeys/options`, `/passkeys`; DELETE `/passkeys/:id` | `lib/passkey.ts`, `screens/profile/Account.tsx` |
| GET/PATCH `/me`; POST `/me/recovery`, `/me/password` | `App.tsx`, `screens/Profile.tsx`, `screens/profile/Account.tsx` |
| GET/POST `/sync` | `store/store.ts` |
| PUT/GET/DELETE `/photos/:id` | `store/store.ts` |
| POST `/scan` (AI reading of a photo picked in the app) | `lib/scan.ts` ← `sheets/EntrySheet.tsx` |
| GET/POST `/invite` | `sheets/InviteQrSheet.tsx` |
| GET/POST/DELETE `/shortcut`; POST `/shortcut/nudge` (separate link for the reminder) | `screens/profile/Shortcut.tsx`, `screens/Home.tsx` |
| POST `/quick` (iOS Shortcut upload, Bearer token) | the iOS Shortcut |
| GET/POST `/nudge?t=…` ("App → Is Closed" automation; own token, older setups still use the `/quick` one) | the iOS Shortcuts automation; rules in `worker/nudge.ts` |
| GET/DELETE/POST `/quick/:id`; GET/PUT `/quick/:id/photo`; POST `/quick/:id/read` (AI reading) | `screens/QuickPage.tsx` |
| GET/PATCH `/push` (GET also feeds the "reminders have stopped" card on Home); POST `/push/subscribe`, `/push/unsubscribe`, `/push/test` | `lib/push.ts`, `screens/profile/Notifications.tsx` |
| cron `0 * * * *` (evening reminder and budget alerts) | `worker/reminders.ts` `runReminders` |

## Conventions

- **i18n:** UI text is written in Vietnamese and wrapped in `t('…', vars)`. The Vietnamese text is the key. Every new key needs an English entry in `src/i18n-en.ts`, and so does every server `HttpError(status, '…')` message. `test/i18n.test.ts` enforces this.
- **Checks:** `npm test` runs vitest. Worker tests use a `node:sqlite` D1 shim in `test/d1.ts`. `npm run typecheck` runs `tsc -b`.
- **UI checks:** test in an iPhone 15 viewport (393×852) with puppeteer-core and `/usr/bin/google-chrome`. Also check iPhone SE when a change is layout-sensitive.
- **Deploy:** `npm run deploy` builds, applies the remote D1 migrations, then deploys. Deploy, commit and merge only when the user asks. Work happens on branch `cashkeeper-v2`; `main` is updated only when the user says so.
- **Secrets:** never commit the real `SIGNUP_CODE`. Tests use fake codes.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
