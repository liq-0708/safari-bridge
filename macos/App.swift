// The app that carries the extension. macOS only accepts Safari extensions inside an app;
// once the extension is switched on, this window is no longer needed.
import Cocoa
import SafariServices

let extensionID = "local.safari-bridge.app.Extension"
let windowWidth: CGFloat = 440

/// A text from <language>.lproj/Localizable.strings.
func say(_ key: String) -> String { NSLocalizedString(key, comment: "") }

/// One line of the setup list: a number that turns into a check mark once the step is done.
final class StepView: NSStackView {
    private let mark = NSImageView()
    private let number: Int

    init(_ number: Int, _ name: String) {
        self.number = number
        super.init(frame: .zero)
        let titleLabel = NSTextField(labelWithString: say(name))
        titleLabel.font = .systemFont(ofSize: 13, weight: .semibold)
        let hintLabel = NSTextField(wrappingLabelWithString: say(name + ".hint"))
        hintLabel.font = .systemFont(ofSize: 12)
        hintLabel.textColor = .secondaryLabelColor
        hintLabel.isSelectable = false
        hintLabel.preferredMaxLayoutWidth = windowWidth - 100
        let texts = NSStackView(views: [titleLabel, hintLabel])
        texts.orientation = .vertical
        texts.alignment = .leading
        texts.spacing = 2

        mark.symbolConfiguration = NSImage.SymbolConfiguration(pointSize: 19, weight: .regular)
        mark.setContentHuggingPriority(.required, for: .horizontal)
        orientation = .horizontal
        alignment = .top
        spacing = 12
        addArrangedSubview(mark)
        addArrangedSubview(texts)
        showMark()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    var done = false { didSet { showMark() } }

    private func showMark() {
        mark.image = NSImage(systemSymbolName: done ? "checkmark.circle.fill" : "\(number).circle",
                             accessibilityDescription: done ? say("done") : String(format: say("step"), number))
        mark.contentTintColor = done ? .systemGreen : .secondaryLabelColor
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let banner = NSImageView()
    private let headline = NSTextField(labelWithString: say("checking"))
    private let detail = NSTextField(wrappingLabelWithString: " ")
    private let recognised = StepView(1, "recognise")
    private let enabled = StepView(2, "enable")
    private let restart = StepView(3, "restart")
    private var window: NSWindow?
    private var timer: Timer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.mainMenu = makeMenu()

        banner.image = picture("banner-off")
        banner.setAccessibilityElement(false)
        headline.font = .systemFont(ofSize: 20, weight: .bold)
        detail.textColor = .secondaryLabelColor
        detail.isSelectable = false
        detail.preferredMaxLayoutWidth = windowWidth - 56

        let open = NSButton(title: say("settings"), target: self, action: #selector(openSettings))
        open.keyEquivalent = "\r"
        open.controlSize = .large

        let body = NSStackView(views: [headline, detail, recognised, enabled, restart, open])
        body.orientation = .vertical
        body.alignment = .leading
        body.spacing = 14
        body.setCustomSpacing(4, after: headline)
        body.setCustomSpacing(20, after: detail)
        body.setCustomSpacing(22, after: restart)

        let content = NSView()
        for view in [banner, body] {
            view.translatesAutoresizingMaskIntoConstraints = false
            content.addSubview(view)
        }
        NSLayoutConstraint.activate([
            content.widthAnchor.constraint(equalToConstant: windowWidth),
            banner.topAnchor.constraint(equalTo: content.topAnchor),
            banner.leadingAnchor.constraint(equalTo: content.leadingAnchor),
            banner.trailingAnchor.constraint(equalTo: content.trailingAnchor),
            banner.heightAnchor.constraint(equalToConstant: windowWidth * 0.4),
            body.topAnchor.constraint(equalTo: banner.bottomAnchor, constant: 22),
            body.leadingAnchor.constraint(equalTo: content.leadingAnchor, constant: 28),
            body.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -28),
            body.bottomAnchor.constraint(equalTo: content.bottomAnchor, constant: -26),
            open.widthAnchor.constraint(equalTo: body.widthAnchor),
        ])

        // The picture runs up under the title bar.
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: windowWidth, height: 480),
                              styleMask: [.titled, .closable, .miniaturizable, .fullSizeContentView], backing: .buffered, defer: false)
        window.title = "Safari Bridge"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isMovableByWindowBackground = true
        window.contentView = content
        window.setContentSize(content.fittingSize)
        window.isReleasedWhenClosed = false
        window.center()
        window.makeKeyAndOrderFront(nil)
        self.window = window
        NSApp.activate(ignoringOtherApps: true)

        refresh()
        timer = Timer.scheduledTimer(timeInterval: 2, target: self, selector: #selector(refresh), userInfo: nil, repeats: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    private func picture(_ name: String) -> NSImage? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "png"), let image = NSImage(contentsOf: url) else { return nil }
        image.size = NSSize(width: windowWidth, height: windowWidth * 0.4)
        return image
    }

    private func makeMenu() -> NSMenu {
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: say("menu.quit"), action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let windowMenu = NSMenu(title: say("menu.window"))
        windowMenu.addItem(withTitle: say("menu.close"), action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let menu = NSMenu()
        for submenu in [appMenu, windowMenu] {
            let item = NSMenuItem()
            item.submenu = submenu
            menu.addItem(item)
        }
        return menu
    }

    @objc private func refresh() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionID) { state, _ in
            let isEnabled = state?.isEnabled
            DispatchQueue.main.async { self.show(isEnabled) }
        }
    }

    /// nil means that Safari doesn't know the extension.
    private func show(_ isEnabled: Bool?) {
        recognised.done = isEnabled != nil
        enabled.done = isEnabled == true
        banner.image = picture(isEnabled == true ? "banner-on" : "banner-off")
        let state = isEnabled == nil ? "unknown" : isEnabled == true ? "on" : "off"
        headline.stringValue = say(state)
        detail.stringValue = say(state + ".hint")
    }

    @objc private func openSettings() {
        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionID) { error in
            guard error != nil else { return }
            // Safari doesn't know the extension yet: open Safari anyway, the steps above say what to do.
            DispatchQueue.main.async {
                NSWorkspace.shared.open(URL(fileURLWithPath: "/Applications/Safari.app"))
            }
        }
    }
}

@main
enum Launcher {
    @MainActor static func main() {
        let app = NSApplication.shared
        let delegate = AppDelegate()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }
}
