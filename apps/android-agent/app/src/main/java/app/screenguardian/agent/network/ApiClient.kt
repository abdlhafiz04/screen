package app.screenguardian.agent.network

import app.screenguardian.agent.BuildConfig
import app.screenguardian.agent.data.LocalDecision
import app.screenguardian.agent.data.PolicyCache
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class ApiClient(private val policyCache: PolicyCache) {

    private val client = OkHttpClient.Builder()
        .connectTimeout(5, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()

    private val jsonType = "application/json; charset=utf-8".toMediaType()

    fun reportForegroundApp(
        packageName: String,
        secondsDelta: Int = 0,
        scrollEventsPerMin: Int = 0
    ): LocalDecision? {
        val token = policyCache.getDeviceToken() ?: return null
        val payload = JSONObject().apply {
            put("packageName", packageName)
            put("secondsDelta", secondsDelta)
            put("scrollEventsPerMin", scrollEventsPerMin)
            put("timestampMs", System.currentTimeMillis())
        }
        val req = Request.Builder()
            .url("${BuildConfig.GUARDIAN_API_URL}/telemetry/event")
            .header("X-Device-Token", token)
            .post(payload.toString().toRequestBody(jsonType))
            .build()

        return runCatching {
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return null
                val body = JSONObject(res.body?.string() ?: "{}")
                val decision = body.optJSONObject("decision") ?: return null
                val reasons = decision.optJSONArray("reasons")
                LocalDecision(
                    shouldCloseApp = decision.optBoolean("shouldCloseApp", false),
                    action = decision.optString("action", "ALLOW"),
                    reason = if (reasons != null && reasons.length() > 0) reasons.getString(0) else "",
                    cooldownSeconds = decision.optInt("cooldownSeconds", 120)
                )
            }
        }.getOrNull()
    }

    fun syncPolicySnapshot() {
        val token = policyCache.getDeviceToken() ?: return
        val req = Request.Builder()
            .url("${BuildConfig.GUARDIAN_API_URL}/policies")
            .header("X-Device-Token", token)
            .get()
            .build()

        runCatching {
            client.newCall(req).execute().use { res ->
                if (!res.isSuccessful) return
                val root = JSONObject(res.body?.string() ?: "{}")
                val policy = root.optJSONObject("policy") ?: return
                val counters = root.optJSONObject("counters") ?: JSONObject()
                policyCache.updatePolicyFlags(
                    strictMode = policy.optBoolean("strictModeEnabled", true),
                    antiTamper = policy.optBoolean("antiTamperSettingsLock", true),
                    dailyGoalMinutes = policy.optInt("dailyGoalMinutes", 180),
                    totalDailySeconds = counters.optInt("totalDailySeconds", 0)
                )
            }
        }
    }
}
