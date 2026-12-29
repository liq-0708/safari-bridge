// Safari requires every web extension to have a native half. This one has nothing to do:
// the extension talks to the bridge on 127.0.0.1 directly.
import Foundation
import SafariServices

@objc(SafariWebExtensionHandler)
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: [], completionHandler: nil)
    }
}
