import Foundation

// A #fragment stays in the page. Only the path and query are requested.
func assetTarget(_ method: String?, _ url: URL) -> URL? {
    let origin = "capacitor://trainradar.co.in"
    guard method == "GET", url.absoluteString.hasPrefix(origin + "/"),
          let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
    var path = parts.percentEncodedPath
    guard path.range(of: #"^/(photos|earth)/[A-Za-z0-9_~-][A-Za-z0-9_~./-]*$"#,
                     options: .regularExpression) != nil,
          !path.contains(".."), !path.contains("/./"), !path.hasSuffix("/."),
          !path.contains("//"), !path.hasSuffix("/") else { return nil }
    if path == "/photos/credits.html" { path = "/photos/credits" }
    if let query = parts.percentEncodedQuery {
        guard query.range(of: #"^v=[A-Za-z0-9_-][A-Za-z0-9._-]{0,127}$"#,
                          options: .regularExpression) != nil else { return nil }
        path += "?" + query
    }
    return URL(string: "https://trainradar.co.in" + path)
}

// A failed page would otherwise be blank, with no way back to the map.
let offlinePage = """
<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark"><title>Offline</title>
<body style="font:17px -apple-system;padding:80px 24px;text-align:center">
<p>Photo credits needs internet.</p><p><a href="/">Back to the map</a></p>
"""
