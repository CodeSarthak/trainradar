package in.co.trainradar;

final class AssetPath {
  static boolean allowed(String method, String scheme, String authority, String path) {
    return "GET".equals(method) && "https".equals(scheme)
        && "trainradar.co.in".equals(authority) && path != null
        && path.matches("/(photos|earth)/[A-Za-z0-9_~-][A-Za-z0-9_~./-]*")
        && !path.contains("..") && !path.contains("/./") && !path.endsWith("/.")
        && !path.contains("//") && !path.endsWith("/");
  }

  static String target(String path, String query) {
    // The site redirects credits.html to its extensionless URL.
    if (path.equals("/photos/credits.html")) path = "/photos/credits";
    if (query == null) return path;
    return query.matches("v=[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}") ? path + "?" + query : null;
  }
}
