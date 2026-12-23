"""Launch the packaged supper board directly from disk."""

from .local_page import open_page


def open_board(*, open_browser: bool) -> int:
    return open_page("table_relay_assets", "Table Relay · Rotating seats for community suppers",
                     "Host board", open_browser=open_browser)
