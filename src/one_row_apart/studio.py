"""The loopback-only HTTP entry point for One Row Apart Studio."""

import json
import sqlite3
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.resources import files
from threading import Thread
from urllib.parse import parse_qs

from .contract import export_contract
from .impact import branch_impact
from .impact_report import REPORT_POLICY, impact_error, render_impact, render_receipt
from .owner_response import RESPONSE_BYTES, attach_responses, replay_response
from .reader import InputError
from .room import ROOM_BYTES, load_room, review_record, review_room, room_file
from .suite import publish_suite
from .workspace import compare_draft, draft_columns, load_workspace, prepare_draft

MAX_BODY = 1024 * 1024
ASSETS = {"/": ("index.html", "text/html; charset=utf-8"),
          "/studio.css": ("studio.css", "text/css; charset=utf-8"),
          "/room.js": ("room.js", "text/javascript; charset=utf-8"),
          "/signoff.js": ("signoff.js", "text/javascript; charset=utf-8"),
          "/studio.js": ("studio.js", "text/javascript; charset=utf-8")}
RECORD_ACTIONS = {"/api/room/save", "/api/room/open", "/api/record", "/api/export", "/api/suite"}
ACTIONS = {"/api/run", "/api/find", "/api/minimize", "/api/branch"} | RECORD_ACTIONS
STUDIO_POLICY = ("default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; "
                 "base-uri 'none'; form-action 'self'")


def impact_for(args):
    base = args.get("base", [""])[0]
    if not base:
        raise InputError("Enter the base branch or commit.")
    return branch_impact(base, args.get("head", ["HEAD"])[0], args.get("suite"))


class StudioHandler(BaseHTTPRequestHandler):
    server_version = "OneRowApartStudio"

    def log_message(self, fmt, *args):
        pass  # Keep the launch URL visible in the terminal.

    def send(self, status, body, content_type, *, attachment=None, policy=STUDIO_POLICY):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", policy + "; frame-ancestors 'none'")
        if attachment:
            self.send_header("Content-Disposition", f'attachment; filename="{attachment}"')
        self.end_headers()
        self.wfile.write(body)

    def send_json(self, status, data):
        self.send(status, json.dumps(data, allow_nan=False).encode(), "application/json")

    def local_request(self):
        port = self.server.server_port
        hosts = {f"127.0.0.1:{port}", f"localhost:{port}"}
        if port == 80:
            hosts.update(("127.0.0.1", "localhost"))
        host = self.headers.get("Host")
        origin = self.headers.get("Origin")
        if host in hosts and (origin is None or origin == f"http://{host}"):
            return True
        self.send_json(403, {"error": "Use the Studio URL printed in the terminal."})
        return False

    def do_GET(self):
        if not self.local_request():
            return
        path, _, query = self.path.partition("?")
        if self.path == "/impact/example":
            sample = files("one_row_apart").joinpath("studio_assets/branch-impact-example.html")
            self.send(200, sample.read_bytes(), "text/html; charset=utf-8", policy=REPORT_POLICY)
        elif path == "/impact":
            self.impact_page(query)
        elif self.path == "/api/workspace":
            self.send_json(200, self.server.workspace)
        elif self.path in ASSETS:
            name, mime = ASSETS[self.path]
            self.send(200, files("one_row_apart").joinpath("studio_assets", name).read_bytes(), mime)
        elif self.path == "/favicon.ico":
            self.send(204, b"", "image/x-icon")
        else:
            self.send_json(404, {"error": "Unknown Studio resource."})

    def impact_page(self, query):
        try:
            args = parse_qs(query, keep_blank_values=True)
            report = impact_for(args)
            attachment = "impact.html" if args.get("download") == ["1"] else None
            self.send(200, render_impact(report), "text/html; charset=utf-8",
                      attachment=attachment, policy=REPORT_POLICY)
        except (ValueError, OSError, sqlite3.Error) as exc:
            self.send(400, impact_error(str(exc)), "text/html; charset=utf-8", policy=REPORT_POLICY)

    def do_POST(self):
        if not self.local_request():
            return
        path, _, query = self.path.partition("?")
        owner_reply = path == "/api/owner-response"
        if self.path not in ACTIONS and not owner_reply:
            self.send_json(404, {"error": "Unknown Studio action."})
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(415, {"error": "Send a JSON comparison."})
            return
        data = None
        try:
            length = int(self.headers.get("Content-Length", ""))
            limit = ROOM_BYTES if self.path in RECORD_ACTIONS else MAX_BODY
            if owner_reply:
                limit = RESPONSE_BYTES
            if not 0 < length <= limit:
                self.send_json(413, {"error": f"The request must fit in {limit // (1024 * 1024)} MiB."})
                return
            data = json.loads(self.rfile.read(length).decode("utf-8"))
            if owner_reply:
                receipt = replay_response(data)
                if query:
                    report = impact_for(parse_qs(query, keep_blank_values=True))
                    attach_responses(report, [("Owner response", receipt)])
                    name, html = "reviewed-impact.html", render_impact(report)
                else:
                    name, html = "owner-receipt.html", render_receipt(receipt)
                self.send(200, html, "text/html; charset=utf-8", attachment=name, policy=REPORT_POLICY)
                return
            if self.path == "/api/room/save":
                self.send(200, room_file(data), "application/json", attachment="review-room.json")
                return
            if self.path == "/api/room/open":
                self.send_json(200, review_room(data, opening=True))
                return
            if self.path == "/api/record":
                self.send_json(200, review_record(data, capture=True))
                return
            if self.path == "/api/suite":
                self.send(200, publish_suite(data), "application/json", attachment="metric-suite.json")
                return
            if self.path == "/api/branch":
                if not isinstance(data, dict) or not all(
                    isinstance(data.get(key), str) for key in ("base", "head", "schema")
                ):
                    raise InputError("Supply a base ref, head ref and committed schema path.")
                self.send_json(200, load_workspace(data["base"], data["head"], data["schema"]))
                return
            problem = prepare_draft(data)
            if self.path == "/api/export":
                self.send(200, export_contract(problem, data), "application/zip",
                          attachment="sql-contract.zip")
            else:
                reply = compare_draft(self.path.rsplit("/", 1)[1], problem, data)
                self.send_json(200, reply)
        except (ValueError, OSError, sqlite3.Error, RecursionError) as exc:
            reply = {"error": str(exc)}
            if self.path == "/api/run" and isinstance(data, dict) and isinstance(data.get("schema"), str):
                reply["tables"] = draft_columns(data["schema"])
            self.send_json(400, reply)


def studio_server(workspace, port=0):
    if not 0 <= port <= 65535:
        raise InputError("--port must be between 0 and 65535")
    server = ThreadingHTTPServer(("127.0.0.1", port), StudioHandler)
    server.workspace = workspace
    return server


def serve(base, head, schema, port, *, open_browser, room=None):
    if room is not None and any(value is not None for value in (base, head, schema)):
        raise InputError("Open either --room FILE or a branch with --base and --schema.")
    workspace = load_room(room) if room is not None else load_workspace(base, head, schema)
    with studio_server(workspace, port) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print(f"One Row Apart Studio · {url}\nPress Ctrl+C to stop.", flush=True)
        if open_browser:
            Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0
