import WidgetKit
import SwiftUI

// ホーム画面のウィジェット（Issue #320）。アプリが App Group の pr_widget_state に書いた値を出す。
// 値の形は src/lib/widgetState.ts の WidgetState と同じ。変えるときは両方を変える

struct WidgetData: Codable {
    struct Book: Codable {
        let id: String
        let title: String
    }
    let date: String
    let count: Int
    let goal: Int
    let book: Book?
    let phase: String
    let paused: Bool
    let endAt: Double?
    let pausedLeftMs: Double?
    /// いまのフェーズの全体の長さ（ミリ秒。Issue #325）。古いアプリが書いた値にはない
    let totalMs: Double?
    /// 動いている集中のとき、そのあとの休憩の長さ（ミリ秒。Issue #323）。古いアプリが書いた値にはない
    let nextBreakMs: Double?

    /// 動いている集中が終わったあとの休憩の終わり。アプリが裏で止まっていても、ウィジェットだけで休憩を出すため
    var breakEnd: Date? {
        guard phase == "focus", !paused, let endAt, let nextBreakMs, nextBreakMs > 0 else { return nil }
        return Date(timeIntervalSince1970: (endAt + nextBreakMs) / 1000)
    }

    static func load() -> WidgetData? {
        guard let raw = UserDefaults(suiteName: "group.com.readingpomodoro.app")?.string(forKey: "pr_widget_state"),
              let data = raw.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(WidgetData.self, from: data)
    }
}

/// 端末の日付（YYYY-MM-DD）。アプリの toLocalDate() と同じ考え
func localDateString(_ date: Date) -> String {
    let f = DateFormatter()
    f.calendar = Calendar(identifier: .gregorian)
    f.locale = Locale(identifier: "en_US_POSIX")
    f.timeZone = .current
    f.dateFormat = "yyyy-MM-dd"
    return f.string(from: date)
}

struct PomoEntry: TimelineEntry {
    let date: Date
    let data: WidgetData?
}

struct PomoProvider: TimelineProvider {
    func placeholder(in context: Context) -> PomoEntry {
        PomoEntry(date: Date(), data: WidgetData(date: localDateString(Date()), count: 2, goal: 4,
                                                 book: .init(id: "", title: "夜と霧"), phase: "idle",
                                                 paused: false, endAt: nil, pausedLeftMs: nil, totalMs: nil, nextBreakMs: nil))
    }

    func getSnapshot(in context: Context, completion: @escaping (PomoEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : PomoEntry(date: Date(), data: WidgetData.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PomoEntry>) -> Void) {
        let now = Date()
        let data = WidgetData.load()
        var dates: [Date] = [now]
        // タイマーが終わる時刻に、表示を変える（集中のあとは休憩、休憩のあとはふだんの表示）
        if let data, !data.paused, data.phase != "idle", let endAt = data.endAt {
            let end = Date(timeIntervalSince1970: endAt / 1000)
            if end > now { dates.append(end) }
        }
        if let breakEnd = data?.breakEnd, breakEnd > now { dates.append(breakEnd) }
        // 次の 0 時に、回数を 0 に戻す
        if let midnight = Calendar.current.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0, second: 0), matchingPolicy: .nextTime) {
            dates.append(midnight)
        }
        let entries = dates.sorted().map { PomoEntry(date: $0, data: data) }
        // アプリが値を書くたびに書き直しを頼むので、自分からは読み直さない
        completion(Timeline(entries: entries, policy: .never))
    }
}

private let accent = Color(red: 0x53 / 255, green: 0x4A / 255, blue: 0xB7 / 255)
private let accentLight = Color(red: 0x7C / 255, green: 0x75 / 255, blue: 0xD4 / 255)
private let appScheme = "com.readingpomodoro.app://widget/"

/// ある時刻に出す中身
struct WidgetDisplay {
    enum Timer {
        case running(label: String, color: Color, end: Date, totalMs: Double?)
        case paused(label: String, color: Color, leftMs: Double, totalMs: Double?)
    }
    let count: Int
    let goal: Int
    let book: WidgetData.Book?
    let timer: Timer?

    init(data: WidgetData, at date: Date) {
        var count = data.date == localDateString(date) ? data.count : 0
        goal = data.goal
        book = data.book
        let label = data.phase == "break" ? "休憩中" : "読書中"
        let color = data.phase == "break" ? accentLight : accent
        let focusEnd = data.endAt.map { Date(timeIntervalSince1970: $0 / 1000) }
        // アプリが裏で止まったまま集中が終わったとき（Issue #323）: 終わった集中を 1 回に数え、休憩を出す
        if data.phase == "focus", !data.paused, let focusEnd, focusEnd <= date, let breakEnd = data.breakEnd {
            if localDateString(focusEnd) == localDateString(date) { count += 1 }
            self.count = count
            timer = breakEnd > date ? .running(label: "休憩中", color: accentLight, end: breakEnd, totalMs: data.nextBreakMs) : nil
            return
        }
        self.count = count
        if data.phase == "idle" {
            timer = nil
        } else if data.paused, let left = data.pausedLeftMs {
            timer = .paused(label: "\(label)（一時停止）", color: color, leftMs: left, totalMs: data.totalMs)
        } else if let endAt = data.endAt, Date(timeIntervalSince1970: endAt / 1000) > date {
            timer = .running(label: label, color: color, end: Date(timeIntervalSince1970: endAt / 1000), totalMs: data.totalMs)
        } else {
            timer = nil
        }
    }

    var label: String {
        switch timer {
        case .some(.running(let label, _, _, _)), .some(.paused(let label, _, _, _)): return label
        case .none: return "今日の集中"
        }
    }
}

/// 残り時間（ミリ秒）を m:ss にする。60 分をこえたら、動いている間の表示とそろえて h:mm:ss にする
func mmss(_ ms: Double) -> String {
    let total = Int((ms / 1000).rounded(.up))
    if total >= 3600 { return String(format: "%d:%02d:%02d", total / 3600, total / 60 % 60, total % 60) }
    return String(format: "%d:%02d", total / 60, total % 60)
}

/// タイマーの円（Issue #325）。動いている間は iPhone が自動で減らす円、一時停止と止まっているときは自前の円
private struct Ring: View {
    let display: WidgetDisplay
    let now: Date
    let size: CGFloat

    var body: some View {
        ZStack {
            switch display.timer {
            case .some(.running(_, let color, let end, let totalMs)):
                ProgressView(timerInterval: Ring.start(end: end, totalMs: totalMs, now: now)...end, countsDown: true,
                             label: { EmptyView() }, currentValueLabel: { EmptyView() })
                    .progressViewStyle(.circular)
                    .tint(color)
                    .frame(width: size, height: size)
                Text(timerInterval: now...end, countsDown: true)
                    .font(.system(size: size * 0.26, weight: .bold).monospacedDigit())
                    .multilineTextAlignment(.center)
                    .foregroundColor(color)
                    .minimumScaleFactor(0.6)
                    .frame(width: size * 0.72)
            case .some(.paused(_, let color, let leftMs, let totalMs)):
                StaticRing(fraction: Ring.fraction(left: leftMs, total: totalMs), color: color)
                centerText(mmss(leftMs), color)
            case .none:
                StaticRing(fraction: min(1, Double(display.count) / Double(max(display.goal, 1))), color: accent)
                centerText("\(display.count)/\(display.goal)", accent)
            }
        }
        .frame(width: size, height: size)
    }

    private func centerText(_ text: String, _ color: Color) -> some View {
        Text(text)
            .font(.system(size: size * 0.26, weight: .bold).monospacedDigit())
            .foregroundColor(color)
            .minimumScaleFactor(0.6)
            .lineLimit(1)
            .frame(width: size * 0.72)
    }

    /// 円の始まり。全体の長さが分からないときは、いまから（満タンから減る）
    static func start(end: Date, totalMs: Double?, now: Date) -> Date {
        guard let totalMs, totalMs > 0 else { return now }
        let start = end.addingTimeInterval(-totalMs / 1000)
        return start < end ? start : now
    }

    /// 一時停止の円の割合。全体の長さが分からないときは満タン
    static func fraction(left: Double, total: Double?) -> Double {
        guard let total, total > 0 else { return 1 }
        return min(1, max(0, left / total))
    }
}

/// 自前で描く円（止まっている円）
private struct StaticRing: View {
    let fraction: Double
    let color: Color

    var body: some View {
        ZStack {
            Circle().stroke(color.opacity(0.18), lineWidth: 8)
            Circle()
                .trim(from: 0, to: fraction)
                .stroke(color, style: StrokeStyle(lineWidth: 8, lineCap: .round))
                .rotationEffect(.degrees(-90))
        }
        .padding(4)
    }
}

struct PomoWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: PomoEntry

    var body: some View {
        Group {
            if let data = entry.data {
                content(WidgetDisplay(data: data, at: entry.date))
            } else {
                Text("PomoRead を開いてログインしてください")
                    .font(.footnote)
                    .multilineTextAlignment(.center)
                    .foregroundColor(.secondary)
            }
        }
        .widgetURL(URL(string: appScheme + "timer"))
        .widgetBackground()
    }

    @ViewBuilder
    private func content(_ d: WidgetDisplay) -> some View {
        if family == .systemMedium {
            // 左に文字、右端に円（Issue #327。右側が空かないように、円を高さいっぱいにする）
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(d.label).font(.subheadline).foregroundColor(.secondary)
                    Text("今日 \(d.count) / \(d.goal) 回").font(.title3.weight(.bold))
                    // ボタンを出すときは高さが足りないので 1 行
                    bookLine(d, lines: d.timer == nil && d.book != nil ? 1 : 2)
                    if d.timer == nil, let book = d.book, let url = URL(string: appScheme + "start?book=" + (book.id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")) {
                        Link(destination: url) {
                            Text("▶ 集中を始める")
                                .font(.subheadline.weight(.semibold))
                                .foregroundColor(.white)
                                .padding(.horizontal, 14)
                                .padding(.vertical, 8)
                                .background(Capsule().fill(accent))
                        }
                        .padding(.top, 2)
                    }
                }
                Spacer(minLength: 0)
                Ring(display: d, now: entry.date, size: 110)
            }
        } else {
            VStack(spacing: 4) {
                Ring(display: d, now: entry.date, size: 72)
                // 文字を大きくしていても切れにくいように、少し縮めてよいことにする
                Text(d.label).font(.caption).foregroundColor(.secondary).lineLimit(1).minimumScaleFactor(0.7)
                bookLine(d, lines: 1)
            }
            .frame(maxWidth: .infinity)
        }
    }

    private func bookLine(_ d: WidgetDisplay, lines: Int) -> some View {
        Text(d.book?.title ?? "本を選んで始めましょう")
            .font(family == .systemMedium ? .subheadline : .footnote)
            .lineLimit(lines)
            .minimumScaleFactor(0.8)
            .foregroundColor(d.book == nil ? .secondary : .primary)
    }
}

private extension View {
    /// iOS 17 以上はウィジェットの背景の決まりに合わせる
    @ViewBuilder
    func widgetBackground() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(for: .widget) { Color(.systemBackground) }
        } else {
            padding().background(Color(.systemBackground))
        }
    }
}

struct PomoWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "PomoWidget", provider: PomoProvider()) { entry in
            PomoWidgetView(entry: entry)
        }
        .configurationDisplayName("PomoRead")
        .description("今日の集中の回数と目標")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct PomoWidgetBundle: WidgetBundle {
    var body: some Widget {
        PomoWidget()
    }
}
