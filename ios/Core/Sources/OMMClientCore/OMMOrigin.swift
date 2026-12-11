import Foundation

public enum OMMError: Error, Equatable, LocalizedError, Sendable {
    case invalidOrigin, invalidToken, unauthorized, oversizedResponse, invalidResponse
    case httpStatus(Int)
    case transport

    public var errorDescription: String? {
        switch self {
        case .invalidOrigin: "Use an HTTPS server origin, without credentials, path, query or fragment."
        case .invalidToken: "Enter a URL-safe access token containing 32–256 characters."
        case .unauthorized: "Admin access was rejected. Check the token and server configuration."
        case .oversizedResponse: "The server response exceeds the mobile client limit."
        case .invalidResponse: "The server returned an unsupported response."
        case .httpStatus(let code): "The server returned HTTP \(code)."
        case .transport: "Connection failed. Check the address, network and TLS certificate."
        }
    }
}

/// A user-chosen HTTPS origin, never a URL containing credentials or a base path.
public struct OMMOrigin: Equatable, Sendable {
    public let url: URL

    public init(_ input: String) throws {
        let text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.contains(where: { $0.isWhitespace || $0.isNewline }),
              let parts = URLComponents(string: text),
              parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/",
              parts.port == nil || (1...65535).contains(parts.port!),
              var normalized = URLComponents(string: text)
        else { throw OMMError.invalidOrigin }
        normalized.scheme = "https"
        normalized.path = ""
        guard let result = normalized.url else { throw OMMError.invalidOrigin }
        url = result
    }

    func endpoint(_ path: String, cursor: String? = nil, before: String? = nil) throws -> URL {
        guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else {
            throw OMMError.invalidOrigin
        }
        parts.path = path
        var query: [URLQueryItem] = []
        if let cursor { query.append(URLQueryItem(name: "cursor", value: cursor)) }
        if let before { query.append(URLQueryItem(name: "before", value: before)) }
        if !query.isEmpty { parts.queryItems = query }
        guard let result = parts.url else { throw OMMError.invalidOrigin }
        return result
    }
}

public func validateAdminToken(_ token: String) throws {
    guard (32...256).contains(token.utf8.count),
          token.utf8.allSatisfy({ byte in
              (65...90).contains(byte) || (97...122).contains(byte) ||
              (48...57).contains(byte) || byte == 45 || byte == 95
          }) else { throw OMMError.invalidToken }
}
