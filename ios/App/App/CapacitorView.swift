import WebKit
import SwiftUI
import Capacitor

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        RadarController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}

private final class RadarController: CAPBridgeViewController {
    // WebKit allows only one registration per scheme. Keep a second
    // Capacitor configuration for the wrapped handler and the same bridge.
    private var wrapped: WKWebViewConfiguration!

    override func webViewConfiguration(for config: InstanceConfiguration) -> WKWebViewConfiguration {
        wrapped = super.webViewConfiguration(for: config)
        return WKWebViewConfiguration()
    }

    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        let local = configuration.urlSchemeHandler(forURLScheme: "capacitor")!
        wrapped.userContentController = configuration.userContentController
        wrapped.setURLSchemeHandler(Assets(local), forURLScheme: "capacitor")
        defer { wrapped = nil }
        return super.webView(with: frame, configuration: wrapped)
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

@MainActor
private final class Assets: NSObject, WKURLSchemeHandler {
    private let local: WKURLSchemeHandler
    private let session: URLSession
    private var pending: [ObjectIdentifier: URLSessionDataTask] = [:]

    init(_ local: WKURLSchemeHandler) {
        self.local = local
        let config = URLSessionConfiguration.default
        config.httpCookieStorage = nil
        config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 5
        config.timeoutIntervalForResource = 10
        config.urlCache = URLCache(memoryCapacity: 8 << 20, diskCapacity: 100 << 20,
                                   diskPath: "TrainRadarAssets")
        session = URLSession(configuration: config, delegate: NoRedirect(), delegateQueue: nil)
        super.init()
    }

    deinit { session.invalidateAndCancel() }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url,
              url.path(percentEncoded: false).hasPrefix("/photos/") ||
              url.path(percentEncoded: false).hasPrefix("/earth/") else {
            local.webView(webView, start: task)
            return
        }
        guard let remote = assetTarget(task.request.httpMethod, url) else {
            finish(task, url, nil, nil)
            return
        }
        let id = ObjectIdentifier(task)
        let request = URLRequest(url: remote)
        let cache = session.configuration.urlCache
        // Keep WebKit calls on the main actor. A stopped task must never receive a callback.
        let complete: @MainActor @Sendable (URLResponse?, Data?) -> Void = { [weak self] response, data in
            guard let self, self.pending.removeValue(forKey: id) != nil else { return }
            self.finish(task, url, response, data)
        }
        let download = session.dataTask(with: request) { data, response, error in
            let failed = error != nil || (response as? HTTPURLResponse)?.statusCode ?? 0 >= 500
            let stale = failed ? cache?.cachedResponse(for: request) : nil
            DispatchQueue.main.async {
                complete(stale?.response ?? response, stale?.data ?? (error == nil ? data : nil))
            }
        }
        pending[id] = download
        download.resume()
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        if let download = pending.removeValue(forKey: ObjectIdentifier(task)) {
            download.cancel()
        } else {
            local.webView(webView, stop: task)
        }
    }

    private func finish(_ task: WKURLSchemeTask, _ url: URL, _ response: URLResponse?, _ data: Data?) {
        let ok = (response as? HTTPURLResponse)?.statusCode == 200 && data != nil
        let page = !ok && url.path == "/photos/credits.html"
        let headers = [
            "Content-Type": ok ? response?.mimeType ?? "application/octet-stream" : page ? "text/html" : "text/plain",
            "Content-Security-Policy": "script-src 'self'; object-src 'none'; base-uri 'none'"
        ]
        task.didReceive(HTTPURLResponse(url: url, statusCode: ok ? 200 : 504,
                                       httpVersion: nil, headerFields: headers)!)
        if ok, let data { task.didReceive(data) }
        if page { task.didReceive(Data(offlinePage.utf8)) }
        task.didFinish()
    }
}
