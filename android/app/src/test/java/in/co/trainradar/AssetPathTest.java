package in.co.trainradar;

import static org.junit.Assert.*;
import org.junit.Test;

public class AssetPathTest {
  @Test public void restrictRemoteRequests() {
    String host = "trainradar.co.in";
    assertTrue(AssetPath.allowed("GET", "https", host, "/earth/a/1.png"));
    assertTrue(AssetPath.allowed("GET", "https", host, "/photos/credits.html"));
    assertFalse(AssetPath.allowed("POST", "https", host, "/photos/a"));
    assertFalse(AssetPath.allowed("GET", "http", host, "/photos/a"));
    assertFalse(AssetPath.allowed("GET", "https", host + ".example", "/photos/a"));
    for (String path : new String[]{"/assets/a", "/photos/../a", "/earth/a/%2e%2e/b",
        "/photos/%252f", "/photos//b", "/earth/a/./b", "/photos/"}) {
      assertFalse(path, AssetPath.allowed("GET", "https", host, path));
    }
  }

  @Test public void keepOnlySafeVersions() {
    assertEquals("/earth/x", AssetPath.target("/earth/x", null));
    assertEquals("/earth/x?v=2", AssetPath.target("/earth/x", "v=2"));
    assertEquals("/photos/credits?v=abc-1.2", AssetPath.target("/photos/credits.html", "v=abc-1.2"));
    for (String query : new String[]{"", "v=", "v=1&x=2", "v=%2f", "v=../a", "v=1#x",
        "v=1\r\n", "token=private", "v=" + "x".repeat(129)}) {
      assertNull(query, AssetPath.target("/earth/x", query));
    }
  }
}
