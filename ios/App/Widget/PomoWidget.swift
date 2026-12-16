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
                                                 paused: false, endAt: nil, pausedLeftMs: nil))
    }

    func getSnapshot(in context: Context, completion: @escaping (PomoEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : PomoEntry(date: Date(), data: WidgetData.load()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PomoEntry>) -> Void) {
        let now = Date()
        let data = WidgetData.load()
        var dates: [Date] = [now]
        // タイマーが終わる時刻に、ふだんの表示へ戻す
        if let data, !data.paused, data.phase != "idle", let endAt = data.endAt {
            let end = Date(timeIntervalSince1970: endAt / 1000)
            if end > now { dates.append(end) }
        }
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
        case running(label: String, end: Date)
        case paused(label: String, leftMs: Double)
    }
    let count: Int
    let goal: Int
    let book: WidgetData.Book?
    let timer: Timer?

    init(data: WidgetData, at date: Date) {
        count = data.date == localDateString(date) ? data.count : 0
        goal = data.goal
        book = data.book
        let label = data.phase == "break" ? "休憩中" : "読書中"
        if data.phase == "idle" {
            timer = nil
        } else if data.paused, let left = data.pausedLeftMs {
            timer = .paused(label: "\(label)（一時停止）", leftMs: left)
        } else if let endAt = data.endAt, Date(timeIntervalSince1970: endAt / 1000) > date {
            timer = .running(label: label, end: Date(timeIntervalSince1970: endAt / 1000))
        } else {
            timer = nil
        }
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
            HStack(alignment: .center, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    status(d)
                    bookLine(d)
                }
                Spacer(minLength: 0)
                if d.timer == nil, let book = d.book, let url = URL(string: appScheme + "start?book=" + (book.id.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? "")) {
                    Link(destination: url) {
                        Text("▶ 集中を始める")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 10)
                            .background(Capsule().fill(accent))
                    }
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                status(d)
                Spacer(minLength: 0)
                bookLine(d)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func status(_ d: WidgetDisplay) -> some View {
        switch d.timer {
        case .some(.running(let label, let end)):
            Text(label).font(.caption).foregroundColor(.secondary)
            HStack(spacing: 4) {
                Text("あと").font(.footnote)
                Text(timerInterval: entry.date...end, countsDown: true)
                    .font(.title2.weight(.bold).monospacedDigit())
                    .foregroundColor(accent)
            }
        case .some(.paused(let label, let leftMs)):
            Text(label).font(.caption).foregroundColor(.secondary)
            HStack(spacing: 4) {
                Text("あと").font(.footnote)
                Text(mmss(leftMs))
                    .font(.title2.weight(.bold).monospacedDigit())
                    .foregroundColor(accentLight)
            }
        case .none:
            Text("今日の集中").font(.caption).foregroundColor(.secondary)
            Text("\(d.count) / \(d.goal) 回")
                .font(.title2.weight(.bold))
                .foregroundColor(accent)
            if d.goal <= 8 {
                HStack(spacing: 4) {
                    ForEach(0..<d.goal, id: \.self) { i in
                        Circle()
                            .fill(i < d.count ? accent : accent.opacity(0.18))
                            .frame(width: 8, height: 8)
                    }
                }
            }
        }
    }

    private func bookLine(_ d: WidgetDisplay) -> some View {
        Text(d.book?.title ?? "本を選んで始めましょう")
            .font(.footnote)
            .lineLimit(family == .systemMedium ? 1 : 2)
            .foregroundColor(d.book == nil ? .secondary : .primary)
    }

    private func mmss(_ ms: Double) -> String {
        let total = Int((ms / 1000).rounded(.up))
        return String(format: "%d:%02d", total / 60, total % 60)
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
