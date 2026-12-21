import Foundation

let origin = "capacitor://trainradar.co.in"
func target(_ path: String, method: String = "GET") -> String? {
    assetTarget(method, URL(string: origin + path)!)?.absoluteString
}

assert(target("/photos/credits.html") == "https://trainradar.co.in/photos/credits")
assert(target("/photos/credits.html#x") == "https://trainradar.co.in/photos/credits")
assert(offlinePage.contains("href=\"/\""))
assert(target("/earth/a/b.jpg?v=1.2") == "https://trainradar.co.in/earth/a/b.jpg?v=1.2")
assert(target("/photos/a", method: "POST") == nil)
for path in [".example/photos/a", "@example/photos/a", ":80/photos/a", "/other/a",
             "/photos/../a", "/photos/a/./b", "/photos/a//b", "/photos/%2Fa",
             "/earth/", "/earth/a?v=", "/earth/a?x=1", "/earth/a?v=1&x=2",
             "/earth/a?v=" + String(repeating: "a", count: 129)] {
    assert(target(path) == nil, path)
}
