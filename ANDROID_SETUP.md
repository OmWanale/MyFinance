# Android Application & Offline-First Setup (Capacitor)

My Finance preserves the existing **React + Vite + JavaScript (ES modules)** frontend and **Express + PostgreSQL** backend. No React Native rewrite is required.

## Status on This Machine

- `apps/web/capacitor.config.json` and the IndexedDB idempotent offline transaction queue (`apps/web/src/lib/offline-sync.js`) + backend `POST /api/v1/sync/transactions` endpoint (`Transaction.clientRequestId @unique`) are implemented and ready.
- **Native Android tooling (`java`, `javac`, `gradle`, `ANDROID_HOME` / Android Studio SDK) is NOT installed on this workstation**, so native APK/AAB builds and airplane-mode emulator verification could not be executed here.

## Steps to Build the Android App Locally

1. Install **JDK 17+** and **Android Studio** (with Android SDK Platform 34+ & Build Tools). Set `ANDROID_HOME`.
2. From `apps/web`, install Capacitor packages and initialize Android:
   ```powershell
   pnpm --filter @my-finance/web add @capacitor/core @capacitor/android
   pnpm --filter @my-finance/web add -D @capacitor/cli
   Set-Location apps/web
   npx cap add android
   ```
3. Configure production HTTPS API URL in `apps/web/.env.production`:
   ```env
   VITE_API_URL=https://api.your-domain.com
   ```
4. Build the web app and sync to Android:
   ```powershell
   pnpm build
   Set-Location apps/web
   npx cap sync android
   npx cap open android
   ```
5. For encrypted local storage on Android devices, add `@capacitor-community/sqlite` (or SQLCipher-backed Capacitor plugin) wired into `src/lib/offline-sync.js`. Do not store passwords or session secrets in ordinary local storage.

## Generating a Signed Release & Publishing to Google Play

1. In Android Studio: **Build → Generate Signed Bundle / APK → Android App Bundle (`.aab`)**.
2. Create an upload keystore and store passwords securely outside Git.
3. Upload the signed `.aab` in **Google Play Console** (Internal Testing track first), complete the Data Safety declaration, and roll out to Production after testing login, session handling, airplane-mode queueing, duplicate prevention, and reconnection sync against PostgreSQL.
