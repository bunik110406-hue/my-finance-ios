import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var rootVC: WebViewController?
    private var privacyBlur: UIVisualEffectView?
    private var lockView: LockOverlayView?
    private var needsUnlock = false

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        let window = UIWindow(windowScene: windowScene)
        let vc = WebViewController()
        self.rootVC = vc
        window.rootViewController = vc
        window.makeKeyAndVisible()
        self.window = window

        if let shortcut = connectionOptions.shortcutItem {
            handleShortcut(shortcut)
        }
        if let urlCtx = connectionOptions.urlContexts.first {
            handleIncomingURL(urlCtx.url)
        }
        if AppStore.shared.faceIdEnabled {
            needsUnlock = true
            showLockOverlay(autoPrompt: true)
        }
    }

    func sceneWillResignActive(_ scene: UIScene) {
        if AppStore.shared.faceIdEnabled {
            showPrivacyBlur()
        }
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        if AppStore.shared.faceIdEnabled {
            needsUnlock = true
            showPrivacyBlur()
        }
    }

    func sceneWillEnterForeground(_ scene: UIScene) {
        rootVC?.flushPendingEvents()
        if AppStore.shared.faceIdEnabled && needsUnlock {
            showLockOverlay(autoPrompt: true)
        }
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        if !AppStore.shared.faceIdEnabled || !needsUnlock {
            removePrivacyBlur()
        }
        rootVC?.flushPendingEvents()
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem, completionHandler: @escaping (Bool) -> Void) {
        handleShortcut(shortcutItem)
        completionHandler(true)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url {
            handleIncomingURL(url)
        }
    }

    private func handleShortcut(_ item: UIApplicationShortcutItem) {
        let action: String
        switch item.type {
        case "com.nekit.myfinance.expense": action = "expense"
        case "com.nekit.myfinance.income":  action = "income"
        case "com.nekit.myfinance.ai":      action = "ai"
        default: return
        }
        AppStore.shared.pendingQuickAction = action
        NotificationCenter.default.post(name: .myFinanceQuickAction, object: action)
    }

    private func handleIncomingURL(_ url: URL) {
        guard url.scheme?.lowercased() == "myfinance",
              let comps = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return }

        if comps.host == "add" || comps.path == "/add" {
            let items = comps.queryItems ?? []
            let rawAmt = items.first(where: { $0.name == "amount" })?.value ?? "0"
            let merchant = items.first(where: { $0.name == "merchant" })?.value ?? "Apple Pay"
            let cat = items.first(where: { $0.name == "cat" })?.value
            let amt = AppStore.parseLocalizedAmount(rawAmt)
            if amt > 0 {
                let tx = PendingApplePayTx(amount: (amt * 100).rounded() / 100, merchant: merchant, isoDate: AppStore.todayISO(), cat: cat)
                AppStore.shared.enqueueApplePay(tx)
            }
        }
    }

    // MARK: - Privacy Blur & Face ID Lock
    private func showPrivacyBlur() {
        guard let win = window, privacyBlur == nil, lockView == nil else { return }
        let blur = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
        blur.frame = win.bounds
        blur.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        win.addSubview(blur)
        privacyBlur = blur
    }

    private func removePrivacyBlur() {
        privacyBlur?.removeFromSuperview()
        privacyBlur = nil
    }

    private func showLockOverlay(autoPrompt: Bool) {
        guard let win = window else { return }
        removePrivacyBlur()
        if lockView == nil {
            let lv = LockOverlayView(frame: win.bounds)
            lv.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            lv.onUnlocked = { [weak self] in
                self?.needsUnlock = false
                UIView.animate(withDuration: 0.24, animations: {
                    self?.lockView?.alpha = 0
                }, completion: { _ in
                    self?.lockView?.removeFromSuperview()
                    self?.lockView = nil
                })
            }
            win.addSubview(lv)
            lockView = lv
        }
        if autoPrompt {
            lockView?.authenticate()
        }
    }
}
