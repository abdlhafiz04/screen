package app.screenguardian.agent.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.IBinder
import app.screenguardian.agent.data.PolicyCache
import app.screenguardian.agent.network.ApiClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Persistent foreground watchdog polling UsageStatsManager every 15 seconds,
 * sending dead-man's switch heartbeats + usage deltas to the backend API,
 * and refreshing the offline policy cache.
 */
class UsageMonitorService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private lateinit var policyCache: PolicyCache
    private lateinit var apiClient: ApiClient

    override fun onCreate() {
        super.onCreate()
        policyCache = PolicyCache(this)
        apiClient = ApiClient(policyCache)
        startForeground(NOTIFICATION_ID, buildNotification())
        startWatchdogLoop()
    }

    private fun startWatchdogLoop() {
        scope.launch {
            while (isActive) {
                runCatching {
                    val activePkg = queryCurrentForegroundApp()
                    if (activePkg != null) {
                        apiClient.reportForegroundApp(
                            packageName = activePkg,
                            secondsDelta = 15,
                            scrollEventsPerMin = 0
                        )
                    }
                    apiClient.syncPolicySnapshot()
                }
                delay(15_000L)
            }
        }
    }

    private fun queryCurrentForegroundApp(): String? {
        val usm = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
        val end = System.currentTimeMillis()
        val start = end - 30_000L
        val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, start, end)
        return stats?.maxByOrNull { it.lastTimeUsed }?.packageName
    }

    private fun buildNotification(): Notification {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "ScreenGuardian Protection",
                NotificationManager.IMPORTANCE_LOW
            )
            manager.createNotificationChannel(channel)
            return Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("ScreenGuardian Active")
                .setContentText("Monitoring screen goals & blocking extreme usage.")
                .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
                .setOngoing(true)
                .build()
        }
        @Suppress("DEPRECATION")
        return Notification.Builder(this)
            .setContentTitle("ScreenGuardian Active")
            .setContentText("Monitoring screen goals & blocking extreme usage.")
            .setSmallIcon(android.R.drawable.ic_lock_idle_lock)
            .build()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "screenguardian_watchdog"
        private const val NOTIFICATION_ID = 4001
    }
}
