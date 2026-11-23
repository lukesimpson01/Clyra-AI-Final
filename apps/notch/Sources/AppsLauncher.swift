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

/// The Apps tab: every app in Clyra's launcher, in the notch's black. Compact is a grid of icons; expanded lists each app with
/// what it does. Open apps carry a dot and the one showing in Clyra is lit, kept live from Clyra itself.
struct AppsLauncherView: View {
    @ObservedObject var model: NotchModel
    @State private var hovered: String?
    @AppStorage("notchAppsExpanded") private var expanded = false
    @Namespace private var wash

    private var state: ClyraAppsState { model.clyraApps }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                Text(state.clyraRunning ? "Open in Clyra" : "Clyra isn’t running")
                    .font(.system(size: 11, weight: .medium)).foregroundStyle(.white.opacity(0.5))
                Spacer()
                IconButton(symbol: expanded ? "square.grid.2x2" : "list.bullet", size: 11, label: expanded ? "Compact view" : "Expanded view") {
                    withAnimation(model.reduceMotion ? nil : .spring(response: 0.36, dampingFraction: 0.84)) { expanded.toggle() }
                    model.onLayoutChange?()
                }
            }
            .frame(height: 20)
            if expanded { expandedList } else { compactGrid }
        }
        .animation(model.reduceMotion ? nil : .spring(response: 0.3, dampingFraction: 0.86), value: hovered)
    }

    private func status(_ id: String) -> String? {
        if state.active == id { return "Showing" }
        return state.open.contains(id) ? "Open" : nil
    }

    private func open(_ id: String, project: Bool = false) {
        if state.clyraRunning {
            model.flow.sendOp(["op": "open-app", "id": id, "kind": project ? "project" : "tool"])
        } else {
            model.openClyra()
        }
    }

    // MARK: Compact

    private var compactGrid: some View {
        VStack(alignment: .leading, spacing: 8) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 6), count: 4), spacing: 6) {
                ForEach(ClyraAppInfo.all) { app in
                    AppTile(app: app, status: status(app.id), hovered: hovered == app.id, wash: wash) { inside in
                        if inside { hovered = app.id } else if hovered == app.id { hovered = nil }
                    } action: { open(app.id) }
                }
            }
            if !state.generated.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 6) {
                        ForEach(state.generated, id: \.id) { app in
                            GeneratedChip(name: app.name) { open(app.id, project: true) }
                        }
                    }
                }
            }
            // The hovered app says what it is; at rest this keeps the line quiet so the grid does not jump.
            Text(hovered.flatMap { id in ClyraAppInfo.all.first { $0.id == id }?.detail } ?? " ")
                .font(.system(size: 11)).foregroundStyle(.white.opacity(0.45)).lineLimit(1).frame(height: 14)
        }
    }

    // MARK: Expanded

    private var expandedList: some View {
        ScrollView(.vertical, showsIndicators: false) {
            VStack(spacing: 2) {
                ForEach(ClyraAppInfo.all) { app in
                    AppRow(symbol: app.symbol, title: app.title, detail: app.detail, status: status(app.id), hovered: hovered == app.id, wash: wash) { inside in
                        if inside { hovered = app.id } else if hovered == app.id { hovered = nil }
                    } action: { open(app.id) }
                }
                if !state.generated.isEmpty {
                    Text("Your apps").font(.system(size: 10, weight: .semibold)).foregroundStyle(.white.opacity(0.35)).tracking(0.4)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 6).padding(.leading, 8)
                    ForEach(state.generated, id: \.id) { app in
                        AppRow(symbol: "app.dashed", title: app.name, detail: "Built in Vibe Coder", status: nil, hovered: hovered == app.id, wash: wash) { inside in
                            if inside { hovered = app.id } else if hovered == app.id { hovered = nil }
                        } action: { open(app.id, project: true) }
                    }
                }
            }
        }
    }

    /// Height the panel needs for the layout in use.
    static func panelHeight(_ model: NotchModel, maximum: CGFloat) -> CGFloat {
        let extra = model.clyraApps.generated.count
        if UserDefaults.standard.bool(forKey: "notchAppsExpanded") {
            return min(maximum, 124 + CGFloat(ClyraAppInfo.all.count + extra) * 38 + (extra > 0 ? 22 : 0))
        }
        return 262 + (extra > 0 ? 36 : 0)
    }
}

private struct AppTile: View {
    let app: ClyraAppInfo
    let status: String?
    let hovered: Bool
    let wash: Namespace.ID
    let onHover: (Bool) -> Void
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            VStack(spacing: 5) {
                ZStack(alignment: .topTrailing) {
                    Image(systemName: app.symbol).font(.system(size: 17, weight: .regular))
                        .foregroundStyle(.white.opacity(status == nil && !hovered ? 0.72 : 1))
                        .frame(width: 34, height: 30)
                        .scaleEffect(hovered ? 1.06 : 1)
                    if status != nil {
                        Circle().fill(status == "Showing" ? ClyraTint.blueSoft : Color.white.opacity(0.7)).frame(width: 5, height: 5).offset(x: 2, y: 1)
                    }
                }
                Text(app.title).font(.system(size: 11, weight: .medium)).lineLimit(1)
                    .foregroundStyle(.white.opacity(hovered || status == "Showing" ? 1 : 0.7))
            }
            .frame(maxWidth: .infinity).padding(.vertical, 8)
            .background {
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .fill(Color.white.opacity(status == "Showing" ? 0.14 : hovered ? 0.1 : 0.05))
            }
            .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(PillPress())
        .onHover(perform: onHover)
        .accessibilityLabel(app.title + (status.map { ", \($0)" } ?? ""))
    }
}

private struct AppRow: View {
    let symbol: String
    let title: String
    let detail: String
    let status: String?
    let hovered: Bool
    let wash: Namespace.ID
    let onHover: (Bool) -> Void
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: symbol).font(.system(size: 14)).frame(width: 26, height: 26)
                    .foregroundStyle(.white.opacity(hovered || status != nil ? 1 : 0.72))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.system(size: 12, weight: .semibold)).lineLimit(1)
                    Text(detail).font(.system(size: 11)).foregroundStyle(.white.opacity(0.45)).lineLimit(1)
                }
                Spacer(minLength: 8)
                if let status {
                    Text(status).font(.system(size: 10, weight: .medium))
                        .foregroundStyle(status == "Showing" ? ClyraTint.blueSoft : .white.opacity(0.55))
                }
            }
            .padding(.horizontal, 8).frame(height: 36)
            .background {
                if hovered { RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white.opacity(0.09)).matchedGeometryEffect(id: "row-wash", in: wash) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover(perform: onHover)
        .accessibilityLabel(title + (status.map { ", \($0)" } ?? ""))
    }
}

private struct GeneratedChip: View {
    let name: String
    let action: () -> Void
    @State private var hover = false
    var body: some View {
        Button(action: action) {
            HStack(spacing: 5) {
                Image(systemName: "app.dashed").font(.system(size: 10))
                Text(name).font(.system(size: 11, weight: .medium)).lineLimit(1)
            }
            .foregroundStyle(.white.opacity(hover ? 1 : 0.7))
            .padding(.horizontal, 10).frame(height: 26)
            .background(Capsule().fill(Color.white.opacity(hover ? 0.12 : 0.06)))
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}
