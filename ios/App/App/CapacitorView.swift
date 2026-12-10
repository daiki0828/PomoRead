import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    // 本物のタブバーを重ねる画面（Issue #202）。CAPBridgeViewController の子
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        PomoBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
