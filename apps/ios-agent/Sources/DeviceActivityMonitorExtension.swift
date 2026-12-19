import Foundation
#if canImport(DeviceActivity)
import DeviceActivity
import ManagedSettings

/**
 * Runs in the background even if the main app is terminated.
 * Immediately applies ManagedSettings shields when a DeviceActivity threshold
 * (daily goal, app limit, or bedtime downtime) is crossed.
 */
class DeviceActivityMonitorExtension: DeviceActivityMonitor {
    private let store = ManagedSettingsStore()

    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        if activity.rawValue == "bedtime-shield" {
            store.shield.applicationCategories = .all(except: [])
        }
    }

    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        if activity.rawValue == "bedtime-shield" {
            store.clearAllSettings()
        }
    }

    override func eventDidReachThreshold(
        _ event: DeviceActivityEvent.Name,
        activity: DeviceActivityName
    ) {
        super.eventDidReachThreshold(event, activity: activity)
        // Lock all distracting app categories when screen goal is exceeded
        store.shield.applicationCategories = .all(except: [])
    }
}
#endif
