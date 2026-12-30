# Changelog

## Unreleased

- **2026-12-30** · Trim a two-card stack from either face with six illustrated gauge settings, a measured front trim corner and a printable cut ticket. (steered by: codex)
- **2026-12-30** · Align scans of both faces of a postcard sheet, check the back crosses against the front cuts and preview the back-pass correction before trimming. (steered by: codex)
### Second Pull · 2026-12-29

- Pack the approved masters and accepted pull so a second shop can proof its own paper and count a separate run. (steered by: codex)
- Inspect a scanned sheet one ink at a time, keep the good postcard and put its spoiled neighbour back on order. (steered by: codex)
- Count good and spoiled sheets on each pass and hand the next shift the approved artwork, accepted card counts and replacement sheets still due. (steered by: codex)
- Give each postcard its own credit and address lines, turn the sheet on either edge, and print both backs on one drum. (steered by: codex)
- Lay out two approved postcards on A4 or US Letter, set the margins and gutter, and print a full-size sheet for each drum. (steered by: codex)
- Close a paper line on a slipped pull by spreading one ink under the other. Check the seam in the loupe before adding the trap to the master. (steered by: codex)
- Brush a highlight or maker’s mark onto the postcard plates and keep those edits in the edition for the next print run. (steered by: codex)
- Print a postcard detail in stipple and two round-dot screens, then use the paper sample you prefer for the whole card. (steered by: codex)
- Print a four-patch ink strip, sample the dried colours and use the saved recipe to separate another postcard. (steered by: codex)
- Measure both inks on a scanned test pull with the printed 50 mm rule and preview the move that brings the crosses back together. (steered by: codex)
- The default launcher opens a two-ink postcard press for community printmakers. Bring a photograph or start with *Market Oranges*. Choose the inks, paper stock and mark size to separate the picture into two physical plates. [Colour proof](docs/market-oranges.png)
- Inspect either plate in black, superimpose the inks and shift the second impression to see the effect of a registration error. The sample has 60,000 positions and uses both inks at 14,253 of them.
- Print two actual-size masters on A4 or US Letter with matching registration crosses, crop marks and a 50 mm scale. Save an editable edition with its picture inside. Another shop can reprint it at the table or with `one-row-apart plates EDITION.pull --out plates.pdf`. [Sample masters](docs/market-oranges-plates.pdf)
- Cueglass opens with `one-row-apart booth`. [Operator’s guide](docs/cueglass.md)

### Cueglass · 2026-12-28

- The default launcher now opens a live surtitle booth for small theatres. An operator runs *The Parcel Room* from one window and calls its English and French captions onto a separate projector window. [Open Cueglass](src/one_row_apart/cueglass_assets/index.html)
- Bring a UTF-8 script with scenes, private cues, audience lines and optional translations. Put any line on standby, skip or repeat cues, black out and restore the last line. The audience window can close and rejoin on the current caption.
- Time a performance from the booth and download its WebVTT track. The 12-second sample skips cue 02, holds a 1.750-second blackout and changes to French mid-cue. [Performed subtitles](examples/parcel-room-rehearsal.vtt)
- Third Plate opens with `one-row-apart blink`. [Observing guide](docs/third-plate.md)

### Third Plate · 2026-12-28

- Made Third Plate the default for astronomy clubs. Open `one-row-apart` to blink two telescope exposures, mark a moving point and commit its predicted position before uncovering the third plate. [Larkspur observing field](docs/larkspur-pair.png)
- Field stars register the exposures. The colour pair shows motion in a still image, and light-weighted centres and observation times determine the prediction. Larkspur’s light lands 0.71 px from the mark. The candidate in Saltmarsh crossing disappears.
- Load three local FITS images in any order. The table reads detector samples and UTC observation times and distinguishes a recovery from empty sky, field stars, crowded matches, an off-detector prediction or an unaligned plate. An observer can also commit a no-candidate call.
- Mendboard opens with `one-row-apart mend`. [Clinic guide](README.md#run-a-clinic)

### Mendboard · 2026-12-27

- Made Mendboard the default for repair-café volunteers. Open `one-row-apart` to check in broken items, route them to benches and keep the room on one shared board.
- The front desk can record owner, item and problem, assign a bench, and print a ticket slip with the bench and current status. The sample clinic opens with sewing, small electrics and bike benches.
- Bench cards show what is active and waiting. Status, fixer and note changes are saved in a plain JSON clinic file that another laptop can reopen with the same tickets and outcomes.
- Slot Atlas opens with `one-row-apart atlas` and `one-row-apart cut`. [Terrain guide](README.md#slot-atlas)

### Slot Atlas · 2026-12-27

- Made Slot Atlas the default for geography teachers and makers. Open `one-row-apart` to turn a survey into a cardboard terrain model. *Kestrel Saddle* spans 168 × 120 mm with 35 interlocking joints. [Model and cross-sections](docs/kestrel-saddle.png)
- Import elevations from CSV, lift the columns to inspect the assembly and change a reading to reshape the crossing ribs. Save the survey and its cutting dimensions in one editable design.
- Make a full-size A4 or US Letter PDF in the browser or with `one-row-apart cut SURVEY.csv`. The kit includes a keyed assembly map, a test pair for the card stock, a 50 mm scale line and every labelled outline. [Printable sample kit](docs/kestrel-saddle.pdf)
- Crosscount opens with `one-row-apart block`. [Captain's guide](docs/crosscount.md)

### Crosscount · 2026-12-26

- Crosscount introduced a rehearsal floor for dance captains. In *Side Door*, a quartet exchanges places over sixteen counts on a ten-by-six-metre floor. [The exchange at count four](docs/side-door.png)
- Block an original piece for up to sixteen dancers. Place marks on the floor, insert a formation between counts already in the score, set the tempo and watch the cast travel. The spacing check locates each pair's closest approach and the interval they spend inside the captain's target.
- Save and reopen the company score or give one dancer a standalone call card. On a phone they can step through their tape marks and travel directions. On paper they get the whole track.
- Liftwater opens with `one-row-apart canal`. [Visitor guide](docs/liftwater.md)

### Liftwater · 2026-12-26

- Liftwater introduced Alder Cut, a working canal lock in a science museum exhibit. Lower Fern, bring Wren aboard and lift her to the upper reach. Market Morning adds a third boat and starts with water already in storage. [Alder Cut model](docs/alder-cut.png)
- Operate the gates and paddles against moving water. The chamber and side pond exchange water until their surfaces meet. The upper feed and lower drain meter each transfer. Pause, advance one movement or shut a paddle mid-flow.
- Watch a direct crossing or a visitor’s completed run. Wind back and take the controls with the boats, gates, water levels and meter restored to that moment. The last completed run for each course survives a reload where browser storage is available.
- The pocket press opens with `one-row-apart fold`. [Pennyfold guide](docs/pennyfold.md)

### Pennyfold · 2026-12-25

- Pennyfold introduced a pocket gamebook for library zine clubs. In *The Night Post*, the reader carries a blue envelope to one of three endings. Taking the tram changes which door opens on the lamp stairs. [Printable first edition](docs/the-night-post.pdf)
- Write a cover and seven passages, link them with choices and decide where readers must show or turn their coin. Retracing a choice restores the coin side. Save an unfinished book and reopen it on another writer’s laptop.
- The press follows each reachable page and coin side, finds routes that strand a reader and checks that the type fits the selected paper. It lays out a complete eight-page book with a centre slit on one A4 or US Letter sheet. The print copy travels as a self-contained HTML file.
- Stillturn opens with `one-row-apart animate`. [Filmmaking guide](docs/stillturn.md)

### Stillturn · 2026-12-24

- Stillturn introduced a tabletop stop-motion camera for animators. The desk opens with *Air Mail*, an eight-pose paper flight ready to screen and recut. [Play the film](docs/air-mail.png)
- Capture stills from a live camera or bring in a sequence of photos. Onion skin overlays the last pose in the viewfinder. Set the exposure of each frame, reorder the filmstrip and screen the result at the chosen frame rate.
- Save a looping, full-color animated PNG. A second animator can open the same file offline, recover every film-resolution picture and exposure, and cut a different ending.
- The weaving workbench opens with `one-row-apart weave`. [Weaving guide](docs/shuttleloom.md)

### Shuttleloom · 2026-12-24

- Shuttleloom introduced an offline handweaving workbench. Its first draft, **Breakwater twill**, draws 48 warp ends and 36 weft picks from a four-shaft rising-shed tie-up.
- Edit the threading, tie-up, treadling and yarns. Inspect the cloth in color or trace its structure. Select a face float to locate the longest stretch of exposed warp or weft, including across repeat boundaries.
- Dress a loom from the threading order, yarn counts, heddle counts and treadle ties. Start a piece to fix its draft, then follow the shaft and yarn instructions for each pick. Undo a throw or hand off a saved project with the current piece, its pick count and the next working draft.
- The radio editor has its own entrance at `one-row-apart radio`. [Roomtone guide](docs/roomtone.md)

### Roomtone · 2026-12-23

- Roomtone introduced an offline audio editor for community radio producers. The first piece, **The last ferry**, plays a spoken pier announcement between two bell strikes over a running engine.
- Import PCM WAV recordings, select passages on their waveforms and assemble them into a sequence. Trim, reorder and undo cuts, crossfade adjacent clips and loop a sound bed under the program. Audition a passage or hear the complete mix.
- Download a 48 kHz mono WAV master. Save a portable Roomtone project with the full converted source tapes and sample-accurate edits, then reopen it on another machine.
- Use `one-row-apart host` for the supper board and `one-row-apart studio` for SQL reviews.

### Table Relay · 2026-12-23

- Introduced an offline host board for rotating-table suppers. A host can name the tables, set chair counts, check in guests and keep particular people at a fixed table.
- Seating a round records who shared each table. Later previews use attendance, available chairs and previous meetings to introduce new tablemates. The board explains capacity conflicts and identifies repeat pairs before the host calls a round.
- Print the selected seating or save the whole supper and continue on a second laptop. The board opens directly from disk. The SQL workspace remains available with `one-row-apart studio`.

### SQL Studio

- Send a failed metric's owner a standalone HTML worksheet from **Branch impact**. The owner can request a fix or propose the displayed result as a revised expectation, with their name and reason. Studio replays the returned JSON to produce a receipt or attach the decision to the matching branch report. The same handoff works in the terminal with `one-row-apart response FILE` and `impact --response FILE`.
- Open **Branch impact** in Studio or run `one-row-apart impact --base main` to review the signed promises a branch touches across owner suites. One offline HTML report shows new and existing failures, restored and held promises, and changed SQL files that need an example. Each finding includes its owner, fixture and signed, merge-base and proposed row counts. Studio includes a two-owner example review.
- Report owners can open **Metric sign-off**, review the recorded input and expected rows, name the metrics and select the promises to protect. One JSON suite captures their name, sign-off time, fixtures and repository-relative report paths.
- Run `one-row-apart check SUITE.json` against the current checkout, or choose one with `--root`. A failure identifies the metric and promise and prints the input rows and differences, including duplicate counts. The included `examples/metric-suite.json` checks two reports immediately.

## v0.4.0 · 2026-12-19

- Save a multi-report Studio review as one portable JSON file. Choose a next reviewer, leave a handoff note and select where they should resume. Open it in the browser or with `one-row-apart studio --room FILE` outside the original checkout.
- Record decisions and questions against the SQL and fixture that raised them. Reopening replays saved results in SQLite and restores drafts, search misses and branch provenance. A teammate can answer a question, investigate a copy of its inputs or export a regression test from a prior decision.

## v0.3.0 · 2026-12-18

- Open One Row Apart Studio with `one-row-apart studio`. The local browser app includes six examples, a custom SQL workspace and a review queue for a Git branch's committed changes.
- Edit both queries, the SQLite schema and typed fixture cells. Results update as you edit, with separate views of full outputs and extra row counts. Search for a witness and reduce its fixture while the difference still reproduces.
- Approve either result and download a portable regression test. It checks a maintained SQL file against the frozen result and SQLite database, and runs under Python alone or pytest.

- Added `review --base REF --schema PATH` to check a Git branch's changed SQL files offline. The Markdown report includes witness rows, before-and-after result differences, links to standalone replay bundles and coverage for skipped files and search misses.

- Offline search now tries each component of a composite primary or unique key independently. The new store sales example shows how joining on SKU alone credits a sale to a second store.

## v0.2.0 · 2026-12-15

- Added `find --offline` to search a user's own SQL with deterministic fixtures and save a locally verified replay bundle.
- Added `bench --offline` to measure the same search against the six public cases.
- Added `--planner codex` to the daily proposal script. Codex and Grok use the product vision, repository evidence and the same local proposal validation.

## v0.1.0 · 2026-12-15

- Added a bounded Grok tool-call search over locally verified SQLite fixtures.
- Added portable replay bundles, an offline customer/orders demo and six benchmark cases.
- Added dry-run previews and a daily structured proposal script with local validation.
