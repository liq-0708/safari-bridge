// The app that carries the extension. macOS only accepts Safari extensions inside an app;
// once the extension is switched on, this window is no longer needed.
import Cocoa
import SafariServices

let extensionID = "local.safari-bridge.app.Extension"

final class AppDelegate: NSObject, NSApplicationDelegate {
    private let status = NSTextField(wrappingLabelWithString: "正在检查扩展…")
    private var window: NSWindow?
    private var timer: Timer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let title = NSTextField(labelWithString: "Safari Bridge")
        title.font = .systemFont(ofSize: 22, weight: .semibold)
        status.alignment = .center
        status.preferredMaxLayoutWidth = 360

        let open = NSButton(title: "打开 Safari 扩展设置", target: self, action: #selector(openSettings))
        open.keyEquivalent = "\r"
        open.controlSize = .large

        let stack = NSStackView(views: [title, status, open])
        stack.orientation = .vertical
        stack.spacing = 16
        stack.edgeInsets = NSEdgeInsets(top: 28, left: 32, bottom: 28, right: 32)

        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 424, height: 220),
                              styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Safari Bridge"
        window.contentView = stack
        window.isReleasedWhenClosed = false
        window.center()
        window.makeKeyAndOrderFront(nil)
        self.window = window
        NSApp.activate(ignoringOtherApps: true)

        refresh()
        timer = Timer.scheduledTimer(timeInterval: 2, target: self, selector: #selector(refresh), userInfo: nil, repeats: true)
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    @objc private func refresh() {
        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionID) { state, _ in
            let enabled = state?.isEnabled
            DispatchQueue.main.async {
                switch enabled {
                case .some(true):
                    self.status.stringValue = "扩展已启用。可以关掉这个窗口，回到 Claude 使用了。"
                case .some(false):
                    self.status.stringValue = "扩展还没启用。点下面的按钮，在列表里勾选 Safari Bridge。"
                case .none:
                    self.status.stringValue = "Safari 还没认出这个扩展。如果列表里没有它，请先在 Safari 设置 → 开发者 里勾选「允许未签名的扩展」。"
                }
            }
        }
    }

    @objc private func openSettings() {
        SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionID) { error in
            guard error != nil else { return }
            // Safari doesn't know the extension yet: open Safari anyway, the text above says what to do.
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
