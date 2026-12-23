import LocalAuthentication
import UIKit
import WebKit

final class WebViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var webView: WKWebView!
    private var isWebReady = false

    override var preferredStatusBarStyle: UIStatusBarStyle {
        return traitCollection.userInterfaceStyle == .light ? .darkContent : .lightContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let bg = UIColor(red: 13/255, green: 16/255, blue: 21/255, alpha: 1)
        view.backgroundColor = bg

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        let contentController = WKUserContentController()
        contentController.add(self, name: "iosBridge")
        config.userContentController = contentController

        webView = WKWebView(frame: view.bounds, configuration: config)
        webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = bg
        webView.scrollView.backgroundColor = bg
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = true
        webView.allowsBackForwardNavigationGestures = false
        view.addSubview(webView)

        NotificationCenter.default.addObserver(self, selector: #selector(handlePendingApplePay), name: .myFinancePendingApplePay, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(handleQuickActionNotification(_:)), name: .myFinanceQuickAction, object: nil)

        loadLocalApp()
    }

    deinit {
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "iosBridge")
        NotificationCenter.default.removeObserver(self)
    }

    private func loadLocalApp() {
        if let indexURL = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Web") {
            let webDir = indexURL.deletingLastPathComponent()
            webView.loadFileURL(indexURL, allowingReadAccessTo: webDir)
        }
    }

    // MARK: - JS -> Swift Bridge
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "iosBridge", let body = message.body as? [String: Any], let type = body["type"] as? String else {
            return
        }

        switch type {
        case "ready":
            isWebReady = true
            flushPendingEvents()

        case "haptic":
            let style = body["style"] as? String ?? "light"
            triggerHaptic(style)

        case "setFaceId":
            let enabled = body["enabled"] as? Bool ?? false
            handleFaceIdToggle(enabled)

        case "syncNotifications":
            let cfg = NotificationManager.SyncConfig(
                lang: body["lang"] as? String ?? "ru",
                currency: body["currency"] as? String ?? "€",
                payday: body["payday"] as? Int ?? 31,
                notifAll: body["notifAll"] as? Bool ?? true,
                notifPayday: body["notifPayday"] as? Bool ?? true,
                notifGoals: body["notifGoals"] as? Bool ?? true,
                notifEvening: body["notifEvening"] as? Bool ?? true,
                notifEveningTime: body["notifEveningTime"] as? String ?? "20:30",
                notifMonthEnd: body["notifMonthEnd"] as? Bool ?? true,
                notifApplePay: body["notifApplePay"] as? Bool ?? true,
                hasUnpaidGoals: body["hasUnpaidGoals"] as? Bool ?? false,
                currentBalance: body["currentBalance"] as? Double ?? 0,
                piggyBalance: body["piggyBalance"] as? Double ?? 0
            )
            NotificationManager.shared.sync(cfg)

        case "exportBackup":
            let filename = body["filename"] as? String ?? "my-finance-backup.json"
            let content = body["content"] as? String ?? "{}"
            shareBackupFile(filename: filename, content: content)

        case "openUrl":
            if let urlStr = body["url"] as? String, let url = URL(string: urlStr) {
                UIApplication.shared.open(url)
            }

        default:
            break
        }
    }

    private func triggerHaptic(_ style: String) {
        switch style {
        case "selection":
            UISelectionFeedbackGenerator().selectionChanged()
        case "medium":
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "heavy":
            UIImpactFeedbackGenerator(style: .heavy).impactOccurred()
        case "success":
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "warning":
            UINotificationFeedbackGenerator().notificationOccurred(.warning)
        case "error":
            UINotificationFeedbackGenerator().notificationOccurred(.error)
        default:
            UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }

    private func handleFaceIdToggle(_ enabled: Bool) {
        guard enabled else {
            AppStore.shared.faceIdEnabled = false
            return
        }
        let ctx = LAContext()
        var err: NSError?
        if ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) {
            ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Enable Face ID for My Finance") { [weak self] ok, _ in
                DispatchQueue.main.async {
                    AppStore.shared.faceIdEnabled = ok
                    self?.webView.evaluateJavaScript("window.__iosBridge && window.__iosBridge.onFaceIdResult(\(ok ? "true" : "false"))")
                }
            }
        } else {
            AppStore.shared.faceIdEnabled = false
            webView.evaluateJavaScript("window.__iosBridge && window.__iosBridge.onFaceIdResult(false)")
        }
    }

    private func shareBackupFile(filename: String, content: String) {
        let tmpURL = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
        do {
            try content.write(to: tmpURL, atomically: true, encoding: .utf8)
            let vc = UIActivityViewController(activityItems: [tmpURL], applicationActivities: nil)
            if let pop = vc.popoverPresentationController {
                pop.sourceView = view
                pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            }
            present(vc, animated: true)
        } catch {
            // Silently ignore write errors
        }
    }

    // MARK: - Swift -> JS Flushing (Apple Pay Queue + Haptic Touch Quick Actions)
    func flushPendingEvents() {
        guard isWebReady else { return }
        handlePendingApplePay()
        if let action = AppStore.shared.pendingQuickAction {
            AppStore.shared.pendingQuickAction = nil
            dispatchQuickActionToJS(action)
        }
    }

    @objc private func handlePendingApplePay() {
        guard isWebReady else { return }
        let items = AppStore.shared.popAllPendingApplePay()
        guard !items.isEmpty,
              let data = try? JSONEncoder().encode(items),
              let jsonStr = String(data: data, encoding: .utf8) else {
            return
        }
        webView.evaluateJavaScript("window.__iosBridge && window.__iosBridge.ingestApplePay(\(jsonStr))")
    }

    @objc private func handleQuickActionNotification(_ note: Notification) {
        guard let action = note.object as? String else { return }
        if isWebReady {
            dispatchQuickActionToJS(action)
        } else {
            AppStore.shared.pendingQuickAction = action
        }
    }

    private func dispatchQuickActionToJS(_ action: String) {
        let escaped = action.replacingOccurrences(of: "'", with: "")
        webView.evaluateJavaScript("window.__iosBridge && window.__iosBridge.quickAction('\(escaped)')")
    }

    // MARK: - Open External Links (e.g., https://t.me/nekit_mk) in Safari / Telegram
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url, (url.scheme == "http" || url.scheme == "https" || url.scheme == "tg") {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url)
        }
        return nil
    }
}
