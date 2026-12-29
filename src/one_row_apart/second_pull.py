"""Take a saved two-ink edition to the printer using the bench's separation engine."""

import shutil
import subprocess
from pathlib import Path

from .local_print import render_pdf


def registration_report(readings: Path | None) -> int:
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
    result = subprocess.run([node, str(script)], input=payload, capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip() or "Could not measure the test pull.")
    print(result.stdout.decode(), end="")
    return 0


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
