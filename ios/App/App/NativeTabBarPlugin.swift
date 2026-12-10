import UIKit
import Capacitor

/// Web 側（src/lib/nativeTabBar.ts）と本物のタブバーをつなぐプラグイン（Issue #202）。
/// 名前・引数・戻り値のキーは、Web 側の NativeTabBarPlugin とそろえること。
@objc(NativeTabBarPlugin)
public class NativeTabBarPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeTabBarPlugin"
    public let jsName = "NativeTabBar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setState", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVisible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setInteractive", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getTabFrames", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getHeight", returnType: CAPPluginReturnPromise),
    ]

    private var screen: PomoBridgeViewController? {
        bridge?.viewController as? PomoBridgeViewController
    }

    override public func load() {
        DispatchQueue.main.async { [weak self] in
            self?.screen?.onSelect = { [weak self] tab in
                self?.notifyListeners("tabSelected", data: ["tab": tab])
            }
        }
    }

    /// iOS 26 以上でだけ使う（リキッドグラスが付くのは iOS 26 から）
    @objc func isAvailable(_ call: CAPPluginCall) {
        var available = false
        if #available(iOS 26, *) { available = true }
        DispatchQueue.main.async { [weak self] in
            call.resolve(["available": available && self?.screen != nil])
        }
    }

    @objc func setState(_ call: CAPPluginCall) {
        guard let tab = call.getString("tab") else {
            call.reject("tab がありません")
            return
        }
        let timerRunning = call.getBool("timerRunning", false)
        let isAdmin = call.getBool("isAdmin", false)
        let feedbackUnread = call.getInt("feedbackUnread", 0)
        let theme = call.getString("theme", "system")
        DispatchQueue.main.async { [weak self] in
            guard let screen = self?.screen else {
                call.reject("画面が見つかりません")
                return
            }
            screen.applyState(tab: tab, timerRunning: timerRunning, isAdmin: isAdmin, feedbackUnread: feedbackUnread, theme: theme)
            call.resolve()
        }
    }

    @objc func setVisible(_ call: CAPPluginCall) {
        let visible = call.getBool("visible", true)
        DispatchQueue.main.async { [weak self] in
            self?.screen?.applyVisible(visible)
            call.resolve()
        }
    }

    @objc func setInteractive(_ call: CAPPluginCall) {
        let interactive = call.getBool("interactive", true)
        DispatchQueue.main.async { [weak self] in
            self?.screen?.applyInteractive(interactive)
            call.resolve()
        }
    }

    @objc func getTabFrames(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            call.resolve(["frames": self?.screen?.tabFrames() ?? []])
        }
    }

    @objc func getHeight(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            guard let screen = self?.screen else {
                call.reject("画面が見つかりません")
                return
            }
            call.resolve(["height": Double(screen.tabBarHeight())])
        }
    }
}
