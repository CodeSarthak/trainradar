package in.co.trainradar;

import android.net.http.HttpResponseCache;
import android.os.Bundle;
import android.util.Log;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.IOException;
import java.net.CookieHandler;

public class MainActivity extends BridgeActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    registerPlugin(SaveImage.class);
    super.onCreate(savedInstanceState);
    EdgeToEdge.enable(this);
    // Capacitor registers WebView cookies for Java networking. Keep native requests anonymous.
    CookieHandler.setDefault(null);
    try {
      HttpResponseCache.install(new File(getCacheDir(), "assets"), 100L * 1024 * 1024);
    } catch (IOException error) {
      Log.w("TrainRadar", "Asset cache unavailable", error);
    }
    bridge.setWebViewClient(new AssetClient(bridge));
  }
}
