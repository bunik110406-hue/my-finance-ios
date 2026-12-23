import Foundation

struct PendingApplePayTx: Codable {
    let amount: Double
    let merchant: String
    let isoDate: String
    let cat: String?
}

extension Notification.Name {
    static let myFinancePendingApplePay = Notification.Name("myFinancePendingApplePay")
    static let myFinanceQuickAction = Notification.Name("myFinanceQuickAction")
}

final class AppStore {
    static let shared = AppStore()
    private let defaults = UserDefaults.standard

    private enum Keys {
        static let faceId = "mf_face_id_enabled"
        static let notifAll = "mf_notif_all"
        static let notifApplePay = "mf_notif_applepay"
        static let lang = "mf_lang"
        static let currency = "mf_currency"
        static let pendingApplePay = "mf_pending_applepay_txs"
    }

    var faceIdEnabled: Bool {
        get { defaults.bool(forKey: Keys.faceId) }
        set { defaults.set(newValue, forKey: Keys.faceId) }
    }

    var notifAllEnabled: Bool {
        get { defaults.object(forKey: Keys.notifAll) == nil ? true : defaults.bool(forKey: Keys.notifAll) }
        set { defaults.set(newValue, forKey: Keys.notifAll) }
    }

    var notifApplePayEnabled: Bool {
        get { defaults.object(forKey: Keys.notifApplePay) == nil ? true : defaults.bool(forKey: Keys.notifApplePay) }
        set { defaults.set(newValue, forKey: Keys.notifApplePay) }
    }

    var lang: String {
        get { defaults.string(forKey: Keys.lang) ?? "ru" }
        set { defaults.set(newValue, forKey: Keys.lang) }
    }

    var currency: String {
        get { defaults.string(forKey: Keys.currency) ?? "€" }
        set { defaults.set(newValue, forKey: Keys.currency) }
    }

    var pendingQuickAction: String?

    func enqueueApplePay(_ tx: PendingApplePayTx) {
        var list = readPendingApplePay()
        list.append(tx)
        if let data = try? JSONEncoder().encode(list) {
            defaults.set(data, forKey: Keys.pendingApplePay)
        }
        DispatchQueue.main.async {
            NotificationCenter.default.post(name: .myFinancePendingApplePay, object: nil)
        }
    }

    func popAllPendingApplePay() -> [PendingApplePayTx] {
        let list = readPendingApplePay()
        if !list.isEmpty {
            defaults.removeObject(forKey: Keys.pendingApplePay)
        }
        return list
    }

    private func readPendingApplePay() -> [PendingApplePayTx] {
        guard let data = defaults.data(forKey: Keys.pendingApplePay),
              let decoded = try? JSONDecoder().decode([PendingApplePayTx].self, from: data) else {
            return []
        }
        return decoded
    }

    static func todayISO() -> String {
        let df = DateFormatter()
        df.calendar = Calendar(identifier: .gregorian)
        df.locale = Locale(identifier: "en_US_POSIX")
        df.dateFormat = "yyyy-MM-dd"
        return df.string(from: Date())
    }

    static func parseLocalizedAmount(_ raw: String) -> Double {
        let cleaned = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "\u{00A0}", with: "")
            .replacingOccurrences(of: " ", with: "")
        // Keep only digits, comma, dot
        let allowed = cleaned.filter { $0.isNumber || $0 == "," || $0 == "." }
        if allowed.isEmpty { return 0 }
        // Handle both 1.234,56 and 1,234.56 and 14,50
        if allowed.contains(",") && allowed.contains(".") {
            if let lastComma = allowed.lastIndex(of: ","), let lastDot = allowed.lastIndex(of: ".") {
                if lastComma > lastDot {
                    let norm = allowed.replacingOccurrences(of: ".", with: "").replacingOccurrences(of: ",", with: ".")
                    return Double(norm) ?? 0
                } else {
                    let norm = allowed.replacingOccurrences(of: ",", with: "")
                    return Double(norm) ?? 0
                }
            }
        }
        let norm = allowed.replacingOccurrences(of: ",", with: ".")
        return Double(norm) ?? 0
    }
}
