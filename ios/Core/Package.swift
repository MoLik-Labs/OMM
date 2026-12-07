// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "OMMClientCore",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "OMMClientCore", targets: ["OMMClientCore"])],
    targets: [
        .target(name: "OMMClientCore"),
        .testTarget(name: "OMMClientCoreTests", dependencies: ["OMMClientCore"])
    ]
)
