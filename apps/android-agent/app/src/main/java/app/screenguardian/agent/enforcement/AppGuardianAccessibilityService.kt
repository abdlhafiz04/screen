package app.screenguardian.agent.enforcement

import android.accessibilityservice.AccessibilityService
import android.view.accessibility.AccessibilityEvent
import app.screenguardian.agent.data.PolicyCache
import app.screenguardian.agent.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicInteger

/**
 * Core real-time enforcement service on Android.
 *
 * Detects foreground app switches (TYPE_WINDOW_STATE_CHANGED) and doomscrolling
 * bursts (TYPE_VIEW_SCROLLED). When an app violates daily goals, per-app limits,
 * active Focus/Bedtime schedules, or extreme-usage risk thresholds, this service:
 *   1. Executes performGlobalAction(GLOBAL_ACTION_HOME) to immediately close/exit the app.
 *   2. Launches a full-screen SYSTEM_ALERT_WINDOW blocker overlay.
 *   3. Intercepts Settings/PackageInstaller when Strict Mode anti-tamper lock is active.
 */
class AppGuardianAccessibilityService : AccessibilityService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var policyCache: PolicyCache
    private lateinit var overlayManager: OverlayBlockerManager
    private lateinit var apiClient: ApiClient

    private val scrollCounterThisMinute = AtomicInteger(0)
    private var lastScrollWindowStartMs = System.currentTimeMillis()
    private var lastReportedPackage: String? = null

    override fun onServiceConnected() {
        super.onServiceConnected()
        policyCache = PolicyCache(this)
        overlayManager = OverlayBlockerManager(this)
        apiClient = ApiClient(policyCache)
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString() ?: return

        // Never block our own app or system launcher/telephony
        if (pkg == packageName || PolicyCache.EMERGENCY_WHITELIST.contains(pkg)) return

        // Track rapid scroll velocity for doomscrolling burst detection
        if (event.eventType == AccessibilityEvent.TYPE_VIEW_SCROLLED) {
            val now = System.currentTimeMillis()
            if (now - lastScrollWindowStartMs >= 60_000L) {
                scrollCounterThisMinute.set(0)
                lastScrollWindowStartMs = now
            }
            val scrollsPerMin = scrollCounterThisMinute.incrementAndGet()
            if (scrollsPerMin >= policyCache.scrollBurstLimit()) {
                enforceClose(
                    packageName = pkg,
                    reason = "Doomscrolling burst detected ($scrollsPerMin scrolls/min). Take a reset.",
                    action = "FORCE_CLOSE_HOME",
                    cooldownSeconds = 120
                )
            }
            return
        }

        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        if (pkg == lastReportedPackage) return
        lastReportedPackage = pkg

        // 1. Anti-tamper Settings / Uninstall guard
        if (policyCache.isStrictModeEnabled() &&
            policyCache.isAntiTamperEnabled() &&
            PolicyCache.PROTECTED_SETTINGS_PACKAGES.contains(pkg)
        ) {
            enforceClose(
                packageName = pkg,
                reason = "Anti-tamper protection blocked Settings while Strict Mode is active.",
                action = "FORCE_CLOSE_HOME",
                cooldownSeconds = 180
            )
            return
        }

        // 2. Fast offline cached policy decision (< 5ms)
        val localDecision = policyCache.evaluateLocal(pkg, scrollCounterThisMinute.get())
        if (localDecision.shouldCloseApp) {
            enforceClose(
                packageName = pkg,
                reason = localDecision.reason,
                action = localDecision.action,
                cooldownSeconds = localDecision.cooldownSeconds
            )
        }

        // 3. Authoritative server telemetry sync & decision confirmation
        scope.launch {
            val remote = apiClient.reportForegroundApp(
                packageName = pkg,
                scrollEventsPerMin = scrollCounterThisMinute.get()
            )
            if (remote != null && remote.shouldCloseApp) {
                enforceClose(
                    packageName = pkg,
                    reason = remote.reason,
                    action = remote.action,
                    cooldownSeconds = remote.cooldownSeconds
                )
            }
        }
    }

    private fun enforceClose(
        packageName: String,
        reason: String,
        action: String,
        cooldownSeconds: Int
    ) {
        // Immediately close/minimize offending app back to Home Screen
        performGlobalAction(GLOBAL_ACTION_HOME)
        overlayManager.showLockoutOverlay(
            blockedPackage = packageName,
            action = action,
            reason = reason,
            cooldownSeconds = cooldownSeconds
        )
    }

    override fun onInterrupt() {
        overlayManager.dismiss()
    }

    override fun onDestroy() {
        overlayManager.dismiss()
        scope.cancel()
        super.onDestroy()
    }
}
