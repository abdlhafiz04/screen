package app.screenguardian.agent.admin

import android.app.admin.DeviceAdminReceiver
import android.content.Context
import android.content.Intent
import android.widget.Toast

/**
 * Prevents one-tap uninstallation of ScreenGuardian while Strict Mode is enabled.
 */
class GuardianDeviceAdminReceiver : DeviceAdminReceiver() {

    override fun onEnabled(context: Context, intent: Intent) {
        Toast.makeText(context, "ScreenGuardian Anti-Tamper enabled.", Toast.LENGTH_SHORT).show()
    }

    override fun onDisableRequested(context: Context, intent: Intent): CharSequence {
        return "Disabling Device Admin weakens ScreenGuardian protection and will notify your Accountability Guardian."
    }
}
