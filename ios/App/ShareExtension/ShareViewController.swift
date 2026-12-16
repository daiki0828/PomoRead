import UIKit
import SwiftUI
import UniformTypeIdentifiers

/// ほかのアプリの共有から呼ばれる入口。送られた文（または URL）を取り出し、ShareForm を出す。
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        Task { @MainActor in
            let text = await loadSharedText()
            let store = ShareStore()
            let form = ShareForm(
                store: store,
                initialText: text,
                onCancel: { [weak self] in self?.cancel() },
                onDone: { [weak self] in self?.finish() }
            )
            let host = UIHostingController(rootView: form)
            addChild(host)
            host.view.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(host.view)
            NSLayoutConstraint.activate([
                host.view.topAnchor.constraint(equalTo: view.topAnchor),
                host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
                host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            ])
            host.didMove(toParent: self)
        }
    }

    private func finish() {
        extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
    }

    private func cancel() {
        extensionContext?.cancelRequest(withError: NSError(domain: "PomoReadShare", code: 0))
    }

    /// 文を先に、なければ URL を文字として取り出す。
    private func loadSharedText() async -> String {
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        let providers = items.flatMap { $0.attachments ?? [] }
        for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
            if let value = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier),
               let text = value as? String {
                return text
            }
        }
        for provider in providers where provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
            if let value = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier),
               let url = value as? URL {
                return url.absoluteString
            }
        }
        // 文がなくても、添えられた文（Safari の選んだ文など）を使う
        for item in items {
            if let text = item.attributedContentText?.string, !text.isEmpty { return text }
        }
        return ""
    }
}
