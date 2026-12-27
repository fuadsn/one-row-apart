# Mendboard

Run a repair café without losing track of the room. Mendboard gives the front desk and fixers one shared board: check an item in, assign it to a bench, see what is waiting, and hand the owner a paper slip with the ticket number.

It opens on the **Riverside Repair Café** sample, with sewing, small electrics and bike benches already on the floor. A volunteer can check in a lamp, send it to the right bench, mark it fixed or waiting for parts, and save the clinic file for the next shift. [Open Mendboard](src/one_row_apart/mendboard_assets/index.html)

## Run a clinic

Open the local board file directly, or install the Python 3.11+ launcher from this checkout. The board runs in the browser and keeps its data on the device.

```sh
python3 -m pip install -e .
one-row-apart
```

1. At the front desk, enter the owner, item and problem. Choose a bench or leave it for later, then **Check in item**. Mendboard assigns a ticket such as `R-006`.
2. On the live board, move the item to a bench, change its status, and record the fixer or a note. The bench cards show what is on the table and what is waiting.
3. Choose **Print slip** to give the owner a ticket with the bench, problem and current status.
4. Use **Save clinic** before closing. A second laptop can **Open clinic** and continue with the same tickets, statuses and notes.

`one-row-apart mend --no-browser` prints the board's local file URL.

## What a saved clinic carries

The clinic file is plain JSON. It keeps the clinic name and date, each bench's name/focus/slot count, and every checked-in item: ticket, owner, item, problem, bench, status, fixer, note and front-desk check-in. Reopening the file restores the live floor, not just a report.

## Earlier tools

| Command | Workspace |
| --- | --- |
| `one-row-apart atlas` | Slot Atlas cardboard terrain workshop. [Terrain guide](README.md#slot-atlas) / [kit](docs/kestrel-saddle.pdf) |
| `one-row-apart block` | Crosscount dance rehearsal floor. [Captain's guide](docs/crosscount.md) |
| `one-row-apart canal` | Liftwater science museum canal lock. [Visitor guide](docs/liftwater.md) |
| `one-row-apart fold` | Pennyfold pocket gamebook press. [Writing and folding guide](docs/pennyfold.md) |
| `one-row-apart animate` | Stillturn stop-motion camera. [Filmmaking guide](docs/stillturn.md) |
| `one-row-apart weave` | Shuttleloom handweaving workbench. [Weaving guide](docs/shuttleloom.md) |
| `one-row-apart radio` | Roomtone community radio editor. [Radio guide](docs/roomtone.md) |
| `one-row-apart host` | Table Relay supper board. [Host guide](docs/table-relay.md) |
| `one-row-apart studio` | SQL reviews and metric sign-off. The SQL commands also run by name. [SQL guide](docs/sql-studio.md) |

## Slot Atlas

The previous default is still available as `one-row-apart atlas`. It turns a grid of elevations into slotted cardboard ribs and prints a full-size cut kit. [Kestrel Saddle kit](docs/kestrel-saddle.pdf)

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

Node.js 18+ runs the Mendboard and terrain engine tests under pytest. [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
