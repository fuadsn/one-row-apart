# Slot Atlas

Build a landscape your class can take apart. Slot Atlas turns a grid of elevations into slotted cardboard ribs. Print them at full size, stand the east–west sections on the table, then lower the north–south sections into place. Lift one out and you can hold a cross-section of the ground in your hand.

The workshop opens on **Kestrel Saddle**, two peaks with a 300 m pass between them. Its 35 survey points become twelve ribs for a 168 × 120 mm model. The six-page kit includes an assembly map, a pair of test joints and every cutting pattern. [Download the Kestrel Saddle kit (PDF)](docs/kestrel-saddle.pdf)

<img src="docs/kestrel-saddle.png" width="1060" alt="Kestrel Saddle with the seven north–south ribs lifted above five east–west ribs. The two highlighted sections meet at an 18 mm joint beneath the pass.">

## Make the first landscape

Open the local workshop file directly, or install the Python 3.11+ launcher from this checkout. All editing and pattern making runs on your device. [Open Slot Atlas](src/one_row_apart/atlas_assets/index.html)

```sh
python3 -m pip install -e .
one-row-apart
```

1. Choose **Lift columns** to see how the two sets of ribs fit. Select **R3 / C4** in the survey. The pass stands 36 mm above the table, and its two slots meet at 18 mm.
2. Set the elevation to **400** and choose **Set elevation**. Both ribs acquire a higher crest at that crossing. The joint now meets at 24 mm.
3. Measure the thickness of your card and enter it as the **Slot width**. Choose your paper and **Download cut kit**. Print in landscape at **Actual size / 100%** and measure the 50 mm scale line.
4. Mount the test pair on scrap card, cut around the black lines and try the fit. Adjust the slot width if needed before cutting the whole set. Line up the R ribs from north to south with their slots up and their ID ends west. Lower the C ribs from west to east with their ID ends north. The base edges should meet the table.

## Bring your own terrain

**Open terrain** accepts a CSV of elevations in metres or a previously saved Slot Atlas design. Use 3–12 rows and 3–12 columns, with the northern row first and west at the left. Each cell is one sample on a square grid. For example, the middle reading in this survey is a small hill.

```csv
20,30,20
30,80,35
15,25,10
```

Grid pitch sets the spacing on the model. The outer edges extend half a pitch beyond the first and last readings. Vertical relief sets the rise from the lowest to the highest sample, above a 12 mm base. A level survey makes a level model. The workshop shows when a rib is too long for the chosen sheet.

**Save design** keeps the survey and the cutting dimensions together. **Open terrain** restores them on another machine. Where browser storage is available, reloading also restores the current design.

## Make patterns from the terminal

The `cut` command uses Node.js 18+ and the same pattern maker as the browser. It accepts a CSV or a saved design. The browser workshop also makes the complete PDF directly. [Example survey](examples/kestrel-saddle.csv)

```sh
one-row-apart cut examples/kestrel-saddle.csv --out saddle.pdf
one-row-apart cut examples/kestrel-saddle.csv --stock 3 --pitch 22 --relief 60 --paper letter --out saddle-letter.pdf
```

`one-row-apart atlas` opens the workshop explicitly. `one-row-apart --no-browser` prints its local file URL.

## Earlier tools

| Command | Workspace |
| --- | --- |
| `one-row-apart block` | Crosscount dance rehearsal floor. [Captain's guide](docs/crosscount.md) |
| `one-row-apart canal` | Liftwater science museum canal lock. [Visitor guide](docs/liftwater.md) |
| `one-row-apart fold` | Pennyfold pocket gamebook press. [Writing and folding guide](docs/pennyfold.md) |
| `one-row-apart animate` | Stillturn stop-motion camera. [Filmmaking guide](docs/stillturn.md) |
| `one-row-apart weave` | Shuttleloom handweaving workbench. [Weaving guide](docs/shuttleloom.md) |
| `one-row-apart radio` | Roomtone community radio editor. [Radio guide](docs/roomtone.md) |
| `one-row-apart host` | Table Relay supper board. [Host guide](docs/table-relay.md) |
| `one-row-apart studio` | SQL reviews and metric sign-off. The SQL commands also run by name. [SQL guide](docs/sql-studio.md) |

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

Node.js 18+ runs the terrain and cutting-pattern tests under pytest. The optional `browser-test` extra and Chromium exercise the workshop controls and its downloads. [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
