package com.gamescroll.gameservices;

import android.app.Activity;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.games.GamesClientStatusCodes;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.SnapshotsClient;
import com.google.android.gms.games.SnapshotsClient.DataOrConflict;
import com.google.android.gms.games.SnapshotsClient.SnapshotConflict;
import com.google.android.gms.games.snapshot.Snapshot;
import com.google.android.gms.games.snapshot.SnapshotContents;
import com.google.android.gms.games.snapshot.SnapshotMetadata;
import com.google.android.gms.games.snapshot.SnapshotMetadataChange;
import com.google.android.gms.tasks.Tasks;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.concurrent.ExecutionException;

/** One complete read or conditional replacement. Only run on the plugin's save queue. */
final class CloudSave {
    private static final String EMPTY = "empty";
    private static final class ChangedAccount extends Exception {}
    private static final class ChangedSave extends Exception {}

    private static String hash(byte[] bytes) {
        try {
            return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(bytes), Base64.NO_WRAP);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static String account(String player) {
        if (player == null || player.isEmpty()) return "";
        return hash(("play-games:" + player).getBytes(StandardCharsets.UTF_8));
    }

    private static void checkPlayer(Activity activity, String expected) throws Exception {
        String player = Tasks.await(PlayGames.getPlayersClient(activity).getCurrentPlayerId());
        if (expected.isEmpty() || !expected.equals(account(player))) throw new ChangedAccount();
    }

    static void run(Activity activity, PluginCall call, boolean writing) {
        String owner = call.getString("account", "");
        String name = call.getString("name", "");
        String expected = call.getString("revision", "");
        String data = call.getString("data", "");
        if (name.isEmpty() || (writing && (data.isEmpty() || expected.isEmpty()))) {
            call.reject("Missing save arguments");
            return;
        }
        try {
            checkPlayer(activity, owner);
            SnapshotsClient client = PlayGames.getSnapshotsClient(activity);
            JSObject result = new JSObject();
            result.put("account", owner);
            DataOrConflict<Snapshot> opened;
            boolean creating = false;
            try {
                opened = Tasks.await(client.open(name, false, SnapshotsClient.RESOLUTION_POLICY_MANUAL));
            } catch (ExecutionException e) {
                // Never interpret network, authentication or content errors as a new game.
                if (!(e.getCause() instanceof ApiException)
                    || ((ApiException) e.getCause()).getStatusCode() != GamesClientStatusCodes.SNAPSHOT_NOT_FOUND) throw e;
                checkPlayer(activity, owner);
                if (!writing) {
                    result.put("revision", EMPTY);
                    result.put("state", EMPTY);
                    result.put("count", 0);
                    result.put("all", new JSArray());
                    call.resolve(result);
                    return;
                }
                if (!EMPTY.equals(expected)) throw new ChangedSave();
                creating = true;
                opened = Tasks.await(client.open(name, true, SnapshotsClient.RESOLUTION_POLICY_MANUAL));
            }

            SnapshotConflict conflict = opened.isConflict() ? opened.getConflict() : null;
            Snapshot first = opened.isConflict() ? conflict.getSnapshot() : opened.getData();
            Snapshot other = opened.isConflict() ? conflict.getConflictingSnapshot() : null;
            try {
                if (opened.isConflict() && other == null) throw new IOException();
                byte[] left = read(first, owner, name);
                byte[] right = other == null ? null : read(other, owner, name);
                if (creating && (right != null || left.length != 0)) throw new ChangedSave();
                if (!creating && (left.length == 0 || (right != null && right.length == 0))) throw new IOException();
                String revision = creating ? EMPTY : revision(left, right);
                if (!writing) {
                    JSArray all = new JSArray();
                    all.put(decode(left));
                    if (other != null) all.put(decode(right));
                    result.put("all", all);
                    result.put("count", all.length());
                    result.put("state", "loaded");
                    result.put("revision", revision);
                    result.put("pending", first.getMetadata().hasChangePending());
                } else {
                    // Reopen manually. A new conflict or an intervening edit must go back through JS.
                    if (!expected.equals(revision)) throw new ChangedSave();
                    byte[] bytes = data.getBytes(StandardCharsets.UTF_8);
                    if (bytes.length > 3_000_000 && bytes.length > Tasks.await(client.getMaxDataSize())) {
                        call.reject("Save exceeds Play Games capacity", "TOO_LARGE");
                        return;
                    }
                    checkPlayer(activity, owner);
                    SnapshotContents contents = conflict == null ? first.getSnapshotContents() : conflict.getResolutionSnapshotContents();
                    if (!contents.writeBytes(bytes)) throw new IOException();
                    SnapshotMetadataChange meta = new SnapshotMetadataChange.Builder()
                        .setDescription(call.getString("description", "")).build();
                    SnapshotMetadata saved = conflict == null
                        ? Tasks.await(client.commitAndClose(first, meta))
                        : resolve(client, conflict, first, meta, contents, bytes, owner, name);
                    if (!owner.equals(account(saved.getOwner().getPlayerId()))) throw new ChangedAccount();
                    if (!name.equals(saved.getUniqueName())) throw new ChangedSave();
                    // Play Games may have committed locally and scheduled an upload for later.
                    result.put("acknowledged", !saved.hasChangePending());
                    result.put("pending", saved.hasChangePending());
                    result.put("revision", hash(bytes));
                    result.put("bytes", bytes.length);
                }
            } finally {
                discard(client, first);
                discard(client, other);
            }
            checkPlayer(activity, owner);
            call.resolve(result);
        } catch (ChangedAccount e) {
            call.reject("Play Games account changed", "ACCOUNT_CHANGED");
        } catch (ChangedSave e) {
            call.reject("Save changed during sync", "CLOUD_CHANGED");
        } catch (Exception e) {
            call.reject(writing ? "Could not write the save" : "Could not read the save");
        }
    }

    private static SnapshotMetadata resolve(SnapshotsClient client, SnapshotConflict conflict, Snapshot first,
            SnapshotMetadataChange meta, SnapshotContents contents, byte[] bytes, String owner, String name) throws Exception {
        DataOrConflict<Snapshot> next = Tasks.await(client.resolveConflict(
            conflict.getConflictId(), first.getMetadata().getSnapshotId(), meta, contents));
        if (next.isConflict()) {
            discard(client, next.getConflict().getSnapshot());
            discard(client, next.getConflict().getConflictingSnapshot());
            throw new ChangedSave();
        }
        Snapshot resolved = next.getData();
        try {
            if (!MessageDigest.isEqual(read(resolved, owner, name), bytes)) throw new ChangedSave();
            return resolved.getMetadata();
        } finally {
            discard(client, resolved);
        }
    }

    private static byte[] read(Snapshot snapshot, String owner, String name) throws Exception {
        SnapshotMetadata meta = snapshot.getMetadata();
        if (!owner.equals(account(meta.getOwner().getPlayerId())) || !name.equals(meta.getUniqueName())) throw new ChangedAccount();
        byte[] bytes = snapshot.getSnapshotContents().readFully();
        if (bytes == null) throw new IOException();
        return bytes;
    }

    private static String decode(byte[] bytes) throws IOException {
        return StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
    }

    private static String revision(byte[] first, byte[] other) {
        String a = hash(first);
        if (other == null) return a;
        String b = hash(other);
        return a.compareTo(b) <= 0 ? a + "." + b : b + "." + a;
    }

    private static void discard(SnapshotsClient client, Snapshot snapshot) {
        try {
            if (snapshot != null && !snapshot.getSnapshotContents().isClosed()) Tasks.await(client.discardAndClose(snapshot));
        } catch (Exception ignored) { /* A completed commit or resolution may already have closed it. */ }
    }
}
