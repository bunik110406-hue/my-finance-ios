import AppIntents
import Foundation

@available(iOS 16.0, *)
struct LogExpenseIntent: AppIntent {
    static var title: LocalizedStringResource = "Записать трату"
    static var description = IntentDescription("Записывает оплату (например, из Apple Pay) прямо в My Finance в фоне.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Сумма")
    var amount: String

    @Parameter(title: "Продавец / Заметка")
    var merchant: String?

    @Parameter(title: "Категория (food / free)")
    var category: String?

    static var parameterSummary: some ParameterSummary {
        Summary("Записать трату \(\.$amount) в \(\.$merchant)") {
            \.$category
        }
    }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let value = AppStore.parseLocalizedAmount(amount)
        guard value > 0 else {
            return .result(dialog: "Сумма должна быть больше 0.")
        }
        let place = (merchant?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 } ?? "Apple Pay"
        let catClean = category?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        let tx = PendingApplePayTx(
            amount: (value * 100).rounded() / 100,
            merchant: place,
            isoDate: AppStore.todayISO(),
            cat: (catClean == "food" || catClean == "free") ? catClean : nil
        )
        AppStore.shared.enqueueApplePay(tx)
        NotificationManager.shared.notifyApplePayLogged(amount: tx.amount, merchant: place)

        let cur = AppStore.shared.currency
        return .result(dialog: "Записано: −\(tx.amount) \(cur) (\(place))")
    }
}

@available(iOS 16.0, *)
struct MyFinanceShortcutsProvider: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: LogExpenseIntent(),
            phrases: [
                "Записать трату в \(.applicationName)",
                "Log expense in \(.applicationName)"
            ],
            shortTitle: "Записать трату",
            systemImageName: "creditcard.fill"
        )
    }
}
