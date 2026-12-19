# ScreenGuardian Platform — System Architecture

## 1. High-Level Topology

```mermaid
flowchart LR
    subgraph Clients["Native & Web Enforcement Layer"]
        AND["Android Agent\n(Kotlin + AccessibilityService\n+ UsageStats + Overlay)"]
        IOS["iOS Agent\n(Swift + FamilyControls\n+ DeviceActivityMonitor)"]
        DSK["Desktop Companion\n(Node.js Watcher Daemon)"]
        WEB["Web Command Center\n(React + Vite + Tailwind)"]
    end

    subgraph Edge["Edge / Proxy Layer"]
        NGX["Nginx Reverse Proxy\n(TLS, Rate Limit, SSE)"]
    end

    subgraph Core["Backend Core (services/backend-api)"]
        API["REST API v1\n(Auth, Policy, Telemetry,\nGuardians, Analytics)"]
        ENG["Shared Policy Engine\n(packages/shared-core)"]
        SSE["Real-Time Event Hub\n(Server-Sent Events)"]
        SCH["Background Scheduler\n(Rollover, Dead-Man Switch,\nDowntime Transitions)"]
        AUD["Hash-Chain Audit Log\n(SHA-256 Tamper Evident)"]
    end

    subgraph Storage["Persistence"]
        DB["SQLite (WAL Mode)\n/ PostgreSQL Profile"]
        WH["Guardian Webhooks\n(HMAC-SHA256 Signed)"]
    end

    AND --> NGX
    IOS --> NGX
    DSK --> NGX
    WEB --> NGX
    NGX --> API
    NGX --> SSE
    API --> ENG
    API --> DB
    API --> AUD
    API --> SSE
    API --> WH
    SCH --> DB
    SCH --> SSE
    SCH --> AUD
```

## 2. Real-Time App-Closing Enforcement Sequence

```mermaid
sequenceDiagram
    participant U as User (Foreground App)
    participant A as Android AccessibilityService
    participant C as Local Policy Cache
    participant S as Backend API (/telemetry/event)
    participant E as Policy Engine
    participant O as OverlayBlockerManager
    participant G as Accountability Guardian

    U->>A: Opens TikTok (TYPE_WINDOW_STATE_CHANGED)
    A->>C: Fast offline policy check (<5ms)
    alt Cached limit already exceeded or Strict Lockout active
        A->>U: performGlobalAction(GLOBAL_ACTION_HOME)
        A->>O: Launch full-screen blocker overlay
    end
    A->>S: POST /api/v1/telemetry/event (HMAC signed)
    S->>E: evaluateEnforcement(policy, app, session, history, schedules)
    E-->>S: Action=FORCE_CLOSE_HOME, Risk=92, Reason="Daily goal exceeded"
    S->>S: Write usage log + SHA-256 audit chain + update lockout state
    S-->>SSE: Broadcast enforcement.command to paired devices
    S-->>G: Dispatch webhook alert (if severity >= HIGH)
    S-->>A: { action: "FORCE_CLOSE_HOME", challenge, cooldownSeconds }
    A->>U: Force home + show friction/cooldown/guardian screen
```

## 3. Extreme-Usage Composite Risk Model (0–100)

The policy engine in `packages/shared-core/src/policy-engine.js` computes a weighted composite risk score rather than relying on a single dumb timer:

- **Daily Screen Goal Burn (0–35 pts)**: `totalDailySeconds / dailyGoalSeconds`, accelerated sharply above 85% and 100%.
- **Continuous Session Fatigue (0–25 pts)**: `currentSessionSeconds / sessionLimitSeconds`.
- **Target App Quota Pressure (0–20 pts)**: per-app usage vs. per-app limit (and category budget pressure).
- **Behavioral Spike Multiplier (0–15 pts)**: excessive unlock/pickup rate + rapid scroll velocity bursts (doomscrolling detection).
- **Late-Night Vulnerability Bonus (+0–15 pts)**: extra sensitivity during configured late-night window (e.g., 22:00–06:00).
- **Hard Escalation Overrides**: Bedtime/Downtime windows, active Focus/Exam mode, or `strictBlock` app hitting its cap jump straight to `FORCE_CLOSE_HOME` / `STRICT_LOCKOUT` / `DEVICE_DOWNTIME`.

## 4. Enforcement Action Ladder

| Action | Trigger Example | Android Behavior | iOS Behavior |
| --- | --- | --- | --- |
| `ALLOW` | Under thresholds, or whitelisted essential app | No interruption | No shield |
| `WARN` | Risk ≥ 65 or ≥ 80% of goal/app cap | Heads-up warning banner + haptic | Local notification |
| `THROTTLE_GRAYSCALE` | Risk ≥ 78 or continuous scroll burst | Dim/grayscale overlay cue | Notification + wind-down reminder |
| `SOFT_OVERLAY` | Continuous session limit hit | Dismissible mindful pause screen | Custom shield (defer allowed) |
| `FORCE_CLOSE_HOME` | Per-app cap hit or extreme usage spike | `GLOBAL_ACTION_HOME` + close overlay | ManagedSettings `application` shield |
| `STRICT_LOCKOUT` | Daily screen goal exceeded or Focus violation | Hard lock overlay + friction/guardian | Hard shield (no skip button) |
| `DEVICE_DOWNTIME` | Bedtime / Exam schedule active | Block all non-whitelisted apps | Full category shield except allowed |

## 5. Anti-Tamper Threat Model & Defenses

1. **Force-stopping or uninstalling the blocker**:
   - Android `DeviceAdminReceiver` blocks one-tap uninstall.
   - `AccessibilityService` intercepts `com.android.settings` screens for Accessibility, App Info, Device Admin, and Date/Time when Strict Mode is active.
2. **Changing device clock to bypass daily limits**:
   - Server evaluates authoritative UTC time + configured user timezone and flags client clock drift > 120 seconds in the audit log.
3. **Turning off Strict Mode in a moment of impulse**:
   - Downgrading strictness or raising daily goal requires waiting out `strictCooldownMinutes` (pending policy change request queue) or Guardian approval.
4. **Silently killing the agent / disabling internet**:
   - Backend dead-man's switch marks devices `STALE` after `STALE_DEVICE_THRESHOLD_SECONDS`, logs an anti-tamper event, and alerts guardians.
5. **Rewriting historical logs / stats**:
   - Every audit entry stores `prev_hash` and `entry_hash = SHA-256(prev_hash + canonical_payload)`. Endpoint `/api/v1/audit/verify` detects any tampering.
6. **Emergency safety guarantee**:
   - Phone calls (`dialer`), Contacts, Emergency/SOS, Alarms, and Maps stay strictly whitelisted and cannot be accidentally blocked.
   - Limited daily Emergency SOS temporary passes prevent dangerous lockouts in genuine emergencies.

## 6. Horizontal Scaling Path

- **Single Node (Default)**: SQLite in `WAL` mode handles thousands of writes/sec with zero external infrastructure.
- **Multi-Node Production**: Switch DB adapter to PostgreSQL + Redis Pub/Sub backing the SSE event hub, run stateless `backend-api` replicas behind Nginx/Ingress (`infra/k8s/`), and run the scheduler as a single Kubernetes `CronJob` / leader-elected worker.
