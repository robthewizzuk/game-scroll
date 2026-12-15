import Foundation
import Capacitor
import GameKit

/// Apple Game Center: sign-in, achievements, leaderboards and saved games (iCloud).
/// Needs the Game Center and iCloud (iCloud Documents) capabilities on the App target.
@objc(GameServicesPlugin)
public class GameServicesPlugin: CAPPlugin, CAPBridgedPlugin, GKGameCenterControllerDelegate {
    public let identifier = "GameServicesPlugin"
    public let jsName = "GameServices"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "unlockAchievement", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "submitScore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showAchievements", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showLeaderboards", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveGame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "loadGame", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "integrity", returnType: CAPPluginReturnPromise)   // App Attest, in GameServicesPlugin+Integrity.swift
    ]

    private var pendingSignIn: [CAPPluginCall] = []
    private var handlerSet = false
    private var syncing = false

    private var local: GKLocalPlayer { GKLocalPlayer.local }

    private func signedInResult(_ call: CAPPluginCall? = nil) -> [String: Any] {
        guard local.isAuthenticated else { return ["signedIn": false] }
        var result: [String: Any] = ["signedIn": true, "playerName": local.displayName]
        if call?.getBool("withAccount") == true { result["account"] = CloudSave.account }
        return result
    }

    @objc func signIn(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [self] in
            // Once the initial handler has answered, a resume must read the current state.
            // Waiting for another authentication event could leave the save queue stuck forever.
            if self.handlerSet && self.pendingSignIn.isEmpty {
                call.resolve(self.signedInResult(call))
                return
            }
            self.pendingSignIn.append(call)
            if self.handlerSet { return }
            self.handlerSet = true
            self.local.authenticateHandler = { [weak self] viewController, _ in
                DispatchQueue.main.async {
                    guard let self = self else { return }
                    if let vc = viewController, let presenter = self.bridge?.viewController {
                        presenter.present(vc, animated: true)
                        return
                    }
                    if self.pendingSignIn.isEmpty {
                        self.notifyListeners("signInChange", data: self.signedInResult())
                    }
                    self.pendingSignIn.forEach { $0.resolve(self.signedInResult($0)) }
                    self.pendingSignIn.removeAll()
                }
            }
        }
    }

    @objc func unlockAchievement(_ call: CAPPluginCall) {
        guard let owner = call.getString("account"), owner == CloudSave.account else {
            call.reject("Game Center account changed", "ACCOUNT_CHANGED"); return
        }
        guard let id = call.getString("id") else { call.reject("id is required"); return }
        let a = GKAchievement(identifier: id)
        a.percentComplete = 100
        a.showsCompletionBanner = true
        GKAchievement.report([a]) { error in
            if let error = error { call.reject(error.localizedDescription) } else { call.resolve() }
        }
    }

    @objc func submitScore(_ call: CAPPluginCall) {
        guard let owner = call.getString("account"), owner == CloudSave.account else {
            call.reject("Game Center account changed", "ACCOUNT_CHANGED"); return
        }
        guard let id = call.getString("leaderboardId"), let score = call.getInt("score") else {
            call.reject("leaderboardId and score are required"); return
        }
        GKLeaderboard.submitScore(score, context: 0, player: local, leaderboardIDs: [id]) { error in
            if let error = error { call.reject(error.localizedDescription) } else { call.resolve() }
        }
    }

    @objc func showAchievements(_ call: CAPPluginCall) { present(.achievements, call) }
    @objc func showLeaderboards(_ call: CAPPluginCall) { present(.leaderboards, call) }

    private func present(_ state: GKGameCenterViewControllerState, _ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let vc = GKGameCenterViewController(state: state)
            vc.gameCenterDelegate = self
            self.bridge?.viewController?.present(vc, animated: true)
            call.resolve()
        }
    }

    public func gameCenterViewControllerDidFinish(_ gameCenterViewController: GKGameCenterViewController) {
        gameCenterViewController.dismiss(animated: true)
    }

    @objc func saveGame(_ call: CAPPluginCall) { sync(call, writing: true) }
    @objc func loadGame(_ call: CAPPluginCall) { sync(call, writing: false) }

    private func sync(_ call: CAPPluginCall, writing: Bool) {
        Task { @MainActor in
            guard !self.syncing else { call.reject("Another save is in progress"); return }
            self.syncing = true
            defer { self.syncing = false }
            do {
                let result = try await CloudSave.run(call, writing: writing)
                call.resolve(result)
            } catch CloudSave.Failure.account {
                call.reject("Game Center or iCloud account changed", "ACCOUNT_CHANGED")
            } catch CloudSave.Failure.changed {
                call.reject("Save changed during sync", "CLOUD_CHANGED")
            } catch {
                call.reject(writing ? "Could not write the save" : "Could not read the save")
            }
        }
    }
}
