import Foundation
#if canImport(FamilyControls)
import FamilyControls
import ManagedSettings
import DeviceActivity
#endif

/**
 * Native iOS Screen Time API controller.
 *
 * Uses Apple's sanctioned FamilyControls + ManagedSettings + DeviceActivity
 * frameworks so apps remain shielded even when ScreenGuardian itself is closed.
 *
 * Requires Xcode on macOS + Apple Family Controls distribution entitlement.
 */
@MainActor
final class ScreenTimeManager: ObservableObject {
    @Published var isAuthorized = false
    @Published var statusMessage = "Not authorized yet"

    private let store = ManagedSettingsStore()

    func requestAuthorization() async {
        #if canImport(FamilyControls)
        do {
            try await AuthorizationCenter.shared.requestAuthorization(for: .individual)
            isAuthorized = true
            statusMessage = "Screen Time Shield authorized."
        } catch {
            isAuthorized = false
            statusMessage = "Authorization failed: \(error.localizedDescription)"
        }
        #else
        statusMessage = "Open in Xcode on macOS with iOS 16+ SDK."
        #endif
    }

    func applyStrictShield(selectionData: Data?) {
        #if canImport(FamilyControls)
        guard let selectionData,
              let selection = try? JSONDecoder().decode(FamilyActivitySelection.self, from: selectionData) else {
            store.shield.applicationCategories = .all(except: [])
            return
        }
        store.shield.applications = selection.applicationTokens
        store.shield.applicationCategories = .specific(selection.categoryTokens)
        store.shield.webDomains = selection.webDomainTokens
        #endif
    }

    func clearShield() {
        #if canImport(FamilyControls)
        store.clearAllSettings()
        #endif
    }

    func scheduleDailyGoalMonitor(goalMinutes: Int) {
        #if canImport(FamilyControls)
        let schedule = DeviceActivitySchedule(
            intervalStart: DateComponents(hour: 0, minute: 0),
            intervalEnd: DateComponents(hour: 23, minute: 59),
            repeats: true
        )
        let event = DeviceActivityEvent(
            threshold: DateComponents(minute: goalMinutes)
        )
        let center = DeviceActivityCenter()
        do {
            try center.startMonitoring(
                DeviceActivityName("daily-goal"),
                during: schedule,
                events: [DeviceActivityEvent.Name("goal-exceeded"): event]
            )
            statusMessage = "Monitoring daily goal (\(goalMinutes)m)."
        } catch {
            statusMessage = "Schedule error: \(error.localizedDescription)"
        }
        #endif
    }
}
