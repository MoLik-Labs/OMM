import SwiftUI
import OMMClientCore

@MainActor
final class RemoteModel: ObservableObject {
    @Published var server = ""
    @Published var token = ""
    @Published var status = "Disconnected"
    @Published var sessions: [CodeSession] = []
    @Published var nextCursor: String?
    @Published var isLoading = false
    @Published var error: String?
    @Published private(set) var generation = 0
    private(set) var client: OMMClient?

    func connect() async {
        let address = server
        let credential = token
        generation += 1
        let current = generation
        let previous = client
        client = nil
        token = ""
        sessions = []
        nextCursor = nil
        error = nil
        status = "Connecting"
        isLoading = true
        defer { if current == generation { isLoading = false } }
        await previous?.disconnect()
        guard current == generation else { return }
        do {
            let origin = try OMMOrigin(address)
            let connection = try OMMClient(origin: origin, token: credential)
            client = connection
            let health = try await connection.status()
            let page = try await connection.sessions()
            guard current == generation else { return }
            server = origin.url.absoluteString
            status = health.status
            sessions = page.sessions
            nextCursor = page.nextCursor
        } catch is CancellationError {
            return
        } catch {
            guard current == generation else { return }
            let failed = client
            client = nil
            self.error = (error as? OMMError)?.errorDescription ?? "Connection failed."
            status = "Disconnected"
            await failed?.disconnect()
        }
    }

    func loadMore() async {
        guard let client, let cursor = nextCursor, !isLoading else { return }
        let current = generation
        isLoading = true
        defer { if current == generation { isLoading = false } }
        do {
            let page = try await client.sessions(cursor: cursor)
            guard current == generation else { return }
            let known = Set(sessions.map(\.id))
            sessions += page.sessions.filter { !known.contains($0.id) }
            nextCursor = page.nextCursor
        } catch {
            if current == generation { self.error = (error as? OMMError)?.errorDescription ?? "Request failed." }
        }
    }

    func disconnect(clearInput: Bool = false) async {
        generation += 1
        let old = client
        client = nil
        sessions = []
        nextCursor = nil
        isLoading = false
        error = nil
        status = "Disconnected"
        if clearInput { token = "" }
        await old?.disconnect()
    }
}

@main
struct OhMyMolikApp: App {
    @StateObject private var model = RemoteModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            ConnectionView(model: model)
                .id(model.generation)
                .preferredColorScheme(.dark)
                .privacySensitive()
                .overlay {
                    if phase != .active { Color.black.ignoresSafeArea().accessibilityHidden(true) }
                }
                .onChange(of: phase) { _, value in
                    if value != .active { Task { await model.disconnect(clearInput: true) } }
                }
        }
    }
}

private struct ConnectionView: View {
    @ObservedObject var model: RemoteModel
    var body: some View {
        NavigationStack {
            List {
                Section {
                    Text("[ OMM / REMOTE ]").font(.title2.monospaced().bold()).foregroundStyle(.mint)
                    Text("iOS thin client · read-only preview").font(.caption.monospaced())
                    Text("Connect only to a server you trust. Prefer a server read-only token. An Admin token grants broad server access even though this client only reads data. Credentials are not saved and the connection closes when this app becomes inactive.")
                        .font(.footnote)
                }
                Section("[ CONNECTION ]") {
                    TextField("https://your-server", text: $model.server)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .accessibilityLabel("OMM HTTPS server")
                    SecureField("Read-only token (recommended)", text: $model.token)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().privacySensitive()
                    Button("[ CONNECT ]") { Task { await model.connect() } }
                        .disabled(model.isLoading || model.token.isEmpty)
                    if model.client != nil {
                        Button("[ DISCONNECT ]", role: .destructive) { Task { await model.disconnect(clearInput: true) } }
                    }
                    if model.isLoading { ProgressView("Contacting server…") }
                    Text("STATUS / \(model.status)").font(.caption.monospaced())
                    if let error = model.error { Text(error).foregroundStyle(.orange).accessibilityLabel("Error: \(error)") }
                }
                Section("[ CODE SESSIONS ]") {
                    ForEach(model.sessions) { session in
                        if let client = model.client {
                            NavigationLink {
                                TranscriptView(client: client, session: session)
                            } label: {
                                VStack(alignment: .leading, spacing: 6) {
                                    Text(session.title).font(.headline)
                                    Text("\(session.harness) / \(session.status)").font(.caption.monospaced()).foregroundStyle(.mint)
                                    Text(session.cwd).font(.caption.monospaced()).foregroundStyle(.secondary)
                                }
                            }
                        }
                    }
                    if model.nextCursor != nil {
                        Button("[ LOAD MORE ]") { Task { await model.loadMore() } }.disabled(model.isLoading)
                    }
                    if model.sessions.isEmpty { Text("No sessions loaded. Create sessions in the OMM web workbench.").font(.footnote) }
                }
            }
            .navigationTitle("Oh My Molik")
        }
    }
}

private struct TranscriptView: View {
    let client: OMMClient
    let session: CodeSession
    @State private var items: [TranscriptItem] = []
    @State private var nextBefore: String?
    @State private var hasLoaded = false
    @State private var isLoading = false
    private let maximumItems = 500
    @State private var error: String?
    var body: some View {
        List {
            Text("[ TRANSCRIPT / READ ONLY ]").font(.headline.monospaced()).foregroundStyle(.mint)
            if hasLoaded {
                if let error { Text(error).foregroundStyle(.orange) }
                if nextBefore != nil {
                    if items.count < maximumItems {
                        Button("[ LOAD OLDER ]") { Task { await load(older: true) } }
                            .disabled(isLoading)
                    } else {
                        Text("Mobile history limit reached. Open the web workbench for more.").font(.footnote)
                    }
                }
                if isLoading { ProgressView("Loading older history…") }
                ForEach(items) { item in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(item.title.isEmpty ? item.kind : item.title).font(.caption.monospaced()).foregroundStyle(.mint)
                        Text(item.text).font(.body.monospaced()).textSelection(.enabled)
                        if !item.detail.isEmpty {
                            DisclosureGroup("Tool details") { Text(item.detail).font(.caption.monospaced()).textSelection(.enabled) }
                        }
                    }
                }
            } else if let error { Text(error).foregroundStyle(.orange) }
            else { ProgressView("Loading transcript…") }
        }
        .navigationTitle(session.title)
        .task { await load(older: false) }
    }

    @MainActor
    private func load(older: Bool) async {
        guard !isLoading else { return }
        isLoading = true
        error = nil
        defer { isLoading = false }
        do {
            let page = try await client.detail(id: session.id, before: older ? nextBefore : nil)
            try Task.checkCancellation()
            guard page.session.id == session.id else { throw OMMError.invalidResponse }
            var known = Set(older ? items.map(\.id) : [])
            let incoming = page.items.filter { known.insert($0.id).inserted }
            if older {
                // Keep the existing context; never silently drop a partial older page.
                guard items.count + incoming.count <= maximumItems else {
                    error = "This page exceeds the mobile history limit. Continue in the web workbench."
                    return
                }
                items = incoming + items
            } else {
                guard incoming.count <= maximumItems else { throw OMMError.oversizedResponse }
                items = incoming
            }
            nextBefore = page.nextBefore
            hasLoaded = true
        } catch is CancellationError { return }
        catch { self.error = (error as? OMMError)?.errorDescription ?? "Request failed." }
    }
}
