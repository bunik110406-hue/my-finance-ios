import AppIntents
import Foundation

enum ExpenseCategoryOption: String, AppEnum {
    case food
    case personal

    static var typeDisplayRepresentation: TypeDisplayRepresentation = "Счёт списания"

    static var caseDisplayRepresentations: [ExpenseCategoryOption: DisplayRepresentation] = [
        .food: DisplayRepresentation(title: "Еда", subtitle: "Списать со счёта Еды"),
        .personal: DisplayRepresentation(title: "Основной счёт", subtitle: "Списать с Основного счёта")
    ]
}

struct LogExpenseIntent: AppIntent {
    static var title: LocalizedStringResource = "Записать трату"
    static var description = IntentDescription("Записывает оплату Apple Pay в My Finance: со счёта Еды или с Основного счёта.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Сумма")
    var amount: String

    @Parameter(title: "Продавец / Заметка", default: "Apple Pay")
    var merchant: String

    @Parameter(title: "Куда записать", requestValueDialog: IntentDialog("С какого счёта списать?"))
    var category: ExpenseCategoryOption

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let value = AppStore.parseLocalizedAmount(amount)
        guard value > 0 else {
            return .result(dialog: "Сумма должна быть больше 0.")
        }
        let trimmedPlace = merchant.trimmingCharacters(in: .whitespacesAndNewlines)
        let place = trimmedPlace.isEmpty ? "Apple Pay" : trimmedPlace

        let catValue: String = (category == .food) ? "food" : "free"
        let pocketTitle: String = (category == .food) ? "Еда" : "Основной счёт"

        let tx = PendingApplePayTx(
            amount: (value * 100).rounded() / 100,
            merchant: place,
            isoDate: AppStore.todayISO(),
            cat: catValue
        )
        AppStore.shared.enqueueApplePay(tx)
        NotificationManager.shared.notifyApplePayLogged(amount: tx.amount, merchant: "\(place) · \(pocketTitle)")

        let cur = AppStore.shared.currency
        return .result(dialog: "Записано: −\(tx.amount) \(cur) (\(place) · \(pocketTitle))")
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
