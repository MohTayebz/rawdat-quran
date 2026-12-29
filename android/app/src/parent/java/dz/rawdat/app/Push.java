package dz.rawdat.app;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.os.Build;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.function.Consumer;

final class Push {
    static void on(Activity a, Consumer<String> token) {
        if (Build.VERSION.SDK_INT >= 33 && a.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            a.requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 3);
        FirebaseMessaging.getInstance().subscribeToTopic("parents");
        FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token::accept);
    }
    static void off() {
        FirebaseMessaging.getInstance().unsubscribeFromTopic("parents");
        FirebaseMessaging.getInstance().deleteToken();
    }
}
