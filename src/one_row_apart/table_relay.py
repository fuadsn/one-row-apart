"""Launch the packaged supper board directly from disk."""

import webbrowser
from pathlib import Path


def open_board(*, open_browser: bool) -> int:
    page = Path(__file__).with_name("table_relay_assets").joinpath("index.html")
    url = page.resolve(strict=True).as_uri()
    print(f"Table Relay · Rotating seats for community suppers\nHost board  {url}", flush=True)
    if open_browser:
        webbrowser.open(url)
    return 0
