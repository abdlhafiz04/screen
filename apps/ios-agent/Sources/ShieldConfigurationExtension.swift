import Foundation
#if canImport(ManagedSettingsUI)
import ManagedSettings
import ManagedSettingsUI
import UIKit

/**
 * Renders the custom ScreenGuardian branded block shield whenever a user tries
 * to open a blocked app on iOS.
 */
class ShieldConfigurationExtension: ShieldConfigurationDataSource {
    override func configuration(shielding application: Application) -> ShieldConfiguration {
        return makeShield(title: application.localizedDisplayName ?? "App Blocked")
    }

    override func configuration(
        shielding application: Application,
        in category: ActivityCategory
    ) -> ShieldConfiguration {
        return makeShield(title: category.localizedDisplayName ?? "Category Limit Reached")
    }

    private func makeShield(title: String) -> ShieldConfiguration {
        ShieldConfiguration(
            backgroundBlurStyle: .systemUltraThinMaterialDark,
            backgroundColor: UIColor(red: 0.04, green: 0.06, blue: 0.12, alpha: 0.96),
            title: ShieldConfiguration.Label(
                text: "🛡️ \(title) Closed",
                color: .white
            ),
            subtitle: ShieldConfiguration.Label(
                text: "ScreenGuardian protected your daily goal. Complete a mindful reset or request Guardian approval to unlock.",
                color: UIColor(white: 0.8, alpha: 1.0)
            ),
            primaryButtonLabel: ShieldConfiguration.Label(
                text: "Back to Real Life",
                color: .white
            ),
            primaryButtonBackgroundColor: UIColor(red: 0.01, green: 0.52, blue: 0.78, alpha: 1.0),
            secondaryButtonLabel: ShieldConfiguration.Label(
                text: "Request Guardian Pass",
                color: UIColor(red: 0.98, green: 0.44, blue: 0.52, alpha: 1.0)
            )
        )
    }
}
#endif
