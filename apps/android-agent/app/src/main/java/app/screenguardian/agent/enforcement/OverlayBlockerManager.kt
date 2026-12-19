package app.screenguardian.agent.enforcement

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

/**
 * Full-screen SYSTEM_ALERT_WINDOW blocker overlay shown right after an offending app
 * is force-closed via GLOBAL_ACTION_HOME.
 */
class OverlayBlockerManager(private val context: Context) {

    private val windowManager = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private var activeView: View? = null

    fun showLockoutOverlay(
        blockedPackage: String,
        action: String,
        reason: String,
        cooldownSeconds: Int
    ) {
        mainHandler.post {
            if (!Settings.canDrawOverlays(context)) return@post
            dismissInternal()

            val container = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                setBackgroundColor(Color.parseColor("#F20B1120"))
                setPadding(72, 96, 72, 96)
            }

            val badge = TextView(context).apply {
                text = "🛡️ SCREENGUARDIAN • $action"
                setTextColor(Color.parseColor("#FB7185"))
                textSize = 14f
                typeface = Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER
            }

            val title = TextView(context).apply {
                text = "App Closed to Protect Your Goal"
                setTextColor(Color.WHITE)
                textSize = 26f
                typeface = Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER
                setPadding(0, 32, 0, 24)
            }

            val body = TextView(context).apply {
                text = "$reason\n\nBlocked: $blockedPackage\nRecommended cooldown: ${cooldownSeconds}s"
                setTextColor(Color.parseColor("#CBD5E1"))
                textSize = 16f
                gravity = Gravity.CENTER
                setPadding(0, 0, 0, 48)
            }

            val homeBtn = Button(context).apply {
                text = "Return to Home & Refocus"
                setBackgroundColor(Color.parseColor("#0284C7"))
                setTextColor(Color.WHITE)
                setOnClickListener {
                    dismissInternal()
                    val homeIntent = Intent(Intent.ACTION_MAIN).apply {
                        addCategory(Intent.CATEGORY_HOME)
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    }
                    context.startActivity(homeIntent)
                }
            }

            val emergencyBtn = Button(context).apply {
                text = "Emergency Call Bypass"
                setBackgroundColor(Color.TRANSPARENT)
                setTextColor(Color.parseColor("#94A3B8"))
                setOnClickListener {
                    dismissInternal()
                    val dialIntent = Intent(Intent.ACTION_DIAL).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK
                    }
                    context.startActivity(dialIntent)
                }
            }

            container.addView(badge)
            container.addView(title)
            container.addView(body)
            container.addView(homeBtn)
            container.addView(emergencyBtn)

            val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }

            val params = WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                layoutType,
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_FULLSCREEN,
                PixelFormat.TRANSLUCENT
            )

            windowManager.addView(container, params)
            activeView = container
        }
    }

    fun dismiss() {
        mainHandler.post { dismissInternal() }
    }

    private fun dismissInternal() {
        activeView?.let {
            runCatching { windowManager.removeView(it) }
            activeView = null
        }
    }
}
