import Foundation
import Capacitor
import WidgetKit

/// ホーム画面のウィジェット（Issue #320）に出す値を App Group に書き、ウィジェットに書き直しを頼む部品。
/// Web 側は src/lib/native.ts の writeWidgetState。キーと JSON の形は、ios/App/Widget と src/lib/widgetState.ts にそろえること。
@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setState", returnType: CAPPluginReturnPromise),
    ]

    static let groupId = "group.com.readingpomodoro.app"
    static let stateKey = "pr_widget_state"

    @objc func setState(_ call: CAPPluginCall) {
        guard let store = UserDefaults(suiteName: WidgetBridgePlugin.groupId) else {
            call.reject("App Group が使えません")
            return
        }
        if let json = call.getString("json") {
            store.set(json, forKey: WidgetBridgePlugin.stateKey)
        } else {
            store.removeObject(forKey: WidgetBridgePlugin.stateKey)
        }
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
