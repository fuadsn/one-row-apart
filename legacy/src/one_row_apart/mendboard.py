"""Launch the packaged Mendboard repair-café floor board."""

from .local_page import open_page


def open_board(*, open_browser: bool) -> int:
    return open_page("mendboard_assets", "Mendboard · Repair café floor board",
                     "Floor board", open_browser=open_browser)
