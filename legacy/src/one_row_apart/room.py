"""Read and write portable review rooms and replay their recorded evidence."""

import json
import sqlite3

from .contract import decision_details
from .offline import MAX_FIXTURES
from .reader import InputError
from .workspace import checked_cells, compare_draft, draft_columns, prepare_draft

FORMAT = "one-row-apart.room"
VERSION = 1
ROOM_BYTES = 8 * 1024 * 1024
MAX_ENTRIES = 256  # Comparisons and their records share one replay budget.
BRANCH_FIELDS = ("base", "head", "ancestor", "tip", "schema_path")


def text_fields(data, *names):
    if not isinstance(data, dict) or not all(isinstance(data.get(key), str) for key in names):
        raise InputError(f"Expected text for {', '.join(names)}.")
    return {key: data[key] for key in names}


def snapshot(data, *, opening=False):
    draft = text_fields(data, "schema", "a", "b")
    if "cells" in data:
        draft["cells"] = checked_cells(data["cells"])
    if "miss" in data:
        tried = data["miss"]
        if type(tried) is not int or not 1 <= tried <= MAX_FIXTURES:
            raise InputError("Invalid fixture count for a recorded search miss.")
        draft["miss"] = tried
    if "error" in data:
        draft.update(text_fields(data, "error"))
    if "evidence" in data:
        if "cells" not in draft or "error" in draft:
            raise InputError("Recorded results require a fixture and a completed comparison.")
        replay = compare_draft("run", prepare_draft(draft), draft)
        if replay["evidence"] != data["evidence"]:
            raise InputError("The saved evidence does not reproduce on its SQL and fixture.")
        draft["evidence"] = replay["evidence"]
        if opening:
            draft["tables"] = replay["tables"]
    elif opening and ("cells" in draft or "miss" in draft):
        draft["tables"] = draft_columns(draft["schema"])
    return draft


def review_record(data, *, capture=False):
    record = text_fields(data, "kind")
    proof = snapshot(data.get("snapshot"))
    if "cells" not in proof:
        raise InputError("A review record must include the fixture it refers to.")
    if record["kind"] == "decision":
        record.update(decision_details(data))
        if not proof.get("evidence", {}).get("different"):
            raise InputError("A decision requires a verified difference.")
    elif record["kind"] == "question":
        record.update(text_fields(data, "text", "answer"))
        if not record["text"].strip():
            raise InputError("Enter the question for the next reviewer.")
        if capture and "evidence" not in proof and "error" not in proof:
            # A reviewer can ask while the editor's debounced run is still pending.
            try:
                proof["evidence"] = compare_draft("run", prepare_draft(proof), proof)["evidence"]
            except (ValueError, sqlite3.Error) as exc:
                proof["error"] = str(exc)
    else:
        raise InputError("Unknown kind of review record.")
    return {**record, "snapshot": proof}


def room_item(data, *, opening):
    item = text_fields(data, "title")
    for key in ("path", "old_path"):
        if key in data:
            item.update(text_fields(data, key))
    if data.get("scratch") is True:
        item["scratch"] = True
    records = data["records"]
    if "status" in data or "detail" in data:
        item.update(text_fields(data, "status", "detail"))
        if item["status"] not in ("Skipped", "Error") or not item["detail"] or records:
            raise InputError("An unavailable comparison needs a reason and cannot have records.")
    else:
        item.update(snapshot(data, opening=opening))
    item["records"] = []
    for index, record in enumerate(records, 1):
        try:
            item["records"].append(review_record(record))
        except (ValueError, sqlite3.Error) as exc:
            raise InputError(f"Record {index}: {exc}") from exc
    return item


def review_room(data, *, opening=False):
    if not isinstance(data, dict) or data.get("format") != FORMAT:
        raise InputError("Choose a One Row Apart review room.")
    if type(data.get("version")) is not int or data["version"] != VERSION:
        raise InputError("This review room version is unsupported.")
    room = {"format": FORMAT, "version": VERSION, **text_fields(data, "name")}
    if not room["name"].strip():
        raise InputError("Give this review room a name.")
    room["handoff"] = text_fields(data.get("handoff"), "to", "note")
    if any(key in data for key in BRANCH_FIELDS):
        room.update(text_fields(data, *BRANCH_FIELDS))
    items = data.get("items")
    if not isinstance(items, list) or not all(
        isinstance(item, dict) and isinstance(item.get("records"), list) for item in items
    ):
        raise InputError("Expected a list of comparisons with their review records.")
    if len(items) + sum(len(item["records"]) for item in items) > MAX_ENTRIES:
        raise InputError(f"A room holds up to {MAX_ENTRIES} comparisons and records combined.")
    selected = data.get("selected")
    if items and (type(selected) is not int or not 0 <= selected < len(items)):
        raise InputError("Choose a comparison in this room to resume.")
    if not items and selected is not None:
        raise InputError("An empty room has no comparison to resume.")
    room.update(selected=selected, items=[])
    for index, item in enumerate(items, 1):
        try:
            room["items"].append(room_item(item, opening=opening))
        except (ValueError, sqlite3.Error) as exc:
            raise InputError(f"Comparison {index} ({item.get('title', '')}): {exc}") from exc
    return room


def room_file(data):
    # Git paths can contain bytes represented by surrogate escapes in Python.
    document = json.dumps(review_room(data), ensure_ascii=False, indent=2) + "\n"
    payload = document.encode("utf-8", "backslashreplace")
    if len(payload) > ROOM_BYTES:
        raise InputError("A saved room must fit in 8 MiB.")
    return payload


def load_room(path):
    with path.open("rb") as source:
        raw = source.read(ROOM_BYTES + 1)
    if len(raw) > ROOM_BYTES:
        raise InputError("A saved room must fit in 8 MiB.")
    try:
        return review_room(json.loads(raw.decode("utf-8")), opening=True)
    except RecursionError as exc:
        raise InputError("The room JSON is nested too deeply.") from exc
