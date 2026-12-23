# Roomtone

Roomtone turns local recordings into short pieces for community radio. Cut a line from an interview, bring a bell in before the voice, and loop the sound of the pier underneath. Listen to the mix and take a WAV to the presenter. A single editable project holds the source tapes as well as the cuts.

## Open the radio editor

From a checkout, open the editor's HTML file in your browser. It works from disk with the network off. [Roomtone editor](src/one_row_apart/roomtone_assets/index.html)

With Python 3.11 or newer, you can install the launcher and open the editor from any directory.

```sh
python3 -m pip install -e .
one-row-apart
```

`one-row-apart radio --no-browser` prints the local file URL. The package and executable retain the repository's original name.

## Hear the first edit

1. Choose **Play mix** on **The last ferry**. The starter piece runs 5.685 seconds. Two cuts from the pier bell surround a spoken announcement, with an idling engine underneath. The demo voice and sounds are synthesized.
2. Select **Cut 2, Pier announcement** in the sequence. Choose **Listen to selection** to hear the voice on its own. Choose **Move earlier** and play the mix again. The voice now opens the piece.
3. Choose **No sound bed** to listen without the engine, or select **Idling engine** and adjust **Bed level (%)**. **Crossfade (ms)** controls the overlap at each join. **Undo edit** steps back through your changes.
4. **Download WAV** gives the presenter the same mix you just auditioned. **Save project** downloads a `.roomtone` file. Open that file on another computer with Roomtone to change a cut or make another master.

## Cut your own piece

Choose **New piece**, give it a title and select **Import WAV**. Select a recording in the tape bin. Drag across its waveform or enter **In (s)** and **Out (s)**, audition the selection and choose **Add cut**. You can take several passages from one recording. To trim an existing cut, select it in the sequence, change its points and choose **Update cut**.

The tape bin accepts mono and stereo integer PCM WAV recordings at 8, 16, 24 or 32 bits. Roomtone folds stereo down to mono and converts the tapes to a 48 kHz edit clock. The project holds up to ten minutes of source audio, 64 recordings and 256 cuts. Each input file can be up to 128 MiB. A finished piece can run up to five minutes.

Crossfades use at most half of either neighboring cut. The sound bed starts at the beginning of the piece and loops at the chosen level through the last cut. If the sum would clip, Roomtone lowers the whole mix together. The master is a standard mono, 48 kHz, 16-bit PCM WAV.

Edits live in the open tab. Save a project before closing it. The project includes each full converted tape, even if you used only a few seconds. Keep the original recorder files for their original channels and resolution.

## Earlier tools

- `one-row-apart host` opens Table Relay for rotating-table suppers. [Host guide](docs/table-relay.md)
- `one-row-apart studio` opens the SQL review workspace. The search, replay, metric suite and branch review commands are also available. [SQL Studio guide](docs/sql-studio.md)

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

With Node.js 18+ on PATH, pytest exercises the audio engine and the supper seating engine. The optional `browser-test` extra and Chromium exercise the editor controls and downloads. The roadmap follows the recording from the field contributor to the presenter and the listener. [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
