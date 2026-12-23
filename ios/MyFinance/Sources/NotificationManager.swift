import Foundation
import UserNotifications

final class NotificationManager {
    static let shared = NotificationManager()
    private let center = UNUserNotificationCenter.current()

    private enum IDs {
        static let payday = "mf_notif_payday"
        static let goals = "mf_notif_goals"
        static let evening = "mf_notif_evening"
        static let monthEnd = "mf_notif_monthend"
    }

    struct SyncConfig {
        let lang: String
        let currency: String
        let payday: Int
        let notifAll: Bool
        let notifPayday: Bool
        let notifGoals: Bool
        let notifEvening: Bool
        let notifEveningTime: String
        let notifMonthEnd: Bool
        let notifApplePay: Bool
        let hasUnpaidGoals: Bool
        let currentBalance: Double
        let piggyBalance: Double
    }

    func sync(_ cfg: SyncConfig) {
        AppStore.shared.lang = cfg.lang
        AppStore.shared.currency = cfg.currency
        AppStore.shared.notifAllEnabled = cfg.notifAll
        AppStore.shared.notifApplePayEnabled = cfg.notifApplePay

        let managedIds = [IDs.payday, IDs.goals, IDs.evening, IDs.monthEnd]
        center.removePendingNotificationRequests(withIdentifiers: managedIds)

        guard cfg.notifAll else { return }

        center.requestAuthorization(options: [.alert, .sound, .badge]) { [weak self] granted, _ in
            guard granted, let self = self else { return }
            self.scheduleAll(cfg)
        }
    }

    private func scheduleAll(_ cfg: SyncConfig) {
        let copy = localizedCopy(cfg.lang)

        // 1. Payday reminder (09:00 on chosen day of month)
        if cfg.notifPayday {
            var comps = DateComponents()
            comps.day = max(1, min(31, cfg.payday))
            comps.hour = 9
            comps.minute = 0
            let content = makeContent(title: copy.paydayTitle, body: copy.paydayBody)
            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
            center.add(UNNotificationRequest(identifier: IDs.payday, content: content, trigger: trigger))
        }

        // 2. Goals & Debts reminder (15th of month at 12:00 if unpaid goals exist)
        if cfg.notifGoals && cfg.hasUnpaidGoals {
            var comps = DateComponents()
            comps.day = 15
            comps.hour = 12
            comps.minute = 0
            let content = makeContent(title: copy.goalsTitle, body: copy.goalsBody)
            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
            center.add(UNNotificationRequest(identifier: IDs.goals, content: content, trigger: trigger))
        }

        // 3. Evening expense check-in (daily at user's chosen HH:MM)
        if cfg.notifEvening {
            let parts = cfg.notifEveningTime.split(separator: ":")
            let hour = parts.count > 0 ? (Int(parts[0]) ?? 20) : 20
            let minute = parts.count > 1 ? (Int(parts[1]) ?? 30) : 30
            var comps = DateComponents()
            comps.hour = max(0, min(23, hour))
            comps.minute = max(0, min(59, minute))
            let content = makeContent(title: copy.eveningTitle, body: copy.eveningBody)
            let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: true)
            center.add(UNNotificationRequest(identifier: IDs.evening, content: content, trigger: trigger))
        }

        // 4. End-of-month summary & move leftover to piggy bank (last day of current month at 20:00)
        if cfg.notifMonthEnd {
            let cal = Calendar.current
            let now = Date()
            if let range = cal.range(of: .day, in: .month, for: now) {
                var comps = cal.dateComponents([.year, .month], from: now)
                comps.day = range.count
                comps.hour = 20
                comps.minute = 0
                let balStr = formatAmount(cfg.currentBalance, cfg.currency)
                let body = copy.monthEndBody.replacingOccurrences(of: "{bal}", with: balStr)
                let content = makeContent(title: copy.monthEndTitle, body: body)
                let trigger = UNCalendarNotificationTrigger(dateMatching: comps, repeats: false)
                center.add(UNNotificationRequest(identifier: IDs.monthEnd, content: content, trigger: trigger))
            }
        }
    }

    func notifyApplePayLogged(amount: Double, merchant: String) {
        guard AppStore.shared.notifAllEnabled && AppStore.shared.notifApplePayEnabled else { return }
        let lang = AppStore.shared.lang
        let cur = AppStore.shared.currency
        let amtStr = formatAmount(amount, cur)
        let title: String
        switch lang {
        case "uk": title = "Apple Pay записано"
        case "en": title = "Apple Pay Logged"
        case "de": title = "Apple Pay erfasst"
        default:   title = "Apple Pay записано"
        }
        let body = "−\(amtStr) · \(merchant)"
        let content = makeContent(title: title, body: body)
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
        let id = "mf_ap_\(UUID().uuidString.prefix(8))"
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }

    private func makeContent(title: String, body: String) -> UNMutableNotificationContent {
        let c = UNMutableNotificationContent()
        c.title = title
        c.body = body
        c.sound = .default
        return c
    }

    private func formatAmount(_ value: Double, _ cur: String) -> String {
        let rounded = (value * 100).rounded() / 100
        if rounded.truncatingRemainder(dividingBy: 1) == 0 {
            return "\(Int(rounded)) \(cur)"
        }
        return String(format: "%.2f %@", rounded, cur)
    }

    private struct Copy {
        let paydayTitle: String
        let paydayBody: String
        let goalsTitle: String
        let goalsBody: String
        let eveningTitle: String
        let eveningBody: String
        let monthEndTitle: String
        let monthEndBody: String
    }

    private func localizedCopy(_ lang: String) -> Copy {
        switch lang {
        case "uk":
            return Copy(
                paydayTitle: "День зарплати",
                paydayBody: "Не забудь відмітити отримання зарплати у My Finance.",
                goalsTitle: "Цілі та борги",
                goalsBody: "Перевір галочки платежів за цей місяць.",
                eveningTitle: "Підсумок дня",
                eveningBody: "Запиши сьогоднішні витрати — це займе 10 секунд.",
                monthEndTitle: "Кінець місяця",
                monthEndBody: "Залишок: {bal}. Перенеси його в скарбничку!"
            )
        case "en":
            return Copy(
                paydayTitle: "Payday Reminder",
                paydayBody: "Mark your salary as received in My Finance.",
                goalsTitle: "Goals & Debts",
                goalsBody: "You still have unchecked goal payments this month.",
                eveningTitle: "Evening Check-In",
                eveningBody: "Log today’s expenses in 10 seconds to keep your daily budget accurate.",
                monthEndTitle: "Month-End Summary",
                monthEndBody: "Remaining balance: {bal}. Ready to move to your Piggy Bank!"
            )
        case "de":
            return Copy(
                paydayTitle: "Zahltag-Erinnerung",
                paydayBody: "Markiere dein Gehalt in My Finance als erhalten.",
                goalsTitle: "Ziele & Schulden",
                goalsBody: "Du hast diesen Monat noch offene Ziel-Zahlungen.",
                eveningTitle: "Abend-Check",
                eveningBody: "Trage deine heutigen Ausgaben kurz in My Finance ein.",
                monthEndTitle: "Monatsabschluss",
                monthEndBody: "Restbetrag: {bal}. Jetzt in die Spardose verschieben!"
            )
        default:
            return Copy(
                paydayTitle: "День зарплаты",
                paydayBody: "Отметь получение зарплаты в My Finance, чтобы обновился баланс.",
                goalsTitle: "Цели и долги",
                goalsBody: "В этом месяце ещё есть неотмеченные платежи по целям и долгам.",
                eveningTitle: "Вечерние траты",
                eveningBody: "Запиши сегодняшние траты — это займёт 10 секунд.",
                monthEndTitle: "Итог месяца",
                monthEndBody: "На балансе осталось {bal}. Не забудь перенести остаток в копилку!"
            )
        }
    }
}
