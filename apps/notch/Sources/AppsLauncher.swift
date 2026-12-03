import SwiftUI

/// One app in Clyra's launcher. The ids are the same ones the launcher uses, so opening one here opens it there.
struct ClyraAppInfo: Identifiable, Equatable {
    let id: String
    let title: String
    let detail: String
    let symbol: String

    /// Same apps, same order and wording as Clyra's app launcher.
    static let all: [ClyraAppInfo] = [
        .init(id: "vibe", title: "Vibe Coder", detail: "Build and preview production applications", symbol: "chevron.left.forwardslash.chevron.right"),
        .init(id: "chat", title: "Chat", detail: "Think, write and reason with Clyra", symbol: "bubble.left"),
        .init(id: "shorts", title: "Shorts Studio", detail: "Fake texts, Would You Rather, and AI clips", symbol: "film"),
        .init(id: "browser", title: "AI Browser", detail: "Research and act across live websites", symbol: "globe"),
        .init(id: "notes", title: "Clyra Notes", detail: "Capture, organise, and review your notes", symbol: "book"),
        .init(id: "maps", title: "Clyra Maps", detail: "Search, get directions, and navigate with AI", symbol: "mappin.and.ellipse"),
        .init(id: "spotify", title: "Clyra Music", detail: "Browse, search, and play your music", symbol: "music.note"),
    ]
}

/// What Clyra says about its apps: which one is showing, which are open, and the apps built in Vibe Coder.
struct ClyraAppsState: Equatable {
    var active = ""
    var open: Set<String> = []
    var generated: [(id: String, name: String)] = []
    var heardAt = Date.distantPast

    static func == (a: ClyraAppsState, b: ClyraAppsState) -> Bool {
        a.active == b.active && a.open == b.open && a.generated.map(\.id) == b.generated.map(\.id) && a.generated.map(\.name) == b.generated.map(\.name)
    }

    /// Clyra pushes this every few seconds while it runs, so silence means it is not running.
    var clyraRunning: Bool { Date().timeIntervalSince(heardAt) < 12 }

    init() {}
    init(_ o: [String: Any]) {
        active = o["active"] as? String ?? ""
        open = Set((o["open"] as? [String]) ?? [])
        generated = ((o["generated"] as? [[String: Any]]) ?? []).compactMap {
            guard let id = $0["id"] as? String, let name = $0["name"] as? String, !id.isEmpty else { return nil }
            return (id, name)
        }
        heardAt = Date()
    }
}

/// The Apps tab: Clyra's launcher as one row of icons you swipe through, in the notch's black. The icon in the middle
/// is full size and lit; the ones either side step back and fade. Open apps carry a dot and the one showing in Clyra is blue,
/// kept live from Clyra itself. Choosing an app opens its own small working view here instead of leaving the notch.
struct AppsLauncherView: View {
    @ObservedObject var model: NotchModel
    @State private var hovered: String?
    /// Position along the row in icons (fractional while swiping, whole at rest).
    @State private var position: Double = 0
    @State private var placed = false
    @State private var overRow = false
    @State private var monitor: Any?
    @State private var globalMonitor: Any?
    @GestureState private var drag: CGFloat = 0
    private let pitch: CGFloat = 96

    private var state: ClyraAppsState { model.clyraApps }
    private var entries: [(id: String, title: String, detail: String, symbol: String, project: Bool)] {
        ClyraAppInfo.all.map { ($0.id, $0.title, $0.detail, $0.symbol, false) }
            + state.generated.map { ($0.id, $0.name, "Built in Vibe Coder", "app.dashed", true) }
    }
    private var live: Double { min(Double(entries.count - 1), max(0, position - Double(drag / pitch))) }
    private var centredIndex: Int { Int(live.rounded()) }

    private func status(_ id: String) -> String? {
        if state.active == id { return "Showing" }
        return state.open.contains(id) ? "Open" : nil
    }

    var body: some View {
        VStack(spacing: 6) {
            Text(state.clyraRunning ? "Apps" : "Clyra isn’t running")
                .font(.system(size: 11, weight: .medium)).foregroundStyle(.white.opacity(0.45))
                .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 6)
            ZStack {
                ZStack {
                ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                    let d = Double(index) - live
                    let near = min(1, abs(d))
                    if abs(d) < 3.6 {
                        AppIcon(symbol: entry.symbol, title: entry.title, status: status(entry.id), hovered: hovered == entry.id, lit: index == centredIndex) { inside in
                            if inside { hovered = entry.id } else if hovered == entry.id { hovered = nil }
                        } action: {
                            if index == centredIndex { open(entry.id, project: entry.project) } else { go(to: index) }
                        }
                        .scaleEffect(1 - 0.2 * near)
                        .opacity(1 - 0.5 * min(1, abs(d) / 2.2))
                        .offset(x: CGFloat(d) * pitch)
                        .zIndex(1 - near)
                    }
                }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .mask(LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.12), .init(color: .black, location: 0.88), .init(color: .clear, location: 1)], startPoint: .leading, endPoint: .trailing))
                HStack {
                    EdgeArrow(symbol: "chevron.left", enabled: centredIndex > 0) { go(to: centredIndex - 1) }
                    Spacer()
                    EdgeArrow(symbol: "chevron.right", enabled: centredIndex < entries.count - 1) { go(to: centredIndex + 1) }
                }
            }
            .frame(maxWidth: .infinity).frame(height: 104).clipped()
            .contentShape(Rectangle())
            .onHover { overRow = $0 }
            .gesture(DragGesture(minimumDistance: 6).updating($drag) { value, state, _ in state = value.translation.width }
                .onEnded { value in
                    let moved = position - Double((value.predictedEndTranslation.width * 0.35) / pitch)
                    go(to: Int(moved.rounded()))
                })
            Text(entries.indices.contains(centredIndex) ? (hovered.flatMap { id in entries.first { $0.id == id }?.detail } ?? entries[centredIndex].detail) : " ")
                .font(.system(size: 11.5)).foregroundStyle(.white.opacity(0.5)).lineLimit(1).frame(height: 15)
        }
        .onAppear {
            if !placed {
                placed = true
                position = Double(entries.firstIndex { $0.id == state.active } ?? 0)
            }
            // The notch is a non-activating panel, so a trackpad swipe over it is usually routed to the
            // app *below* it, not to the notch. The global monitor still sees that swipe; the local one
            // covers the case where the notch is active. Both feed the same handler.
            let handleScroll: (NSEvent) -> Void = { event in
                guard overRow else { return }
                let dx = event.scrollingDeltaX
                guard dx != 0 else { return }
                if event.hasPreciseScrollingDeltas {
                    // Fingers move the row one-to-one; a released flick glides but is tamed so it
                    // never races, and it always settles on the nearest icon.
                    let momentum = event.momentumPhase == .began || event.momentumPhase == .changed
                    let scale: CGFloat = momentum ? 0.45 : 1
                    position = min(Double(entries.count - 1), max(0, position - Double(dx / pitch * scale)))
                    if event.phase == .ended || event.momentumPhase == .ended { go(to: Int(position.rounded())) }
                } else if abs(dx) > 0.5 { go(to: centredIndex + (dx > 0 ? -1 : 1)) }
            }
            monitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { event in handleScroll(event); return nil }
            globalMonitor = NSEvent.addGlobalMonitorForEvents(matching: .scrollWheel) { event in handleScroll(event) }
        }
        .onDisappear {
            if let monitor { NSEvent.removeMonitor(monitor) }; monitor = nil
            if let globalMonitor { NSEvent.removeMonitor(globalMonitor) }; globalMonitor = nil
        }
    }

    private func go(to index: Int) {
        let clamped = min(entries.count - 1, max(0, index))
        withAnimation(model.reduceMotion ? nil : .spring(response: 0.32, dampingFraction: 0.85)) { position = Double(clamped) }
    }

    private func open(_ id: String, project: Bool) {
        if project || !model.hasMiniView(id) {
            if state.clyraRunning { model.flow.sendOp(["op": "open-app", "id": id, "kind": project ? "project" : "tool"]) } else { model.openClyra() }
            return
        }
        model.showMini(id)
    }

    /// Height the panel needs.
    static func panelHeight(_ model: NotchModel, maximum: CGFloat) -> CGFloat { 218 }
}

private struct EdgeArrow: View {
    let symbol: String
    let enabled: Bool
    let action: () -> Void
    @State private var hover = false
    var body: some View {
        Button(action: action) {
            Image(systemName: symbol).font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.white.opacity(hover ? 0.95 : 0.5))
                .frame(width: 26, height: 26)
                .background(Circle().fill(Color.white.opacity(hover ? 0.14 : 0.07)))
        }
        .buttonStyle(PillPress())
        .opacity(enabled ? 1 : 0)
        .allowsHitTesting(enabled)
        .onHover { hover = $0 }
        .padding(.horizontal, 6)
    }
}

private struct AppIcon: View {
    let symbol: String
    let title: String
    let status: String?
    let hovered: Bool
    var lit = false
    let onHover: (Bool) -> Void
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 7) {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: symbol).font(.system(size: 25, weight: .regular))
                        .foregroundStyle(.white.opacity(hovered || lit ? 1 : 0.8))
                        .frame(width: 64, height: 64)
                        .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(Color.white.opacity(lit ? 0.16 : hovered ? 0.12 : 0.07)))
                        .scaleEffect(hovered ? 1.05 : 1)
                    if status != nil {
                        Circle().fill(status == "Showing" ? ClyraTint.blueSoft : Color.white.opacity(0.75)).frame(width: 7, height: 7).offset(x: -3, y: 3)
                    }
                }
                Text(title).font(.system(size: 11, weight: .medium)).lineLimit(1)
                    .foregroundStyle(.white.opacity(hovered || lit ? 1 : 0.62))
                    .frame(width: 84)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(PillPress())
        .onHover(perform: onHover)
        .animation(.spring(response: 0.3, dampingFraction: 0.8), value: hovered)
        .accessibilityLabel(title + (status.map { ", \($0)" } ?? ""))
    }
}
