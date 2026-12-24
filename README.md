# Shuttleloom

Design a piece of cloth, then take it to a four-shaft loom. Shuttleloom lets a handweaver thread the warp, tie shafts to treadles and see which yarn comes to the surface at every crossing. For each pick, the loom guide shows which treadle to press, which shafts to raise and which yarn to put in the shuttle. A second weaver can pick up halfway through a repeat.

<img src="docs/breakwater-twill.png" width="384" alt="Breakwater twill drawn from its draft. Narrow madder stripes run through a petrol warp, with flax and sage crossing in stepped diamonds.">

*Breakwater twill, the opening draft. The 48 warp ends run vertically. The first of its 36 weft picks runs along the bottom.*

## Open the workbench

Open the workbench file in a browser. The draft, cloth preview and loom guide all run from disk with the network off. [Open Shuttleloom](src/one_row_apart/shuttleloom_assets/index.html)

Or install the launcher with Python 3.11 or newer and run it from any directory.

```sh
python3 -m pip install -e .
one-row-apart
```

`one-row-apart weave` opens the same workbench. Add `--no-browser` to print the local file URL.

## Try the first shift

1. On the **Drafting table**, choose **Structure**. In **Threading**, move the first end from shaft 1 to shaft 3. The bottom-left crossing changes from raised warp to exposed weft. Choose **Undo edit** to restore the sample.
2. Choose **Warp 3 picks** under **Longest face floats**. The outline marks end 4 where it passes over picks 3 through 5. Switch back to **Yarn** to see that stretch in color.
3. Open **At the loom**. Thread the twelve ends in the displayed order four times, giving 40 petrol and 8 madder ends. Connect the treadles as shown. Choose **Start weaving**. For pick 1, press treadle 1, raise shafts 1 and 2 and throw the flax weft. Choose **Mark pick woven** after each throw.
4. After six picks, return to **Drafting table** and load **Gingham study** for the next piece. Choose **Save project**. Open the downloaded `.shuttleloom` file on a second computer with Shuttleloom. **At the loom** resumes Breakwater at pick 7, with treadle 1 and flax. **Drafting table** holds Gingham.

## Draft and weave your own sample

- Name the working draft. The **Threading** grid assigns each warp end to a shaft. **Tie-up** sets the shafts raised by each of four treadles. **Treadling** chooses the treadle for each weft pick. Both sequences read from left to right in working order. A filled tie-up square means that shaft rises. [Guide to reading weaving drafts](https://schachtspindle.com/blogs/faqs/what-is-a-weaving-draft-and-how-do-i-use-it)
- Choose one of the four yarns and click a yarn square beneath an end or pick to apply it. **Edit selected yarn** changes its name and dye color throughout the draft. Add or remove ends and picks to change the repeat. A repeat supports 1–16 positions in each direction and can run 1–12 times across and along.
- The preview shows the face of the whole piece. Warp floats count consecutive picks under one raised end. Weft floats count consecutive ends under one passing pick. Both measurements span internal repeat boundaries and stop at the cloth edges.
- **At the loom** gives the threading order, end counts by yarn, heddle counts and treadle ties. If a used treadle raises every threaded end or none of them, the guide identifies it so you can open a shed before starting. **Start weaving** fixes the draft for that piece. Further design edits belong to the next piece.
- **Undo last pick** backs up one throw, including after the last pick. **Save project** carries both drafts and the exact woven count in one file. Reloading normally restores the current tab. Save the file before closing the tab, moving to another loom or clearing a piece.

## Earlier tools

| Command | What it opens |
| --- | --- |
| `one-row-apart radio` | Roomtone, the offline community radio editor. [Radio guide](docs/roomtone.md) |
| `one-row-apart host` | Table Relay, the rotating-table supper board. [Host guide](docs/table-relay.md) |
| `one-row-apart studio` | SQL Studio for query reviews, metric sign-off and branch impact. The original search and replay commands are also available. [SQL guide](docs/sql-studio.md) |

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

With Node.js 18+ on PATH, pytest exercises the weaving, audio and seating engines. The optional `browser-test` extra and Chromium drive the workbench from its local file, inspect the cloth pixels and transfer a piece between two offline browser sessions. [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
