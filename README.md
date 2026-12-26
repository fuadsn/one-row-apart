# Liftwater

Take the controls of a working canal lock. Fern needs to descend four metres. Wren is waiting below for the return trip. Open a paddle, watch Fern drop with the water, and decide how much to keep in the side pond for Wren.

Liftwater turns an offline browser into a hands-on science exhibit. Museum visitors and classroom groups move the boats themselves, wind back a crossing and take over the model to try a different idea. The upper canal has a water meter. Two crews can deliver the same boats and see exactly what their choices cost.

<img src="docs/alder-cut.png" width="800" alt="The working model at Alder Cut after the first pond exchange. Fern floats at the two-metre mark, Wren waits at low water and the side pond holds 40 cubic metres.">

## Take the controls

Open the exhibit file from a local checkout, or use the installed launcher from any directory. The model runs entirely on the device. [Open Liftwater](src/one_row_apart/liftwater_assets/index.html)

```sh
python3 -m pip install -e .
one-row-apart
```

The launcher requires Python 3.11 or newer. `one-row-apart canal` opens the same exhibit. `one-row-apart --no-browser` prints the local file URL.

## Try the side pond at Alder Cut

1. Select **Exchange with side pond** and let the water settle. Fern drops from four metres to two. The pond now holds 40 m³. **Drain to lower canal** brings Fern the rest of the way down.
2. **Open lower gate**, **Send Fern out**, then **Bring Wren in** through the same gate. **Close lower gate**.
3. **Exchange with side pond** again. Water runs back into the chamber until both surfaces meet. Wren rises one metre. **Fill from upper canal** supplies the last 60 m³.
4. **Open upper gate** and **Send Wren out**. Both boats have arrived. The direct run drew 80 m³. Your crossing used 20 m³ less, with 20 m³ still in the pond.

Use **Pause clock** and **Step** to see a single transfer or boat movement. A working paddle can be shut partway. Gates open only at matching water levels and stay in position while a boat is passing.

## Change one decision

Choose **Watch direct run** or **Watch last run** and move the replay slider. The gauges and boats show that exact moment. **Take over here** starts you there with the clock paused, even halfway through a transfer. **Return to live crossing** brings back your own controls and water levels.

The last completed crossing for each course is available to replay. Browsers that allow local storage keep it after reload. A live crossing stays in the tab while you switch courses. For a fresh challenge choose **Market Morning**, where three boats share one lock and the side pond starts half full.

## Earlier tools

| Command | Workspace |
| --- | --- |
| `one-row-apart fold` | Pennyfold pocket gamebook press. [Writing and folding guide](docs/pennyfold.md) |
| `one-row-apart animate` | Stillturn stop-motion camera. [Filmmaking guide](docs/stillturn.md) |
| `one-row-apart weave` | Shuttleloom handweaving workbench. [Weaving guide](docs/shuttleloom.md) |
| `one-row-apart radio` | Roomtone community radio editor. [Radio guide](docs/roomtone.md) |
| `one-row-apart host` | Table Relay supper board. [Host guide](docs/table-relay.md) |
| `one-row-apart studio` | SQL reviews and metric sign-off. The `find`, `review`, `check` and `replay` commands also run by name. [SQL guide](docs/sql-studio.md) |

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

Node.js 18+ runs the water model and replay tests under pytest. The optional `browser-test` extra and Chromium exercise the visitor controls. [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
