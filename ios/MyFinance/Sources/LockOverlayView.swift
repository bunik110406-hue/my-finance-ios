import LocalAuthentication
import UIKit

final class LockOverlayView: UIView {
    private let blurView = UIVisualEffectView(effect: UIBlurEffect(style: .systemUltraThinMaterialDark))
    private let iconView = UIImageView()
    private let titleLabel = UILabel()
    private let unlockButton = UIButton(type: .system)
    private var isAuthenticating = false
    var onUnlocked: (() -> Void)?

    override init(frame: CGRect) {
        super.init(frame: frame)
        setup()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        setup()
    }

    private func setup() {
        backgroundColor = UIColor.black.withAlphaComponent(0.72)

        blurView.translatesAutoresizingMaskIntoConstraints = false
        addSubview(blurView)

        iconView.image = UIImage(named: "LaunchLogo")
        iconView.contentMode = .scaleAspectFill
        iconView.layer.cornerRadius = 22
        iconView.clipsToBounds = true
        iconView.translatesAutoresizingMaskIntoConstraints = false

        titleLabel.text = "My Finance"
        titleLabel.font = .systemFont(ofSize: 24, weight: .bold)
        titleLabel.textColor = .white
        titleLabel.textAlignment = .center
        titleLabel.translatesAutoresizingMaskIntoConstraints = false

        var config = UIButton.Configuration.filled()
        config.title = "Face ID"
        config.image = UIImage(systemName: "faceid")
        config.imagePadding = 8
        config.cornerStyle = .capsule
        config.baseBackgroundColor = UIColor(red: 48/255, green: 213/255, blue: 200/255, alpha: 1)
        config.baseForegroundColor = .black
        config.contentInsets = NSDirectionalEdgeInsets(top: 13, leading: 26, bottom: 13, trailing: 26)

        unlockButton.configuration = config
        unlockButton.translatesAutoresizingMaskIntoConstraints = false
        unlockButton.addTarget(self, action: #selector(authenticate), for: .touchUpInside)

        addSubview(iconView)
        addSubview(titleLabel)
        addSubview(unlockButton)

        NSLayoutConstraint.activate([
            blurView.topAnchor.constraint(equalTo: topAnchor),
            blurView.bottomAnchor.constraint(equalTo: bottomAnchor),
            blurView.leadingAnchor.constraint(equalTo: leadingAnchor),
            blurView.trailingAnchor.constraint(equalTo: trailingAnchor),

            iconView.centerXAnchor.constraint(equalTo: centerXAnchor),
            iconView.centerYAnchor.constraint(equalTo: centerYAnchor, constant: -60),
            iconView.widthAnchor.constraint(equalToConstant: 86),
            iconView.heightAnchor.constraint(equalToConstant: 86),

            titleLabel.topAnchor.constraint(equalTo: iconView.bottomAnchor, constant: 16),
            titleLabel.centerXAnchor.constraint(equalTo: centerXAnchor),

            unlockButton.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 24),
            unlockButton.centerXAnchor.constraint(equalTo: centerXAnchor),
        ])
    }

    @objc func authenticate() {
        guard !isAuthenticating else { return }
        isAuthenticating = true

        let ctx = LAContext()
        ctx.localizedFallbackTitle = ""
        var err: NSError?
        let reason = "Unlock My Finance"

        if ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) {
            ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { [weak self] success, _ in
                DispatchQueue.main.async {
                    guard let self = self else { return }
                    self.isAuthenticating = false
                    if success {
                        UIImpactFeedbackGenerator(style: .light).impactOccurred()
                        self.onUnlocked?()
                    }
                }
            }
        } else {
            isAuthenticating = false
            onUnlocked?()
        }
    }
}
