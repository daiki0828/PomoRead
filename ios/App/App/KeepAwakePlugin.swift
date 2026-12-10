import UIKit
import Capacitor

/// タイマーが動いている間、画面を自動で暗くしないための部品。
/// Web 側は src/lib/native.ts の setKeepAwake()。名前・引数のキーをそろえること。
@objc(KeepAwakePlugin)
public class KeepAwakePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "KeepAwakePlugin"
    public let jsName = "KeepAwake"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise),
    ]

    @objc func set(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        // 画面の自動消灯の切り替えは、メインスレッドで行う
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }
}
