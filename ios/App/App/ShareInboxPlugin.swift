import Foundation
import Capacitor

/// 共有から送られたメモの置き場所（App Group）を読み書きする部品（Issue #319）。
/// Web 側は src/lib/native.ts の writeShareBooks・readSharedNotes・removeSharedNotes。
/// キーと JSON の形は、共有の拡張（ios/App/ShareExtension）と src/lib/shareInbox.ts にそろえること。
@objc(ShareInboxPlugin)
public class ShareInboxPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ShareInboxPlugin"
    public let jsName = "ShareInbox"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setBooks", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getInbox", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "remove", returnType: CAPPluginReturnPromise),
    ]

    static let groupId = "group.com.readingpomodoro.app"
    static let booksKey = "pr_share_books"
    static let inboxKey = "pr_share_inbox"

    private var store: UserDefaults? { UserDefaults(suiteName: ShareInboxPlugin.groupId) }

    @objc func setBooks(_ call: CAPPluginCall) {
        guard let store = store else { call.reject("App Group が使えません"); return }
        if let json = call.getString("json") {
            store.set(json, forKey: ShareInboxPlugin.booksKey)
        } else {
            store.removeObject(forKey: ShareInboxPlugin.booksKey)
        }
        call.resolve()
    }

    @objc func getInbox(_ call: CAPPluginCall) {
        guard let store = store else { call.reject("App Group が使えません"); return }
        if let json = store.string(forKey: ShareInboxPlugin.inboxKey) {
            call.resolve(["json": json])
        } else {
            call.resolve(["json": NSNull()])
        }
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let store = store else { call.reject("App Group が使えません"); return }
        let ids = Set((call.getArray("ids") as? [String]) ?? [])
        guard let json = store.string(forKey: ShareInboxPlugin.inboxKey),
              let data = json.data(using: .utf8),
              let rows = try? JSONSerialization.jsonObject(with: data) as? [Any] else {
            // 読めないものは残しても取り込めないので、消す
            store.removeObject(forKey: ShareInboxPlugin.inboxKey)
            call.resolve()
            return
        }
        let kept = rows.filter { row in
            guard let dict = row as? [String: Any], let id = dict["id"] as? String else { return false }
            return !ids.contains(id)
        }
        if kept.isEmpty {
            store.removeObject(forKey: ShareInboxPlugin.inboxKey)
        } else if let out = try? JSONSerialization.data(withJSONObject: kept),
                  let text = String(data: out, encoding: .utf8) {
            store.set(text, forKey: ShareInboxPlugin.inboxKey)
        }
        call.resolve()
    }
}
