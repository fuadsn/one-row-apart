"""Render a branch impact review as one portable, script-free HTML document."""

import json
from collections import defaultdict
from html import escape
from importlib.resources import files
from pathlib import Path
from tempfile import TemporaryDirectory

from .engine import publish_directory
from .reader import json_row
from .review import counted

TONES = {"New failure": "broken", "Existing failure": "broken", "Check error": "error",
         "Restored": "fixed", "Held": "held"}
REPORT_POLICY = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"


def literal(value):
    return escape(json.dumps(value, ensure_ascii=False, allow_nan=False))


def fixture_tables(fixture):
    sections = []
    for table, records in fixture.items():
        title = f"<h5>{escape(table)} <small>{counted(len(records), 'row')}</small></h5>"
        if not records:
            sections.append(f"<div>{title}<p>Empty table</p></div>")
            continue
        columns = list(dict.fromkeys(key for row in records for key in row))
        headings = "".join(f'<th scope="col">{escape(key)}</th>' for key in columns)
        body = []
        for row in records:
            cells = "".join(f"<td><code>{literal(row[key])}</code></td>" if key in row
                            else "<td><em>Default</em></td>" for key in columns)
            body.append("<tr>" + (cells or "<td>SQLite defaults</td>") + "</tr>")
        sections.append(f'<div>{title}<div class="scroll"><table aria-label="{escape(table)} input rows">'
                        f'<thead><tr>{headings or "<th>Input</th>"}</tr></thead>'
                        f'<tbody>{"".join(body)}</tbody></table></div></div>')
    return "".join(sections)


def result_table(finding):
    outcomes = (finding.expected, finding.before.rows, finding.after.rows)
    rows = dict.fromkeys(row for counts in outcomes if counts is not None for row in counts)
    columns = finding.after.columns or finding.before.columns
    # A signed row has values only. Label positions when both revisions agree on their meaning and width.
    named_columns = columns if (finding.before.columns in ((), columns)
                                and all(len(row) == len(columns) for row in rows)) else ()
    titles = named_columns or ("Result row",)
    headings = "".join(f'<th scope="col">{escape(title)}</th>' for title in titles)
    body = []
    for row in rows:
        values = json_row(row) if named_columns else [json_row(row)]
        cells = "".join(f"<td><code>{literal(value)}</code></td>" for value in values)
        copies = "".join(f"<td>{counts[row]}</td>" if counts is not None else "<td>—</td>" for counts in outcomes)
        differs = finding.after.rows is not None and finding.after.rows[row] != finding.expected[row]
        changed = ' class="mismatch"' if differs else ""
        body.append(f'<tr{changed}>{cells}{copies}</tr>')
    errors = "".join(f'<p class="diagnostic"><strong>{label}</strong> · {escape(run.error)}</p>'
                     for label, run in [("Merge base", finding.before), ("Proposed", finding.after)] if run.error)
    if not body:
        return errors + ("<p>No result rows to display.</p>" if errors else "<p>All three results are empty.</p>")
    return (errors + '<div class="scroll"><table class="results" aria-label="Copies of each result row">'
            f'<thead><tr><th colspan="{len(titles)}">Result values</th><th colspan="3">Copies returned</th></tr>'
            f'<tr>{headings}<th scope="col">Signed</th>'
            '<th scope="col">Merge base</th><th scope="col">Proposed</th></tr></thead>'
            f'<tbody>{"".join(body)}</tbody></table></div>')


def metric_card(finding):
    status = finding.status
    suite = finding.suite
    opened = "" if status == "Held" else " open"
    return f"""<article class="metric">
      <header><h3>{escape(finding.metric)}</h3><span class="badge {TONES[status]}">{status}</span></header>
      <p class="promise">{escape(finding.promise)}</p><code class="path">{escape(finding.path)}</code>
      <details{opened}><summary>Inspect signed example</summary>
        <p class="byline">{escape(suite.name)} · {escape(suite.path)} · Signed {escape(suite.signed_at)}</p>
        <h4>Result row counts</h4>{result_table(finding)}
        <h4>Input rows</h4><div class="fixture">{fixture_tables(finding.fixture)}</div>
      </details></article>"""


def text_list(heading, anchor, items):
    if not items:
        return ""
    lines = "".join(f"<li>{escape(item)}</li>" for item in items)
    return f'<section id="{anchor}"><h2>{heading}</h2><ul class="file-list">{lines}</ul></section>'


def page(title, body):
    css = files("one_row_apart").joinpath("studio_assets/impact.css").read_text(encoding="utf-8")
    html = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="{REPORT_POLICY}">
<title>{escape(title)} · One Row Apart</title><style>{css}</style></head>
<body><header class="bar"><div>One Row Apart <span>Studio</span></div></header><main>{body}</main></body></html>
"""
    return html.encode("utf-8", errors="backslashreplace")


def impact_error(message):
    return page("Branch impact", f'<h1>Review could not start</h1><p class="lead">{escape(message)}</p>'
                "<p>Check the branch names and suite path in Studio, then open the report again.</p>")


def render_impact(report):
    owners = defaultdict(list)
    for finding in report.findings:
        owners[finding.suite.owner].append(finding)
    links = []
    sections = []
    priority = tuple(TONES).index
    for index, owner in enumerate(sorted(owners, key=str.casefold), 1):
        anchor = f"owner-{index}"
        group = sorted(owners[owner], key=lambda f: priority(f.status))
        links.append(f'<a href="#{anchor}">{escape(owner)}</a>')
        sections.append(f'<section id="{anchor}"><h2>{escape(owner)} '
                        f'<small>{counted(len(group), "promise")}</small></h2>'
                        + "".join(map(metric_card, group)) + "</section>")
    if not owners:
        sections.append("<p>No signed examples could be replayed in this review.</p>" if report.problems
                        else "<p>No signed promises matched the changed paths.</p>")
    if report.uncovered:
        links.append('<a href="#uncovered">Uncovered SQL files</a>')
    nav = ('<nav aria-label="Jump to owner or coverage">' + "".join(links) + "</nav>") if links else ""
    counts = report.counts
    totals = [(counts["New failure"], "New failures"), (counts["Existing failure"], "Existing failures"),
              (counts["Held"], "Held"), (counts["Restored"], "Restored"),
              (len(report.problems) + counts["Check error"], "Errors"), (len(report.uncovered), "Uncovered")]
    score = "".join(f"<div><dt>{label}</dt><dd>{value}</dd></div>" for value, label in totals)
    suites = "".join(f"<li><code>{escape(s.path)}</code> · {escape(s.name)} · {escape(s.owner)}</li>"
                     for s in report.suites)
    problems = text_list("Review errors", "errors", report.problems)
    gaps = text_list("Changed SQL files without a signed example", "uncovered", report.uncovered)
    return page(f"Branch impact · {report.head_ref}", f"""<h1>Branch impact</h1>
<p class="lead"><strong>{escape(report.head_ref)}</strong> against the merge base with <strong>{escape(report.base_ref)}</strong></p>
<details class="sources"><summary>Revisions and signed suites</summary>
<p>Merge base <code>{escape(report.ancestor)}</code><br>Proposed <code>{escape(report.tip)}</code></p>
<p>{counted(len(report.suites), "suite")} loaded from the merge base.</p><ul>{suites}</ul></details>
<dl class="totals">{score}</dl>{problems}{nav}{"".join(sections)}{gaps}""")


def write_impact(report, directory):
    if not directory.name:
        directory = directory / "metric-impact"
    directory.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=directory.parent) as scratch:
        stage = Path(scratch) / "report"
        stage.mkdir()
        (stage / "impact.html").write_bytes(render_impact(report))
        return publish_directory(stage, directory) / "impact.html"
