import UIKit
import Capacitor

/// Web の画面の上に、iOS の本物のタブバー（UITabBar）を 1 本重ねる画面（Issue #202）。
/// タブバーの中身は Web 側から NativeTabBarPlugin を通して送られてくる。
/// Web 側が使わないと決めたとき（Supabase のスイッチがオフ・iOS 25 以下）は、隠したまま何もしない。
class PomoBridgeViewController: CAPBridgeViewController, UITabBarDelegate {
    let tabBar = UITabBar()
    /// タブが押されたときに、プラグインが Web 側へ知らせる
    var onSelect: ((String) -> Void)?

    /// いま並んでいるタブの名前（Web 側の Tab と同じ: timer・bookshelf・stats・admin・settings）
    private(set) var order: [String] = []
    private var hasState = false
    /// いま並んでいるタブと、それぞれ押せるかどうか。変わったときだけタブを作り直す
    private var itemsKey: [String] = []
    /// はじめは隠しておき、Web 側から「出してよい」（setVisible）が来てから出す。
    /// 起動時の画面の上に、一瞬だけタブバーが出ないように
    private var wantsVisible = false
    /// チュートリアルの間、タブバーへのタップを受け止める透明な板。
    /// タブバーの isUserInteractionEnabled を切ると、タップが下の Web の画面（チュートリアルの幕）に届いて、
    /// チュートリアルが閉じてしまうため
    private let tapBlocker = UIView()

    private static let symbols: [String: (title: String, image: String)] = [
        "timer": ("タイマー", "clock"),
        "bookshelf": ("本棚", "books.vertical"),
        "stats": ("統計", "chart.bar"),
        "admin": ("管理", "shield"),
        "settings": ("設定", "gearshape"),
    ]

    /// アプリの紫（Web の --accent と --accent-light）。ダークでは明るいほうにして、暗い帯の上でも読めるようにする
    private static let accent = UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(hex: 0x7C75D4) : UIColor(hex: 0x534AB7)
    }
    /// アプリの背景の色（Web の --color-bg）。ガラスの帯にうっすら重ねて、アプリの色になじませる
    private static let appBackground = UIColor { traits in
        traits.userInterfaceStyle == .dark ? UIColor(hex: 0x13131F) : UIColor(hex: 0xF7F7FB)
    }

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(NativeTabBarPlugin())
        bridge?.registerPluginInstance(KeepAwakePlugin())
        bridge?.registerPluginInstance(ShareInboxPlugin())
        bridge?.registerPluginInstance(WidgetBridgePlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        tabBar.delegate = self
        tabBar.isHidden = true
        applyAppearance()
        tabBar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(tabBar)
        tapBlocker.backgroundColor = .clear
        tapBlocker.isHidden = true
        tapBlocker.frame = tabBar.bounds
        tapBlocker.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        tabBar.addSubview(tapBlocker)
        // 左・右・下を画面のはしに合わせる。下のバーの余白は UITabBar が自分で取る
        NSLayoutConstraint.activate([
            tabBar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            tabBar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            tabBar.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
    }

    /// タブの色: 選んでいるタブはアプリの紫、押せないタブ（タイマー中の本棚・統計）は灰色、帯にはアプリの背景の色をうっすら重ねる
    private func applyAppearance() {
        tabBar.tintColor = Self.accent
        let appearance = UITabBarAppearance()
        appearance.configureWithDefaultBackground()
        appearance.backgroundColor = Self.appBackground.withAlphaComponent(0.35)
        let disabledColor = UIColor.tertiaryLabel
        for item in [appearance.stackedLayoutAppearance, appearance.inlineLayoutAppearance, appearance.compactInlineLayoutAppearance] {
            item.selected.iconColor = Self.accent
            item.selected.titleTextAttributes = [.foregroundColor: Self.accent]
            item.disabled.iconColor = disabledColor
            item.disabled.titleTextAttributes = [.foregroundColor: disabledColor]
        }
        tabBar.standardAppearance = appearance
        tabBar.scrollEdgeAppearance = appearance
    }

    // MARK: - Web 側からの指示（どれも main スレッドで呼ぶ）

    func applyState(tab: String, timerRunning: Bool, isAdmin: Bool, feedbackUnread: Int, theme: String) {
        let next = isAdmin
            ? ["timer", "bookshelf", "stats", "admin", "settings"]
            : ["timer", "bookshelf", "stats", "settings"]
        let enabled = next.map { !(timerRunning && ($0 == "bookshelf" || $0 == "stats")) }
        // iOS 26 では、並んでいるタブの isEnabled を変えても、タブを選び直すまで灰色にならない。
        // 並びか、押せる・押せないが変わったときは、タブを作り直してすぐに見た目へ反映する
        let key = zip(next, enabled).map { "\($0):\($1)" }
        if key != itemsKey {
            itemsKey = key
            order = next
            tabBar.items = next.enumerated().map { index, name in
                let s = Self.symbols[name] ?? (name, "circle")
                let item = UITabBarItem(
                    title: s.title,
                    image: UIImage(systemName: s.image),
                    selectedImage: UIImage(systemName: s.image + ".fill")
                )
                item.tag = index
                item.isEnabled = enabled[index]
                return item
            }
        }
        for (index, item) in (tabBar.items ?? []).enumerated() {
            let name = order[index]
            if name == "admin" {
                item.badgeValue = feedbackUnread > 0 ? String(feedbackUnread) : nil
            }
        }
        if let index = order.firstIndex(of: tab), let items = tabBar.items, index < items.count {
            tabBar.selectedItem = items[index]
        }
        switch theme {
        case "light": tabBar.overrideUserInterfaceStyle = .light
        case "dark": tabBar.overrideUserInterfaceStyle = .dark
        default: tabBar.overrideUserInterfaceStyle = .unspecified
        }
        hasState = true
        updateHidden()
    }

    func applyVisible(_ visible: Bool) {
        wantsVisible = visible
        updateHidden()
    }

    func applyInteractive(_ interactive: Bool) {
        tapBlocker.isHidden = interactive
        tabBar.bringSubviewToFront(tapBlocker)
        // 読み上げ（VoiceOver）でも、押せない間はタブを読まない
        tabBar.accessibilityElementsHidden = !interactive
    }

    /// タブバーの高さ（下のバーの余白を含む）。Web の画面の下の余白に使う
    func tabBarHeight() -> CGFloat {
        view.layoutIfNeeded()
        return max(0, view.bounds.height - tabBar.frame.minY)
    }

    /// 各タブの左右の位置（Web の画面の左はしから）。チュートリアルの矢印に使う
    func tabFrames() -> [[String: Any]] {
        view.layoutIfNeeded()
        let count = order.count
        guard count > 0 else { return [] }
        // タブのボタン（UITabBar の中の部品）が取れればその位置、取れなければ等分にする
        let buttons = findTabButtons(in: tabBar).sorted { $0.frame.minX < $1.frame.minX }
        if buttons.count == count {
            return zip(order, buttons).map { name, button in
                let rect = button.convert(button.bounds, to: view)
                return ["tab": name, "left": Double(rect.minX), "width": Double(rect.width)]
            }
        }
        let barRect = tabBar.convert(tabBar.bounds, to: view)
        let width = barRect.width / CGFloat(count)
        return order.enumerated().map { index, name in
            ["tab": name, "left": Double(barRect.minX + width * CGFloat(index)), "width": Double(width)]
        }
    }

    private func findTabButtons(in root: UIView) -> [UIView] {
        var found: [UIView] = []
        for sub in root.subviews {
            if String(describing: type(of: sub)).contains("TabBarButton") {
                found.append(sub)
            } else {
                found.append(contentsOf: findTabButtons(in: sub))
            }
        }
        return found
    }

    private func updateHidden() {
        tabBar.isHidden = !(hasState && wantsVisible)
    }

    // MARK: - UITabBarDelegate

    func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
        guard item.tag >= 0, item.tag < order.count else { return }
        onSelect?(order[item.tag])
    }
}

private extension UIColor {
    /// 0xRRGGBB の形の色
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}
