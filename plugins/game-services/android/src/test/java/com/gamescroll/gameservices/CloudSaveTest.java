package com.gamescroll.gameservices;

import static com.google.android.gms.games.SnapshotsClient.RESOLUTION_POLICY_MANUAL;
import static org.junit.Assert.*;
import static org.mockito.Mockito.*;

import android.os.Looper;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Status;
import com.google.android.gms.games.GamesClientStatusCodes;
import com.google.android.gms.games.PlayGames;
import com.google.android.gms.games.Player;
import com.google.android.gms.games.PlayersClient;
import com.google.android.gms.games.SnapshotsClient;
import com.google.android.gms.games.SnapshotsClient.DataOrConflict;
import com.google.android.gms.games.SnapshotsClient.SnapshotConflict;
import com.google.android.gms.games.snapshot.Snapshot;
import com.google.android.gms.games.snapshot.SnapshotContents;
import com.google.android.gms.games.snapshot.SnapshotMetadata;
import com.google.android.gms.tasks.Tasks;
import java.nio.charset.StandardCharsets;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.mockito.MockedStatic;

/** JVM fixtures. Real Capacitor calls, Play Games tasks and conflict objects, no device or sign-in. */
public class CloudSaveTest {
    private final SnapshotsClient client = mock(SnapshotsClient.class);
    private final PlayersClient players = mock(PlayersClient.class);
    private final MockedStatic<PlayGames> games = mockStatic(PlayGames.class);
    private final MockedStatic<Looper> looper = mockStatic(Looper.class);
    private final MockedStatic<Base64> base64 = mockStatic(Base64.class);
    private static final String NAME = "progress", PLAYER = "A", DATA = "♟";

    @Before public void setup() {
        Looper main = mock(Looper.class);
        looper.when(Looper::getMainLooper).thenReturn(main);
        base64.when(() -> Base64.encodeToString(any(), eq(Base64.NO_WRAP)))
            .thenAnswer(i -> java.util.Base64.getEncoder().encodeToString(i.getArgument(0)));
        games.when(() -> PlayGames.getSnapshotsClient(null)).thenReturn(client);
        games.when(() -> PlayGames.getPlayersClient(null)).thenReturn(players);
        when(players.getCurrentPlayerId()).thenReturn(Tasks.forResult(PLAYER));
        when(client.discardAndClose(any())).thenReturn(Tasks.forResult(null));
    }

    @After public void close() { games.close(); looper.close(); base64.close(); }

    @Test public void forwardsIntegerAndLongScoresWithoutConvertingStrings() {
        JSObject data = new JSObject();
        PluginCall call = new PluginCall(null, "GameServices", "id", "submitScore", data);
        assertNull(GameServicesPlugin.leaderboardScore(call));
        data.put("score", 7);
        assertEquals(Long.valueOf(7), GameServicesPlugin.leaderboardScore(call));
        data.put("score", 3_000_000_000L);
        assertEquals(Long.valueOf(3_000_000_000L), GameServicesPlugin.leaderboardScore(call));
        data.put("score", "7");
        assertNull(GameServicesPlugin.leaderboardScore(call));
    }

    private static class Call extends PluginCall {
        JSObject response;
        String error;
        Call(String revision) {
            super(null, "GameServices", "id", "test", new JSObject());
            getData().put("name", NAME);
            getData().put("account", CloudSave.account(PLAYER));
            if (revision != null) {
                getData().put("revision", revision);
                getData().put("data", DATA);
            }
            CloudSave.run(null, this, revision != null);
            assertTrue("exactly one outcome", (response == null) != (error == null));
        }
        @Override public void resolve(JSObject result) { response = result; }
        @Override public void reject(String message) { error = message; }
        @Override public void reject(String message, String code) { error = code; }
    }

    private static Snapshot snapshot(String value) throws Exception {
        Snapshot snapshot = mock(Snapshot.class);
        SnapshotMetadata metadata = mock(SnapshotMetadata.class);
        Player player = mock(Player.class);
        when(player.getPlayerId()).thenReturn(PLAYER);
        when(metadata.getOwner()).thenReturn(player);
        when(metadata.getUniqueName()).thenReturn(NAME);
        when(metadata.getSnapshotId()).thenReturn("id");
        when(snapshot.getMetadata()).thenReturn(metadata);
        SnapshotContents contents = mock(SnapshotContents.class);
        when(contents.readFully()).thenReturn(value.getBytes(StandardCharsets.UTF_8));
        when(contents.writeBytes(any())).thenReturn(true);
        when(snapshot.getSnapshotContents()).thenReturn(contents);
        return snapshot;
    }

    private void open(Snapshot snapshot) {
        when(client.open(NAME, false, RESOLUTION_POLICY_MANUAL)).thenReturn(Tasks.forResult(new DataOrConflict<>(snapshot, null)));
    }

    private void failure(int code) {
        when(client.open(NAME, false, RESOLUTION_POLICY_MANUAL)).thenReturn(Tasks.forException(new ApiException(new Status(code))));
    }

    @Test public void onlyMissingCanCreate() throws Exception {
        failure(GamesClientStatusCodes.NETWORK_ERROR_NO_DATA);
        assertNotNull(new Call(null).error);
        assertNotNull(new Call("empty").error);
        verify(client, never()).open(NAME, true, RESOLUTION_POLICY_MANUAL);
        failure(GamesClientStatusCodes.SNAPSHOT_NOT_FOUND);
        assertEquals("empty", new Call(null).response.getString("state"));
        assertEquals("CLOUD_CHANGED", new Call("stale").error);
        Snapshot blank = snapshot("");
        when(client.open(NAME, true, RESOLUTION_POLICY_MANUAL)).thenReturn(Tasks.forResult(new DataOrConflict<>(blank, null)));
        SnapshotMetadata saved = blank.getMetadata();
        when(client.commitAndClose(eq(blank), any())).thenReturn(Tasks.forResult(saved));
        Call write = new Call("empty");
        assertNull(write.error);
        assertTrue(write.response.getBool("acknowledged"));
        assertEquals(3, write.response.getInt("bytes"));
        verify(blank.getSnapshotContents()).writeBytes(DATA.getBytes(StandardCharsets.UTF_8));
    }

    @Test public void rejectsStaleUnownedAndUnreadableSlots() throws Exception {
        Snapshot first = snapshot("old");
        open(first);
        String revision = new Call(null).response.getString("revision");
        Snapshot next = snapshot("new");
        open(next);
        assertEquals("CLOUD_CHANGED", new Call(revision).error);
        when(next.getSnapshotContents().readFully()).thenReturn(new byte[] { (byte) 0xff });
        assertNotNull(new Call(null).error);
        when(next.getMetadata().getOwner().getPlayerId()).thenReturn("B");
        assertEquals("ACCOUNT_CHANGED", new Call(null).error);
        when(players.getCurrentPlayerId()).thenReturn(Tasks.forResult("B"));
        assertEquals("ACCOUNT_CHANGED", new Call(revision).error);
        verify(client, never()).commitAndClose(any(), any());
        verify(next.getSnapshotContents(), never()).writeBytes(any());
    }

    @Test public void checksOwnerAgainBeforeWriting() throws Exception {
        Snapshot snap = snapshot("old");
        open(snap);
        String revision = new Call(null).response.getString("revision");
        when(players.getCurrentPlayerId()).thenReturn(Tasks.forResult(PLAYER)).thenReturn(Tasks.forResult("B"));
        assertEquals("ACCOUNT_CHANGED", new Call(revision).error);
        verify(snap.getSnapshotContents(), never()).writeBytes(any());
        verify(client, never()).commitAndClose(any(), any());
    }

    @Test public void mismatchedCommitMetadataCannotConfirmTheUpload() throws Exception {
        Snapshot snap = snapshot("old");
        open(snap);
        String revision = new Call(null).response.getString("revision");
        SnapshotMetadata result = snapshot(DATA).getMetadata();
        when(client.commitAndClose(eq(snap), any())).thenReturn(Tasks.forResult(result));
        when(result.getUniqueName()).thenReturn("another");
        assertEquals("CLOUD_CHANGED", new Call(revision).error);
        when(result.getOwner().getPlayerId()).thenReturn("B");
        assertEquals("ACCOUNT_CHANGED", new Call(revision).error);
    }

    @Test public void distinguishesFailedWritesAndQueuedCommits() throws Exception {
        Snapshot snap = snapshot("old");
        open(snap);
        String revision = new Call(null).response.getString("revision");
        SnapshotMetadata saved = snap.getMetadata();
        when(saved.hasChangePending()).thenReturn(true);
        when(snap.getSnapshotContents().writeBytes(any())).thenReturn(false).thenReturn(true);
        when(client.commitAndClose(eq(snap), any())).thenReturn(Tasks.forException(new Exception("offline")))
            .thenReturn(Tasks.forResult(saved));
        assertNotNull(new Call(revision).error);
        verify(client, never()).commitAndClose(any(), any());
        assertNotNull(new Call(revision).error);
        Call queued = new Call(revision);
        assertTrue(queued.response.getBool("pending"));
        assertFalse(queued.response.getBool("acknowledged"));
        assertTrue(new Call(null).response.getBool("pending"));
    }

    @Test public void conflictRequiresBothCopiesAndMergedReadback() throws Exception {
        Snapshot first = snapshot("left"), other = snapshot("right");
        SnapshotContents output = mock(SnapshotContents.class);
        when(output.writeBytes(any())).thenReturn(true);
        SnapshotConflict conflict = new SnapshotConflict(first, "conflict", other, output);
        DataOrConflict<Snapshot> both = new DataOrConflict<>(null, conflict);
        when(client.open(NAME, false, RESOLUTION_POLICY_MANUAL)).thenReturn(Tasks.forResult(both));
        SnapshotContents right = other.getSnapshotContents();
        when(right.readFully()).thenReturn(null).thenReturn("right".getBytes(StandardCharsets.UTF_8));
        assertNotNull(new Call(null).error);
        verify(client).discardAndClose(first);
        verify(client).discardAndClose(other);
        Call read = new Call(null);
        assertEquals(2, read.response.getInt("count"));
        String revision = read.response.getString("revision");
        assertEquals("CLOUD_CHANGED", new Call("empty").error);
        verify(output, never()).writeBytes(any());
        verify(client, never()).resolveConflict(any(), any(), any(), any());
        DataOrConflict<Snapshot> merged = new DataOrConflict<>(snapshot(DATA), null);
        when(client.resolveConflict(eq("conflict"), eq("id"), any(), eq(output)))
            .thenReturn(Tasks.forResult(both))
            .thenReturn(Tasks.forResult(new DataOrConflict<>(other, null)))
            .thenReturn(Tasks.forResult(merged));
        assertEquals("CLOUD_CHANGED", new Call(revision).error);
        assertEquals("CLOUD_CHANGED", new Call(revision).error);
        assertTrue(new Call(revision).response.getBool("acknowledged"));
        verify(output, times(3)).writeBytes(DATA.getBytes(StandardCharsets.UTF_8));
        verify(client, never()).commitAndClose(any(), any());
    }
}
