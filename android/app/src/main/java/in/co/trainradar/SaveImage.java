package in.co.trainradar;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.MediaStore.Images.Media;
import androidx.annotation.RequiresApi;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.io.OutputStream;

@CapacitorPlugin(name = "SaveImage")
public class SaveImage extends Plugin {
  @PluginMethod
  public void save(PluginCall call) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
      call.reject("Saving to Pictures requires Android 10", "UNAVAILABLE");
      return;
    }
    getBridge().execute(() -> {
      try {
        String name = call.getString("name");
        byte[] png = PngImage.decode(name, call.getString("data"));
        Uri uri = write(getContext().getContentResolver(), name, png);
        JSObject result = new JSObject();
        result.put("uri", uri.toString());
        call.resolve(result);
      } catch (IOException | RuntimeException error) {
        call.reject("Could not save PNG", error);
      }
    });
  }

  @RequiresApi(Build.VERSION_CODES.Q)
  private static Uri write(ContentResolver resolver, String name, byte[] png) throws IOException {
    ContentValues values = new ContentValues();
    values.put(Media.DISPLAY_NAME, name);
    values.put(Media.MIME_TYPE, "image/png");
    values.put(Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/TrainRadar");
    values.put(Media.IS_PENDING, 1);
    Uri collection = Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY);
    Uri uri = resolver.insert(collection, values);
    if (uri == null) throw new IOException("Cannot create image");
    try {
      try (OutputStream output = resolver.openOutputStream(uri)) {
        if (output == null) throw new IOException("Cannot open image");
        output.write(png);
      }
      values.clear();
      values.put(Media.IS_PENDING, 0);
      if (resolver.update(uri, values, null, null) != 1) throw new IOException("Cannot publish image");
      return uri;
    } catch (IOException | RuntimeException error) {
      resolver.delete(uri, null, null);
      throw error;
    }
  }
}
