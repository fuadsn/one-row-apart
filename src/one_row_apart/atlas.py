"""Print a terrain kit with the same pattern maker used by the offline workshop."""

import json
import math
import shutil
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile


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
    result = subprocess.run([node, str(script)], input=json.dumps(payload).encode(), capture_output=True)
    if result.returncode:
        raise ValueError(result.stderr.decode(errors="replace").strip() or "Could not build the cutting patterns.")
    # Generate the whole PDF before replacing a previous edition in the output directory.
    temp = NamedTemporaryFile(dir=output.parent, delete=False)
    temp_path = Path(temp.name)
    try:
        with temp:
            temp.write(result.stdout)
        temp_path.replace(output)
    finally:
        temp_path.unlink(missing_ok=True)
    print(f"Cut kit  {output}")
    return 0
