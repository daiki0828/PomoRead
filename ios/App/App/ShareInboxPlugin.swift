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
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    static let groupId = "group.com.readingpomodoro.app"
    static let booksKey = "pr_share_books"
    /// 前の形（全部のメモを 1 つの配列）。共有の拡張はもう書き足さないので、アプリだけが読み書きする
    static let inboxKey = "pr_share_inbox"
    /// メモ 1 件ずつのキー（pr_share_inbox.<id>）。共有の拡張が書き、アプリは読んで消すだけ（Issue #321）
    static let itemPrefix = "pr_share_inbox."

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

    /// 1 件ずつのキー（前に付いた名前を除いた id とキー）
    private func itemKeys(_ store: UserDefaults) -> [(id: String, key: String)] {
        store.dictionaryRepresentation().keys
            .filter { $0.hasPrefix(ShareInboxPlugin.itemPrefix) }
            .map { (id: String($0.dropFirst(ShareInboxPlugin.itemPrefix.count)), key: $0) }
    }

    /// 前の形の配列と 1 件ずつのキーをまとめて、1 つの配列の JSON にして渡す（Web 側の読み方は変えない）
    @objc func getInbox(_ call: CAPPluginCall) {
        guard let store = store else { call.reject("App Group が使えません"); return }
        var rows: [Any] = []
        var found = false
        if let json = store.string(forKey: ShareInboxPlugin.inboxKey) {
            found = true
            if let data = json.data(using: .utf8), let parsed = try? JSONSerialization.jsonObject(with: data) as? [Any] {
                rows = parsed
            } else {
                // 壊れた中身。Web 側が読めない行として消せるように、id のない行を入れておく
                rows.append([String: Any]())
            }
        }
        for item in itemKeys(store) {
            found = true
            if let text = store.string(forKey: item.key), let data = text.data(using: .utf8),
               let object = try? JSONSerialization.jsonObject(with: data) {
                rows.append(object)
            } else {
                // 読めない 1 件は、id だけの行にする（Web 側が読めない行として、この id を消す）
                rows.append(["id": item.id])
            }
        }
        guard found, let out = try? JSONSerialization.data(withJSONObject: rows),
              let text = String(data: out, encoding: .utf8) else {
            call.resolve(["json": NSNull()])
            return
        }
        call.resolve(["json": text])
    }

    @objc func remove(_ call: CAPPluginCall) {
        guard let store = store else { call.reject("App Group が使えません"); return }
        let ids = Set((call.getArray("ids") as? [String]) ?? [])
        for id in ids {
            store.removeObject(forKey: ShareInboxPlugin.itemPrefix + id)
        }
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

    /// まだ取り込んでいないメモを全部消す（ログアウトしたとき）
    @objc func clear(_ call: CAPPluginCall) {
        guard let store = store else { call.reject("App Group が使えません"); return }
        store.removeObject(forKey: ShareInboxPlugin.inboxKey)
        for item in itemKeys(store) {
            store.removeObject(forKey: item.key)
        }
        call.resolve()
    }
}
