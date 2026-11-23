// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "Npu",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "Npu", targets: ["NPUPlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        // ONNX Runtime (MIT) with its Core ML execution provider: Microsoft's own build, from their NuGet
        // package (`npm run onnx-ios` puts it here; their Swift package is gone from GitHub).
        .binaryTarget(name: "onnxruntime", path: "ios/Frameworks/onnxruntime.xcframework"),
        // A small C layer over ONNX Runtime's C API, for the Swift plugin.
        .target(
            name: "OrtShim",
            dependencies: ["onnxruntime"],
            path: "ios/Sources/OrtShim",
            linkerSettings: [
                .linkedLibrary("c++"),
                .linkedFramework("CoreML"),
                .linkedFramework("Foundation")
            ]),
        .target(
            name: "NPUPlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                "OrtShim"
            ],
            path: "ios/Sources/NPUPlugin")
    ]
)
