"""Render an offline workshop's physical sheets before replacing any earlier print."""

import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile


def render_pdf(node: str, script: Path, payload: bytes, output: Path, *args: str) -> None:
    result = subprocess.run([node, str(script), *args], input=payload, capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip() or "Could not render the PDF.")
    write_atomic(output, result.stdout)


def write_atomic(output: Path, data: bytes) -> None:
    temp = NamedTemporaryFile(dir=output.parent, delete=False)
    temp_path = Path(temp.name)
    try:
        with temp:
            temp.write(data)
        temp_path.replace(output)
    finally:
        temp_path.unlink(missing_ok=True)
