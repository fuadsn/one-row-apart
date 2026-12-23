"""Open a packaged, offline application from any working directory."""

import webbrowser
from pathlib import Path


def open_page(assets: str, title: str, label: str, *, open_browser: bool) -> int:
    page = Path(__file__).with_name(assets).joinpath("index.html")
    url = page.resolve(strict=True).as_uri()
    print(f"{title}\n{label}  {url}", flush=True)
    if open_browser:
        webbrowser.open(url)
    return 0
