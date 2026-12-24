package de.quellfeed;

import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The accent colour Android 12 and newer derives from the wallpaper. The two tones are the
 * ones Material uses for "primary" on light and on dark backgrounds, so text stays readable.
 * Answers with an empty object on older versions.
 */
@CapacitorPlugin(name = "SystemColor")
public class SystemColorPlugin extends Plugin {

    @PluginMethod
    public void getAccent(PluginCall call) {
        JSObject result = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            result.put("light", hex(android.R.color.system_accent1_600));
            result.put("dark", hex(android.R.color.system_accent1_200));
        }
        call.resolve(result);
    }

    private String hex(int colorId) {
        return String.format("#%06x", getContext().getColor(colorId) & 0xffffff);
    }
}
