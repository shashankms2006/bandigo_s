# BandiGo — Food Truck SaaS Platform

Mobile-first authentication, multi-role operations, 5-language support, QR ordering entry, and Gemini AI tools for **BandiGo** food trucks.

Built with **Next.js 14 (App Router)**, **TypeScript**, **Tailwind CSS**, **Server-side OTP (Fast2SMS / Console)**, **bcryptjs passwords**, **Firestore (Admin SDK only)**, **jose signed cookies**, **Edge middleware**, and **Gemini AI**.

---

## Architecture Overview

### Phase 1: Accounts, Roles & Password + OTP Auth
- **Roles (`/login` and `/`):** `Customer`, `Owner`, `Cashier`, `Cook`. Opening `/` or `/login` always shows the `"Who are you?"` selector (no auto-redirect from an active session).
- **Two-tab Auth (`/auth?role=...`):** **Sign in | Create account**:
  - **Sign in:** `+91` phone + password, Show Password toggle, **Forgot password?** (OTP + reset password), 5-attempt lockout for 5 minutes, and generic `"Phone number or password is incorrect"` errors.
  - **Create account:**
    - **Customer:** Phone + OTP + Name + Password -> `/customer`.
    - **Owner:** Phone + OTP + Name + Password + Truck Name (creates `trucks/{id}` with unique `BG-XXXXX` code) -> `/owner`.
    - **Cashier / Cook:** Phone + OTP + Name + Password + Truck Code -> creates a `pending` document in `joinRequests` and routes to `/pending` until approved by the Owner in `/owner/staff` (auto-approved if the Owner already added that phone with the matching role).
  - One phone number maps to one account and one role.
- **Passwords:** Minimum 8 characters, at least 1 letter and 1 number, common-password rejection, hashed with `bcryptjs` (cost 12).
- **Sessions & Trusted Devices:**
  - **Staff (`owner`, `cashier`, `cook`):** `bandigo_session` is a browser-session `httpOnly` cookie; closing/reopening the app or opening `/` on a trusted device shows the `"Welcome back, {name}"` 4-digit PIN quick-unlock screen (no role or phone screens). PINs are hashed with `bcryptjs` (cost 12), bound to `trustedDevices/{deviceId}`, reject trivial PINs (`0000`, `1234`, repeated digits), rate-limit per device & IP, and lock for 5 minutes after 5 wrong attempts (after which full password is required).
  - **Idle Lock & Kitchen Read-Only Mode:** `/owner/*` and `/counter` lock in-place after 5 minutes of inactivity (`NEXT_PUBLIC_STAFF_IDLE_SECONDS=300`) without losing unsaved work or locking on normal page navigation. `/kitchen` stays visible as a read-only live order board after idle (`NEXT_PUBLIC_KITCHEN_IDLE_SECONDS=900`) and prompts for PIN before any order action (`Start Prep`, `Mark Ready`, `Undo`, `Edit`).
  - **Shared Truck Tablet:** Owners can mark a browser as a Shared Truck Tablet in `/owner/staff`; the lock screen displays tiles for active staff (name + initials only, no phone numbers), and every order action records `performedByUserId`, `performedByName`, and `performedByRole`.
  - **Customers:** Remembered for 30 days on a device (`bandigo_device` + `bandigo_session`); opening `/` shows `"Welcome back, {first name}"` + **Continue** -> `/customer/scan` (or `"Not you?"` to clear). Direct `/t/[truckCode]` links open the truck menu without login; checkout payment, full order history, and phone changes require password or OTP re-verification (`bandigo_reverified`).
  - **Owner Security Controls:** Deleting staff, revoking trusted devices, or changing phone numbers in `/owner/staff` requires password/OTP re-verification.
- **Security & Rate Limits:** Server-side OTP (`HMAC-SHA256`), 30s per-phone cooldown, 5 sends/hour per phone, 20 OTPs/hour per IP, 30 failed logins/15m per IP, per-device/IP PIN limits, and global daily cap `OTP_DAILY_CAP` (default `200`).

### Phase 2: 5-Language UI & Menu Translation
- **Languages:** English (`en`), తెలుగు (`te`), ಕನ್ನಡ (`kn`), हिन्दी (`hi`), தமிழ் (`ta`).
- **Static Locales:** All UI strings live in `locales/{en,te,kn,hi,ta}.json` with English fallback for any missing key and dynamic `<html lang="...">` loaded with Google **Noto Sans** scripts (`Devanagari`, `Telugu`, `Kannada`, `Tamil`).
- **One-Time Locale Translation Script:** Run `npm run translate:locales` (requires `GEMINI_API_KEY`) to translate `locales/en.json` into `te`, `kn`, `hi`, and `ta` for human review.
- **Live Menu Translation (`POST /api/ai/translate`):** Batch-translates truck menu dishes on `/t/[truckCode]` and caches translations in Firestore `translations/{hash}_{lang}`. Truck names remain as written by the owner.

### Phase 3: Gemini AI Features (Server-Only)
All Gemini requests run strictly server-side (`lib/ai/gemini.ts`) using `GEMINI_API_KEY` (never `NEXT_PUBLIC_*`), require an active session, validate inputs with `zod`, enforce per-user and global daily caps in `aiUsage`, and never send PII (phone numbers, passwords, or real user names) to Gemini.
1. **AI Menu Writer (`/owner/menu`, `POST /api/ai/menu-writer`):** Generates dish description, Veg/Non-Veg suggestion, and tags with **Accept / Regenerate / Edit** controls and auto-translates on save.
2. **AI Dish Photo (`/owner/menu`, `POST /api/ai/dish-photo` + `/api/menu-images/upload`):** Generates dish photography, compresses to WebP under `300 KB` via `sharp`, stores in Firestore `menuImages`, serves at `/api/menu-images/[id]` with immutable cache headers, and falls back smoothly to file upload if the Gemini plan does not support image generation.
3. **Owner Daily Insights (`/owner`, `POST /api/ai/insights`):** Summarizes anonymized aggregate counts (orders, items sold, menu stats) in the owner's preferred language.
4. **Customer Menu Assistant (`/t/[truckCode]`, `POST /api/ai/menu-chat`):** Answers menu-only questions in the customer's chosen language with prompt-injection delimiters.

---

## Firestore Data Model & Security Rules

All client reads/writes are blocked in `firestore.rules`; access happens exclusively via the Firebase Admin SDK:
- `users/{id}` — phone, name, role, passwordHash, truckId, status, preferredLanguage, lockout fields
- `trucks/{id}` — name, truckCode, ownerId, isOnline, createdAt
- `joinRequests/{id}` — userId, userName, userPhone, truckId, role, status
- `menus/{id}` — truckId, name, description, price, isVeg, tags, imageId, imageAiGenerated, aiDescription, translations
- `menuImages/{id}` — compressed `< 300 KB` WebP (`dataBase64`), `aiGenerated`, `truckId`
- `translations/{hash}_{lang}` — cached dynamic menu translations
- `trustedDevices/{deviceId}` — bound staff/customer/shared-tablet device records (`pinHash` or `staffPins`, `revoked`, `expiresAt`)
- `aiUsage/{id}`, `otpRequests/{phone}`, `otpRateLimits/{key}`, `loginRateLimits/{key}`, `pinRateLimits/{key}`, `orders/{id}`

Deploy rules with:
```bash
firebase deploy --only firestore:rules
```

---

## Environment Setup

1. Copy `.env.example` to `.env.local`:
   ```bash
   cp .env.example .env.local
   ```
2. Configure Firebase Admin (`FIREBASE_ADMIN_*`), `SESSION_SECRET`, `OTP_SECRET`.
3. Configure OTP provider:
   - `OTP_PROVIDER=console` prints 6-digit OTPs in the Next.js server terminal (blocked in production).
   - `OTP_PROVIDER=fast2sms` sends real SMS using `FAST2SMS_API_KEY`.
4. Configure Gemini AI:
   - Create an API key in [Google AI Studio](https://aistudio.google.com/apikey) and set `GEMINI_API_KEY=...` in `.env.local`.
   - Default models (verified against official Gemini docs):
     - `GEMINI_TEXT_MODEL=gemini-3.5-flash-lite`
     - `GEMINI_IMAGE_MODEL=gemini-3.1-flash-image`
   - Optional daily limits: `AI_OWNER_TEXT_DAILY_LIMIT=30`, `AI_OWNER_IMAGE_DAILY_LIMIT=5`, `AI_CUSTOMER_TEXT_DAILY_LIMIT=20`, `AI_GLOBAL_TEXT_DAILY_CAP=500`, `AI_GLOBAL_IMAGE_DAILY_CAP=100`.

---

## Running & Scripts

```bash
npm install
npm run dev               # Start local dev server at http://localhost:3000
npm run typecheck         # TypeScript check
npm run lint              # ESLint check
npm run build             # Production build
npm run translate:locales # Translate locales/en.json into te/kn/hi/ta via Gemini
```

> **Camera HTTPS Note:**
> Browser camera access on `/customer/scan` requires **HTTPS** in production (`http://localhost` works locally). On mobile devices over LAN, use an HTTPS tunnel or deploy with HTTPS, or use **Upload QR** / **Enter truck code manually**.

---

## Test Checklist

### 1. Customer Opening From the App
1. Open `/` or `/login`, choose **Customer**, create or sign in to a customer account -> lands on `/customer`.
2. Close/reopen `/` -> sees brief **"Welcome back, {first name}"** with a large **Continue** button and a small **"Not you?"** link.
3. Tap **Continue** -> opens `/customer/scan` without asking for a PIN.
4. Return to `/` and click **"Not you?"** -> clears the remembered customer device cookie and shows the role selector.

### 2. Customer Opening From a Scanned Truck Link (`/t/[truckCode]`)
1. Open `/t/<BG-XXXXX>` directly in a fresh/guest browser -> opens the truck's menu immediately (no scanner, no welcome screen, no sign-in required to browse).
2. On a remembered customer device, open `/t/<BG-XXXXX>` -> shows small **"Welcome back, {name}"** greeting at the top of the menu.
3. Add items to the bag and tap **Checkout** -> guest prompts Sign in / Create account; signed-in customer prompts **Confirm before payment** (password or OTP re-verification) before creating the order in `orders/{id}`.
4. On `/customer`, verify **View order history** and **Change phone number** both require password or OTP re-verification.

### 3. Staff PIN Unlock
1. Sign in as **Owner**, **Cashier**, or **Cook** with phone + password -> prompts to create and confirm a non-trivial 4-digit PIN (verify `0000` and `1234` are rejected).
2. Close and reopen the app (or click **Sign out** and visit `/`) -> immediately shows **"Welcome back, {firstName}"** + 3×4 keypad (no role or phone screens).
3. Enter 5 wrong PINs -> verify 5-minute lock countdown; after it expires (or immediately via **"Use password instead"**), verify full password sign-in is required to re-enable quick unlock.
4. Click **"Not you? Switch user"** -> revokes the trusted device record and returns to the role selector.

### 4. Idle Lock (`/owner` and `/counter`)
1. For fast local testing, set `NEXT_PUBLIC_STAFF_IDLE_SECONDS=15` in `.env.local` and restart `npm run dev`.
2. Navigate between `/owner`, `/owner/menu`, `/owner/staff`, and `/owner/qr` -> verify normal navigation does not trigger an idle lock.
3. Start typing a dish name in `/owner/menu` and wait 15 seconds (or 5 minutes default) without interacting -> verify the in-place PIN lock overlay appears and after unlocking with your PIN, your in-progress form input is still intact.

### 5. Kitchen Read-Only Lock (`/kitchen`)
1. Set `NEXT_PUBLIC_KITCHEN_IDLE_SECONDS=15` in `.env.local` (default `900` = 15 minutes), sign in as **Cook**, and open `/kitchen`.
2. Wait until idle timeout triggers -> verify the live order list stays visible with the **"Read-only view (idle)"** banner instead of blocking the screen.
3. Click **Start Prep**, **Mark Ready**, **Undo**, or **Edit** -> verify the PIN modal pops up; unlock with your PIN -> verify the order updates immediately and displays **"Updated by {Cook Name}"**.

### 6. Shared Tablet With Two Staff
1. As **Owner**, open `/owner/staff` -> click **Mark as shared truck tablet**.
2. Have a second active staff member (e.g., **Cashier** or **Cook**) sign in once with phone + password on that tablet (or set their PIN via **Use password instead** -> Set PIN).
3. Lock the screen -> verify tiles show active staff **name + initials** with **no phone numbers**.
4. Tap Staff Member A -> enter PIN A -> update an order (`orders/{id}.actionLog` records Staff Member A); lock and unlock as Staff Member B -> update an order and confirm `lastActionByName` & `actionLog` record Staff Member B.
5. In `/owner/staff`, test **Revoke** on a device or **Remove staff** and confirm it prompts for the owner's password first.
