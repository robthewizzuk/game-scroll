import Foundation
import Capacitor
import CryptoKit
import GameKit

/// A read is complete only after every copy loads. A replacement checks that exact set again.
enum CloudSave {
    enum Failure: Error { case account, changed, incomplete }

    private static func hash(_ data: Data) -> String {
        Data(SHA256.hash(data: data)).base64EncodedString()
    }

    static var account: String? {
        let player = GKLocalPlayer.local
        guard player.isAuthenticated, player.scopedIDsArePersistent(), !player.gamePlayerID.isEmpty else { return nil }
        return hash(Data(("game-center:" + player.gamePlayerID).utf8))
    }

    // Game Center identifies the player. iCloud Documents can use a separate Apple account.
    // Keep its opaque token on this device, outside the WebView, and compare using isEqual.
    private static func checkAccount(_ expected: String) throws {
        guard expected == account else { throw Failure.account }
        let files = FileManager.default
        guard let token = files.ubiquityIdentityToken else { throw Failure.incomplete }
        let folder = try files.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let url = folder.appendingPathComponent("game-scroll-icloud-owner")
        do {
            let previous = try Data(contentsOf: url)
            let decoder = try NSKeyedUnarchiver(forReadingFrom: previous)
            defer { decoder.finishDecoding() }
            decoder.requiresSecureCoding = token is NSSecureCoding
            let prior = decoder.decodeObject(of: [type(of: token as AnyObject)], forKey: NSKeyedArchiveRootObjectKey)
            guard decoder.error == nil, token.isEqual(prior) else { throw Failure.account }
        } catch CocoaError.fileReadNoSuchFile {
            let data = try NSKeyedArchiver.archivedData(withRootObject: token, requiringSecureCoding: token is NSSecureCoding)
            try data.write(to: url, options: .withoutOverwriting)
        }
    }

    // Require a value as well as the absence of an error. In particular a nil list is not [].
    private static func required<Value>(_ request: (@escaping @Sendable (Value?, Error?) -> Void) -> Void) async throws -> Value {
        try await withCheckedThrowingContinuation { continuation in
            request { value, error in
                if let error { continuation.resume(throwing: error) }
                else if let value { continuation.resume(returning: value) }
                else { continuation.resume(throwing: Failure.incomplete) }
            }
        }
    }

    private static func fetch(_ name: String) async throws -> [GKSavedGame] {
        let games: [GKSavedGame] = try await required { GKLocalPlayer.local.fetchSavedGames(completionHandler: $0) }
        guard games.allSatisfy({ $0.name != nil }) else { throw Failure.incomplete }
        return games.filter { $0.name == name }
    }

    static func run(_ call: CAPPluginCall, writing: Bool) async throws -> [String: Any] {
        guard let name = call.getString("name"), !name.isEmpty, let owner = call.getString("account"),
              !owner.isEmpty else { throw Failure.incomplete }
        try checkAccount(owner)
        let games = try await fetch(name)
        var hashes: [String] = [], all: [String] = []
        for game in games {
            let data: Data = try await required { game.loadData(completionHandler: $0) }
            guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { throw Failure.incomplete }
            hashes.append(hash(data))
            if !writing { all.append(text) }
        }
        let revision = hashes.isEmpty ? "empty" : hashes.sorted().joined(separator: ".")
        try checkAccount(owner)
        if !writing {
            return ["account": owner, "revision": revision, "count": games.count,
                    "state": games.isEmpty ? "empty" : "loaded", "all": all]
        }
        guard let text = call.getString("data"), !text.isEmpty else { throw Failure.incomplete }
        guard call.getString("revision") == revision else { throw Failure.changed }
        let data = Data(text.utf8), player = GKLocalPlayer.local
        if games.count > 1 {
            let resolved: [GKSavedGame] = try await required {
                player.resolveConflictingSavedGames(games, with: data, completionHandler: $0)
            }
            // GameKit can find another conflict during resolution. Do not acknowledge that as a merge.
            guard !resolved.isEmpty, resolved.count <= games.count,
                  resolved.allSatisfy({ $0.name == name }) else { throw Failure.changed }
            let current = try await fetch(name)
            guard current.count == 1 else { throw Failure.changed }
            let merged: Data = try await required { current[0].loadData(completionHandler: $0) }
            guard merged == data else { throw Failure.changed }
        } else {
            let saved: GKSavedGame = try await required { player.saveGameData(data, withName: name, completionHandler: $0) }
            guard saved.name == name else { throw Failure.incomplete }
        }
        try checkAccount(owner)
        return ["account": owner, "acknowledged": true, "revision": hash(data), "bytes": data.count]
    }
}
