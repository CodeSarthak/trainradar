package in.co.trainradar;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

final class AssetClient extends BridgeWebViewClient {
  AssetClient(Bridge bridge) {
    super(bridge);
  }

  @Override
  public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    Uri uri = request.getUrl();
    String path = uri.getPath();
    if (path == null || !(path.startsWith("/photos/") || path.startsWith("/earth/"))) {
      return super.shouldInterceptRequest(view, request);
    }
    if (!AssetPath.allowed(request.getMethod(), uri.getScheme(), uri.getEncodedAuthority(), uri.getEncodedPath())) {
      return unavailable();
    }
    path = AssetPath.target(path, uri.getEncodedQuery());
    if (path == null) return unavailable();
    try {
      return fetch(path, false);
    } catch (IOException | RuntimeException error) {
      try {
        return fetch(path, true);
      } catch (IOException | RuntimeException offline) {
        return unavailable();
      }
    }
  }

  private static WebResourceResponse unavailable() {
    return new WebResourceResponse("text/plain", "utf-8", 504, "Gateway Timeout", null, null);
  }

  private static WebResourceResponse fetch(String path, boolean offline) throws IOException {
    HttpURLConnection connection = (HttpURLConnection) new URL("https://trainradar.co.in" + path).openConnection();
    boolean handedOff = false;
    try {
      connection.setInstanceFollowRedirects(false);
      connection.setConnectTimeout(5000);
      connection.setReadTimeout(10000);
      if (offline) connection.setRequestProperty("Cache-Control", "only-if-cached, max-stale=2147483647");
      int status = connection.getResponseCode();
      if (!offline && status >= 500) throw new IOException("Server error " + status);
      if (status >= 300 && status < 400) return unavailable();
      String type = connection.getContentType();
      String mime = type == null ? "application/octet-stream" : type.split(";")[0];
      InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
      // WebView closes the response stream after consuming the body.
      InputStream body = stream == null ? null : new FilterInputStream(stream) {
        @Override public void close() throws IOException {
          try {
            super.close();
          } finally {
            connection.disconnect();
          }
        }
      };
      String reason = connection.getResponseMessage();
      WebResourceResponse response = new WebResourceResponse(mime, null, status,
          reason == null || reason.isEmpty() ? "HTTP " + status : reason,
          java.util.Collections.singletonMap("Content-Security-Policy", "script-src 'self'; object-src 'none'; base-uri 'none'"), body);
      handedOff = body != null;
      return response;
    } finally {
      if (!handedOff) connection.disconnect();
    }
  }
}
