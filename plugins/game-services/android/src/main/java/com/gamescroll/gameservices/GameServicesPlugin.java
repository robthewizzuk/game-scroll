package com.gamescroll.gameservices;

import android.content.Context;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.games.AuthenticationResult;
import com.google.android.gms.games.GamesSignInClient;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.PlayGamesSdk;
import com.google.android.gms.tasks.Task;
import com.google.android.play.core.integrity.IntegrityManagerFactory;
import com.google.android.play.core.integrity.IntegrityTokenRequest;

/**
 * Google Play Games Services v2: sign-in, achievements, leaderboards and saved games.
 * Stays switched off (signIn answers signedIn: false) until the Play Games project id is set in
 * android/app/src/main/res/values/strings.xml (game_services_project_id).
 */
@CapacitorPlugin(name = "GameServices")
public class GameServicesPlugin extends Plugin {

    private static final int RC_UI = 9004;
    private boolean ready = false;

    @Override
    public void load() {
        if (configured(getContext())) {
            PlayGamesSdk.initialize(getContext());
            ready = true;
        }
    }

    private static boolean configured(Context ctx) {
        int res = ctx.getResources().getIdentifier("game_services_project_id", "string", ctx.getPackageName());
        if (res == 0) return false;
        String id = ctx.getString(res);
        return id.matches("\\d{6,}") && !id.matches("0+");
    }

    private boolean notReady(PluginCall call) {
        if (ready) return false;
        call.reject("Play Games is not set up yet (game_services_project_id)");
        return true;
    }

    @PluginMethod
    public void signIn(PluginCall call) {
        if (!ready) {
            JSObject r = new JSObject();
            r.put("signedIn", false);
            r.put("reason", "not-configured");
            call.resolve(r);
            return;
        }
        GamesSignInClient client = PlayGames.getGamesSignInClient(getActivity());
        // Play Games signs players in automatically at launch; signIn() shows the prompt again.
        Task<AuthenticationResult> task = call.getBoolean("interactive", false) ? client.signIn() : client.isAuthenticated();
        task.addOnCompleteListener(t -> {
            JSObject r = new JSObject();
            boolean ok = t.isSuccessful() && t.getResult() != null && t.getResult().isAuthenticated();
            r.put("signedIn", ok);
            if (!ok) { call.resolve(r); return; }
            PlayGames.getPlayersClient(getActivity()).getCurrentPlayer().addOnCompleteListener(p -> {
                if (p.isSuccessful() && p.getResult() != null) {
                    r.put("playerName", p.getResult().getDisplayName());
                    if (call.getBoolean("withAccount", false)) r.put("account", CloudSave.account(p.getResult().getPlayerId()));
                }
                call.resolve(r);
            });
        });
    }

    // An account switch can occur during the board updates which follow a cloud merge.
    private void withOwner(PluginCall call, Runnable operation) {
        String expected = call.getString("account", "");
        PlayGames.getPlayersClient(getActivity()).getCurrentPlayerId().addOnCompleteListener(task -> {
            if (!task.isSuccessful() || expected.isEmpty() || !expected.equals(CloudSave.account(task.getResult()))) {
                call.reject("Play Games account changed", "ACCOUNT_CHANGED");
                return;
            }
            operation.run();
            call.resolve();
        });
    }

    @PluginMethod
    public void unlockAchievement(PluginCall call) {
        if (notReady(call)) return;
        String id = call.getString("id");
        if (id == null) { call.reject("id is required"); return; }
        withOwner(call, () -> PlayGames.getAchievementsClient(getActivity()).unlock(id));
    }

    // Capacitor's getLong only returns boxed Long values. Android's JSON reader uses
    // Integer for an ordinary score, such as a player's first win.
    static Long leaderboardScore(PluginCall call) {
        Integer score = call.getInt("score");
        if (score != null) return score.longValue();
        return call.getLong("score");
    }

    @PluginMethod
    public void submitScore(PluginCall call) {
        if (notReady(call)) return;
        String id = call.getString("leaderboardId");
        Long score = leaderboardScore(call);
        if (id == null || score == null) { call.reject("leaderboardId and score are required"); return; }
        withOwner(call, () -> PlayGames.getLeaderboardsClient(getActivity()).submitScore(id, score));
    }

    @PluginMethod
    public void showAchievements(PluginCall call) {
        if (notReady(call)) return;
        PlayGames.getAchievementsClient(getActivity()).getAchievementsIntent()
            .addOnSuccessListener(intent -> { getActivity().startActivityForResult(intent, RC_UI); call.resolve(); })
            .addOnFailureListener(e -> call.reject(e.getMessage()));
    }

    @PluginMethod
    public void showLeaderboards(PluginCall call) {
        if (notReady(call)) return;
        PlayGames.getLeaderboardsClient(getActivity()).getAllLeaderboardsIntent()
            .addOnSuccessListener(intent -> { getActivity().startActivityForResult(intent, RC_UI); call.resolve(); })
            .addOnFailureListener(e -> call.reject(e.getMessage()));
    }

    // Snapshot IO runs off the UI and bridge threads. The queue also serializes native calls.
    private final ExecutorService saves = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void saveGame(PluginCall call) {
        if (!notReady(call)) saves.execute(() -> CloudSave.run(getActivity(), call, true));
    }

    @PluginMethod
    public void loadGame(PluginCall call) {
        if (!notReady(call)) saves.execute(() -> CloudSave.run(getActivity(), call, false));
    }

    @Override
    protected void handleOnDestroy() {
        saves.shutdownNow();
        super.handleOnDestroy();
    }

    /**
     * Play Integrity: asks Google for a token that proves this is the real app on a genuine device.
     * The server (workers/hearts) sends it to Google to decode. Takes { challenge } from the server,
     * which becomes the token's nonce. Returns { platform: "android", token }.
     * Optional: set integrity_cloud_project_number in strings.xml (needed only for apps not on Play).
     */
    @PluginMethod
    public void integrity(PluginCall call) {
        String challenge = call.getString("challenge");
        if (challenge == null || challenge.isEmpty()) { call.reject("challenge is required"); return; }
        IntegrityTokenRequest.Builder req = IntegrityTokenRequest.builder().setNonce(challenge);
        Context ctx = getContext();
        int res = ctx.getResources().getIdentifier("integrity_cloud_project_number", "string", ctx.getPackageName());
        if (res != 0) {
            String n = ctx.getString(res);
            if (n.matches("\\d{6,}")) req.setCloudProjectNumber(Long.parseLong(n));
        }
        IntegrityManagerFactory.create(ctx).requestIntegrityToken(req.build())
            .addOnSuccessListener(r -> {
                JSObject out = new JSObject();
                out.put("platform", "android");
                out.put("token", r.token());
                call.resolve(out);
            })
            .addOnFailureListener(e -> call.reject("Play Integrity failed: " + e.getMessage()));
    }
}
