# CashKeeper

A photo-first personal expense tracker for iPhone, in Vietnamese and English. It runs on every iPhone with iOS 16.4 or later (iPhone 8 and SE up to the 16 Pro Max). You install it by scanning a QR code and adding it to the Home Screen; no App Store needed.

## Features

- **Home**: *Month* view (a calendar with photo thumbnails for each day) and *Day* view (week strip plus photo cards tagged with their category), wallet filter, search, photo gallery.
- **Add a transaction**: number pad with a `000` key and quick amounts, camera or photo library. The app reads the amount, date, time and note from the photo (Vietnamese and English OCR, run on the device) and suggests a category.
- **Quick transfer scan**: after a bank transfer, triple-tap the back of the iPhone. An iOS Shortcut takes a screenshot, reads the text and opens a page with the amount already filled in. Pick a category and save.
- **Stats**: by month, year or all time; category donut, *Clusters* (photo bubbles per category) and trend chart; savings rate.
- **Accounts (wallets)**: balance per wallet, default wallet, transfers between wallets and their history.
- **Budget**: monthly and per-category limits, warnings at 80% and when over, and how much is left to spend per day.
- **Tools**: savings goals, loans (lent and borrowed), recurring transactions (recorded automatically when due), investments.
- **Customize**: categories with emoji or photo stickers; dark, light or system appearance; 6 accent colors.
- **Language**: Vietnamese or English (**Profile → Language**, or the VI | EN switch on the sign-in and install screens).
- **Gestures**: swipe left or right to move between tabs; inside a Profile sub-page, swipe from left to right to go back.
- **Sync**: each account has its own book, synced across your own devices. The app opens and records offline and syncs when the connection returns.
- **Data**: Excel export, JSON backup and restore. Backups from the previous version (Sổ Tiêu) can be imported, photos included.
- **Share the app**: **Profile → Share the app** shows a QR code. Whoever scans it installs the app and creates their own separate account. The QR code carries an invite valid for 30 days, which lets them sign up when the server requires a signup code.

## Tech stack

| Part | Technology |
| --- | --- |
| Client | React 19, TypeScript, Vite, PWA (vite-plugin-pwa / Workbox) |
| On-device data | IndexedDB (`idb`) with an outbox of pending changes for offline use |
| Server | Cloudflare Workers + Hono |
| Database | Cloudflare D1 (SQLite), schema in `migrations/` |
| Photos | Cloudflare R2. Without R2, photos are stored in D1 (about 1.9 MB per photo at most) |
| OCR | Tesseract.js (Vietnamese and English) running on the device, files in `public/ocr/` |
| Translations | `src/i18n.ts`; the Vietnamese text is the key and `src/i18n-en.ts` holds the English text |

Main folders:

- `shared/`: types, record validation, receipt parser, recurring transactions (used by both client and server)
- `worker/`: API (`/api/auth`, `/api/sync`, `/api/photos`, `/api/invite`, `/api/shortcut`, `/api/quick`)
- `src/`: user interface (`screens/`, `sheets/`, `tools/`, `components/`, `store/`)
- `test/`: API, receipt parser and translation coverage tests (`npm test`)

## Run locally

Requires Node.js 22.13 or later.

```sh
npm install
npm run db:migrate:local   # create the local D1 database (once)
npm run dev                # open http://localhost:5173
```

To try it on an iPhone on the same Wi‑Fi, open `http://<computer IP>:5173` in Safari. Offline mode does not work over plain http; the deployed HTTPS version has every feature.

Other commands: `npm test`, `npm run typecheck`, `npm run build`, `npm run preview` (serve the production build).

When you add or change user-facing text, wrap it in `t('…')` and add the English line to `src/i18n-en.ts`. `npm test` fails if a translation is missing.

## Deploy to Cloudflare (free tier)

1. Create an account at [dash.cloudflare.com](https://dash.cloudflare.com), then run `npx wrangler login`.
2. Create the database:
   ```sh
   npx wrangler d1 create cashkeeper
   ```
   Copy the printed `database_id` into `wrangler.jsonc`.
3. Create the R2 photo bucket (enable R2 in the Cloudflare dashboard first; the free tier includes 10 GB):
   ```sh
   npx wrangler r2 bucket create cashkeeper-photos
   ```
   To skip R2, remove the `r2_buckets` block from `wrangler.jsonc`; photos are then stored in D1.
4. (Recommended) Set a signup code so that strangers who find the link cannot create accounts:
   ```sh
   npx wrangler secret put SIGNUP_CODE
   ```
   The first user enters this code in the *Invite code* field when signing up. Everyone else signs up through a QR code from **Profile → Share the app**.
5. Deploy:
   ```sh
   npm run deploy
   ```
   This builds the app, applies database migrations and publishes it at `https://cashkeeper.<your-subdomain>.workers.dev`.

## Install on iPhone with a QR code

1. Open the HTTPS link on a computer; the page shows a QR code. Open the **Camera** on the iPhone and scan it.
2. Safari opens the **Install CashKeeper** page. It detects the iOS version and walks through the steps: **Share** (iOS 26: **•••** → **Share**) → **Add to Home Screen** → turn on **Open as Web App** → **Add**.
3. Open **CashKeeper** from the Home Screen and sign up. If the server has a `SIGNUP_CODE`, enter it in the *Invite code* field.
4. Share with friends: **Profile → Share the app**. They scan the QR code on your screen. The invite code is shown on the install page and filled in at sign-up; if it is missing, tap **Paste** in the *Invite code* field. Everyone gets their own book.

If someone opens the link inside Zalo, Messenger or Facebook, the page explains how to reopen it in Safari, because the browsers inside those apps cannot install web apps.

## Quick transfer scan shortcut

The full guide is in the app: **Profile → Quick transfer scan**. In short:

1. In the app, create your private shortcut link (one per person; do not share it).
2. In the **Shortcuts** app, create a shortcut named **CashKeeper quick scan** with 4 actions:
   - Take Screenshot
   - Extract Text from Image
   - Get Contents of URL: paste the link; method `POST`; request body *Form* with a file field `photo` = Screenshot and a text field `text` = Text
   - Open URLs
3. **Settings → Accessibility → Touch → Back Tap → Triple Tap** → choose the shortcut.

The classify page opens in Safari through a one-time link, so you do not need to sign in to Safari. If you close it before saving, the screenshot waits under **To classify** on the app's home screen.

## Limits of the web version

These are iOS restrictions for web apps:

- No Home Screen widgets.
- A shortcut cannot open the Home Screen app directly; iOS only lets it open Safari, so classification happens on a Safari page.
- No reading of bank balance notifications.

A native iOS app would remove these limits.

## OCR licenses

Tesseract.js and the Vietnamese and English language data are listed with their licenses in `public/ocr/`.
