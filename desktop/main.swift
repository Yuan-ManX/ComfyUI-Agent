import AppKit
import WebKit

final class Studio: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate, WKDownloadDelegate {
    let home = URL(string: "http://127.0.0.1:4000")!
    let resources = Bundle.main.resourceURL!
    let testing = CommandLine.arguments.contains("--smoke-test")
    lazy var workspace = testing ? FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString) : FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("ComfyUI-Agent")
    var window: NSWindow!
    var view: WKWebView!
    var child: Process?
    var stopping = false

    func applicationDidFinishLaunching(_ note: Notification) {
        let menu = NSMenu()
        let main = menu.addItem(withTitle: "ComfyUI-Agent", action: nil, keyEquivalent: "")
        main.submenu = NSMenu()
        main.submenu?.addItem(withTitle: "打开数据目录", action: #selector(showData), keyEquivalent: "d").target = self
        main.submenu?.addItem(withTitle: "退出 ComfyUI-Agent", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let edit = menu.addItem(withTitle: "编辑", action: nil, keyEquivalent: "")
        edit.submenu = NSMenu(title: "编辑")
        for (label,action,key) in [("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
            edit.submenu?.addItem(withTitle:label,action:Selector(action),keyEquivalent:key)
        }
        NSApp.mainMenu = menu
        window = NSWindow(contentRect:NSRect(x:0,y:0,width:1360,height:860),
                          styleMask:[.titled,.closable,.miniaturizable,.resizable],backing:.buffered,defer:false)
        window.title = "ComfyUI-Agent"
        window.minSize = NSSize(width:720,height:520)
        window.center()
        window.isReleasedWhenClosed = false
        view = WKWebView()
        view.uiDelegate = self
        view.navigationDelegate = self
        window.contentView = view
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps:true)
        view.loadHTMLString("<body style='background:#161719;color:#eee;display:grid;place-items:center;font:16px system-ui'>ComfyUI-Agent · 正在启动工作台…</body>",baseURL:nil)
        if testing {
            DispatchQueue.main.asyncAfter(deadline:.now()+40){ NSApp.terminate(nil) }
        }
        probe(0)
    }
    @objc func showData() {
        NSWorkspace.shared.open(workspace.appendingPathComponent("data"))
    }
    func launch() throws {
        try FileManager.default.createDirectory(at:workspace,withIntermediateDirectories:true)
        let log = workspace.appendingPathComponent("studio.log")
        FileManager.default.createFile(atPath:log.path,contents:nil,attributes:[.posixPermissions:0o600])
        let output = try FileHandle(forWritingTo:log)
        let process = Process()
        process.executableURL = resources.appendingPathComponent("bin/node")
        process.arguments = [resources.appendingPathComponent("studio/scripts/start.mjs").path]
        process.currentDirectoryURL = workspace
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = resources.appendingPathComponent("bin").path + ":" + (env["PATH"] ?? "/usr/bin:/bin")
        env["WEB_HOST"] = "127.0.0.1"
        if testing { env["COMFY_MODE"] = "editor" }
        env.removeValue(forKey:"NODE_OPTIONS")
        process.environment = env
        process.standardOutput = output
        process.standardError = output
        try process.run()
        child = process
    }
    func probe(_ step:Int) {
        var req = URLRequest(url:home.appendingPathComponent("api/health"),timeoutInterval:1)
        req.cachePolicy = .reloadIgnoringLocalCacheData
        URLSession.shared.dataTask(with:req){ data, _, _ in
            DispatchQueue.main.async {
                guard !self.stopping else { return }
                if let data, let info = try? JSONSerialization.jsonObject(with:data) as? [String:Any], info["service"] as? String == "ComfyUI-Agent" {
                    self.view.load(URLRequest(url:self.home))
                    return
                }
                do {
                    if step == 0 { try self.launch() }
                    if step > 70 || self.child?.isRunning == false { throw CocoaError(.executableLoad) }
                    DispatchQueue.main.asyncAfter(deadline:.now()+0.4){ self.probe(step+1) }
                } catch {
                    if self.testing { NSApp.terminate(nil); return }
                    let alert = NSAlert()
                    alert.messageText = "工作台未能启动"
                    alert.informativeText = "请检查 4000 和 7000 端口，或查看应用数据目录的 studio.log。"
                    alert.runModal()
                    NSApp.terminate(nil)
                }
            }
        }.resume()
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication) -> Bool { true }
    func applicationWillTerminate(_ note:Notification) {
        stopping = true
        if let child, child.isRunning { child.terminate(); child.waitUntilExit() }
        if testing && child != nil { try? FileManager.default.removeItem(at:workspace) }
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        guard testing, webView.url?.host == home.host else { return }
        DispatchQueue.main.asyncAfter(deadline:.now()+2) {
            webView.evaluateJavaScript("!!document.querySelector('.workspace .compose')") { mounted, _ in
                if mounted as? Bool == true && self.child?.isRunning == true {
                    print("Desktop standalone smoke passed")
                }
                NSApp.terminate(nil)
            }
        }
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void) {
        let alert = NSAlert()
        alert.messageText = message
        alert.addButton(withTitle:"确认")
        alert.addButton(withTitle:"取消")
        completionHandler(alert.runModal() == .alertFirstButtonReturn)
    }
    func webView(_ webView:WKWebView,runOpenPanelWith parameters:WKOpenPanelParameters,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ([URL]?)->Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = parameters.allowsMultipleSelection
        panel.canChooseDirectories = parameters.allowsDirectories
        completionHandler(panel.runModal() == .OK ? panel.urls : nil)
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        guard let url = action.request.url else {decisionHandler(.cancel); return}
        if action.shouldPerformDownload {decisionHandler(.download);return}
        if action.targetFrame == nil {
            if ["http","https"].contains(url.scheme ?? "") {NSWorkspace.shared.open(url)}
            decisionHandler(.cancel)
            return
        }
        let local = url.scheme == "http" && url.host == home.host && url.port == home.port
        decisionHandler(action.targetFrame?.isMainFrame == true && !local && url.scheme != "about" ? .cancel : .allow)
    }
    func webView(_ webView:WKWebView,navigationAction:WKNavigationAction,didBecome download:WKDownload){download.delegate = self}
    func download(_ download:WKDownload,decideDestinationUsing response:URLResponse,suggestedFilename:String,completionHandler:@escaping(URL?)->Void){
        let panel = NSSavePanel()
        panel.nameFieldStringValue = (suggestedFilename as NSString).lastPathComponent
        completionHandler(panel.runModal() == .OK ? panel.url : nil)
    }
}
let app = NSApplication.shared
let studio = Studio()
app.setActivationPolicy(.regular)
app.delegate = studio
app.run()
