"""Second Pull is a two-ink postcard press. Separate a picture, proof the overprint and make registered masters."""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

from . import api
from .atlas import cut
from .engine import Problem, evaluate
from .examples import DEMO_CASE, DEMO_ROWS, case_files, load_case
from .impact import branch_impact
from .impact_report import write_impact
from .local_page import open_page
from .mendboard import open_board as open_mendboard
from .offline import MAX_FIXTURES, search_offline
from .owner_response import ACTION_LABELS, attach_responses, display_response, load_response
from .reader import InputError, replay
from .review import review_branch
from .search import DEFAULT_TOKENS, MAX_ATTEMPTS, MAX_TOKENS, MISS, search, search_request
from .second_pull import press_pack, press_run, print_ink_strip, print_plates, print_press_sheet, registration_report
from .studio import serve
from .suite import check_suite
from .table_relay import open_board


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(
        prog="one-row-apart", usage="%(prog)s [-h | --no-browser]\n       %(prog)s COMMAND ...",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        description=__doc__ + "\nRun one-row-apart to open the press, or use --no-browser to print its local URL.",
        epilog="Earlier tools\n  booth   Cueglass live surtitle booth\n  blink   Third Plate astronomy club blink comparator\n  mend    Mendboard repair café floor board"
               "\n  atlas   Slot Atlas cardboard terrain workshop\n  cut     Make a Slot Atlas PDF kit from a survey"
               "\n  block   Crosscount dance rehearsal floor\n  canal   Liftwater working canal model"
               "\n  fold    Pennyfold pocket gamebook press\n  animate Stillturn stop-motion camera"
               "\n  weave   Shuttleloom handweaving workbench\n  radio   Roomtone community radio editor"
               "\n  host    Table Relay supper seating\n  studio  SQL review workspace"
               "\n  check, impact, response, review, find, demo, replay, bench"
               "\n  Use one-row-apart COMMAND --help for an individual tool.",
    )
    commands = root.add_subparsers(prog=root.prog, dest="command", required=True,
                                   title="Print shop", metavar="COMMAND")
    press = commands.add_parser("press", help="open the two-ink postcard press (default)", description=__doc__)
    press.add_argument("--no-browser", action="store_true", help="print the local press URL and exit")
    plates = commands.add_parser("plates", help="print both masters from an edition",
                                 description="Print a two-page master PDF from a saved Second Pull edition.")
    plates.add_argument("--screen", choices=["stipple", "round-fine", "round-coarse"],
                        help="print the card with the screen chosen on the proof strip")
    plates.add_argument("--trap", nargs=3, type=float, metavar=("X", "Y", "WIDTH"),
                        help="spread ink along the seam at X, Y from the left and top trim, all in mm")
    plates.add_argument("--trap-ink", type=int, choices=[1, 2],
                        help="plate to extend under the other at --trap (default: 1)")
    proof_strip = commands.add_parser("proof-strip", help="print a crop at three halftones on two registered masters",
                                      description="Print the three screen trials from an edition or try the measured orange slice.")
    proof_strip.add_argument("--crop", nargs=2, type=int, metavar=("X", "Y"),
                             help="top left of the 40 × 30 mm crop, in mm from the left and top of the card")
    for command, sample in [(plates, "Market Oranges"), (proof_strip, "measured orange slice")]:
        source = command.add_mutually_exclusive_group() if command is plates else command
        source.add_argument("edition", type=Path, nargs="?", help=f"saved .pull edition (default: {sample})")
        if command is plates:
            source.add_argument("--sample", choices=["market-oranges", "signed-plum", "harbour-flags", "bay-leaves"],
                                help="print one of the shop's sample fronts")
        command.add_argument("--recipe", type=Path, help="separate this picture with a saved ink recipe")
        command.add_argument("--out", type=Path, required=True, help="destination PDF for both single-ink masters")
    strip = commands.add_parser("ink-strip", help="print two masters for a four-patch ink strip")
    strip.add_argument("--sheet", choices=["a4", "letter"], default="a4", help="master sheet size (default: a4)")
    strip.add_argument("--out", type=Path, required=True, help="destination PDF for the ink strip")
    layout = commands.add_parser("press-sheet", help="print the drum masters, postcard backs or cut ticket",
                                 description="Print registered postcard masters or a cut ticket for the same layout.")
    layout.add_argument("sources", metavar="FILE", nargs="*", type=Path,
                        help="two .pull fronts, a .pullsheet, a .pullrun or the archived PDFs in a .pullpack")
    layout.add_argument("--sheet", choices=["a4", "letter"], help="paper size (new sheets default to A4)")
    layout.add_argument("--gutter", type=float, metavar="MM", help="gap between the trimmed cards (default: 8 mm)")
    layout.add_argument("--margins", nargs=4, type=float, metavar=("TOP", "RIGHT", "BOTTOM", "LEFT"),
                        help="unprintable edges in mm, clockwise from the top (default: 10 mm each)")
    layout.add_argument("--back", action="store_true", help="print the back master, or cut with the backs up")
    layout.add_argument("--cut-ticket", action="store_true", help="print six gauge settings and pile diagrams for the cutter")
    layout.add_argument("--front-trim", type=float, nargs=2, metavar=("LEFT", "TOP"),
                        help="use the measured upper-left front trim for --cut-ticket, in mm from the paper edges")
    layout.add_argument("--turn", choices=["short", "long"], help="edge to turn for --back (new sheets use short)")
    layout.add_argument("--back-ink", type=int, choices=[1, 2], help="drum for --back (new sheets use drum 2)")
    layout.add_argument("--credits", nargs=2, metavar=("TOP", "BOTTOM"),
                        help="credits for --back, given in front order before the turn")
    layout.add_argument("--out", type=Path, required=True, help="destination PDF for the selected masters or cut ticket")
    run = commands.add_parser("press-run", help="start, tally or resume a two-card press run",
                              description="Read a shift handoff, or save a new run ticket with the approved sheet and its batch log.")
    run_source = run.add_mutually_exclusive_group()
    run_source.add_argument("source", metavar="FILE", type=Path, nargs="?",
                            help="a saved .pullrun, .pullsheet with --order, or a .pullpack for reissue (default: Oranges & Leaves)")
    run_source.add_argument("--sample-inspection", action="store_true", help="inspect the pull missing Indigo from Bay Leaves")
    action = run.add_mutually_exclusive_group()
    action.add_argument("--order", type=int, metavar="COUNT", help="start an order for this many of each card")
    action.add_argument("--record", nargs=3, metavar=("PASS", "GOOD", "SPOILED"),
                        help="count a batch on front-1, front-2 or back")
    action.add_argument("--decide", nargs=2, choices=["keep", "reject"], metavar=("TOP", "BOTTOM"),
                        help="keep or reject each card on the attached pull in front-face order")
    run.add_argument("--note", help="leave a short shift note with the recorded batch")
    run.add_argument("--recipe", type=Path, help="use this local .ink.json with a shop package and --order")
    run.add_argument("--out", type=Path, help="write a new .pullrun file (required when recording counts)")
    pack = commands.add_parser("press-pack", help="pack a finished run and its accepted pull for another shop")
    pack.add_argument("source", metavar="RUN", type=Path, nargs="?", help="finished .pullrun (default: accepted Oranges & Leaves)")
    pack.add_argument("--reference-batch", type=int, metavar="N", help="batch number of the reference pull (default: last with both cards kept)")
    pack.add_argument("--out", type=Path, required=True, help="destination .pullpack with the original master PDFs")
    register = commands.add_parser("register", help="read the press move from a marked test pull",
                                   description="Measure plate 2 on a front pull or the back pass against the front cuts.")
    register.add_argument("readings", type=Path, nargs="?", help="saved scan readings (default: the sample)")
    register.add_argument("--back", action="store_true", help="check both faces or try the short-edge back registration sample")
    booth = commands.add_parser("booth", description="Cueglass is a live surtitle booth for small theatres.")
    booth.add_argument("--no-browser", action="store_true", help="print the local booth URL and exit")
    blink = commands.add_parser("blink", description="Third Plate is a blink comparator for astronomy clubs.")
    blink.add_argument("--no-browser", action="store_true", help="print the local observing table URL and exit")
    mend = commands.add_parser("mend", description="Run a repair café on the offline floor board.")
    mend.add_argument("--no-browser", action="store_true", help="print the local board URL and exit")
    atlas = commands.add_parser("atlas", description="Build a landscape in the offline workshop.")
    atlas.add_argument("--no-browser", action="store_true", help="print the local workshop URL and exit")
    patterns = commands.add_parser("cut", description="Make a full-size PDF kit from a survey or saved design.")
    patterns.add_argument("survey", type=Path, help="CSV of elevations in metres, or a Slot Atlas JSON design")
    patterns.add_argument("--out", type=Path, help="output PDF (default: alongside the input)")
    patterns.add_argument("--pitch", type=float, help="spacing between samples in mm (12 to 36)")
    patterns.add_argument("--stock", type=float, help="slot width for the measured card in mm (0.5 to 5)")
    patterns.add_argument("--relief", type=float, help="height from lowest to highest sample in mm (0 to 80)")
    patterns.add_argument("--paper", choices=["a4", "letter"], help="landscape sheet size")
    block = commands.add_parser("block", description="Open the Crosscount rehearsal floor.")
    block.add_argument("--no-browser", action="store_true", help="print the local rehearsal URL and exit")
    canal = commands.add_parser("canal", description="Operate Liftwater's offline canal model.")
    canal.add_argument("--no-browser", action="store_true", help="print the local exhibit URL and exit")
    fold = commands.add_parser("fold", description="Open Pennyfold, the pocket gamebook press.")
    fold.add_argument("--no-browser", action="store_true", help="print the local book URL and exit")
    animate = commands.add_parser("animate", description="Open the Stillturn stop-motion camera.")
    animate.add_argument("--no-browser", action="store_true", help="print the local camera desk URL and exit")
    weave = commands.add_parser("weave", description="Open the Shuttleloom handweaving workbench.")
    weave.add_argument("--no-browser", action="store_true", help="print the local workbench URL and exit")
    radio = commands.add_parser("radio", description="Open the offline Roomtone audio editor.")
    radio.add_argument("--no-browser", action="store_true", help="print the local editor URL and exit")
    host = commands.add_parser("host", description="Open the offline Table Relay host board.")
    host.add_argument("--no-browser", action="store_true", help="print the local board URL and exit")
    studio = commands.add_parser("studio", description="Open the local browser workspace for SQL reviews.")
    studio.add_argument("--base", help="target branch or commit (with --schema)")
    studio.add_argument("--head", help="branch or commit to review (default HEAD)")
    studio.add_argument("--schema", help="repository-relative schema file in the head commit")
    studio.add_argument("--room", type=Path, metavar="FILE", help="continue a saved review room, including outside Git")
    studio.add_argument("--port", type=int, default=0, help="loopback port (default: an available port)")
    studio.add_argument("--no-browser", action="store_true", help="print the URL without opening a browser")
    check = commands.add_parser("check", description="Check signed metric decisions against your current SQL files.")
    check.add_argument("suite", type=Path, help="metric suite JSON downloaded from Studio")
    check.add_argument("--root", type=Path, default=Path("."), help="checkout containing the SQL (default: current directory)")
    impact = commands.add_parser("impact", description="Show report owners which signed promises a Git branch affects.")
    impact.add_argument("--base", required=True, help="branch or commit used to find the merge base")
    impact.add_argument("--head", default="HEAD", help="proposed branch or commit (default HEAD)")
    impact.add_argument("--suite", metavar="PATH", action="append",
                        help="suite file or directory in the merge base (repeatable, default: contracts/)")
    impact.add_argument("--response", type=Path, metavar="FILE", action="append", default=[],
                        help="attach an owner's returned JSON to its exact failed example (repeatable)")
    impact.add_argument("--out", type=Path, default=Path("metric-impact"), help="directory for the HTML report")
    response = commands.add_parser("response", description="Read an owner's fix request or revised expectation outside Git.")
    response.add_argument("file", type=Path, help="owner response JSON downloaded from a worksheet")
    review = commands.add_parser("review", description="Compare a Git branch's changed SQL and write a review report.")
    review.add_argument("--base", required=True, help="target branch or commit used to find the merge base")
    review.add_argument("--head", default="HEAD", help="branch or commit to review (default HEAD)")
    review.add_argument("--schema", required=True, help="DDL file in the head commit, relative to the repository root")
    review.add_argument("--out", type=Path, default=Path("sql-review"), help="report and replay bundle directory")
    review.add_argument("--attempts", type=int, default=MAX_FIXTURES, metavar="N",
                        help=f"offline fixture budget per query (1–{MAX_FIXTURES})")
    find = commands.add_parser("find", description="Search for a counterexample with Grok or local fixtures.")
    find.add_argument("--schema", type=Path, help="SQLite DDL file")
    find.add_argument("--query-a", "--a", type=Path, help="first SELECT file")
    find.add_argument("--query-b", "--b", type=Path, help="second SELECT file")
    find.add_argument("--out", type=Path, default=Path("counterexample"), help="bundle directory")
    demo = commands.add_parser("demo", description="Run the one-customer example offline.")
    demo.add_argument("--out", type=Path, default=Path("counterexample"))
    playback = commands.add_parser("replay", description="Rerun a saved database and display its diff.")
    playback.add_argument("directory", type=Path)
    bench = commands.add_parser("bench", description="Search each of the six known differences.")
    bench.add_argument("--out", type=Path, default=Path("bench-results"))
    for command in (find, bench):
        mode = command.add_mutually_exclusive_group()
        mode.add_argument("--offline", action="store_true", help="search using deterministic local fixtures")
        mode.add_argument("--dry-run", action="store_true", help="print the Grok request JSON offline")
        command.add_argument("--model", default=api.model_name(), help="override the Grok model")
        command.add_argument("--attempts", type=int, metavar="N",
                             help=f"cap per query pair (Grok 1–{MAX_ATTEMPTS}, offline 1–{MAX_FIXTURES})")
        command.add_argument("--max-tokens", type=int, default=DEFAULT_TOKENS,
                             help=f"max_tokens per API call (1–{MAX_TOKENS})")
    return root


def run_search(problem, opts, directory, transport):
    if opts.offline:
        return search_offline(problem, attempts=opts.attempts, directory=directory)
    return search(problem, model=opts.model, attempts=opts.attempts, tokens=opts.max_tokens,
                  directory=directory, transport=transport)


def main(argv=None, *, transport: api.Transport = api.post_json) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args == ["--no-browser"]:
        args.insert(0, "press")
    elif args[0].startswith("-") and args[0] not in {"-h", "--help"}:
        args.insert(0, "find")
    opts = parser().parse_args(args)
    try:
        if opts.command == "press":
            return open_page("second_pull_assets", "Second Pull · Two-ink postcard press", "Print table",
                             open_browser=not opts.no_browser)
        if opts.command == "plates":
            return print_plates(opts.edition, opts.out, opts.recipe, screen=opts.screen, sample=opts.sample,
                                trap=opts.trap, trap_ink=opts.trap_ink)
        if opts.command == "proof-strip":
            return print_plates(opts.edition, opts.out, opts.recipe, proof_strip=True, crop=opts.crop)
        if opts.command == "ink-strip":
            return print_ink_strip(opts.sheet, opts.out)
        if opts.command == "press-sheet":
            return print_press_sheet(opts.sources, opts.out, sheet=opts.sheet, gutter=opts.gutter, margins=opts.margins,
                                     back=opts.back, turn=opts.turn, back_ink=opts.back_ink, credits=opts.credits,
                                     cut_ticket=opts.cut_ticket, front_trim=opts.front_trim)
        if opts.command == "press-run":
            return press_run(opts.source, opts.out, opts.order, opts.record, opts.note,
                             sample_inspection=opts.sample_inspection, decisions=opts.decide, recipe=opts.recipe)
        if opts.command == "press-pack":
            return press_pack(opts.source, opts.out, opts.reference_batch)
        if opts.command == "register":
            return registration_report(opts.readings, back=opts.back)
        if opts.command == "booth":
            return open_page("cueglass_assets", "Cueglass · Live surtitle booth", "Operator booth",
                             open_browser=not opts.no_browser)
        if opts.command == "blink":
            return open_page("third_plate_assets", "Third Plate · Blink comparator", "Observing table",
                             open_browser=not opts.no_browser)
        if opts.command == "mend":
            return open_mendboard(open_browser=not opts.no_browser)
        if opts.command == "atlas":
            return open_page("atlas_assets", "Slot Atlas · Cardboard terrain workshop", "Terrain workshop",
                             open_browser=not opts.no_browser)
        if opts.command == "cut":
            settings = {key: getattr(opts, key) for key in ("pitch", "stock", "relief", "paper")
                        if getattr(opts, key) is not None}
            return cut(opts.survey, opts.out, settings)
        if opts.command == "block":
            return open_page("crosscount_assets", "Crosscount · Dance rehearsal floor", "Rehearsal floor",
                             open_browser=not opts.no_browser)
        if opts.command == "canal":
            return open_page("liftwater_assets", "Liftwater · Working canal model", "Canal exhibit",
                             open_browser=not opts.no_browser)
        if opts.command == "fold":
            return open_page("pennyfold_assets", "Pennyfold · Pocket gamebook press", "Pocket book",
                             open_browser=not opts.no_browser)
        if opts.command == "animate":
            return open_page("stillturn_assets", "Stillturn · Tabletop stop motion", "Camera desk",
                             open_browser=not opts.no_browser)
        if opts.command == "weave":
            return open_page("shuttleloom_assets", "Shuttleloom · Handweaving workbench", "Weaving workbench",
                             open_browser=not opts.no_browser)
        if opts.command == "radio":
            return open_page("roomtone_assets", "Roomtone · Community radio editor", "Radio editor",
                             open_browser=not opts.no_browser)
        if opts.command == "host":
            return open_board(open_browser=not opts.no_browser)
        if opts.command == "studio":
            return serve(opts.base, opts.head, opts.schema, opts.port, open_browser=not opts.no_browser,
                         room=opts.room)
        if opts.command == "check":
            return check_suite(opts.suite, opts.root)
        if opts.command == "response":
            print(display_response(load_response(opts.file)))
            return 0
        if opts.command == "impact":
            report = branch_impact(opts.base, opts.head, opts.suite)
            attach_responses(report, ((path, load_response(path)) for path in opts.response))
            path = write_impact(report, opts.out)
            for finding in report.findings:
                print(f"{finding.status}  {finding.metric} · {finding.suite.owner}  ({finding.path})")
                if finding.response:
                    answer = finding.response
                    print(f"  {ACTION_LABELS[answer['action']]} · {answer['reviewer']} · {answer['reason']}")
            for problem in report.problems:
                print(f"Error  {problem}")
            for label in report.uncovered:
                print(f"Uncovered  {label}")
            print(f"{report.summary()}\nReport {path}")
            return report.exit_code
        if opts.command == "review":
            code, summary, path = review_branch(opts.base, opts.head, opts.schema, opts.attempts, opts.out)
            print(f"{summary}\nReport {path}")
            return code
        if opts.command == "replay":
            outputs = replay(opts.directory)
            print(outputs.display())
            return 0 if outputs.different else 1
        if opts.command == "demo":
            problem = load_case(case_files().joinpath(DEMO_CASE + ".json"))
            outputs, path = evaluate(problem, DEMO_ROWS, opts.out)
            print(f"One customer, zero orders.\n{outputs.display()}\nSaved {path}")
            return 0
        cap = MAX_FIXTURES if opts.offline else MAX_ATTEMPTS
        if opts.attempts is None:
            opts.attempts = cap
        elif not 1 <= opts.attempts <= cap:
            raise InputError(f"--attempts must be between 1 and {cap}")
        if opts.command == "bench":
            paths = sorted((p for p in case_files().iterdir() if p.name.endswith(".json")),
                           key=lambda p: p.name)
            caught = 0
            requests = {}
            for path in paths:
                name = path.name.removesuffix(".json")
                problem = load_case(path)
                if opts.dry_run:
                    requests[name] = search_request(problem, opts.model, opts.max_tokens)
                    continue
                result = run_search(problem, opts, opts.out / name, transport)
                if result.outputs is not None:
                    caught += 1
                    print(f"{name}  CAUGHT  {result.bundle}")
                else:
                    print(f"{name}  MISSED  {MISS}")
            print(json.dumps(requests, indent=2) if opts.dry_run else f"Caught {caught}/{len(paths)} cases.")
            return 0

        paths = (opts.schema, opts.query_a, opts.query_b)
        if all(path is None for path in paths) and opts.dry_run:
            problem = load_case(case_files().joinpath(DEMO_CASE + ".json"))
        elif all(path is not None for path in paths):
            problem = Problem.prepare(*(path.read_text(encoding="utf-8") for path in paths))
        else:
            raise InputError("supply --schema, --query-a and --query-b together")
        if opts.dry_run:
            print(json.dumps(search_request(problem, opts.model, opts.max_tokens), indent=2))
            return 0
        result = run_search(problem, opts, opts.out, transport)
        if result.outputs is None:
            print(MISS)
            return 1
        print(f"Counterexample found on attempt {result.attempts}.\n"
              f"{result.outputs.display()}\nSaved {result.bundle}")
        return 0
    except (api.APIError, OSError, ValueError, sqlite3.Error) as exc:
        print(f"one-row-apart: {exc}", file=sys.stderr)
        return 2
