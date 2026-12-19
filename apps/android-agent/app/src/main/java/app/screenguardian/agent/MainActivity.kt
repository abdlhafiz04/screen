package app.screenguardian.agent

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.screenguardian.agent.service.UsageMonitorService

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            var pairingCode by remember { mutableStateOf("") }
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color(0xFF090D16))
                    .padding(24.dp),
                verticalArrangement = Arrangement.Center
            ) {
                Text(
                    text = "ScreenGuardian Native Agent",
                    color = Color.White,
                    fontSize = 24.sp,
                    fontWeight = FontWeight.Bold
                )
                Spacer(Modifier.height(8.dp))
                Text(
                    text = "Connect this device to your Command Center, then grant Accessibility, Usage Access, and Overlay permissions to enable real app closing.",
                    color = Color(0xFF94A3B8),
                    fontSize = 14.sp
                )
                Spacer(Modifier.height(24.dp))
                OutlinedTextField(
                    value = pairingCode,
                    onValueChange = { pairingCode = it.take(6) },
                    label = { Text("6-Digit Pairing Code") },
                    modifier = Modifier.fillMaxWidth()
                )
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("1. Enable Accessibility App-Closer") }
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = { startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS)) },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("2. Enable Usage Stats Access") }
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION)) },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("3. Enable Overlay Blocker") }
                Spacer(Modifier.height(8.dp))
                Button(
                    onClick = {
                        val svc = Intent(this@MainActivity, UsageMonitorService::class.java)
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            startForegroundService(svc)
                        } else {
                            startService(svc)
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("4. Start Persistent Watchdog") }
            }
        }
    }
}
