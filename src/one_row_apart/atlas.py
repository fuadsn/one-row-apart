"""Print a terrain kit with the same pattern maker used by the offline workshop."""

import json
import math
import shutil
from pathlib import Path

from .local_print import render_pdf


def cut(survey: Path, output: Path | None, settings: dict) -> int:
    output = output or survey.with_suffix(".pdf")
    if survey.resolve() == output.resolve():
        raise ValueError("Choose a PDF path different from the input survey.")
    node = shutil.which("node")
    if node is None:
        raise ValueError("The cut command needs Node.js 18+. Open one-row-apart atlas to make the PDF in a browser.")
    with survey.open("rb") as source:
        raw = source.read(65537)
    if len(raw) > 65536:
        raise ValueError("Choose a survey or design of 64 KiB or smaller.")
    for key, value in settings.items():
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError(f"--{key} needs a finite number.")
    payload = {"source": raw.decode("utf-8-sig"), "filename": survey.name, "settings": settings}
    script = Path(__file__).with_name("atlas_assets") / "cut.cjs"
    render_pdf(node, script, json.dumps(payload).encode(), output)
    print(f"Cut kit  {output}")
    return 0
