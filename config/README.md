# Brelvano Configuration & Secrets Folder (`config/`)

All project connection settings, API keys, and Firebase configuration are organized in this folder:

- **`config/firebase.ts`** — Firebase Web SDK initialization (Firestore Database + Google Authentication), connected automatically to `../firebase-applet-config.json`.
- **`config/env.ts`** — Server-side environment variable loader (`process.env.*`) for Admin Passcode, MongoDB, bKash, Nagad, Resend Email API, SMS, and Analytics Pixels.
- **`config/index.ts`** — Barrel export for server configuration helpers.

## Where to Set Your Secret Values

Set private keys in **AI Studio → Settings → Secrets** (or **Vercel → Project Settings → Environment Variables**). Never paste private API keys directly into source code:

| Key Name | Purpose | Required? |
| --- | --- | --- |
| **Firebase (Auto-Connected)** | Connected via `firebase-applet-config.json` & `config/firebase.ts` | Ready |
| `ADMIN_PASSCODE` | Optional Super Admin override password | Optional |
| `SESSION_SECRET` | Optional session signing secret | Optional |
| `RESEND_API_KEY` | Resend Email API key for live transactional emails | Recommended |
| `RESEND_FROM_EMAIL` | Verified Resend sender address (e.g. `Brelvano <orders@yourdomain.com>`) | Recommended |
| `ADMIN_NOTIFICATION_EMAIL` | Admin alert email inbox | Optional |
| `MONGODB_URI` | Optional MongoDB connection string | Optional |
| `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD` | Official bKash payment credentials | Optional |
| `NAGAD_MERCHANT_ID`, `NAGAD_PUBLIC_KEY`, `NAGAD_PRIVATE_KEY` | Official Nagad payment credentials | Optional |
| `SMS_PROVIDER_API_KEY`, `SMS_SENDER_ID` | Bangladesh SMS gateway credentials | Optional |
| `GA4_MEASUREMENT_ID`, `META_PIXEL_ID`, `TIKTOK_PIXEL_ID`, `GSC_VERIFICATION_CODE` | Marketing & analytics tracking IDs | Optional |
