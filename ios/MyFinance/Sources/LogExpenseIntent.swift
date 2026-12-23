import AppIntents
import Foundation

struct LogExpenseIntent: AppIntent {
    static var title: LocalizedStringResource = "Записать трату"
    static var description = IntentDescription("Записывает оплату (например, из Apple Pay) прямо в My Finance в фоне.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Сумма")
    var amount: String

    @Parameter(title: "Продавец / Заметка", default: "Apple Pay")
    var merchant: String

    @Parameter(title: "Категория (food / free)", default: "")
    var category: String

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let value = AppStore.parseLocalizedAmount(amount)
        guard value > 0 else {
            return .result(dialog: "Сумма должна быть больше 0.")
        }
        let trimmedPlace = merchant.trimmingCharacters(in: .whitespacesAndNewlines)
        let place = trimmedPlace.isEmpty ? "Apple Pay" : trimmedPlace
        let catClean = category.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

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
