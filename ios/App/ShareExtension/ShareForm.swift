import SwiftUI

/// App Group に置く本の一覧の 1 冊（PomoRead が書く）
struct ShareBook: Codable, Identifiable, Hashable {
    let id: String
    let title: String
    let status: String
}

/// 共有から送られたメモ（PomoRead が読んで、読書ノートに入れる）
struct SharedNote: Codable {
    struct NewBook: Codable {
        let id: String
        let title: String
        let author: String
    }
    let id: String
    let text: String
    let page: Int?
    let bookId: String?
    let newBook: NewBook?
    let createdAt: String
}

/// App Group の UserDefaults を読み書きする。
final class ShareStore {
    static let suite = "group.com.readingpomodoro.app"
    static let booksKey = "pr_share_books"
    /// 前の形（全部のメモを 1 つの配列で持つ）。いまは読むだけで、書き足さない
    static let inboxKey = "pr_share_inbox"
    /// メモは 1 件ずつ別のキー（pr_share_inbox.<id>）に置く。アプリが消すのと同時に書き足しても、片方が失われないように（Issue #321）
    static let itemPrefix = "pr_share_inbox."
    static let lastBookKey = "pr_share_last_book"

    private let defaults = UserDefaults(suiteName: ShareStore.suite)

    /// 本の一覧。PomoRead でログインしていなければ nil
    func books() -> [ShareBook]? {
        guard let raw = defaults?.string(forKey: Self.booksKey),
              let data = raw.data(using: .utf8),
              let list = try? JSONDecoder().decode([ShareBook].self, from: data) else { return nil }
        return list
    }

    /// まだ取り込まれていないメモ。1 行ずつ読み、読めない行は飛ばす（1 行が壊れていても、ほかの行は使う）
    func inbox() -> [SharedNote] {
        guard let defaults else { return [] }
        var rows: [Any] = []
        if let raw = defaults.string(forKey: Self.inboxKey),
           let data = raw.data(using: .utf8),
           let parsed = try? JSONSerialization.jsonObject(with: data) as? [Any] {
            rows = parsed
        }
        for (key, value) in defaults.dictionaryRepresentation() where key.hasPrefix(Self.itemPrefix) {
            if let text = value as? String, let data = text.data(using: .utf8),
               let object = try? JSONSerialization.jsonObject(with: data) {
                rows.append(object)
            }
        }
        let decoder = JSONDecoder()
        return rows.compactMap { row in
            guard JSONSerialization.isValidJSONObject(row),
                  let rowData = try? JSONSerialization.data(withJSONObject: row) else { return nil }
            return try? decoder.decode(SharedNote.self, from: rowData)
        }
    }

    /// まだ本棚にない、共有で足した本（同じ id は 1 冊）
    func pendingNewBooks() -> [ShareBook] {
        var seen = Set<String>()
        var result: [ShareBook] = []
        for note in inbox() {
            guard let book = note.newBook, !seen.contains(book.id) else { continue }
            seen.insert(book.id)
            result.append(ShareBook(id: book.id, title: book.title, status: "reading"))
        }
        return result
    }

    var lastBookId: String? { defaults?.string(forKey: Self.lastBookKey) }

    func append(_ note: SharedNote, lastBookId: String) -> Bool {
        guard let defaults,
              let encoded = try? JSONEncoder().encode(note),
              let text = String(data: encoded, encoding: .utf8) else { return false }
        // ほかのメモは読み書きしない（1 件ずつのキーなので、アプリが消している最中でも失われない）
        defaults.set(text, forKey: Self.itemPrefix + note.id)
        defaults.set(lastBookId, forKey: Self.lastBookKey)
        return true
    }
}

private let newBookTag = "__new__"

struct ShareForm: View {
    let store: ShareStore
    let onCancel: () -> Void
    let onDone: () -> Void

    @State private var books: [ShareBook]
    private let loggedIn: Bool
    @State private var selected: String
    @State private var pageText = ""
    @State private var text: String
    @State private var newTitle = ""
    @State private var newAuthor = ""
    @State private var saved = false
    @State private var failed = false

    init(store: ShareStore, initialText: String, onCancel: @escaping () -> Void, onDone: @escaping () -> Void) {
        self.store = store
        self.onCancel = onCancel
        self.onDone = onDone
        let shelf = store.books()
        loggedIn = shelf != nil
        let shelfIds = Set((shelf ?? []).map(\.id))
        let all = (shelf ?? []) + store.pendingNewBooks().filter { !shelfIds.contains($0.id) }
        _books = State(initialValue: all)
        let first: String
        if let last = store.lastBookId, all.contains(where: { $0.id == last }) {
            first = last
        } else if let reading = all.first(where: { $0.status == "reading" }) {
            first = reading.id
        } else {
            first = all.first?.id ?? newBookTag
        }
        _selected = State(initialValue: first)
        _text = State(initialValue: initialText.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private var trimmedText: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var isNewBook: Bool { selected == newBookTag }

    /// 空なら nil、1〜999999 の整数なら数、それ以外は不正
    private var page: (ok: Bool, value: Int?) {
        let t = pageText.trimmingCharacters(in: .whitespaces)
        if t.isEmpty { return (true, nil) }
        guard let n = Int(t), n >= 1, n <= 999_999 else { return (false, nil) }
        return (true, n)
    }

    private var canSave: Bool {
        guard loggedIn, !saved, !trimmedText.isEmpty, page.ok else { return false }
        if isNewBook {
            return !newTitle.trimmingCharacters(in: .whitespaces).isEmpty
                && !newAuthor.trimmingCharacters(in: .whitespaces).isEmpty
        }
        return true
    }

    var body: some View {
        NavigationView {
            Group {
                if !loggedIn {
                    VStack(spacing: 12) {
                        Text("PomoRead を開いてログインしてください")
                            .multilineTextAlignment(.center)
                        Text("ログインすると、本棚の本を選んでメモを送れます")
                            .font(.footnote)
                            .foregroundColor(.secondary)
                            .multilineTextAlignment(.center)
                    }
                    .padding()
                } else if saved {
                    Text("保存しました。PomoRead を開くと読書ノートに入ります")
                        .multilineTextAlignment(.center)
                        .padding()
                } else {
                    form
                }
            }
            .navigationTitle("PomoRead に送る")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("キャンセル", action: onCancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("保存", action: save).disabled(!canSave)
                }
            }
        }
        .navigationViewStyle(.stack)
    }

    private var form: some View {
        Form {
            Section("本") {
                Picker("本", selection: $selected) {
                    ForEach(books) { book in
                        Text(book.title).tag(book.id)
                    }
                    Text("新しい本を足す").tag(newBookTag)
                }
                if isNewBook {
                    TextField("タイトル", text: $newTitle)
                    TextField("著者名", text: $newAuthor)
                }
            }
            Section(footer: page.ok ? nil : Text("ページは 1〜999999 の数で入れてください")) {
                TextField("ページ（なくてもよい）", text: $pageText)
                    .keyboardType(.numberPad)
            }
            Section("文") {
                TextEditor(text: $text)
                    .frame(minHeight: 140)
            }
            if failed {
                Text("保存できませんでした。もう一度お試しください")
                    .foregroundColor(.red)
            }
        }
    }

    private func newId() -> String { UUID().uuidString.lowercased() }

    private func save() {
        guard canSave else { return }
        var bookId: String? = nil
        var newBook: SharedNote.NewBook? = nil
        if isNewBook {
            newBook = .init(
                id: newId(),
                title: newTitle.trimmingCharacters(in: .whitespaces),
                author: newAuthor.trimmingCharacters(in: .whitespaces)
            )
        } else {
            bookId = selected
        }
        let note = SharedNote(
            id: newId(),
            text: trimmedText,
            page: page.value,
            bookId: bookId,
            newBook: newBook,
            createdAt: ISO8601DateFormatter().string(from: Date())
        )
        guard store.append(note, lastBookId: newBook?.id ?? selected) else {
            failed = true
            return
        }
        failed = false
        saved = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.2) { onDone() }
    }
}
