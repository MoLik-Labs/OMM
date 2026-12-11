import Foundation

let maximumResponseBytes = 1_048_576

protocol OMMTransport: Sendable {
    func fetch(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
    func close()
}

/// Immutable delegate: no custom trust overrides, credentials or redirect state.
private final class RejectRedirects: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

private final class EphemeralTransport: OMMTransport {
    private let session: URLSession

    init() {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.urlCredentialStorage = nil
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        config.httpMaximumConnectionsPerHost = 2
        session = URLSession(configuration: config, delegate: RejectRedirects(), delegateQueue: nil)
    }

    func fetch(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (bytes, response) = try await session.bytes(for: request)
        defer { bytes.task.cancel() }
        guard let http = response as? HTTPURLResponse else { throw OMMError.invalidResponse }
        guard response.expectedContentLength <= Int64(maximumResponseBytes) else {
            throw OMMError.oversizedResponse
        }
        var data = Data()
        for try await byte in bytes {
            guard data.count < maximumResponseBytes else { throw OMMError.oversizedResponse }
            if data.count.isMultiple(of: 4096) { try Task.checkCancellation() }
            data.append(byte)
        }
        return (data, http)
    }

    func close() { session.invalidateAndCancel() }
    deinit { session.invalidateAndCancel() }
}

/// Read-only mobile API. Token remains in memory, never UserDefaults or a URL.
public actor OMMClient {
    private let origin: OMMOrigin
    private var token: String?
    private let transport: any OMMTransport

    public init(origin: OMMOrigin, token: String) throws {
        try validateAdminToken(token)
        self.origin = origin
        self.token = token
        transport = EphemeralTransport()
    }

    init(origin: OMMOrigin, token: String, transport: any OMMTransport) throws {
        try validateAdminToken(token)
        self.origin = origin
        self.token = token
        self.transport = transport
    }

    public func disconnect() {
        token = nil
        transport.close()
    }

    public func status() async throws -> OMMStatus {
        try await get("/admin/api/status")
    }

    public func sessions(cursor: String? = nil) async throws -> SessionPage {
        try await get("/admin/api/code/sessions", cursor: cursor)
    }

    public func detail(id: UUID, before: String? = nil) async throws -> SessionDetail {
        let path = "/admin/api/code/sessions/\(id.uuidString.lowercased())"
        return try await get(before == nil ? path : path + "/items", before: before)
    }

    private func get<T: Decodable & Sendable>(_ path: String, cursor: String? = nil, before: String? = nil) async throws -> T {
        guard let credential = token else { throw OMMError.unauthorized }
        var request = URLRequest(url: try origin.endpoint(path, cursor: cursor, before: before))
        request.httpMethod = "GET"
        request.setValue("Bearer \(credential)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        do {
            let (data, response) = try await transport.fetch(request)
            try Task.checkCancellation()
            guard token != nil else { throw OMMError.unauthorized }
            guard response.url == request.url else { throw OMMError.invalidResponse }
            if response.statusCode == 401 || response.statusCode == 403 { throw OMMError.unauthorized }
            guard (200...299).contains(response.statusCode) else { throw OMMError.httpStatus(response.statusCode) }
            guard data.count <= maximumResponseBytes else { throw OMMError.oversizedResponse }
            guard let result = try? JSONDecoder().decode(T.self, from: data) else { throw OMMError.invalidResponse }
            return result
        } catch is CancellationError {
            throw CancellationError()
        } catch let error as OMMError {
            throw error
        } catch {
            // Never surface raw transport errors, response bodies or headers.
            throw OMMError.transport
        }
    }
}
