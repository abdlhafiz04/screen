# ScreenGuardian Platform — v2.0

A multi-tier **Digital Wellbeing & Real-Time App Enforcement Infrastructure** designed to automatically detect extreme phone usage, enforce daily/app/session screen goals, **force-close or shield distracting apps**, resist tampering, and coordinate accountability partners across **Android, iOS, Desktop, and Web**.

> **Important OS Reality Check**: A web browser or PWA *cannot* close other apps on Android or iOS due to OS sandboxing. True app-closing requires the **Native Agents** included in this monorepo:
> - **Android (`apps/android-agent`)**: `AccessibilityService` (`GLOBAL_ACTION_HOME`) + `UsageStatsManager` + `SYSTEM_ALERT_WINDOW` full-screen blocker + `DeviceAdminReceiver` anti-tamper lock.
> - **iOS (`apps/ios-agent`)**: Apple Screen Time API (`FamilyControls` + `ManagedSettings` + `DeviceActivityMonitorExtension` + custom `ShieldConfigurationExtension`).
> - **Desktop (`apps/desktop-blocker`)**: Companion daemon supporting policy sync and process/hosts enforcement (safe `--dry-run` default).

---

## Monorepo Architecture

```text
screen-guardian-platform/
├── packages/
│   └── shared-core/          # Zero-dep policy engine, extreme-usage risk detector,
│                             # schedule evaluator, friction challenges, schemas
├── services/
│   └── backend-api/          # Node.js 24 REST + SSE API, node:sqlite migrations,
│                             # scrypt auth, HMAC device signatures, hash-chain audit log,
│                             # guardian approvals, background scheduler
├── apps/
│   ├── web-dashboard/        # Modular React + Vite + Tailwind Command Center
│   │                         # (live SSE monitor, simulator, policies, focus, guardians,
│   │                         #  analytics heatmap, audit trail, device pairing, infra)
│   ├── android-agent/        # Kotlin + Jetpack Compose native Android blocker & watchdog
│   ├── ios-agent/            # Swift + SwiftUI Screen Time API & extensions
│   └── desktop-blocker/      # Cross-platform Node.js companion daemon
├── infra/
│   ├── docker/               # Dockerfiles & docker-compose (API + Web + Nginx + Postgres opt.)
│   ├── nginx/                # Reverse proxy with SSE pass-through & security headers
│   └── k8s/                  # Kubernetes Deployment, Service, ConfigMap, CronJob
├── .github/workflows/ci.yml  # Automated test, build & validation pipeline
├── docs/
│   ├── ARCHITECTURE.md       # System design, data flows, threat model & scaling guide
│   ├── openapi.yaml          # OpenAPI 3.1 REST API specification
│   └── SETUP_GUIDE.md        # Local dev, Android Studio, Xcode & Docker setup
└── tests/                    # Automated unit & end-to-end integration test suite
```

---

## Key Capabilities

| Layer | Feature Highlights |
| --- | --- |
| **Extreme-Usage Engine** | Composite Risk Score (0–100) combining daily goal ratio, continuous session duration, per-app quota burn, unlock/pickup spikes, scroll velocity bursts, late-night multiplier, and violation history. |
| **Escalating Enforcement** | 7-tier action pipeline: `ALLOW` → `WARN` → `THROTTLE_GRAYSCALE` → `SOFT_OVERLAY` → `FORCE_CLOSE_HOME` → `STRICT_LOCKOUT` → `DEVICE_DOWNTIME`. |
| **Anti-Tamper Protection** | Hash-chained immutable audit log (SHA-256), HMAC-signed device telemetry, dead-man's switch for offline agents, Android Settings/Uninstall interception, cooldown-delayed Strict Mode downgrade (e.g., 15–1440 min). |
| **Accountability Guardians** | Invite guardians, real-time violation alerts, remote unlock approval queue (approve/deny with reason + temporary minutes), webhook notifications, limited daily Emergency SOS passes. |
| **Friction Challenges** | Multi-modal server-verified unlocks: hard math, mindfulness pledge typing, guided breathing timer, memory/sequence code, and progressive cooldown escalation (2m → 5m → 15m → 30m → 60m). |
| **Schedules & Focus Modes** | Bedtime Shield, Deep Work, Study/Exam Mode, Weekend Flex, custom time windows, category budgets, emergency whitelist (Phone, Contacts, Maps, Alarms). |
| **Analytics & Gamification** | 24-hour addiction heatmap, 7-day trend rollups, dopamine loop score, streak/XP levels, CSV & JSON export, tamper-evident audit verification. |

---

## Quick Start (Backend + Tests + Dashboard)

Requires **Node.js >= 22.5** (tested on Node 24.17.0 — uses built-in `node:sqlite`, `node:crypto`, and `node:test`).

```bash
# 1. Run full unit + integration test suite
npm test

# 2. Start the backend API + real-time SSE hub + SQLite DB (http://localhost:4000)
npm start

# 3. Run demo desktop enforcement companion (dry-run mode)
npm run dev:desktop

# 4. Run the web command center (in another terminal)
npm --prefix apps/web-dashboard install
npm run dev:web
```

Default seeded demo account (created automatically on first boot if database is empty):
- **Email**: `demo@screenguardian.app`
- **Password**: `Guardian#2026`

See [docs/SETUP_GUIDE.md](docs/SETUP_GUIDE.md) for Android Studio, Xcode, and Docker Compose deployment steps.
