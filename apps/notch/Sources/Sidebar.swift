import SwiftUI
import AppKit

// Clyra's chat sidebar and settings, drawn for the notch (dark). Same structure as the app: chats grouped by day,
// new chat, search, request usage, settings and the profile at the bottom.

/// One soft bubble that glides between rows as the pointer moves, like the tab switcher in the app.
struct GlideHover: ViewModifier {
    let id: String
    @Binding var hovered: String?
    let space: Namespace.ID
    func body(content: Content) -> some View {
        content
            .background { if hovered == id { RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(0.075)).matchedGeometryEffect(id: "glide", in: space) } }
            .onHover { inside in
                withAnimation(.spring(response: 0.28, dampingFraction: 0.86)) {
                    if inside { hovered = id } else if hovered == id { hovered = nil }
                }
            }
    }
}

extension View {
    func glideHover(_ id: String, _ hovered: Binding<String?>, _ space: Namespace.ID) -> some View { modifier(GlideHover(id: id, hovered: hovered, space: space)) }
}

struct SidebarRow: View {
    let symbol: String
    let title: String
    var glided = false
    let action: () -> Void
    @State private var hover = false
    var body: some View {
        Button(action: action) {
            HStack(spacing: 9) {
                Image(systemName: symbol).font(.system(size: 12)).foregroundStyle(.white.opacity(0.6)).frame(width: 16)
                Text(title).font(.system(size: 12.5, weight: .medium)).foregroundStyle(.white.opacity(0.9))
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 8).frame(height: 28)
            .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(hover && !glided ? 0.07 : 0)))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}

struct ChatSidebar: View {
    @ObservedObject var model: NotchModel
    @State private var query = ""
    @State private var hovered: String?
    @Namespace private var selection
    @Namespace private var glide

    private var chats: [ChatSummary] {
        let all = model.chat.allChats
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        return q.isEmpty ? all : all.filter { $0.title.lowercased().contains(q) }
    }

    private var groups: [(title: String, chats: [ChatSummary])] {
        let calendar = Calendar.current
        let now = Date()
        var pinned: [ChatSummary] = [], today: [ChatSummary] = [], week: [ChatSummary] = [], earlier: [ChatSummary] = []
        for chat in chats {
            if chat.pinned { pinned.append(chat) }
            else if calendar.isDateInToday(chat.updated) { today.append(chat) }
            else if now.timeIntervalSince(chat.updated) < 7 * 86_400 { week.append(chat) }
            else { earlier.append(chat) }
        }
        return [("Pinned", pinned), ("Today", today), ("Previous 7 days", week), ("Earlier", earlier)].filter { !$0.1.isEmpty }.map { (title: $0.0, chats: $0.1) }
    }

    private func stamp(_ chat: ChatSummary) -> String {
        Calendar.current.isDateInToday(chat.updated) ? chat.updated.formatted(.dateTime.hour().minute()) : chat.updated.formatted(.dateTime.day().month(.abbreviated))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Chats").font(.system(size: 14, weight: .semibold))
                Spacer()
                IconButton(symbol: "chevron.left", size: 11, label: "Hide chats") { model.toggleSidebar() }
            }
            .frame(height: 26)
            SidebarRow(symbol: "plus", title: "New chat", glided: true) { model.chat.newConversation(); model.show(.chat) }
                .glideHover("new", $hovered, glide)
            HStack(spacing: 9) {
                Image(systemName: "magnifyingglass").font(.system(size: 12)).foregroundStyle(.white.opacity(0.5)).frame(width: 16)
                TextField("Search chats", text: $query)
                    .textFieldStyle(.plain).font(.system(size: 12.5))
                    .simultaneousGesture(TapGesture().onEnded { model.onKeyboardFocus?() })
            }
            .padding(.horizontal, 8).frame(height: 28)
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(groups, id: \.title) { group in
                        VStack(alignment: .leading, spacing: 1) {
                            Text(group.title).font(.system(size: 10, weight: .semibold)).tracking(0.7).textCase(.uppercase)
                                .foregroundStyle(.white.opacity(0.38)).padding(.horizontal, 8).padding(.bottom, 3)
                            ForEach(group.chats) { chat in
                                SidebarChat(chat: chat, stamp: stamp(chat), selected: chat.id == model.chat.chat.id, namespace: selection) {
                                    model.chat.open(chat)
                                    model.show(.chat)
                                }
                                .glideHover("chat-\(chat.id)", $hovered, glide)
                            }
                        }
                    }
                    if groups.isEmpty {
                        Text(query.isEmpty ? "No chats yet" : "No chats found").font(.system(size: 12)).foregroundStyle(.white.opacity(0.4)).padding(.horizontal, 8)
                    }
                }
                .padding(.top, 8)
            }
            .scrollIndicators(.never)
            .animation(model.reduceMotion ? nil : .spring(response: 0.38, dampingFraction: 0.85), value: model.chat.chat.id)
            VStack(alignment: .leading, spacing: 6) {
                if let usage = model.chat.usage {
                    HStack {
                        Text("\(usage.used) of \(usage.limit) requests").font(.system(size: 11, weight: .medium))
                        Spacer()
                        Text("This billing period").font(.system(size: 10)).foregroundStyle(.white.opacity(0.4))
                    }
                    GeometryReader { g in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Color.white.opacity(0.12))
                            Capsule().fill(Color.white.opacity(0.55)).frame(width: g.size.width * CGFloat(usage.used) / CGFloat(max(1, usage.limit)))
                        }
                    }
                    .frame(height: 3)
                }
                SidebarRow(symbol: "gearshape", title: "Settings", glided: true) { model.show(.settings) }
                    .glideHover("settings", $hovered, glide)
                HStack(spacing: 9) {
                    Text(String((model.chat.profileName.isEmpty ? "L" : model.chat.profileName).prefix(1)).uppercased())
                        .font(.system(size: 12, weight: .semibold)).foregroundStyle(.white)
                        .frame(width: 26, height: 26)
                        .background(Circle().fill(LinearGradient(colors: [ClyraTint.blueSoft, ClyraTint.blue], startPoint: .top, endPoint: .bottom)))
                    VStack(alignment: .leading, spacing: 0) {
                        Text(model.chat.profileName.isEmpty ? "Luke" : model.chat.profileName).font(.system(size: 12.5, weight: .semibold))
                        Text("Clyra").font(.system(size: 10.5)).foregroundStyle(.white.opacity(0.45))
                    }
                }
                .padding(.horizontal, 6)
            }
            .padding(.top, 8)
            .overlay(alignment: .top) { Rectangle().fill(Color.white.opacity(0.08)).frame(height: 1) }
        }
        .frame(width: 206)
        .onAppear { model.chat.refreshUsage(); model.chat.refreshRecent() }
    }
}

struct SidebarChat: View {
    let chat: ChatSummary
    let stamp: String
    let selected: Bool
    let namespace: Namespace.ID
    let action: () -> Void
    @State private var hover = false
    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(chat.title).font(.system(size: 12.5, weight: selected ? .medium : .regular)).lineLimit(1)
                    .foregroundStyle(.white.opacity(selected ? 1 : 0.85))
                Spacer(minLength: 4)
                Text(stamp).font(.system(size: 10.5).monospacedDigit()).foregroundStyle(.white.opacity(0.38))
            }
            .padding(.horizontal, 8).frame(height: 28)
            .background {
                if selected {
                    RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(0.1)).matchedGeometryEffect(id: "selected", in: namespace)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}

// MARK: Settings

/// Clyra's settings window as a two-pane page: sections on the left, grouped cards on the right.
struct SettingsView: View {
    @ObservedObject var model: NotchModel
    /// The same sections, in the same order and words, as Clyra's own Settings, then the Notch's own.
    private enum Section: String, CaseIterable { case account = "Account", appearance = "Appearance", conversation = "Conversation", voice = "Voice", model = "Model", notch = "Notch", more = "In Clyra"
        var symbol: String {
            switch self {
            case .account: return "person.crop.circle"
            case .appearance: return "paintpalette"
            case .conversation: return "bubble.left"
            case .voice: return "waveform"
            case .model: return "cpu"
            case .notch: return "rectangle.topthird.inset.filled"
            case .more: return "arrow.up.forward.app"
            }
        }
    }
    @State private var section: Section = .account
    @State private var query = ""
    @State private var flash: String?
    @Namespace private var highlight

    /// Every setting's words, so search finds a row by anything it says, not only by its section's name.
    private static let index: [(section: Section, title: String, detail: String)] = [
        (.account, "Display name", "Shown in your greeting and profile. Name"),
        (.appearance, "Theme", "Light dark appearance mode"),
        (.appearance, "Accent color", "Highlights and interactive elements blue violet"),
        (.appearance, "Text size", "Reading size small medium large font"),
        (.appearance, "Message color", "Bubble colour mist sky mint lilac rose"),
        (.appearance, "Task View", "App switcher 2D stack carousel"),
        (.conversation, "Send on Enter", "Shift Enter new line return submit"),
        (.conversation, "Markdown", "Headings lists links formatting"),
        (.conversation, "Code highlighting", "Colour code blocks syntax"),
        (.voice, "Voice presets", "Calm natural bright voice speaking"),
        (.voice, "Rate", "Speaking speed pace"),
        (.voice, "Pitch", "Voice pitch"),
        (.voice, "Volume", "Voice loudness"),
        (.voice, "Test Mode", "Voice call repeats back what you say"),
        (.model, "Response character", "Precise balanced creative temperature"),
        (.model, "System prompt", "Custom instructions every reply"),
        (.notch, "Display", "Notch Dynamic Island off style"),
        (.notch, "Island position", "Vertical horizontal width height reset placement"),
        (.more, "Workspace", "Dock shortcuts"),
        (.more, "My apps", "Apps from Clyra Code"),
        (.more, "Memory", "What Clyra knows skills"),
        (.more, "Hotkeys", "Keyboard shortcuts"),
        (.more, "Usage", "Credits quota billing"),
        (.more, "Privacy", "Export clear chats reset data"),
        (.conversation, "Show plan while working", "The agent’s to-do list opens above the composer only while it is working. Tasks checklist"),
        (.conversation, "Auto-scroll", "Keep the latest response in view. Scroll follow"),
        (.model, "Effort", "How much Clyra thinks before it answers. Light Standard Extended reasoning depth speed"),
        (.notch, "Weather location", "Current location default city forecast temperature"),
        (.notch, "Shortcut", "Keyboard hotkey open the notch Option Command N Control Space"),
        (.notch, "Show over full-screen apps", "Spaces full screen visible above other windows"),
        (.notch, "Open at login", "Start automatically launch when you sign in"),
        (.notch, "Live audio bars", "Music visualiser playing bars system audio capture"),
        (.notch, "Face unlock", "Glance Face ID password lock screen enroll"),
        (.notch, "Quit Notch", "Close exit the app"),
    ]
    private var matches: [(section: Section, title: String, detail: String)] {
        let words = query.lowercased().split(separator: " ").map(String.init)
        guard !words.isEmpty else { return [] }
        return Self.index.filter { entry in
            let hay = "\(entry.title) \(entry.detail) \(entry.section.rawValue)".lowercased()
            return words.allSatisfy { hay.contains($0) }
        }
    }
    @AppStorage("notchShowPlan") private var showPlan = true
    @AppStorage("notchAutoScroll") private var autoScroll = true
    @AppStorage("weatherCity") private var city = ""
    @AppStorage("showInFullScreen") private var fullScreen = true
    @AppStorage("hotkey") private var hotkey = "optcmdN"
    @AppStorage("notchLiveAudioBars") private var liveBars = true
    @State private var loginOn = LoginItem.enabled
    @State private var choosingCity = false

    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                SidebarRow(symbol: "arrow.left", title: "Back to application") { model.show(.chat) }
                HStack(spacing: 7) {
                    Image(systemName: "magnifyingglass").font(.system(size: 11)).foregroundStyle(.white.opacity(0.5))
                    TextField("Search settings", text: $query).textFieldStyle(.plain).font(.system(size: 12.5))
                        .simultaneousGesture(TapGesture().onEnded { model.onKeyboardFocus?() })
                }
                .padding(.horizontal, 8).frame(height: 28)
                .background(RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(0.07)))
                .padding(.bottom, 6)
                if !query.isEmpty {
                    ForEach(Array(matches.enumerated()), id: \.offset) { _, entry in
                        Button {
                            withAnimation(.spring(response: 0.34, dampingFraction: 0.8)) { section = entry.section }
                            flash = entry.title
                            query = ""
                            DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { flash = nil }
                        } label: {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(entry.title).font(.system(size: 12.5, weight: .medium)).foregroundStyle(.white.opacity(0.92)).lineLimit(1)
                                Text(entry.section.rawValue).font(.system(size: 10.5)).foregroundStyle(.white.opacity(0.4))
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.horizontal, 8).padding(.vertical, 5)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                    if matches.isEmpty { Text("No results for “\(query)”.").font(.system(size: 11.5)).foregroundStyle(.white.opacity(0.4)).padding(.horizontal, 8) }
                }
                ForEach(query.isEmpty ? Section.allCases : [], id: \.self) { item in
                    Button { withAnimation(.spring(response: 0.34, dampingFraction: 0.8)) { section = item } } label: {
                        HStack(spacing: 9) {
                            Image(systemName: item.symbol).font(.system(size: 12)).frame(width: 16)
                            Text(item.rawValue).font(.system(size: 12.5, weight: .medium))
                            Spacer(minLength: 0)
                        }
                        .foregroundStyle(section == item ? Color.white : Color.white.opacity(0.6))
                        .padding(.horizontal, 8).frame(height: 30)
                        .background { if section == item { RoundedRectangle(cornerRadius: 8, style: .continuous).fill(Color.white.opacity(0.1)).matchedGeometryEffect(id: "nav", in: highlight) } }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
                Spacer(minLength: 0)
            }
            .frame(width: 168)
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(section.rawValue).font(.system(size: 20, weight: .bold)).tracking(-0.4)
                    switch section {
                    case .account: account
                    case .appearance: appearance
                    case .conversation: conversation
                    case .voice: voice
                    case .model: modelSection
                    case .notch: notch
                    case .more: inClyra
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .id(section)
                .transition(.opacity.combined(with: .offset(y: 6)))
            }
            .scrollIndicators(.never)
        }
        .font(.system(size: 12))
    }

    // MARK: sections

    private var conversation: some View {
        card("Composer", "Control how messages are sent and rendered. Kept in step with Clyra.") {
            row("Send on Enter", "Shift + Enter for a new line.") { toggle(synced("sendOnEnter", true)) }
            row("Auto-scroll", "Keep the latest response in view.") { toggle(Binding(get: { model.clyraBool("autoScroll", autoScroll) }, set: { autoScroll = $0; model.setClyra("autoScroll", $0) })) }
            row("Markdown", "Render headings, lists, and links.") { toggle(synced("markdownSupport", true)) }
            row("Code highlighting", "Colorize code blocks.") { toggle(synced("codeHighlighting", true)) }
            row("Show plan while working", "The agent’s to-do list opens beside the chat only while it is working.") { toggle($showPlan) }
        }
    }

    private var modelSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            effortCard
            card("Response character", "How exploratory or direct everyday answers feel.") {
                row("Character", nil) {
                    HStack(spacing: 5) {
                        ForEach([("Precise", 0.1), ("Balanced", 0.7), ("Creative", 1.0)], id: \.0) { preset in
                            let on = abs(model.clyraNumber("temperature", 0.7) - preset.1) < 0.05
                            Button(preset.0) { model.setClyra("temperature", preset.1) }.buttonStyle(Pill()).opacity(on ? 1 : 0.55)
                        }
                    }
                }
            }
            card("System prompt", "Persistent instructions for Clyra on every reply.") {
                TextEditor(text: Binding(get: { promptDraft ?? model.clyraString("systemPrompt") }, set: { promptDraft = $0 }))
                    .scrollContentBackground(.hidden).font(.system(size: 12)).frame(height: 84).padding(8)
                    .simultaneousGesture(TapGesture().onEnded { model.onKeyboardFocus?() })
                HStack { Spacer(); Button("Save") { if let text = promptDraft { model.setClyra("systemPrompt", text); promptDraft = nil } }.buttonStyle(Pill()).disabled(promptDraft == nil) }
                    .padding(.horizontal, 10).padding(.bottom, 8)
            }
        }
    }

    private var effortCard: some View {
        card("Effort", "How much Clyra thinks before it answers. The same setting as the composer.") {
            ForEach(ChatClient.efforts, id: \.key) { level in
                Button { model.chat.effort = level.key; model.setClyra("effort", level.key) } label: {
                    HStack {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(level.title).font(.system(size: 12.5, weight: .medium))
                            Text(level.key == "light" ? "Answers directly" : level.key == "medium" ? "Plans, then answers" : "Drafts, then checks")
                                .font(.system(size: 11)).foregroundStyle(.white.opacity(0.5))
                        }
                        Spacer()
                        if model.chat.effort == level.key { Image(systemName: "checkmark").font(.system(size: 11, weight: .semibold)).foregroundStyle(ClyraTint.blueSoft) }
                    }
                    .padding(.vertical, 8).padding(.horizontal, 12)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }

    private var notch: some View {
        VStack(alignment: .leading, spacing: 14) {
            card("Display", "How Clyra sits at the top of the screen.") {
                row("Style", nil) {
                    Picker("", selection: Binding(get: { model.style }, set: { value in withAnimation(model.reduceMotion ? nil : .easeOut(duration: 0.2)) { model.style = value } })) {
                        Text("Notch").tag("notch"); Text("Island").tag("island"); Text("Off").tag("off")
                    }.pickerStyle(.segmented).labelsHidden().frame(width: 200)
                }
            }
            if model.islandMode {
                card("Island position", "Move and size the island. Changes show straight away.") {
                    row("Distance from top", nil) { slider(Binding(get: { Double(model.islandGap) }, set: { model.islandGap = CGFloat($0) }), 0...40, "\(Int(model.islandGap)) pt") }
                    row("Sideways", nil) { slider(Binding(get: { Double(model.islandX) }, set: { model.islandX = CGFloat($0) }), -300...300, "\(Int(model.islandX)) pt") }
                    row("Width", nil) { slider(Binding(get: { Double(model.islandW) }, set: { model.islandW = CGFloat($0) }), -60...160, "\(model.islandW >= 0 ? "+" : "")\(Int(model.islandW)) pt") }
                    row("Height", nil) { slider(Binding(get: { Double(model.islandH) }, set: { model.islandH = CGFloat($0) }), -6...14, "\(model.islandH >= 0 ? "+" : "")\(Int(model.islandH)) pt") }
                    row("Default position", nil) { Button("Reset") { model.resetIsland() }.buttonStyle(Pill()) }
                }
            }
            card("Notch", "How it behaves on this Mac.") {
                row("Weather location", nil) {
                    Menu(city.isEmpty ? "Current location" : city) {
                        Button("Use Current Location") { model.weather.useCurrentLocation(); choosingCity = false }
                        Button("Search for a Default City…") { choosingCity = true }
                    }.menuStyle(.borderlessButton).fixedSize()
                }
                if choosingCity { CitySearch(model: model, focusOnAppear: true).padding(.horizontal, 12).padding(.bottom, 8) }
                row("Shortcut", nil) {
                    Picker("", selection: $hotkey) {
                        Text("⌥⌘N").tag("optcmdN"); Text("⌃⌥Space").tag("ctrloptSpace"); Text("Off").tag("off")
                    }
                    .labelsHidden().frame(width: 110)
                    .onChange(of: hotkey) { _, _ in NotificationCenter.default.post(name: .notchHotkeyChanged, object: nil) }
                }
                row("Show over full-screen apps", nil) {
                    toggle($fullScreen).onChange(of: fullScreen) { _, _ in NotificationCenter.default.post(name: .notchSpacesChanged, object: nil) }
                }
                row("Open at login", nil) {
                    toggle($loginOn).onChange(of: loginOn) { _, on in LoginItem.set(on); loginOn = LoginItem.enabled }
                }
            }
            card("Music", "Now playing and the audio bars.") {
                VStack(alignment: .leading) { LiveAudioSettings(meter: model.audioMeter, enabled: $liveBars, apply: model.updateAudioMeter) }
                    .padding(.horizontal, 12).padding(.vertical, 8)
            }
            card("Face unlock", "Glance, for unlocking with your face.") {
                GlanceSettings().padding(.horizontal, 12).padding(.vertical, 8)
            }
            HStack { Spacer(); Button("Quit Notch") { NSApp.terminate(nil) }.buttonStyle(Pill()) }
        }
    }

    // MARK: Clyra's own sections, mirrored

    private func synced(_ key: String, _ fallback: Bool) -> Binding<Bool> {
        Binding(get: { model.clyraBool(key, fallback) }, set: { model.setClyra(key, $0) })
    }

    private func slider(_ value: Binding<Double>, _ range: ClosedRange<Double>, _ label: String) -> some View {
        HStack(spacing: 8) {
            Slider(value: value, in: range).tint(ClyraTint.blue).controlSize(.small).frame(width: 150)
            Text(label).font(.system(size: 11).monospacedDigit()).foregroundStyle(.white.opacity(0.55)).frame(width: 52, alignment: .trailing)
        }
    }

    private func swatches(_ key: String, _ options: [(String, String)], fallback: String) -> some View {
        HStack(spacing: 7) {
            ForEach(options, id: \.1) { option in
                let on = model.clyraString(key, fallback).lowercased() == option.1.lowercased()
                Button { model.setClyra(key, option.1) } label: {
                    Circle().fill(Color(hex: option.1)).frame(width: 18, height: 18)
                        .overlay(Circle().strokeBorder(Color.white.opacity(on ? 0.95 : 0.18), lineWidth: on ? 2 : 1))
                        .padding(2)
                }
                .buttonStyle(.plain).help(option.0)
            }
        }
    }

    private func choice(_ key: String, _ options: [(String, String)], fallback: String, width: CGFloat = 200) -> some View {
        Picker("", selection: Binding(get: { model.clyraString(key, fallback) }, set: { model.setClyra(key, $0) })) {
            ForEach(options, id: \.1) { Text($0.0).tag($0.1) }
        }.pickerStyle(.segmented).labelsHidden().frame(width: width)
    }

    @State private var nameDraft: String?
    @State private var promptDraft: String?

    private var account: some View {
        card("Profile", "How you appear across Clyra.") {
            row("Display name", "Shown in your greeting and profile.") {
                TextField("Your name", text: Binding(get: { nameDraft ?? model.clyraString("profileName") }, set: { nameDraft = $0 }))
                    .textFieldStyle(.plain).multilineTextAlignment(.trailing).frame(width: 150)
                    .simultaneousGesture(TapGesture().onEnded { model.onKeyboardFocus?() })
                    .onSubmit { if let name = nameDraft { model.setClyra("profileName", String(name.prefix(60))); nameDraft = nil } }
            }
            row("Profile and data", "Export your chats and manage the account in Clyra.") { Button("Open") { model.openClyraSettings("account") }.buttonStyle(Pill()) }
        }
    }

    private var appearance: some View {
        VStack(alignment: .leading, spacing: 14) {
            card("Appearance", "Adjust how Clyra looks. The same settings as the app.") {
                row("Theme", nil) { choice("theme", [("Light", "Light"), ("Dark", "Dark")], fallback: "Light", width: 150) }
                row("Accent color", "Highlights and interactive elements.") {
                    swatches("accentColor", [("Blue", "#2563eb"), ("Ocean", "#0284c7"), ("Violet", "#7c3aed"), ("Sunset", "#ea580c"), ("Forest", "#16a34a"), ("Dream pink", "#ec4899"), ("Graphite", "#475569")], fallback: "#2563eb")
                }
                row("Text size", nil) { choice("fontSize", [("Small", "Small"), ("Medium", "Medium"), ("Large", "Large")], fallback: "Medium", width: 190) }
                row("Message color", nil) {
                    swatches("userBubbleColor", [("Mist", "#F4F4F4"), ("Sky", "#DBEAFE"), ("Mint", "#DCFCE7"), ("Lilac", "#F3E8FF"), ("Rose", "#FFE4E6")], fallback: "#aec7f1")
                }
                row("Task View", "How open apps are laid out.") { choice("taskView", [("2D", "2d"), ("Stack", "stack"), ("Carousel", "carousel")], fallback: "carousel", width: 200) }
            }
        }
    }

    private var voice: some View {
        VStack(alignment: .leading, spacing: 14) {
            card("Voice presets", "A starting point for spoken conversations.") {
                row("Preset", nil) {
                    HStack(spacing: 5) {
                        ForEach([("Calm", 0.88, 0.98, 0.9), ("Natural", 0.94, 1.03, 0.96), ("Bright", 1.02, 1.1, 0.92)], id: \.0) { preset in
                            Button(preset.0) {
                                model.setClyra("voiceRate", preset.1); model.setClyra("voicePitch", preset.2); model.setClyra("voiceVolume", preset.3)
                            }.buttonStyle(Pill())
                        }
                    }
                }
            }
            card("Adjust", "Fine-tune the voice.") {
                row("Rate", nil) { slider(Binding(get: { model.clyraNumber("voiceRate", 0.94) }, set: { model.setClyra("voiceRate", $0) }), 0.82...1.08, String(format: "%.2f", model.clyraNumber("voiceRate", 0.94))) }
                row("Pitch", nil) { slider(Binding(get: { model.clyraNumber("voicePitch", 1.03) }, set: { model.setClyra("voicePitch", $0) }), 0.9...1.16, String(format: "%.2f", model.clyraNumber("voicePitch", 1.03))) }
                row("Volume", nil) { slider(Binding(get: { model.clyraNumber("voiceVolume", 0.96) }, set: { model.setClyra("voiceVolume", $0) }), 0.5...1, String(format: "%.2f", model.clyraNumber("voiceVolume", 0.96))) }
                row("Test Mode", "A voice call repeats back what you say.") { toggle(synced("voiceTestMode", false)) }
            }
        }
    }

    private var inClyra: some View {
        card("More settings", "These open in Clyra, where they live.") {
            ForEach([("Workspace", "workspace", "Dock shortcuts around Chat."), ("My apps", "my-apps", "Apps saved from Clyra Code."), ("Memory", "memory", "What Clyra knows and its skills."),
                     ("Hotkeys", "hotkeys", "Every keyboard shortcut."), ("Usage", "usage", "Status of connected services."), ("Privacy", "data", "Export, clear and reset your data.")], id: \.1) { item in
                row(item.0, item.2) { Button("Open") { model.openClyraSettings(item.1) }.buttonStyle(Pill()) }
            }
        }
    }

    // MARK: pieces

    private func toggle(_ binding: Binding<Bool>) -> some View {
        Toggle("", isOn: binding).labelsHidden().toggleStyle(.switch).controlSize(.small).tint(ClyraTint.blue)
    }

    private func card<C: View>(_ title: String, _ detail: String, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.system(size: 13.5, weight: .semibold))
                Text(detail).font(.system(size: 11.5)).foregroundStyle(.white.opacity(0.5))
            }
            VStack(spacing: 0) { content() }
                .background(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.white.opacity(0.12), lineWidth: 1))
        }
    }

    private func row<C: View>(_ title: String, _ detail: String?, @ViewBuilder _ control: () -> C) -> some View {
        let lit = flash == title
        return HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.system(size: 12.5, weight: .medium))
                if let detail { Text(detail).font(.system(size: 11)).foregroundStyle(.white.opacity(0.5)).fixedSize(horizontal: false, vertical: true) }
            }
            Spacer(minLength: 8)
            control()
        }
        .padding(.horizontal, 12).padding(.vertical, 9)
        .background(RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Color.white.opacity(lit ? 0.12 : 0)))
        .animation(.easeOut(duration: 0.4), value: lit)
    }
}

extension Notification.Name {
    static let notchHotkeyChanged = Notification.Name("notchHotkeyChanged")
    static let notchSpacesChanged = Notification.Name("notchSpacesChanged")
}

extension Color {
    /// "#rrggbb" as a colour; anything unreadable is grey.
    init(hex: String) {
        let digits = hex.trimmingCharacters(in: CharacterSet(charactersIn: "#"))
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else { self = .gray; return }
        self.init(red: Double((value >> 16) & 255) / 255, green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255)
    }
}
