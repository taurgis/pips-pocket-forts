#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Serve an immutable production-dist snapshot + proof assets for the audio proof,
and accept PUT uploads of proof artifacts (WAV/WebM) from the browser page.

Usage:
  python3 tools/audio-proof/serve.py --root /tmp/pip-audio-proof --port 8137 \
      --upload-dir /tmp/pip-audio-proof/artifacts

The root directory must contain:
  dist/   — an immutable copy of the production build (npm run build output)
  proof/  — proof.js (injected into the page via agent-browser eval --stdin)
Uploads arrive as PUT /upload/<filename> and are written to --upload-dir.
Stdlib only.
"""
import argparse
import http.server
import json
import pathlib
import socketserver
import urllib.parse


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, root, upload_dir, **kwargs):
        self.root = pathlib.Path(root)
        self.upload_dir = pathlib.Path(upload_dir)
        super().__init__(*args, directory=str(self.root), **kwargs)

    def do_PUT(self):
        name = pathlib.PurePosixPath(urllib.parse.urlparse(self.path).path).name
        if not name or name.startswith(".") or "/" in name or "\\" in name:
            self.send_error(400, "bad upload name")
            return
        length = int(self.headers.get("Content-Length", 0))
        data = self.rfile.read(length)
        self.upload_dir.mkdir(parents=True, exist_ok=True)
        target = self.upload_dir / name
        target.write_bytes(data)
        body = json.dumps({"ok": True, "name": name, "bytes": len(data)}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):  # keep the proof log quiet
        pass


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True)
    parser.add_argument("--port", type=int, default=8137)
    parser.add_argument("--upload-dir", required=True)
    args = parser.parse_args()
    root = pathlib.Path(args.root).resolve()
    upload_dir = pathlib.Path(args.upload_dir).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)

    def handler(*a, **kw):
        return Handler(*a, root=root, upload_dir=upload_dir, **kw)

    with Server(("127.0.0.1", args.port), handler) as httpd:
        print(f"serving {root} on http://127.0.0.1:{args.port} (uploads -> {upload_dir})", flush=True)
        httpd.serve_forever()


if __name__ == "__main__":
    main()
