import SwiftUI

/// Small calls to Clyra's own server, signed with the same service token the chat uses.
enum ClyraAPI {
    static func data(_ path: String, query: [String: String] = [:], body: [String: Any]? = nil) async -> Any? {
        var url = ChatClient.baseURL.appendingPathComponent(path)
        if !query.isEmpty, var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) {
            parts.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
            url = parts.url ?? url
        }
        var request = URLRequest(url: url, timeoutInterval: 12)
        ChatClient.authorize(&request)
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        guard let (data, response) = try? await URLSession.shared.data(for: request), (response as? HTTPURLResponse).map({ (200..<300).contains($0.statusCode) }) == true else { return nil }
        return try? JSONSerialization.jsonObject(with: data)
    }
}

/// Which mini view each app has in the notch, and how tall the notch is for it.
extension NotchModel {
    func hasMiniView(_ id: String) -> Bool { ["chat", "spotify", "browser", "notes", "maps", "vibe", "shorts"].contains(id) }

    func showMini(_ id: String) {
        switch id {
        case "chat": show(.chat)
        case "spotify": show(.media)
        case "browser": show(.browser)
        default: miniApp = id; show(.miniapp)
        }
    }

    static func miniHeight(_ id: String) -> CGFloat {
        switch id {
        case "notes", "maps": return 352
        case "vibe": return 286
        default: return 232
        }
    }

    func openInClyra(_ id: String, prompt: String? = nil) {
        guard clyraApps.clyraRunning else { openClyra(); return }
        var message: [String: Any] = ["op": "open-app", "id": id, "kind": "tool"]
        if let prompt, !prompt.isEmpty { message["prompt"] = prompt }
        flow.sendOp(message)
    }
}

struct MiniAppView: View {
    @ObservedObject var model: NotchModel
    var body: some View {
        switch model.miniApp {
        case "notes": MiniNotes(model: model)
        case "maps": MiniMaps(model: model)
        case "vibe": MiniVibe(model: model)
        default: MiniShorts(model: model)
        }
    }
}

private struct MiniField: View {
    let symbol: String
    let prompt: String
    @Binding var text: String
    var onSubmit: () -> Void
    var model: NotchModel
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: symbol).font(.system(size: 12)).foregroundStyle(.white.opacity(0.5))
            TextField(prompt, text: $text).textFieldStyle(.plain).font(.system(size: 13)).onSubmit(onSubmit)
                .simultaneousGesture(TapGesture().onEnded { model.onKeyboardFocus?() })
        }
        .padding(.horizontal, 11).frame(height: 34)
        .background(RoundedRectangle(cornerRadius: 11, style: .continuous).fill(Color.white.opacity(0.07)))
    }
}

private struct MiniRow: View {
    let symbol: String
    let title: String
    var detail: String?
    let action: () -> Void
    @State private var hover = false
    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                Image(systemName: symbol).font(.system(size: 13)).frame(width: 22).foregroundStyle(.white.opacity(0.7))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.system(size: 12.5, weight: .medium)).lineLimit(1)
                    if let detail, !detail.isEmpty { Text(detail).font(.system(size: 11)).foregroundStyle(.white.opacity(0.45)).lineLimit(1) }
                }
                Spacer(minLength: 6)
                Image(systemName: "arrow.up.forward").font(.system(size: 9, weight: .semibold)).foregroundStyle(.white.opacity(hover ? 0.7 : 0))
            }
            .padding(.horizontal, 9).frame(height: 38)
            .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white.opacity(hover ? 0.09 : 0)))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}

// MARK: Notes

private struct NotePage: Identifiable { let id: String; let title: String; let icon: String }

private struct MiniNotes: View {
    @ObservedObject var model: NotchModel
    @State private var query = ""
    @State private var pages: [NotePage] = []
    @State private var loading = true
    @State private var composing = false
    @State private var task: Task<Void, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Header(model: model, title: "Notes")
            HStack(spacing: 6) {
                MiniField(symbol: "magnifyingglass", prompt: "Search notes", text: $query, onSubmit: { load() }, model: model)
                    .onChange(of: query) { _, _ in load(debounce: true) }
                IconButton(symbol: composing ? "xmark" : "square.and.pencil", size: 13, label: composing ? "Close" : "New note") { withAnimation(.spring(response: 0.3, dampingFraction: 0.86)) { composing.toggle() }; model.onLayoutChange?() }
            }
            if composing {
                TextEditor(text: $model.noteDraft)
                    .simultaneousGesture(TapGesture().onEnded { model.onKeyboardFocus?() })
                    .font(.system(size: 13)).scrollContentBackground(.hidden).padding(6).frame(height: 78)
                    .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white.opacity(0.07)))
                HStack {
                    if let status = model.noteStatus { Text(status).font(.system(size: 11)).foregroundStyle(.white.opacity(0.5)) }
                    Spacer()
                    Button("Save to Notes") { model.saveNote(); DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { load() } }
                        .buttonStyle(Pill(prominent: true)).disabled(model.noteDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            } else {
                ScrollView {
                    VStack(spacing: 1) {
                        ForEach(pages) { page in
                            MiniRow(symbol: page.icon.isEmpty ? "doc.text" : "doc.text", title: (page.icon.isEmpty ? "" : page.icon + " ") + page.title) { model.openInClyra("notes") }
                        }
                        if pages.isEmpty { Text(loading ? "Loading…" : (model.clyraApps.clyraRunning ? "No notes found." : "Open Clyra to see your notes.")).font(.system(size: 12)).foregroundStyle(.white.opacity(0.4)).padding(.top, 18) }
                    }
                }
                .scrollIndicators(.never)
            }
            Spacer(minLength: 0)
        }
        .onAppear { load() }
    }

    private func load(debounce: Bool = false) {
        task?.cancel()
        task = Task {
            if debounce { try? await Task.sleep(nanoseconds: 250_000_000) }
            guard !Task.isCancelled else { return }
            let q = query.trimmingCharacters(in: .whitespaces)
            let result = q.isEmpty ? await ClyraAPI.data("api/notes/pages") : await ClyraAPI.data("api/notes/search", query: ["q": q])
            guard !Task.isCancelled else { return }
            let rows = (result as? [[String: Any]]) ?? []
            let mapped = rows.compactMap { row -> NotePage? in
                guard let id = (row["id"] ?? row["page_id"]) as? String else { return nil }
                if (row["parent_id"] as? String) != nil && q.isEmpty { return nil }
                let title = (row["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "Untitled"
                return NotePage(id: id, title: title, icon: row["icon"] as? String ?? "")
            }
            await MainActor.run { pages = Array(mapped.prefix(40)); loading = false }
        }
    }
}

// MARK: Maps

private struct MapPlace: Identifiable { let id: String; let name: String; let detail: String }

private struct MiniMaps: View {
    @ObservedObject var model: NotchModel
    @State private var query = ""
    @State private var places: [MapPlace] = []
    @State private var searching = false
    @State private var searched = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Header(model: model, title: "Maps")
            MiniField(symbol: "mappin.and.ellipse", prompt: "Search places", text: $query, onSubmit: { }, model: model)
            ScrollView {
                VStack(spacing: 1) {
                    ForEach(places) { place in MiniRow(symbol: "mappin.circle", title: place.name, detail: place.detail) { model.openInClyra("maps") } }
                    if places.isEmpty {
                        Text(searching ? "Searching…" : searched ? "No places found." : "Search a place, an address or a kind of place.").font(.system(size: 12)).foregroundStyle(.white.opacity(0.4)).padding(.top, 18)
                    }
                }
            }
            .scrollIndicators(.never)
            Spacer(minLength: 0)
        }
        .task(id: query) {
            let term = query.trimmingCharacters(in: .whitespaces)
            guard term.count >= 2 else { places = []; searching = false; searched = false; return }
            searching = true
            do { try await Task.sleep(for: .milliseconds(220)) } catch { return }
            let result = await ClyraAPI.data("api/maps/search", body: ["query": term, "limit": 8]) as? [String: Any]
            guard !Task.isCancelled else { return }
            let rows = (result?["places"] as? [[String: Any]]) ?? []
            let mapped = rows.compactMap { row -> MapPlace? in
                guard let name = row["name"] as? String else { return nil }
                let parts = [row["address"], row["locality"], row["region"], row["country"]].compactMap { $0 as? String }.filter { !$0.isEmpty }
                return MapPlace(id: (row["id"] as? String) ?? name, name: name, detail: parts.joined(separator: ", "))
            }
            places = mapped
            searching = false
            searched = true
        }
    }
}

// MARK: Vibe Coder

private struct MiniVibe: View {
    @ObservedObject var model: NotchModel
    @State private var prompt = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Header(model: model, title: "Vibe Coder")
            MiniField(symbol: "chevron.left.forwardslash.chevron.right", prompt: "Describe an app to build", text: $prompt, onSubmit: send, model: model)
            HStack {
                Text("Starts a project in Clyra and builds it there.").font(.system(size: 11)).foregroundStyle(.white.opacity(0.45))
                Spacer()
                Button("Build") { send() }.buttonStyle(Pill(prominent: true)).disabled(prompt.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            if !model.clyraApps.generated.isEmpty {
                Text("Your apps").font(.system(size: 10, weight: .semibold)).foregroundStyle(.white.opacity(0.35)).tracking(0.4)
                ScrollView {
                    VStack(spacing: 1) {
                        ForEach(model.clyraApps.generated, id: \.id) { app in
                            MiniRow(symbol: "app.dashed", title: app.name) { model.flow.sendOp(["op": "open-app", "id": app.id, "kind": "project"]) }
                        }
                    }
                }.scrollIndicators(.never)
            }
            Spacer(minLength: 0)
        }
    }

    private func send() {
        let text = prompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        model.openInClyra("vibe", prompt: text)
        prompt = ""
    }
}

// MARK: Shorts

private struct MiniShorts: View {
    @ObservedObject var model: NotchModel
    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            Header(model: model, title: "Shorts Studio")
            VStack(spacing: 1) {
                MiniRow(symbol: "message", title: "Fake texts", detail: "A chat story, ready to post") { model.openInClyra("shorts") }
                MiniRow(symbol: "arrow.left.arrow.right", title: "Would You Rather", detail: "Two choices and a countdown") { model.openInClyra("shorts") }
                MiniRow(symbol: "film", title: "AI clips", detail: "Cut a long video into shorts") { model.openInClyra("shorts") }
            }
            Spacer(minLength: 0)
        }
    }
}
