# Pennyfold

Make a pocket adventure from one sheet of paper and one coin. Write seven passages, give the reader a choice, and let the coin remember what happened. Pennyfold lets a library zine club playtest a story on screen, then print an eight-page book that anyone can play on the way home.

*The Night Post* opens with a blue envelope addressed to “Whoever is still awake.” Take it straight up the lamp stairs and the keeper will speak to you. Pay the tram fare first and the same stairs lead to a different door. [Print the starter book · one A4 sheet (PDF)](docs/the-night-post.pdf)

<a href="docs/the-night-post.pdf"><img src="docs/the-night-post.png" width="700" alt="The Night Post laid out for folding. Four upside-down pages sit above four upright pages. The centre slit stops one panel short of each end."></a>

## Play the night shift

Open the local press in a browser, or install the launcher with Python 3.11 or newer. The book, editor and press all run offline. [Open Pennyfold from this checkout](src/one_row_apart/pennyfold_assets/index.html)

```sh
python3 -m pip install -e .
one-row-apart
```

`one-row-apart fold` opens the same book. `one-row-apart --no-browser` prints its local file URL.

1. Choose **Ride the last tram** on page 2. The coin starts heads up.
2. **Pay the fare** on page 4. You arrive at page 3 with tails showing. Choose **Open the roof hatch** to reach the roof garden on page 7.
3. Use **Back one choice** twice. You are back on the tram with heads showing. Take the boardwalk to the quay for another ending.

## Write a different ending

Choose **Write** to revise the starter, or **New book** to begin with a blank sheet. Name the book and pick its starting coin side. The cover uses page 1. The story always opens on page 2.

- Give each passage a title, some text and up to two choices. Each choice names its destination and can require heads or tails. **Turn the coin over** changes the side *after* the reader chooses. A passage with zero choices is an ending.
- To change the roof delivery, select page 7, write the reply inside the envelope and return to **Read**. Edits start a fresh reading at page 2.
- Open **Print** to check the routes. Pennyfold follows every reachable page with each coin side that can get there. It flags unreachable passages, choices that can never open, and positions with no way to an ending. A trapped position includes the shortest path that gets a reader there. Select a page in the findings to revise it.
- **Save draft** keeps all seven passages and their coin rules, including unfinished work. Use **Open draft** on a second laptop to keep writing. Save before closing the tab.

## Run the press

1. In **Print**, choose **A4** or **US Letter**. The proof sets the type at its printed size. Shorten any passage that exceeds its panel.
2. When the press check reads **Ready to print**, choose **Print sheet**. For a second printer, **Download print sheet** produces one self-contained HTML file. Open that file in a browser and print one-sided, landscape, at 100% on the matching paper size.
3. Crease and reopen along the three vertical folds and the horizontal middle. Cut the solid line through the middle two panels only. Fold lengthwise with the print facing out.
4. Push the short ends together until the slit opens into a diamond. Close the diamond into a cross, then wrap the pages around with the cover in front. Set a coin to the side shown on the cover and turn to page 2.

## Earlier tools

| Command | What it opens |
| --- | --- |
| `one-row-apart animate` | Stillturn, the tabletop stop-motion camera and film editor. [Filmmaking guide](docs/stillturn.md) |
| `one-row-apart weave` | Shuttleloom, the four-shaft handweaving workbench. [Weaving guide](docs/shuttleloom.md) |
| `one-row-apart radio` | Roomtone, the community radio editor. [Radio guide](docs/roomtone.md) |
| `one-row-apart host` | Table Relay, the rotating-table supper board. [Host guide](docs/table-relay.md) |
| `one-row-apart studio` | SQL Studio for query reviews, metric sign-off and branch impact. The search and replay commands also run by name. [SQL guide](docs/sql-studio.md) |

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

Node.js 18+ runs the branching-story and print-engine tests. Poppler checks the published PDF. The optional `browser-test` extra and Chromium exercise reading, writing and printing across two offline browser sessions. [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
