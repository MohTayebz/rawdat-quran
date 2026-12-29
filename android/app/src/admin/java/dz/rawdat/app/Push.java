package dz.rawdat.app;

import android.app.Activity;
import java.util.function.Consumer;

/* لا إشعارات في هذا البرنامج */
final class Push {
    static void on(Activity a, Consumer<String> token) {}
    static void off() {}
}
