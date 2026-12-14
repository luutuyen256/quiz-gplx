#!/usr/bin/env python3
"""Loopback smoke tests for the classic GPLX bridge.

The test server serves only the bridge fixture and explicitly denies supabase.txt.
Run with: uv run --with playwright python tests/bridge_browser.py
"""
from __future__ import annotations

import http.server
import os
import pathlib
import threading
import urllib.parse
from contextlib import contextmanager

ROOT = pathlib.Path(__file__).resolve().parents[1]
ENGINE = r'''
const calls = [];
globalThis.__bridgeCalls = calls;
let subscriber = null;
export const app = {
  ready: Promise.resolve(),
  state: () => ({ user: location.search.includes("scope=account") ? { id: "account" } : null, device: "fixture", sourceId: "fixture", status: "ready", pending: false, doc: {}, guestDoc: {}, conflicts: [], configured: false }),
  subscribe: (fn) => { subscriber = fn; return () => { subscriber = null; }; },
  mark: async (...args) => calls.push(["mark", ...args]),
  saveSet: async (...args) => calls.push(["saveSet", ...args]),
  record: async (...args) => calls.push(["record", ...args])
};
'''
FIXTURE = r'''<!doctype html><meta charset="utf-8">
<script>
localStorage.clear();
const scope = new URLSearchParams(location.search).get("scope") || "guest";
localStorage.setItem("gplx-v2-scope", scope);
localStorage.setItem("gplx-quiz-v1", JSON.stringify({order:[99]}));
</script>
<script src="/sync/bridge.js"></script>
'''


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):  # noqa: N802 - stdlib API
        path = urllib.parse.urlsplit(self.path).path
        if path == "/sync/engine.mjs":
            body = ENGINE.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/fixture.html":
            body = FIXTURE.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path == "/supabase.txt":
            self.send_error(404, "Not Found")
            return
        return super().do_GET()

    def log_message(self, *_args):
        pass


@contextmanager
def server():
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    httpd.RequestHandlerClass.directory = str(ROOT)
    # SimpleHTTPRequestHandler reads cwd for relative paths; keep the process in
    # the repo only for the duration of this test server's requests.
    old = pathlib.Path.cwd()
    import os
    os.chdir(ROOT)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{httpd.server_port}"
    finally:
        httpd.shutdown()
        thread.join(timeout=2)
        os.chdir(old)


def static_checks():
    bridge = (ROOT / "sync" / "bridge.js").read_text(encoding="utf-8")
    assert 'new URL("./engine.mjs", script.src)' in bridge
    assert 'gplx-v2:" + scope + ":" + key' in bridge
    assert 'global.localStorage.getItem(key)' in bridge
    for name in ("quiz.html", "quiz-visual.html", "exam-customize.html", "flashcards.html"):
        text = (ROOT / name).read_text(encoding="utf-8")
        assert '<script src="./sync/bridge.js"></script>' in text, name
        assert "localStorage" not in text, name
    assert "supabase.txt" not in (ROOT / "sync" / "bridge.js").read_text(encoding="utf-8")


def browser_checks(base):
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        candidates = []
        if os.environ.get("PLAYWRIGHT_CHROMIUM"):
            candidates.append(pathlib.Path(os.environ["PLAYWRIGHT_CHROMIUM"]))
        local_app_data = pathlib.Path(os.environ.get("LOCALAPPDATA", ""))
        if local_app_data:
            candidates.extend(sorted((local_app_data / "ms-playwright").glob("chromium-*/chrome-win64/chrome.exe")))
        executable = next((str(path) for path in candidates if path.is_file()), None)
        browser = p.chromium.launch(headless=True, executable_path=executable)
        context = browser.new_context()
        page = context.new_page()
        page.goto(base + "/fixture.html?scope=guest", wait_until="load")
        result = page.evaluate(
            """
            async () => {
              const legacy = GPLX.getItem('gplx-quiz-v1');
              GPLX.setItem('gplx-selected-ids', '[1,2]');
              GPLX.setItem('gplx-flashcards-v1', JSON.stringify({learned:{2:1}}));
              GPLX.setItem('gplx-custom-exam-v1', JSON.stringify({selectedIds:[3,4]}));
              GPLX.setItem('gplx-quiz-v1', JSON.stringify({order:[1],answers:{1:2},idx:0,submitted:false,retry:false,parentId:null}));
              await GPLX.ready;
              return {
                legacy,
                selected: GPLX.getItem('gplx-selected-ids'),
                namespaced: localStorage.getItem('gplx-v2:guest:gplx-selected-ids'),
                tombstoneBefore: GPLX.getItem('gplx-quiz-v1'),
                calls: globalThis.__bridgeCalls
              };
            }
            """
        )
        assert result["legacy"] == '{"order":[99]}'
        assert result["selected"] == "[1,2]"
        assert result["namespaced"] == "[1,2]"
        assert any(call[0] == "mark" and call[1] == "selected" and call[2] == 1 and call[3] is True for call in result["calls"])
        assert any(call[0] == "saveSet" and call[1] == [3, 4] for call in result["calls"])
        assert any(call[0] == "record" and call[1]["id"] for call in result["calls"])

        page.evaluate("GPLX.removeItem('gplx-quiz-v1')")
        assert page.evaluate("GPLX.getItem('gplx-quiz-v1')") == "null"

        account_context = browser.new_context()
        page2 = account_context.new_page()
        page2.goto(base + "/fixture.html?scope=account", wait_until="load")
        account_value = page2.evaluate("GPLX.getItem('gplx-quiz-v1')")
        assert account_value is None, account_value
        assert page2.evaluate("GPLX.getScope()") == "account"
        assert page2.evaluate("fetch('/supabase.txt').then(r => r.status)") == 404
        account_context.close()
        browser.close()


def main():
    static_checks()
    try:
        import playwright  # noqa: F401
    except ImportError:
        print("static bridge checks: PASS")
        print("browser checks: SKIP (install with uv run --with playwright)")
        return
    with server() as base:
        browser_checks(base)
    print("static bridge checks: PASS")
    print("browser checks: PASS")


if __name__ == "__main__":
    main()
