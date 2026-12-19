# Setup & Deployment Guide

## 1. Local Backend + Tests (Works Out of the Box)
Requirements: **Node.js 22.5+** (recommended: Node 24 LTS).

```bash
cd screen-guardian-platform
npm test                  # Runs policy engine & full API integration tests
npm start                 # Starts API at http://localhost:4000
npm run verify:audit      # Verifies SHA-256 tamper-evident audit log chain
```

Check health:
```bash
curl http://localhost:4000/api/v1/health
```

## 2. Web Command Center (`apps/web-dashboard`)
```bash
cd apps/web-dashboard
npm install
npm run dev               # Opens http://localhost:5173
npm run build             # Builds production bundle into dist/
```
The dashboard automatically connects to `http://localhost:4000/api/v1` (configurable via `VITE_API_URL`) and includes an **offline fallback engine** powered by the exact same shared policy logic.

## 3. Android Native Agent (`apps/android-agent`)
Requirements: Android Studio Hedgehog/Koala+, JDK 17, Android SDK 34+.

1. Open `apps/android-agent` in Android Studio.
2. Set `GUARDIAN_API_URL` in `app/build.gradle.kts` (use `http://10.0.2.2:4000/api/v1` for the Android Emulator, or your LAN/HTTPS server URL for a real device).
3. Build & install on your phone.
4. Generate a **6-digit Pairing Code** in the Web Dashboard → **Devices** tab and enter it in the Android app.
5. Grant the required permissions in order:
   - **Usage Access** (`PACKAGE_USAGE_STATS`) — accurate per-app & screen-on tracking.
   - **Display over other apps** (`SYSTEM_ALERT_WINDOW`) — renders the blocker screen.
   - **Accessibility Service** (`AppGuardianAccessibilityService`) — detects foreground apps immediately and executes `GLOBAL_ACTION_HOME` to close blocked apps & protect Settings.
   - **Device Admin** (`GuardianDeviceAdminReceiver`, optional) — prevents impulse uninstall while Strict Mode is enabled.
   - **Battery Optimization Exemption** — keeps the foreground watchdog alive.

## 4. iOS Companion (`apps/ios-agent`)
Requirements: macOS with Xcode 15+, Apple Developer Account with **Family Controls** entitlement.

1. Create a new SwiftUI App project in Xcode and copy the files from `apps/ios-agent/Sources/`.
2. Add two App Extension targets:
   - `DeviceActivityMonitorExtension`
   - `ShieldConfigurationExtension`
   - `ShieldActionExtension`
3. Enable the **Family Controls** and **App Groups** (`group.com.screenguardian.shared`) capabilities on all targets.
4. Pair with the backend using your 6-digit Pairing Code.

## 5. Desktop Companion Daemon (`apps/desktop-blocker`)
```bash
node apps/desktop-blocker/src/watcher.mjs --dry-run
```
Pass `--api http://localhost:4000/api/v1 --device-token <TOKEN>` to sync with the backend and enforce focus policies on desktop distractions.

## 6. Production Docker Compose Deployment
```bash
cp .env.example .env
# Edit TOKEN_SECRET and WEBHOOK_SIGNING_SECRET in .env!
docker compose -f infra/docker/docker-compose.yml up --build -d
```
Services started:
- `backend-api` (port 4000 internal, persistent SQLite volume)
- `web-dashboard` (built static React app served by Nginx)
- `nginx` reverse proxy (port 80/443 entry point with SSE unbuffered streaming)
