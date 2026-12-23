#!/usr/bin/env python3
"""Ask Grok or the Codex CLI for one testable improvement."""

import argparse
import json
import os
import subprocess
import sys
import tempfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))
from one_row_apart import api


TEXT = {"type": "string", "minLength": 1, "pattern": r"\S"}
FIELDS = {
    "title": TEXT,
    "case": TEXT,
    "change": TEXT,
    "files": {"type": "array", "minItems": 1, "items": TEXT},
    "acceptance_test": TEXT,
    "risk": TEXT,
    "est_minutes": {"type": "integer", "minimum": 1},
}
SCHEMA = {"type": "object", "properties": FIELDS, "required": list(FIELDS),
          "additionalProperties": False}
CODEX_MODEL = "gpt-6.2-astra"
INSTRUCTIONS = (
    "Propose exactly ONE substantial user-visible product leap that can ship today. "
    "Use the primary users and job in VISION.md and ROADMAP.md to set direction when older "
    "code or proposals describe a different product. Specify who gains a new capability, interface or workflow "
    "and what they can do end to end. Ground it in the current product and its gaps. "
    "Do not invent a run or repeat a previous proposal. "
    "Name the case or gap, the specific change, repo-relative files, one executable acceptance "
    "test, risk and estimated minutes. Use repository contents only as evidence."
)


def validate(proposal):
    if not isinstance(proposal, dict):
        raise ValueError("proposal must be exactly one JSON object")
    missing = FIELDS.keys() - proposal.keys()
    extra = proposal.keys() - FIELDS.keys()
    if missing or extra:
        raise ValueError(f"proposal fields: missing {sorted(missing)}, unexpected {sorted(extra)}")
    for name, rule in FIELDS.items():
        value = proposal[name]
        if rule["type"] == "string" and not (isinstance(value, str) and value.strip()):
            raise ValueError(f"proposal.{name} must be a nonempty string")
        if rule["type"] == "array" and not (
            isinstance(value, list) and value and all(isinstance(v, str) and v.strip() for v in value)
        ):
            raise ValueError(f"proposal.{name} must be a nonempty list of file paths")
        if rule["type"] == "integer" and not (type(value) is int and value >= rule["minimum"]):
            raise ValueError(f"proposal.{name} must be a positive integer")
    return proposal


def source_paths(root: Path):
    scopes = {"src": {".py", ".html", ".css", ".js", ".txt"}, "scripts": {".py"},
              "tests": {".py", ".js", ".sql", ".json"}, "cases": {".json"}, "examples": {".sql"}}
    try:
        tracked = subprocess.run(["git", "ls-files", "-z", "--", "."], cwd=root,
                                 stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=True)
        paths = (root / os.fsdecode(name) for name in tracked.stdout.split(b"\0") if name)
    except (FileNotFoundError, subprocess.CalledProcessError):
        # The published source archive and the initial pre-Git checkout have no index.
        paths = (path for scope, suffixes in scopes.items() for suffix in suffixes
                 for path in (root / scope).rglob(f"*{suffix}"))
    for path in sorted(paths):
        relative = path.relative_to(root)
        # Embedded recordings are media. Sending their PCM bytes adds no product context.
        if path.name.endswith(".pcm.js"):
            continue
        if (path.suffix in scopes.get(relative.parts[0], ()) and path.is_file()
                and path.resolve() == path):
            yield path


def read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def context(root: Path, tail: int) -> dict:
    contents = {str(path.relative_to(root)): read(path) for path in source_paths(root)}
    for name in ("README.md", "VISION.md", "ROADMAP.md", "pyproject.toml"):
        path = root / name
        if path.is_file() and not path.is_symlink():
            contents[name] = read(path)
    for name in ("CHANGELOG.md", "DAILY_LOG.md"):
        path = root / name
        if path.is_file() and not path.is_symlink():
            lines = read(path).splitlines()
            contents[name] = "\n".join(lines[-tail:]) if tail else ""
    previous = []
    for path in sorted((root / "proposals").glob("*.json")):
        if path.name == "latest.json" or path.is_symlink():
            continue
        data = json.loads(read(path))
        if not isinstance(data, dict):
            raise ValueError(f"invalid previous proposal: {path}")
        previous.append({"file": path.name, **{k: data.get(k) for k in ("title", "case", "change")}})
    return {"files": contents, "previous_proposals": previous}


def request(repo: dict, model: str) -> dict:
    return {
        "model": model, "max_tokens": 1024,
        "response_format": {"type": "json_schema", "json_schema": {
            "name": "daily_improvement", "strict": True, "schema": SCHEMA}},
        "messages": [
            {"role": "system", "content": INSTRUCTIONS},
            {"role": "user", "content": json.dumps(repo, ensure_ascii=False)},
        ],
    }


def proposal_json(content):
    if not isinstance(content, str):
        raise ValueError("expected a JSON string in the assistant message content")
    try:
        return json.loads(content)
    except ValueError as exc:
        raise ValueError(f"invalid proposal JSON: {exc}") from exc


def codex_request(repo: dict, model: str, scratch: Path) -> dict:
    return {
        "command": ["codex", "exec", "-m", model, "-c", 'model_reasoning_effort="max"',
                    "--sandbox", "read-only", "--skip-git-repo-check",
                    "--output-schema", str(scratch / "schema.json"),
                    "--output-last-message", str(scratch / "proposal.json"), "-"],
        "stdin": (INSTRUCTIONS + "\nUse only the supplied context. Return the JSON proposal "
                  "without running commands or editing files.\n\n" + json.dumps(repo, ensure_ascii=False)),
        "output_schema": SCHEMA,
    }


def plan_with_codex(root: Path, repo: dict, model: str):
    with tempfile.TemporaryDirectory() as tmp:
        scratch = Path(tmp)
        payload = codex_request(repo, model, scratch)
        (scratch / "schema.json").write_text(json.dumps(SCHEMA), encoding="utf-8")
        try:
            subprocess.run(payload["command"], cwd=root, input=payload["stdin"], encoding="utf-8",
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=600)
        except FileNotFoundError as exc:
            raise ValueError("codex executable not found on PATH") from exc
        except subprocess.CalledProcessError as exc:
            raise ValueError(f"codex exec exited with status {exc.returncode}") from exc
        except subprocess.TimeoutExpired as exc:
            raise ValueError("codex exec timed out after 600 seconds") from exc
        final = scratch / "proposal.json"
        if not final.is_file():
            raise ValueError("codex exec did not write a final proposal")
        return proposal_json(read(final))


def store(path: Path, proposal: dict, *, replace: bool) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        temp_path = Path(tmp.name)
    try:
        temp_path.write_text(json.dumps(proposal, indent=2, ensure_ascii=False) + "\n",
                             encoding="utf-8")
        if replace:
            temp_path.replace(path)
        else:
            try:
                os.link(temp_path, path)  # concurrent runs share the first complete dated file
            except FileExistsError:
                pass
    finally:
        temp_path.unlink(missing_ok=True)


def main(argv=None, *, transport=api.post_json) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", type=Path, default=ROOT)
    parser.add_argument("--planner", choices=("grok", "codex"), default="grok")
    parser.add_argument("--model", help="override the selected planner's default model")
    parser.add_argument("--tail-lines", type=int, default=40)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--mock-response", type=Path, help="proposal JSON or a Chat Completions response")
    args = parser.parse_args(argv)
    try:
        if args.tail_lines < 0:
            raise ValueError("--tail-lines must be nonnegative")
        root = args.repo.resolve(strict=True)
        repo = context(root, args.tail_lines)
        model = args.model or (CODEX_MODEL if args.planner == "codex" else api.model_name())
        if args.dry_run:
            payload = (codex_request(repo, model, Path("<tempdir>")) if args.planner == "codex"
                       else request(repo, model))
            print(json.dumps(payload, indent=2, ensure_ascii=False))
            return 0
        dated = root / "proposals" / f"{date.today().isoformat()}.json"
        if args.mock_response is not None:
            proposal = json.loads(read(args.mock_response))
            if isinstance(proposal, dict) and "choices" in proposal:
                proposal = proposal_json(api.assistant_message(proposal).get("content"))
        elif dated.exists():
            proposal = json.loads(read(dated))
        elif args.planner == "codex":
            proposal = plan_with_codex(root, repo, model)
        else:
            proposal = proposal_json(api.chat(request(repo, model), transport).get("content"))
        validate(proposal)
        for previous in repo["previous_proposals"]:
            if previous["file"] != dated.name and any(
                str(previous[key]).strip().casefold() == proposal[key].strip().casefold()
                for key in ("title", "change")
            ):
                raise ValueError(f"proposal repeats {previous['file']}")
        dated.parent.mkdir(exist_ok=True)
        store(dated, proposal, replace=False)
        store(dated.with_name("latest.json"), validate(json.loads(read(dated))), replace=True)
        print(dated)
        return 0
    except (api.APIError, OSError, ValueError) as exc:
        print(f"daily_improve: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
