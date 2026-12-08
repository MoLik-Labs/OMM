# Oh My Molik for iOS — read-only foundation

Native SwiftUI thin client for iPhone/iPad (iOS 17+). This is source code and a
simulator build target, **not a signed, installable IPA release**. Its server is
the supported Python OMM runtime; Hermes/tools continue to run on that server.
The current server Admin-token guard must be enabled before connecting.

## Implemented scope

- HTTPS origin selection; reject credentials/base paths/query/fragment in URLs.
- Read-only Bearer credential (`OMM_READ_TOKEN`, recommended) or Admin credential entered at runtime, kept in memory only. No embedded
  key, UserDefaults persistence or shared cookie/credential cache.
- Ephemeral URLSession, system TLS validation, redirects refused, timeouts,
  two connections/host and a 1 MiB response cap while reading the stream.
- Read server status, paginated sessions and older transcript pages using
  UUID session IDs. Display plain text, never remote HTML or a WebView.
  History is capped at 500 unique items per opened transcript; an oversized older
  page is refused without silently skipping history.
- Disconnect on becoming inactive; discard the client/token references and reset
  navigation. Generation checks prevent stale responses from repopulating state.
- OMM icon, monospace/ASCII headings, real request progress and Dynamic Type.

**Security limitations:** use a distinct `OMM_READ_TOKEN` on an updated server
for enforced snapshot-only access. It can read **all** session transcripts and
server status, not just one session/device. An Admin token still has broad
server privileges; read-only UI does not restrict it. There is no device-scoped
pairing token yet. Use only your own trusted HTTPS server. Clearing Swift String
references is not guaranteed cryptographic memory zeroization. Inactivity closes
connections intentionally, so app switching requires reconnecting. The privacy
overlay is defense in depth, not a guarantee against screenshots/OS capture.

See `docs/ohmymolik/read-only-access.md` for setup, scope and revocation.

No provider keys belong in the app. No HTTP/ATS exceptions, custom certificate
trust bypass or automatic redirect fallback should be added to make setup pass.
There is no Keychain persistence yet: defer persistent credentials until pairing,
rotation and device revocation are implemented on the server.

## Build and test on macOS

Requirements: Xcode with Swift 6, iOS SDK, macOS 14+ for package tests.

```sh
swift test --package-path ios/Core
xcodebuild -project ios/OhMyMolik.xcodeproj -scheme OhMyMolik \
  -configuration Debug -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath /tmp/omm-ios-simulator CODE_SIGNING_ALLOWED=NO build
```

Open `ios/OhMyMolik.xcodeproj` in Xcode for simulator development. The sample
bundle identifier is `dev.ohmymolik.preview`; choose a real identifier/team before
device distribution. CI compiles and tests without any signing credentials.
This sandbox has no Swift/Xcode, so local shell checks cannot establish that the
Apple build works; consult the `iOS thin client` workflow result for the commit.

## IPA release gate (not completed)

Choose TestFlight/App Store/ad hoc, configure the Apple Developer team and
provisioning through trusted signing tooling, and test on real iPhone/iPad.
Never commit `.p12`, provisioning profiles, app passwords or signed artifacts.
Do not request those secrets in chat. A simulator `.app` is not an installable
IPA; wrapping it in a zip or renaming it is not a release process.

Next: scoped device pairing + Keychain/device-only storage, native file import,
explicit prompt/run controls with approval UI, reconnect cursors,
real-device background/lifecycle and TLS redirect tests. WebDAV must reuse a
reviewed server connector; do not copy cloud credentials into the iOS client.

## Verification record

Commit `e63a4bf0`: GitHub Actions run `47948906572` passed Swift core tests
and the unsigned iOS Simulator app build. This does not verify device signing,
real-server interaction or real-device lifecycle. Subsequent history paging
changes require their own CI result; this sandbox cannot run Swift tests.

History paging commit `ddfeb16c`: iOS workflow `47949322560` also passed
Swift core tests and unsigned simulator build.
