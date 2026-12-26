import Foundation

public struct OMMStatus: Decodable, Sendable {
    public let status: String
    public let version: String?
}

public struct CodeSession: Decodable, Identifiable, Sendable {
    public let id: UUID
    public let title: String
    public let harness: String
    public let cwd: String
    public let status: String
}

public struct SessionPage: Decodable, Sendable {
    public let sessions: [CodeSession]
    public let nextCursor: String?
    enum CodingKeys: String, CodingKey {
        case sessions
        case nextCursor = "next_cursor"
    }
}

public struct TranscriptItem: Decodable, Identifiable, Sendable {
    public let id: String
    public let kind: String
    public let text: String
    public let title: String
    public let detail: String
    // Deliberately ignore server-provided HTML and native raw payloads.
}

public struct SessionDetail: Decodable, Sendable {
    public let session: CodeSession
    public let items: [TranscriptItem]
    public let nextBefore: String?
    enum CodingKeys: String, CodingKey {
        case session, items
        case nextBefore = "next_before"
    }
}
