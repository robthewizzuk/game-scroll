package com.gamescroll.screenrate;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.hardware.display.DisplayManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Display;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.TreeSet;
import java.util.function.Consumer;

/**
 * The screen's refresh rates, and a wish for one while a game plays (src/kit/screenrate.js). A web
 * page can't ask for a refresh rate, and adaptive screens (LTPO, like the Fold's) pick their own, so a
 * card could drop to 60 Hz under a game that frame generation was filling to 120.
 *
 * get() -> { platform: 'android', hz, rates, arr, want }: hz the rate now; rates the ones the screen
 * offers at its current size (whole numbers, lowest first; Android 16 adds the in-between steps of
 * adaptive refresh); arr whether the screen moves between rates without a mode switch (Android 16's
 * hasArrSupport, false where unknown).
 *
 * set({ hz }) asks for that rate (0: no wish, the phone decides): the window's preferred display mode
 * where the screen has a mode at that rate, its preferred refresh rate otherwise, and on Android 15+ a
 * vote on the web view (what adaptive refresh listens to). It's a wish: the phone's own settings
 * (Samsung's Motion smoothness, battery saver, Game Booster) can still overrule it. Kept across a fold
 * or unfold (the other screen has other modes) and a return to the app.
 *
 * HDR: get() also says { hdr, ratio, ratioKnown, hdrOn }: hdr whether the screen can show HDR at all,
 * ratio how many times paper white the brightest pixel can be right now (Android 14+: it changes with the
 * screen's brightness and what is shown; 1 when nothing asks for HDR), ratioKnown whether the phone says.
 * hdr({ on, headroom }) puts the window in HDR mode while a Next Gen view draws an HDR picture
 * (src/kit/screenrate.js askHdr): Android shows nothing brighter than white from an app that doesn't ask
 * (ActivityInfo.COLOR_MODE_HDR, Android 14+), and on Android 15+ how far past white it may go (the
 * window's desired HDR headroom: a game mixed with the app's own white text wants about 2x, not the
 * screen's full 5-8x, which costs power and dims the rest). Off again, the window is a plain SDR one.
 * The ratio changes are sent to the page as 'hdrRatio' events ({ ratio }).
 *
 * What can hold the headroom down, for the QA panel's HDR check (src/hdrcheck.js): get() also says
 * { colorMode ('hdr'/'default'/...: what the window really is), desiredHeadroom (Android 15+, what it asks),
 * highest (Android 16+, the most the screen can reach), brightness (0-1, -1 unknown), autoBrightness,
 * powerSave, thermal (0 none ... 6 shutdown, -1 unknown) }. A screen at full brightness or a hot phone has
 * almost nothing past white left, whatever the app asks.
 */
@CapacitorPlugin(name = "ScreenRate")
public class ScreenRatePlugin extends Plugin {
    private volatile float want = 0;
    private volatile boolean hdrOn = false;
    private volatile float headroom = 2;
    private DisplayManager.DisplayListener listener;
    private Display ratioOf = null;
    private Consumer<Display> ratioListener = null;

    @Override
    public void load() {
        DisplayManager dm = (DisplayManager) getContext().getSystemService(Context.DISPLAY_SERVICE);
        if (dm == null) return;
        listener = new DisplayManager.DisplayListener() {
            @Override public void onDisplayAdded(int id) {}
            @Override public void onDisplayRemoved(int id) {}
            // a fold or unfold, or the phone changed the mode: the wish again, for this screen's modes
            @Override public void onDisplayChanged(int id) { if (want > 0) apply(); watchRatio(); }
        };
        dm.registerDisplayListener(listener, new Handler(Looper.getMainLooper()));
        watchRatio();
    }

    @Override
    protected void handleOnResume() { if (want > 0) apply(); if (hdrOn) applyHdr(); watchRatio(); }

    @Override
    protected void handleOnDestroy() {
        DisplayManager dm = (DisplayManager) getContext().getSystemService(Context.DISPLAY_SERVICE);
        if (dm != null && listener != null) dm.unregisterDisplayListener(listener);
        unwatchRatio();
    }

    // Android 14+: the screen's HDR/SDR ratio as it changes (a fold or unfold is another screen: watched anew)
    private void watchRatio() {
        if (Build.VERSION.SDK_INT < 34) return;
        Display d = display();
        if (d == null || d == ratioOf) return;
        unwatchRatio();
        if (!d.isHdrSdrRatioAvailable()) return;
        ratioOf = d;
        ratioListener = disp -> { JSObject o = new JSObject(); o.put("ratio", disp.getHdrSdrRatio()); notifyListeners("hdrRatio", o); };
        try { d.registerHdrSdrRatioChangedListener(getContext().getMainExecutor(), ratioListener); } catch (Exception e) { ratioOf = null; ratioListener = null; }
    }

    private void unwatchRatio() {
        if (Build.VERSION.SDK_INT < 34 || ratioOf == null || ratioListener == null) return;
        try { ratioOf.unregisterHdrSdrRatioChangedListener(ratioListener); } catch (Exception e) { /* already gone */ }
        ratioOf = null; ratioListener = null;
    }

    private Display display() {
        Activity a = getActivity();
        if (a == null) return null;
        if (Build.VERSION.SDK_INT >= 30) return a.getDisplay();
        return a.getWindowManager().getDefaultDisplay();
    }

    private static boolean sameSize(Display.Mode m, Display.Mode cur) {
        return m.getPhysicalWidth() == cur.getPhysicalWidth() && m.getPhysicalHeight() == cur.getPhysicalHeight();
    }

    @PluginMethod
    public void get(PluginCall call) {
        JSObject o = new JSObject();
        o.put("platform", "android");
        o.put("want", want);
        Display d = display();
        JSArray rates = new JSArray();
        boolean arr = false;
        float hz = 60;
        if (d != null) {
            Display.Mode cur = d.getMode();
            hz = cur.getRefreshRate();
            TreeSet<Integer> s = new TreeSet<>();
            for (Display.Mode m : d.getSupportedModes()) if (sameSize(m, cur)) s.add(Math.round(m.getRefreshRate()));
            if (Build.VERSION.SDK_INT >= 36) {
                // Android 16: the rates adaptive refresh can show, which can be more than the modes
                float[] more = d.getSupportedRefreshRates();
                if (more != null) for (float f : more) s.add(Math.round(f));
                try { arr = (Boolean) Display.class.getMethod("hasArrSupport").invoke(d); } catch (Exception e) { arr = false; }
            }
            for (Integer r : s) rates.put(r);
        }
        o.put("hz", Math.round(hz));
        o.put("rates", rates);
        o.put("arr", arr);
        boolean hdr = false, known = false;
        float ratio = 1;
        if (d != null) {
            Display.HdrCapabilities caps = d.getHdrCapabilities();
            hdr = caps != null && caps.getSupportedHdrTypes().length > 0;
            if (Build.VERSION.SDK_INT >= 34) { hdr = hdr || d.isHdrSdrRatioAvailable(); known = d.isHdrSdrRatioAvailable(); if (known) ratio = d.getHdrSdrRatio(); }
        }
        o.put("hdr", hdr);
        o.put("ratio", ratio);
        o.put("ratioKnown", known);
        o.put("hdrOn", hdrOn);
        hdrState(o, d);
        call.resolve(o);
    }

    // what can hold the HDR headroom down (see the top): read only, nothing is asked
    private void hdrState(JSObject o, Display d) {
        Activity a = getActivity();
        Window win = a == null ? null : a.getWindow();
        String cm = "unknown";
        float desired = -1;
        if (win != null) {
            int m = win.getColorMode();
            cm = m == ActivityInfo.COLOR_MODE_HDR ? "hdr" : m == ActivityInfo.COLOR_MODE_DEFAULT ? "default" : m == ActivityInfo.COLOR_MODE_WIDE_COLOR_GAMUT ? "wide" : "mode " + m;
            if (Build.VERSION.SDK_INT >= 35) desired = win.getDesiredHdrHeadroom();
        }
        o.put("colorMode", cm);
        o.put("desiredHeadroom", desired);
        float highest = -1;
        if (d != null && Build.VERSION.SDK_INT >= 36) { try { highest = d.getHighestHdrSdrRatio(); } catch (Exception e) { highest = -1; } }
        o.put("highest", highest);
        float bright = -1;
        boolean auto = false;
        try {
            bright = Math.max(0, Math.min(1, Settings.System.getInt(getContext().getContentResolver(), Settings.System.SCREEN_BRIGHTNESS) / 255f));
            auto = Settings.System.getInt(getContext().getContentResolver(), Settings.System.SCREEN_BRIGHTNESS_MODE) == Settings.System.SCREEN_BRIGHTNESS_MODE_AUTOMATIC;
        } catch (Exception e) { /* not said */ }
        o.put("brightness", bright);
        o.put("autoBrightness", auto);
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        o.put("powerSave", pm != null && pm.isPowerSaveMode());
        o.put("thermal", pm != null && Build.VERSION.SDK_INT >= 29 ? pm.getCurrentThermalStatus() : -1);
    }

    @PluginMethod
    public void hdr(PluginCall call) {
        hdrOn = Boolean.TRUE.equals(call.getBoolean("on", false));
        Double h = call.getDouble("headroom", 2.0);
        headroom = h == null || h.isNaN() ? 2 : (float) Math.max(1, Math.min(8, h));
        applyHdr();
        JSObject o = new JSObject();
        o.put("hdrOn", hdrOn);
        o.put("applied", Build.VERSION.SDK_INT >= 34);
        call.resolve(o);
    }

    // (Android 8 to 13 have the HDR colour mode too, but it shows nothing past white there, and on some
    // screens it switches the panel's whole mode: only Android 14+)
    private void applyHdr() {
        if (Build.VERSION.SDK_INT < 34) return;
        Activity a = getActivity();
        if (a == null) return;
        a.runOnUiThread(() -> {
            Window win = a.getWindow();
            if (win == null) return;
            int mode = hdrOn ? ActivityInfo.COLOR_MODE_HDR : ActivityInfo.COLOR_MODE_DEFAULT;
            if (win.getColorMode() != mode) win.setColorMode(mode);
            if (Build.VERSION.SDK_INT >= 35) win.setDesiredHdrHeadroom(hdrOn ? headroom : 0);
        });
    }

    @PluginMethod
    public void set(PluginCall call) {
        Double hz = call.getDouble("hz", 0.0);
        float w = hz == null || hz.isNaN() || hz < 0 ? 0 : hz.floatValue();
        want = Math.min(w, 1000);
        apply();
        call.resolve();
    }

    private void apply() {
        Activity a = getActivity();
        if (a == null) return;
        a.runOnUiThread(() -> {
            Window win = a.getWindow();
            Display d = display();
            if (win == null || d == null) return;
            float rate = want;
            int mode = 0;
            if (rate > 0) {
                // this screen's mode at its current size nearest the wish (within 1 Hz), if it has one
                Display.Mode cur = d.getMode();
                float best = 1;
                for (Display.Mode m : d.getSupportedModes()) {
                    float off = Math.abs(m.getRefreshRate() - rate);
                    if (sameSize(m, cur) && off < best) { best = off; mode = m.getModeId(); }
                }
            }
            WindowManager.LayoutParams lp = win.getAttributes();
            if (lp.preferredDisplayModeId != mode || lp.preferredRefreshRate != rate) {
                lp.preferredDisplayModeId = mode;
                lp.preferredRefreshRate = rate;
                win.setAttributes(lp);
            }
            if (Build.VERSION.SDK_INT >= 35 && getBridge() != null) {
                WebView v = getBridge().getWebView();
                if (v != null) v.setRequestedFrameRate(rate > 0 ? rate : View.REQUESTED_FRAME_RATE_CATEGORY_DEFAULT);
            }
        });
    }
}
