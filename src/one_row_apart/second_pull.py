"""Take a saved two-ink edition to the printer using the bench's separation engine."""

import shutil
from pathlib import Path

from .local_print import render_pdf


def print_plates(edition: Path | None, output: Path) -> int:
    node = shutil.which("node")
    if node is None:
        raise ValueError("The plates command needs Node.js 18+. Open one-row-apart press to print from a browser.")
    payload = b""
    if edition is not None:
        if edition.resolve() == output.resolve():
            raise ValueError("Choose a PDF path different from the input edition.")
        limit = 2 * 1024 * 1024
        with edition.open("rb") as source:
            payload = source.read(limit + 1)
        if not payload or len(payload) > limit:
            raise ValueError("Choose a nonempty Second Pull edition of at most 2 MiB.")
    script = Path(__file__).with_name("second_pull_assets") / "render.cjs"
    render_pdf(node, script, payload, output)
    print(f"Second Pull · Two single-ink masters\nPlate PDF  {output}")
    return 0
