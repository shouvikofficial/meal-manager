# 🏠 Flat Manager

**Flat money manager — add what you bought, split equally, see who will pay whom.**

Built by **Shouvik Dhali** — Computer Science Engineer · Research & Development · AI & Machine Learning · Full-Stack Development.

Flat Manager is a professional, easy-to-use web app for flatmates. When anyone buys food or anything for the flat, they add the product name and price. The app splits the cost equally, calculates due and get-back money automatically, and shows clearly **who will pay whom** — in simple, easy words everyone can understand.

## Features

- **Real accounts** — every flatmate creates an account with their own email and password. New flatmates join with the flat invite link or invite code (the flat is not fixed to a set number of people). The link (`/?invite=CODE`) and code are one-time use: they work for one flatmate only, and after they join a new code and link are made automatically for the manager. Opening the link goes straight to the join flow (logged out: create account and pick a name; logged in: pick a name and confirm); names are shown only after the server checks the code, and a used/invalid link shows an easy error.
- **Add what you bought** — compact one-screen form: product + price, smart name suggestions learned from your flat's most-bought items (name only — you write the price), split equally between current flatmates. A purchase is automatically "Paid by you"; only a manager can choose a different payer.
- **Who will pay whom** — clear cards like "one flatmate will pay another ৳100", counted directly between two people (if you owe someone and later they owe you a share, the two amounts cancel first — dues are never rerouted through a third flatmate), with a Pay button that fills in the person and amount automatically. Partial payments are supported (the remaining due stays), and paying **more** than the due is supported too: the extra stays as advance after the receiver confirms — the line flips (receiver will pay payer the extra) and future purchases between the two cancel against it first.
- **Payment proof** — tapping "I paid" does not clear a due. It waits until the receiver confirms **"I got the money"** from their own account (compact optional comment box: how/when paid or TrxID, shown to the receiver when confirming, and in Payments/History). A flatmate can send **many payment requests, one amount at a time** — each waits separately and the receiver confirms or rejects each one. Waiting requests may together pass the current due only by the advance part of an overpayment (due ৳350, paid ৳500 → ৳150 advance); once waiting requests cover the whole due, no new request for that pair can be recorded until the receiver confirms/rejects or a new purchase raises the due, so the same money cannot be recorded twice. The app shows due, waiting and still-to-pay amounts in easy words. Once confirmed, a payment is finished and cannot be claimed again or deleted by flatmates.
- **Monthly calendar** — see each day's total spent, tap a day to see that day's purchases. No monthly reset; running totals keep going.
- **Version and What's new** — More shows the app version (currently 1.0) beside the developer credit. Existing users see a one-time What's new card per version (after install/notification prompts, before the tour); new users never see it. To release: bump `APP_VERSION` and `WHATS_NEW` in `lib/version.ts` (Bangla in `lib/i18n.ts`) and the service-worker `VERSION` in `public/sw.js`.
- **Full history** — every add, change (old → new), delete, payment and member change, with who did it and when. History older than 2 months is removed automatically; purchases and dues always stay.
- **Manager control** — one main manager. A manager can make another flatmate a manager (full manager access) — after confirming, he must write his own login password to complete it — or remove his manager role; the main manager role can never be removed. Managers manage the invite code, remove flatmates (removing a flatmate deletes all his information and calculations — his purchases, payments, shares and history — and everyone's due is calculated again), and correct anyone's entry. A normal flatmate can change or delete only their own entry, never another flatmate's. Every delete — purchase, payment, removing a flatmate, leaving a flat, deleting a whole flat — asks for the person's own login password again in the confirmation dialog, and the server checks it before anything is deleted.
- **Separate flats, one account** — anyone can create their own flat (they become its main manager) or join a flat with its invite code. Each flat's members, purchases, dues, history and invite code are fully separate; another team never mixes with your flat. One email + password is one account that can belong to many flats: log in once, switch flats from the flat name / More menu, join another flat or create a new one without a second password. Roles are per flat (main manager in one flat, member in another). Removing a flatmate removes only that flat's membership and data; his account always stays — he moves to another of his flats, or to the create/join screen if none is left, and his email + password login keeps working. In More → Your flats every flat has a dots (⋯) menu: a member or manager can remove another flat from there (his data in that flat is deleted, his account and other flats stay), and the main manager can delete another whole flat from the same menu, with Manager mode on and his password; everyone's data in that flat is deleted and every account stays. The flat he is entered in now cannot be removed — the menu item is disabled with a note to switch to another flat first (also enforced on the server).
- **Split with some people** — a purchase can be split between all flatmates (normal) or only chosen people.
- **Backup & restore** — a manager can download a restorable backup file (JSON) from Members, or an Excel-openable CSV. Restore (manager password required) replaces purchases/payments/history in that flat; members and accounts stay. In Create account, “Restore from backup” starts a brand-new flat from a backup file, with the creator as main manager. No passwords, emails or codes are inside a backup.
- **Forgot password** — no email service is configured, so there is no email reset. A flat manager gives a one-time code from Members (works once, 24 hours); the flatmate logs in with email + code and sets a new password. Making the code kills the old password at once, so a stolen password is locked out too. Login, invite-code checks and account creation are rate-limited per visitor address (20 tries / 10 minutes) so passwords and invite codes cannot be guessed try after try. A manager can never reset the main manager — if the main manager forgets and no other manager exists, an email service will be needed later. Logged-in users can also change their password in More → Your account.
- **Works everywhere** — phone (bottom tabs), tablet (side rail), laptop/PC (sidebar). Fast, solid, simple interface.
- **Installable app** — opened in a browser, a blurred full-screen popup offers **Install app** (real install, big button) on every refresh/open; **Skip / পরে করব** closes it for that view only and it comes back next time. On iPhone it shows easy Add to Home Screen steps. Never shown once installed/standalone.
- **Reminder notifications** — two, both manual only: if a flatmate owes you money, tap **Remind / মনে করান** on that due line and their phone gets one push ("Shouvik তোমার কাছে ৳১০০ পাবে"); if you paid and the payment is waiting, tap **Remind** on that waiting payment and the receiver gets a push to confirm ("Shihan ৳৬০ দিয়েছে। ট্যাপ করে confirm করুন।"). After sending, the button shows a live 1-hour countdown (server cooldown, so refresh/other devices match). Nothing is ever sent automatically. On Home, a card asks to turn notifications on (with the reason) on every refresh/open until they are on; Skip closes it for that view only, and it never shows once on. Each person can also turn notifications on in More → Your account; the same pair/payment can be reminded at most once an hour. Needs the `VAPID_*` environment variables (see below); without them the feature is hidden.

## Tech stack

- **Next.js (App Router) + TypeScript + React**
- **PostgreSQL** via `DATABASE_URL` (Neon, Supabase, or Vercel Postgres) — tables are created automatically on first run
- Passwords hashed with scrypt; secure httpOnly session cookies
- No heavy dependencies: `next`, `react`, `pg`, and server-only `web-push` (never shipped to the browser)

## Run on your computer

```bash
npm install
cp .env.example .env.local   # fill in the values below
npm run dev                  # http://localhost:3000
```

Environment variables (see `.env.example`):

| Variable | What it is |
|---|---|
| `DATABASE_URL` | Postgres connection string. Leave empty only for local testing — then data is kept in `data/local-db.json` on your computer (writes queue one at a time and save atomically, so concurrent local use cannot corrupt or wipe it; production reads do not take the write lock). **Never leave it empty on Vercel.** |
| `ADMIN_EMAIL` | The main manager email (original flat only; new flats' creators are their own main managers). The main manager creates his account and logs in with this exact email — no admin code needed. Nobody else can claim the main manager account. Member names are never shown to logged-out visitors; names appear only after a correct flat invite code. |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push keys for the manual due-reminder notification. Generate once with `npx web-push generate-vapid-keys`; subject is a `mailto:` address. The private key is a server secret — never commit it. Without all three, notifications are unavailable and Remind buttons are hidden. |
| `GROQ_API_KEY` | Groq key for (1) iPhone voice fallback: Safari has no SpeechRecognition, so the Add page records a short clip (max 15 s) and `POST /api/transcribe` (signed-in members only, size/rate limited) writes it down with Groq Whisper (`whisper-large-v3-turbo`); and (2) receipt photo reading: `POST /api/receipt-vision` (signed-in only, size/rate limited) sends a COLOR crop of the writing band first (EXIF rotation baked in, auto-cropped with generous margin, upscaled to 1800px q0.92, NO grayscale/levels/binarise — that treatment garbled names and dropped items) and retries the full original photo once only if the crop reading has fewer than 2 items or garbled names and merges the two vision readings (max 2 vision calls per photo) to Gemini Vision primary (`gemini-flash-latest` alias, override with `GEMINI_VISION_MODEL`, key `GEMINI_API_KEY`) with Groq Vision (`qwen/qwen3.8-27b`, override with `GROQ_VISION_MODEL`) as fallback only when Gemini fails/is rate-limited (a Gemini not-a-list answer is authoritative, no Groq call) and returns only the item+price list — the photo is never stored, a non-list photo (certificate etc.) returns no items and is never OCR-rescued into items, merged readings collapse only garbled-vs-clean duplicates (identical lines from one reading stay), a far/dark/blurred photo whose reading disagrees or comes back garbled still shows its items editable with a check-carefully note under them (a closer, straight photo in good light reads better); the closer-photo warning stands alone only when zero items were found, online reading is AI-only (no on-device OCR download, run, wait or price merge — OCR cross-check introduced its own errors); on-device OCR runs only offline or when no vision key (Gemini/Groq) is configured, and then only a clean, grocery-like, decent-confidence reading fills the form (garbled OCR never fills it). ONE receipt photo per user per Asia/Dhaka day for everyone (main manager included; Groq free is only 100 requests/day total) ON by default — only env `RECEIPT_DAILY_LIMIT=off` disables it for testing (then nothing is claimed/recorded), server-enforced in the DB state and claimed only when a vision call is actually made — the full-photo retry of the same photo (same client receiptId) counts as the same receipt, and if neither AI can read (quota/auth/model/no key) the claim is given back; a second photo the same day gets a clear BN/EN "today's receipt already used, try tomorrow or write/say it" message. Other online failures show the real cause — Groq 429 quota = wait a few minutes, key/model errors named in easy BN/EN words only (no diagnostic codes shown). HEIC camera photos the browser cannot decode (Android Chrome) are converted to JPEG in the app first (heic2any at full resolution q0.95, lazy-loaded only when a HEIC photo is picked; the rotation from the HEIC EXIF/irot is baked in during shrink since the converted JPEG carries no EXIF, with an aspect guard against double-rotation). Server secret only — never commit it or send it to the browser. Without it, iPhone voice shows an easy "not set up yet" message, Android voice still works, and receipts use on-device OCR only. |

### First-time setup

1. Open the app → **Create account** → **I am the main manager**.
2. Write your main manager email (the `ADMIN_EMAIL` you set) and create a password. No code is needed.
3. Log in → **Members** (Manager mode on) → **Copy invite link** / **Share**, or copy the **flat invite code**, and give it to one flatmate. One link/code works for one flatmate only.
4. The flatmate opens the invite link (or **Create account** → writes the invite code) → chooses their name → writes email and password.
5. After they join, the old code stops working and a new code comes automatically in **Members**. Give the new code to the next flatmate (a later new flatmate chooses **+ New flatmate**).

## Deploy on Vercel

1. Push this project to GitHub (see below).
2. Create a free Postgres database (for example [Neon](https://neon.tech) or Supabase) and copy its connection string.
3. On [vercel.com](https://vercel.com): **Add New → Project → Import** the GitHub repository.
4. In **Environment Variables**, add `DATABASE_URL` (the connection string) and `ADMIN_EMAIL` (the main manager email).
5. Click **Deploy**. Your app link will be like `meal-manager-xxxx.vercel.app`.
6. Open the link and do the first-time setup above.

## Upload to GitHub

```bash
git init
git add .
git commit -m "Flat Manager: flat money manager"
git branch -M main
git remote add origin https://github.com/shouvikofficial/meal-manager.git
git push -u origin main
```

Create the empty `meal-manager` repository on GitHub first (no README/license, so the push is clean). `.gitignore` already keeps `node_modules`, `.next`, `.env` files, and local test data out of GitHub. **Never commit real secrets.**

## Offline (installed app)

A lean service worker (`public/sw.js`, no libraries) caches the app
shell, logo, manifest and hashed static assets, plus the last
successful `/api/state` answer **on that device only**. With no
internet the installed app still opens, shows the last saved
information read-only with an offline banner (English/Bangla), and
blocks changes with a toast until internet is back — then it
refreshes by itself. Writes are never cached or queued. Logging out
clears the saved information from the device.

**On each deploy that changes the app shell, bump `VERSION` in
`public/sw.js`** so old caches are deleted. Navigations and
`/api/state` are network-first, so the app cannot stay stale forever.

## Tests

```bash
npm test        # core money-logic checks (split, due, partial payment,
                # receiver confirmation, locked payments, manager rules,
                # calendar totals, history cleanup)
npm run build   # production build check
```

## Project structure

```
app/page.tsx          All screens (Home, Add purchase, Purchases, Due money,
                      Monthly calendar, History, Members, Login)
app/api/state         Read app state (safe view, no password hashes)
app/api/action        All write actions, checked on the server
lib/core.ts           Money logic + rules (split, due, payments, history)
lib/store.ts          Postgres storage (local file only for local testing)
scripts/test-core.mjs Automated core-logic tests
```

