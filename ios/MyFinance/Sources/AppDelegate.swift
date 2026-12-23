import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        configureQuickActions(application)
        return true
    }

    private func configureQuickActions(_ application: UIApplication) {
        let expItem = UIApplicationShortcutItem(
            type: "com.nekit.myfinance.expense",
            localizedTitle: "− Записать трату",
            localizedSubtitle: nil,
            icon: UIApplicationShortcutIcon(systemImageName: "minus.circle.fill")
        )
        let incItem = UIApplicationShortcutItem(
            type: "com.nekit.myfinance.income",
            localizedTitle: "+ Добавить доход",
            localizedSubtitle: nil,
            icon: UIApplicationShortcutIcon(systemImageName: "plus.circle.fill")
        )
        let aiItem = UIApplicationShortcutItem(
            type: "com.nekit.myfinance.ai",
            localizedTitle: "✨ ИИ-помощник",
            localizedSubtitle: nil,
            icon: UIApplicationShortcutIcon(systemImageName: "sparkles")
        )
        application.shortcutItems = [expItem, incItem, aiItem]
    }

    func application(_ application: UIApplication, configurationForConnecting connectingSceneSession: UISceneSession, options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }

    // Show local notifications (like Apple Pay confirmation) even while app is open
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
