import Foundation
import Testing
@testable import OMMClientCore

private let fixtureToken = "test-only-" + String(repeating: "a", count: 40)

@Test func originRejectsCredentialLeaksAndInsecureSchemes() throws {
    for input in ["http://omm.test", "file:///tmp", "https://u:p@omm.test", "https://omm.test/admin",
                  "https://omm.test?token=secret", "https://omm.test#secret", "https://", "https://omm.test:0"] {
        #expect(throws: OMMError.self) { _ = try OMMOrigin(input) }
    }
    let origin = try OMMOrigin("https://omm.test/")
    #expect(origin.url.absoluteString == "https://omm.test")
}

@Test func credentialFormatIsStrict() throws {
    for input in ["freecc", "", String(repeating: "a", count: 257), String(repeating: "é", count: 32), fixtureToken + "\n"] {
        #expect(throws: OMMError.self) { try validateAdminToken(input) }
    }
    try validateAdminToken(fixtureToken)
}

private actor FixtureTransport: OMMTransport {
    private let payload: Data
    private let code: Int
    private(set) var requests: [URLRequest] = []

    init(_ payload: Data, code: Int = 200) { self.payload = payload; self.code = code }
    func fetch(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        requests.append(request)
        guard let url = request.url,
              let response = HTTPURLResponse(url: url, statusCode: code, httpVersion: "HTTP/1.1", headerFields: nil)
        else { throw OMMError.invalidResponse }
        return (payload, response)
    }
    nonisolated func close() {}
}

@Test func statusUsesHeaderNeverURLAndDisconnectRevokesMemoryReference() async throws {
    let transport = FixtureTransport(Data(#"{"status":"running","version":"test"}"#.utf8))
    let client = try OMMClient(origin: OMMOrigin("https://omm.test"), token: fixtureToken, transport: transport)
    let status = try await client.status()
    #expect(status.status == "running")
    let requests = await transport.requests
    #expect(requests.count == 1)
    #expect(requests[0].url?.absoluteString == "https://omm.test/admin/api/status")
    #expect(requests[0].value(forHTTPHeaderField: "Authorization") == "Bearer \(fixtureToken)")
    #expect(requests[0].httpMethod == "GET")
    await client.disconnect()
    do { _ = try await client.status(); Issue.record("Disconnected client must reject requests") }
    catch let error as OMMError { #expect(error == .unauthorized) }
    let after = await transport.requests
    #expect(after.count == 1)
}

@Test func rejectsRedirectUnauthorizedAndOversizedResponses() async throws {
    for code in [302, 401, 403, 500] {
        let transport = FixtureTransport(Data("private response must not become an error message".utf8), code: code)
        let client = try OMMClient(origin: OMMOrigin("https://omm.test"), token: fixtureToken, transport: transport)
        do { _ = try await client.status(); Issue.record("Expected HTTP failure") }
        catch let error as OMMError {
            #expect(error == ((code == 401 || code == 403) ? .unauthorized : .httpStatus(code)))
        }
        let requests = await transport.requests
        #expect(requests.count == 1)
        await client.disconnect()
    }
    let large = FixtureTransport(Data(repeating: 65, count: maximumResponseBytes + 1))
    let client = try OMMClient(origin: OMMOrigin("https://omm.test"), token: fixtureToken, transport: large)
    do { _ = try await client.status(); Issue.record("Expected size limit") }
    catch let error as OMMError { #expect(error == .oversizedResponse) }
    await client.disconnect()
}

@Test func sessionIDsAreUUIDsAndServerHTMLIsIgnored() throws {
    let json = #"{"session":{"id":"d7e788c5-cf2c-4bdd-ad14-de97fdf42cde","title":"Test","harness":"hermes","cwd":"/work","status":"ready"},"items":[{"id":"i1","kind":"text","text":"plain text","title":"","detail":"","html":"<script>bad()</script>"}],"next_before":null}"#
    let detail = try JSONDecoder().decode(SessionDetail.self, from: Data(json.utf8))
    #expect(detail.items[0].text == "plain text")
    #expect(detail.session.harness == "hermes")
    #expect(detail.nextBefore == nil)
}

@Test func olderTranscriptUsesItemsRouteAndEncodesOpaqueCursor() async throws {
    let json = #"{"session":{"id":"d7e788c5-cf2c-4bdd-ad14-de97fdf42cde","title":"Test","harness":"codex","cwd":"/work","status":"ready"},"items":[],"next_before":"older-page"}"#
    let transport = FixtureTransport(Data(json.utf8))
    let client = try OMMClient(origin: OMMOrigin("https://omm.test"), token: fixtureToken, transport: transport)
    let id = try #require(UUID(uuidString: "d7e788c5-cf2c-4bdd-ad14-de97fdf42cde"))
    let cursor = "opaque+/=&?#value"
    let page = try await client.detail(id: id, before: cursor)
    #expect(page.nextBefore == "older-page")
    let requests = await transport.requests
    let url = try #require(requests.first?.url)
    let parts = try #require(URLComponents(url: url, resolvingAgainstBaseURL: false))
    #expect(parts.path == "/admin/api/code/sessions/d7e788c5-cf2c-4bdd-ad14-de97fdf42cde/items")
    #expect(parts.queryItems == [URLQueryItem(name: "before", value: cursor)])
    #expect(parts.fragment == nil)
    await client.disconnect()
}
