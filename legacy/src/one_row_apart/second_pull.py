"""Take a saved two-ink edition to the printer using the bench's separation engine."""

import json
import math
import shutil
import subprocess
from pathlib import Path

from .local_print import render_pdf, write_atomic


RUN_LIMIT = 32 * 1024 * 1024
PACKAGE_LIMIT = 33 * 1024 * 1024
REISSUE_LIMIT = RUN_LIMIT + PACKAGE_LIMIT


def registration_report(readings: Path | None, *, back: bool = False) -> int:
    node = shutil.which("node")
    if node is None:
        raise ValueError("The register command needs Node.js 18+. Open one-row-apart press to measure a pull in the browser.")
    payload = b""
    if readings is not None:
        with readings.open("rb") as source:
            payload = source.read(64 * 1024 + 1)
        if not payload or len(payload) > 64 * 1024:
            raise ValueError("Choose a nonempty scan readings file of at most 64 KiB.")
    script = Path(__file__).with_name("second_pull_assets") / "register.cjs"
    args = [node, str(script)]
    if back:
        args.append("--back")
    result = subprocess.run(args, input=payload, capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip() or "Could not measure the test pull.")
    print(result.stdout.decode(), end="")
    return 0


def print_ink_strip(sheet: str, output: Path) -> int:
    node = shutil.which("node")
    if node is None:
        raise ValueError("The ink-strip command needs Node.js 18+. Open one-row-apart press to print the strip.")
    script = Path(__file__).with_name("second_pull_assets") / "render.cjs"
    render_pdf(node, script, json.dumps(sheet).encode(), output, "strip")
    print(f"Second Pull · Ink strip masters\nStrip PDF  {output}")
    return 0


def _read_input(path: Path, output: Path | None, key: str, limit: int, description: str):
    if output is not None and path.resolve() == output.resolve():
        raise ValueError(f"Choose an output path different from the input {key}.")
    with path.open("rb") as source:
        data = source.read(limit + 1)
    if not data or len(data) > limit:
        raise ValueError(f"Choose a nonempty {description}.")
    try:
        return json.loads(data)
    except (ValueError, RecursionError) as exc:
        raise ValueError(f"Open a readable Second Pull {key}.") from exc


def _press_source(path: Path, output: Path | None, *, sheet: bool = False):
    if path.suffix.lower() == ".pullpack":
        return _read_input(path, output, "package", PACKAGE_LIMIT, "shop package of at most 33 MiB")
    if sheet and path.suffix.lower() != ".pullrun":
        return _read_input(path, output, "sheet", 5 * 1024 * 1024, "press sheet of at most 5 MiB")
    return _read_input(path, output, "run", REISSUE_LIMIT, "press run and reference of at most 65 MiB")


def print_press_sheet(sources: list[Path], output: Path, *, sheet: str | None = None,
                      gutter: float | None = None, margins: list[float] | None = None,
                      back: bool = False, turn: str | None = None, back_ink: int | None = None,
                      credits: list[str] | None = None, cut_ticket: bool = False,
                      front_trim: list[float] | None = None) -> int:
    node = shutil.which("node")
    if node is None:
        raise ValueError("The press-sheet command needs Node.js 18+. Open one-row-apart press to lay out a sheet.")
    if len(sources) > 2:
        raise ValueError("Give two .pull fronts in top-to-bottom order, one .pullsheet or one .pullrun.")
    request = {"back": back, "cutTicket": cut_ticket}
    if front_trim is not None:
        if not cut_ticket or not all(math.isfinite(mm) for mm in front_trim):
            raise ValueError("Use --front-trim LEFT TOP with --cut-ticket and give two finite distances in mm.")
        request["frontTrim"] = dict(zip(("x", "y"), front_trim, strict=True))
    for key, value in (("turn", turn), ("ink", back_ink), ("credits", credits)):
        if value is not None:
            if not back:
                raise ValueError("Use --back to print with a sheet turn, back ink or custom credits.")
            request[key] = value
    if len(sources) == 1:
        request["saved"] = _press_source(sources[0], output, sheet=True)
    elif sources:
        request["editions"] = [_read_input(path, output, "edition", 2 * 1024 * 1024, "edition of at most 2 MiB")
                               for path in sources]
    if sheet is not None:
        request["sheet"] = sheet
    if gutter is not None:
        if not math.isfinite(gutter):
            raise ValueError("Give a finite gutter in millimetres.")
        request["gutter"] = gutter
    if margins is not None:
        if not all(math.isfinite(mm) for mm in margins):
            raise ValueError("Give four finite printable margins in millimetres.")
        request["margins"] = dict(zip(("top", "right", "bottom", "left"), margins, strict=True))
    script = Path(__file__).with_name("second_pull_assets") / "render.cjs"
    render_pdf(node, script, json.dumps(request).encode(), output, "press-sheet")
    if cut_ticket:
        print(f"Second Pull · Cut ticket\n{'Backs' if back else 'Fronts'} up · six cuts\nCut ticket  {output}")
    elif back:
        print(f"Second Pull · One-ink postcard backs\nBack master  {output}")
    else:
        print(f"Second Pull · Two fronts on one sheet\nDrum masters  {output}")
    return 0


def _run_command(request: dict, output: Path | None, label: str) -> int:
    node = shutil.which("node")
    if node is None:
        raise ValueError("This command needs Node.js 18+. Open one-row-apart press to work at the table.")
    script = Path(__file__).with_name("second_pull_assets") / "press-run.cjs"
    result = subprocess.run([node, str(script)], input=json.dumps(request).encode(), capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip() or "Could not read the press run.")
    response = json.loads(result.stdout)
    if output is not None:
        write_atomic(output, response["file"].encode())
    print(response["report"])
    if output is not None:
        print(f"{label}  {output}")
    return 0


def press_pack(source: Path | None, output: Path, reference_batch: int | None) -> int:
    request = {"pack": True}
    if source is not None:
        request["source"] = _press_source(source, output)
    if reference_batch is not None:
        request["referenceBatch"] = reference_batch
    return _run_command(request, output, "Saved package")


def press_run(source: Path | None, output: Path | None, order: int | None,
              record: list[str] | None, note: str | None, *, sample_inspection: bool = False,
              decisions: list[str] | None = None, recipe: Path | None = None) -> int:
    if (order is not None or record or decisions) and output is None:
        raise ValueError("Give --out FILE.pullrun to save the new counts.")
    if note is not None and not record:
        raise ValueError("Use --record to leave a shift note with a batch.")
    if sample_inspection and order is not None:
        raise ValueError("The inspection sample already has an order for 20 of each card.")
    request = {"save": output is not None, "sampleInspection": sample_inspection}
    if recipe is not None:
        if order is None or source is None:
            raise ValueError("Use --recipe with a shop package and --order to start a reissue.")
        request["recipe"] = _read_input(recipe, output, "recipe", 8192, "ink recipe of at most 8 KiB")
    if decisions is not None:
        if len(decisions) != 2 or any(choice not in ("keep", "reject") for choice in decisions):
            raise ValueError("Choose keep or reject for the top card and the bottom card.")
        request["keep"] = [choice == "keep" for choice in decisions]
    if order is not None:
        request["order"] = order
    if source is not None:
        request["source"] = _press_source(source, output, sheet=order is not None)
    if record:
        try:
            good, spoiled = int(record[1]), int(record[2])
        except ValueError as exc:
            raise ValueError("Give whole numbers for the good and spoiled sheet counts.") from exc
        request["batch"] = {"pass": record[0], "good": good, "spoiled": spoiled}
        if note:
            request["batch"]["note"] = note
    return _run_command(request, output, "Saved run")


def print_plates(edition: Path | None, output: Path, recipe: Path | None = None, *,
                 screen: str | None = None, proof_strip: bool = False, crop: list[int] | None = None,
                 sample: str | None = None, trap: list[float] | None = None, trap_ink: int | None = None) -> int:
    command = "proof-strip" if proof_strip else "plates"
    node = shutil.which("node")
    if node is None:
        raise ValueError(f"The {command} command needs Node.js 18+. Open one-row-apart press to print from a browser.")
    request = {}
    for key, path, limit, description in [
        ("edition", edition, 2 * 1024 * 1024, "Second Pull edition of at most 2 MiB"),
        ("recipe", recipe, 8192, "ink recipe of at most 8 KiB"),
    ]:
        if path is not None:
            request[key] = _read_input(path, output, key, limit, description)
    if screen is not None:
        request["screen"] = screen
    if crop is not None:
        request["crop"] = {"x": crop[0], "y": crop[1]}
    if sample is not None:
        request["sample"] = sample
    if trap is not None:
        x, y, width = trap
        if not all(math.isfinite(mm) for mm in trap):
            raise ValueError("Give three finite distances in millimetres for --trap X Y WIDTH.")
        request["trap"] = {"x": x, "y": y, "width": width, "ink": trap_ink if trap_ink is not None else 1}
    elif trap_ink is not None:
        raise ValueError("Give --trap X Y WIDTH to choose the seam for --trap-ink.")
    script = Path(__file__).with_name("second_pull_assets") / "render.cjs"
    render_pdf(node, script, json.dumps(request).encode(), output, command)
    if proof_strip:
        print(f"Second Pull · Three halftone trials\nProof strip PDF  {output}")
    else:
        print(f"Second Pull · Two single-ink masters\nPlate PDF  {output}")
    return 0
