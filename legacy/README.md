# Second Pull

Turn a picture into a postcard you can print with two inks. Second Pull gives a community printmaker the two black masters for the press and a colour proof made from the same marks. Lift either plate to see what it carries. Slide the second pass sideways to see which edges will show if the sheet slips.

![Market Oranges in vermilion and petrol. Bare cream stock forms the highlights, and the darkest leaves carry both inks.](docs/market-oranges.png)

## Pull the first pair

Open the print table directly from disk in a modern browser, or use the Python 3.11+ launcher. The starter photograph, *Market Oranges*, was generated for this edition with ImageGen and is packed with the app. [Open the print table](src/one_row_apart/second_pull_assets/index.html)

```sh
python3 -m pip install -e .
one-row-apart
```

1. Switch between **Original**, **Plate 1**, **Plate 2** and **Overprint**. At the medium grain, the card holds 300 × 200 marks. In *Market Oranges*, 14,253 of those positions carry both inks.
2. In **Overprint**, move **Across** two steps. The second impression moves 1 mm to the right. Look at the cut orange, then choose **Centre plate 2** to bring the edges back together.
3. Pick the two ink colours and the paper stock. Change **Mark size** for a finer or coarser stipple. The press separates the picture again and shows how much of the card each ink covers.
4. Choose **A4** or **US Letter**, then **Download plate PDF**. Print the two black masters single-sided at actual size and check the 50 mm rule. The first page carries ink 1 and the second carries ink 2. Align the four crosses for both pulls and trim at the corner ticks. [Print the sample masters](docs/market-oranges-plates.pdf)

## Measure a test pull

Choose **Measure a pull** and **Try sample scan**. The sample combines the two *Market Oranges* masters with the petrol ink **1.5 mm right and 0.5 mm down** at both corners. Choose **Preview measured pull** to see the slip on the card. **Preview adjustment** moves plate 2 **1.5 mm left and 0.5 mm up**. The crosses meet.

![The untrimmed Market Oranges sheet, the split upper-left cross, the two inks aligned after the move, and the printed 50 mm rule.](docs/registration.png)

For your own pull, choose **Open scan** and select a face-up PNG, JPEG or WebP. Tap the sheet to aim the loupe, then tap in the loupe to mark both ends of ink 1’s **50 mm rule**, from printed left to right. Mark each ink’s cross centre at the upper left and lower right of the card. The table averages the two shifts and shows what each corner would look like after the move. **Clear marks** lets you practise on the sample. [Full-size sample scan](src/one_row_apart/second_pull_assets/market-oranges-scan.png)

**Save readings** keeps the six pixel positions. With Node.js 18+, run `one-row-apart register my-scan-marks.json` to read the press move again, or `one-row-apart register` to try the sample.

## Measure an ink pair

Choose **Measure inks → Try sample strip**. The sample simulates Madder followed by Indigo on Oat cover. Click **Sample at crosshair** four times to read the bare paper, each ink alone and the overlap. **Save recipe** downloads those readings with the ink names, stock and pass order.

Choose **Try Plum Branch**, then **Open recipe…** and select the file you just saved. Click the middle of the right-hand plum. The table reads **Both inks · #684253**. Both black masters carry that mark. Saving the editable edition keeps the measured recipe with the picture.

![The four patches on the sample strip beside the Plum Branch proof. Mark 216, 135 on the right-hand plum carries both inks and reads #684253.](docs/ink-recipe.png)

For a shop strip, enter the ink names in press order and name the stock. **Download strip PDF** makes two registered masters for the selected sheet size. Print both passes at 100% on the same face. When dry, choose **Open strip scan…**. Aim on the scan, then click inside each patch in the loupe. Select a patch again to retake its reading. **Use recipe on card** separates the current picture with those four colours.

The CLI can print a blank strip or put a saved recipe on an edition. This example puts the sample recipe on *Market Oranges*. [Sample recipe](examples/madder-indigo-oat.ink.json)

```sh
one-row-apart ink-strip --sheet a4 --out ink-strip.pdf
one-row-apart plates --recipe examples/madder-indigo-oat.ink.json --out measured-oranges.pdf
```

## Choose a halftone on paper

Choose **Proof strip → Try the orange slice** to frame the cut fruit in *Market Oranges* with the measured Madder and Indigo recipe. Tap the picture to move the 40 × 30 mm frame to another detail, or use the arrow keys. **Download proof strip PDF** puts the current stipple (A), fine round-dot (B, 2 mm between centres) and coarse round-dot (C, 4 mm) on one pair of masters. [Print the sample strip](docs/orange-slice-strip.pdf)

![The framed orange slice and three overprints reconstructed from its strip masters. The stipple holds the pale rim in small marks, while the two round screens break it into progressively larger dots.](docs/halftone-strip.png)

Print both passes at 100% on the same face and align the crosses. When the strip dries, circle the letter that holds the detail you want. Select that letter at the table and choose **Apply screen to card**. The full-card masters carry the same marks you saw in the crop. **Save editable edition** keeps the crop, screen and recipe for a reprint.

The first command prints the orange slice. For your own edition, give the crop’s left and top distances in millimetres, then print the card with the winning screen.

```sh
one-row-apart proof-strip --out orange-slice-strip.pdf
one-row-apart proof-strip my-card.pull --crop 23 17 --out trials.pdf
one-row-apart plates my-card.pull --screen round-fine --out card.pdf
```

## Edit the plates by hand

Choose **Edit plates → Try the signed plum**, then choose **Proof strip detail** under **Work area** to enlarge the right-hand plum. Switch between **Plate 1 alone** and **Plate 2 alone**. The curved highlight is white on both. The little leaf beside the fruit prints only on the Madder plate.

![Signed Plum Branch with the same detail before and after brushwork. The two black masters both leave the highlight bare. Only plate one carries the leaf signature.](docs/plate-brush.png)

On your own card, drag with **Bare paper**, **Ink 1**, **Ink 2** or **Both inks**. Choose a width in millimetres, or **One mark** for a fine correction. You can paint with either plate lifted. If you change grain, each new mark reads the brushwork at its centre. **Restore screen** brings back the halftone under the brush, even after you reopen the file.

**Save editable edition** keeps the brushwork with the picture, screen and recipe in a version 4 `.pull` file. To print the sample or reprint your saved card from the command line, run

```sh
one-row-apart plates --sample signed-plum --out signed-plum.pdf
one-row-apart plates my-card.pull --out reprint.pdf
```

## Trap a seam

Choose **Trap a seam → Try Harbour Flags**. The crosses on the sample pull put plate 2 **0.5 mm right**. In the left loupe, paper shows between the two colours of the upper flag. In the right loupe, a **0.5 mm** spread of ink 1 closes the gap. Choose **Plate 1 alone** to see the extra column of marks. **Add trap to master** approves it for printing. [Sample test pull](src/one_row_apart/second_pull_assets/harbour-flags-scan.png)

![The upper flag before and after trapping. The displaced proof loses its paper line, and the aligned first master gains one column along the 42 mm seam.](docs/seam-trap.png)

On your own card, use **Measure a pull** to set the slip, or try the registration sliders. Pick a join on the aligned card, choose which ink to spread and enter a width in millimetres that fits the mark size. To try another width, return to **Trap a seam** and choose **Undo last trap**. **Save editable edition** carries traps on screened marks in a version 5 `.pull` file.

The CLI takes the seam’s distance from the left and top trim, then the width, all in millimetres. Add `--trap-ink 2` to spread the second ink.

```sh
one-row-apart plates --sample harbour-flags --trap 75 50 0.5 --out trapped-flags.pdf
```

## Lay out two cards on a press sheet

Choose **Press sheet → Try Oranges & Leaves**. *Market Oranges* and *Bay Leaves* share Madder and Indigo on Oat cover. Each trims to 150 × 100 mm on A4, with 8 mm between cuts. Switch from **Both inks** to **Drum 1 alone** to see the sun on the lower card. **Drum 2 alone** carries the bay sprig. [Print the sample drum masters](docs/oranges-and-leaves-drums.pdf)

![The two fronts on an A4 sheet beside their Madder and Indigo masters. The eight trim corners line up on both passes.](docs/oranges-and-leaves.png)

For your own pair, select **Top front** or **Bottom front** and place the card from the table or choose **Open front…** for a saved `.pull`. Both fronts need the same ink recipe or matching ink and paper swatches. Each keeps its own screen, brushwork and traps. Portrait cards turn clockwise to fit. Choose A4 or US Letter, set the four printable margins and leave at least 2 mm for the gutter. **Download drum masters** makes one page per pass. Print at 100%, align the crosses and trim at the ticks.

**Save sheet layout** packs both fronts and the cut positions into one `.pullsheet` file. Use **Open sheet…** or the CLI to print it again. **Inspect on table** opens the selected front for a closer look. If you edit it, place it again when you approve the changes.

```sh
one-row-apart press-sheet --out oranges-and-leaves.pdf
one-row-apart press-sheet top.pull bottom.pull --sheet letter --gutter 6 --margins 12 10 10 10 --out run.pdf
one-row-apart press-sheet saved.pullsheet --out reprint.pdf
```

## Print a back for each front

Choose **Press sheet → Try Oranges & Leaves → Turn sheet over**. The short-edge turn takes the top of the sheet to the bottom. On the reverse, **Leaves** reads upright at the top, behind the bay sprig. **Oranges** reads upright at the bottom, behind the orange card. Choose **Long edge** to turn the sheet left to right and keep the cards in the same rows. [Print the sample back master](docs/oranges-and-leaves-back.pdf)

![The A4 sheet before and after a short-edge turn. The orange front at the top pairs with the four-line Oranges back at the bottom. The leaf front pairs with the three-line Leaves back at the top.](docs/short-edge-turn.png)

Select a front to change its **Printed credit**, **Address lines** and **Illustration**. Choose one **Back ink** for the whole sheet. **Download back master** makes one black page with the same cuts as the fronts. Let both front passes dry, turn the stock as shown, and print the back at 100%. Check the crosses through the sheet before cutting.

**Save sheet layout** keeps both designs, the drum and the turn together. Older sheets start with a plain back for each front. Credits use the PDF’s built-in Western typefaces. To change the saved credits for one CLI print, give them in front order, top first.

```sh
one-row-apart press-sheet --back --out oranges-and-leaves-back.pdf
one-row-apart press-sheet saved.pullsheet --back --out reprint-back.pdf
one-row-apart press-sheet top.pull bottom.pull --back --turn long --back-ink 1 --credits "Orchard" "Herb garden" --out backs.pdf
```

## Run the edition through the press

Choose **Press run → Try shift handoff**. The order was for 20 of each card. Two backs smeared, leaving 18 good orange cards and 18 good leaf cards. The next shift needs two fresh sheets. Record **2 good, 0 spoiled** on Front 1, then Front 2, then Back to fill the order. [Open the sample handoff](examples/oranges-and-leaves.pullrun)

![The Oranges & Leaves shift ticket shows 18 of each card accepted. Two sheets are still due on every pass. Only Front 1 has stock ready to feed.](docs/press-run-handoff.png)

For a new order, choose **Press sheet → Try Oranges & Leaves** or place your own pair. Choose **Run this sheet**, enter the quantity of each card and start the run. Count good and spoiled sheets as each batch comes off the drum. **Save run** packs the approved sheet, batch counts and shift notes into one `.pullrun`. On the next laptop, choose **Press run → Open run…** to pick up the count or print the same masters.

The CLI can read the ticket, record a batch in a new file, or start a fresh order on a saved layout.

```sh
one-row-apart press-run examples/oranges-and-leaves.pullrun
one-row-apart press-run examples/oranges-and-leaves.pullrun --record front-1 2 0 --out evening.pullrun
one-row-apart press-run saved.pullsheet --order 20 --out order.pullrun
```

## Inspect individual cards

Choose **Press run → Try missing ink**. The sample simulates the last pull in an order of twenty. Select **Ink 2 · Indigo** under **Compare marks**. The red overlay traces the whole missing bay sprig. The orange card matches both masters. Choose **Keep card** for Market Oranges and **Reject card** for Bay Leaves, then **Record both cards**. The orange order is full. One leaf card is still due.

![The scanned pull has a bare Madder sun on the lower card. The Indigo overlay highlights 40,538 missing marks on Bay Leaves and none on Market Oranges.](docs/missing-indigo-inspection.png)

For your own run, scan the untrimmed front of a sheet leaving the back pass. Before counting it in a batch, choose **Attach pull…** and open a PNG, JPEG or WebP. Mark the four outer crosses clockwise from the upper left, using the loupe. The table compares each mark with the four dried colours in the sheet’s recipe. Switch between the aligned scan, approved fronts and either ink’s differences. **Save run** keeps a working scan of up to four megapixels, the cross readings and both card decisions. [Practise with the sample scan](examples/missing-indigo.png)

The CLI can read the same overlay counts and record decisions in top-to-bottom order.

```sh
one-row-apart press-run --sample-inspection --out last-sheet.pullrun
one-row-apart press-run last-sheet.pullrun --decide keep reject --out sorted.pullrun
```

## Reissue an edition at a second shop

Choose **Press run → Try second shop** and select *Bay Leaves*. The sample shows the accepted pull from an order for 20 of each card on Oat cover. Choose **Try Blue flax** to see the same ink marks on the receiving shop’s paper. Under **Original masters and finished run**, either PDF downloads exactly as the first shop packed it. You can also take out the recipe and the full reference scan. [Sample shop package](examples/oranges-and-leaves.pullpack)

![Bay Leaves on the first shop’s accepted Oat cover pull beside the Blue flax proof. The original order has 20 of each card accepted and the reissue starts at 0 of 12.](docs/second-shop-reissue.png)

Choose **Open local recipe…** for readings from your own strip. Enter the local quantity and choose **Start reissue**. Count each pass as usual. **Save run** keeps the local count, the stock proof and the original package together for the next shift. [Blue flax sample recipe](examples/madder-indigo-blue-flax.ink.json)

To send your own edition, start with a measured recipe. Inspect one sheet, keep both cards and finish the order. Choose **Pack for a second shop**, select the accepted reference sheet and **Save shop package**. The other printer can take that file to an offline table and choose **Open shop package…**.

```sh
one-row-apart press-pack finished.pullrun --out signed.pullpack
one-row-apart press-sheet signed.pullpack --out approved-drums.pdf
one-row-apart press-sheet signed.pullpack --back --out approved-back.pdf
one-row-apart press-run signed.pullpack --order 12 --recipe examples/madder-indigo-blue-flax.ink.json --out flax.pullrun
```

## Check back registration before cutting

Choose **Press sheet → Try back register sample**. On the short-edge Oranges & Leaves sheet, the back crosses sit **2 mm down** from the front targets. Under **Inspect**, choose **Upper left cross**. Select **Preview press move** to shift the back **2 mm up**, as seen from the printed back. All four crosses meet. Switch to **Whole sheet** to see both postcard cuts.

![The turned front cuts over the printed backs of Leaves and Oranges. Enlarged readings show the back cross 2 mm low on the pull and aligned after moving it up.](docs/back-registration.png)

For your own pull, open the saved press sheet or run and choose **Check back registration**. Scan each face of the same untrimmed sheet with a little scanner bed visible on all four sides. Open both scans (PNG, JPEG or WebP, up to 32 MiB and 32 megapixels per face). In the loupe, mark the four **paper corners**, clockwise from the upper left as you read that printed face. Then mark the four **outer cross centres** in the same order. On the front, use the ink whose trim ticks you will cut to. Each scan gets its scale and orientation from its own paper edges. [Practise with the front scan](src/one_row_apart/second_pull_assets/cut-check-front.png) · [Back scan](src/one_row_apart/second_pull_assets/cut-check-back.png)

The light table turns the front using the sheet’s saved edge and lays its cuts over the back scan. The press move is the average correction across the four corners. Check the remaining error at each corner before cutting, especially if the sheet fed at an angle. **Save back readings** keeps the pixel sightings, layout and turn for the CLI.

```sh
one-row-apart register --back
one-row-apart register --back my-back-readings.json
```

## Trim the finished stack

Choose **Press sheet → Try trim sample**. *Market Oranges* and *Bay Leaves* sit off-centre on A4, with 8 mm between the trim edges. Choose **Backs up**. The short-edge turn puts the Leaves credit at the top and Oranges at the bottom. [Open the sample sheet](examples/trim-stack.pullsheet) · [Print its cut ticket](docs/trim-stack-ticket.pdf)

Keep that face up for the stack. At each cut, rotate the named edge against the back gauge. The solid green line shows that edge, the dashed red line shows the blade, and hatching marks the waste. Choose **Mark cut done** to see the piece that goes to the next cut.

| Cut | Edge at the gauge | Sample setting | After cutting |
| --- | --- | ---: | --- |
| Left margin | Original right | 176 mm | Discard 34 mm |
| Right margin | Trimmed left | 150 mm | Discard 26 mm |
| Head | Original bottom | 256.5 mm | Discard 40.5 mm |
| Foot | Trimmed top | 208 mm | Discard 48.5 mm |
| Lower pile | Trimmed bottom | 100 mm | Set aside Market Oranges. Keep the 108 mm piece. |
| Gutter | Trimmed top | 100 mm | Discard 8 mm. Keep Bay Leaves. |

![With the backs up, cut five releases the Oranges pile. The sixth cut removes the hatched strip from Leaves. The two finished fronts each measure 150 × 100 mm.](docs/trim-stack.png)

Each pile finishes at 150 × 100 mm. **Download cut ticket** gives the cutter the six settings, diagrams and checkboxes. On your own edition choose **Make cut ticket** from the press sheet or its run. The ticket follows that sheet’s paper, margins, gutter, fronts and saved turn.

If a square impression landed off-centre, open **Measure the first sheet** before the first cut. Give the distances from the original left and top paper edges to the upper-left corner of the **top front**, even when cutting backs up. Check the opposite corner, then choose **Use measured corner**. A front printed 1 mm right and 1 mm down on the sample measures 35 and 49.5 mm. The backs-up ticket now calls for 175 mm at the first cut and 257.5 mm at the third.

The CLI uses the same guide for two saved fronts, a sheet, a run or a shop package. These commands use the sample in this guide’s `examples/` directory.

```sh
one-row-apart press-sheet examples/trim-stack.pullsheet --cut-ticket --back --out cuts.pdf
one-row-apart press-sheet examples/trim-stack.pullsheet --cut-ticket --back --front-trim 35 49.5 --out measured-cuts.pdf
```

## Bring a picture to the shop

**Open picture** accepts a local PNG, JPEG or WebP up to 16 MiB and 32 megapixels. The picture fits a 150 × 100 mm card, turning the card upright for portrait artwork. The whole image stays on the card. Transparent margins leave bare stock.

The separation engine chooses among bare paper, one mark from either ink, or both inks at the same position. Stipple spreads the colour error into neighbouring marks to reproduce intermediate tones. Round-dot screens gather each plate’s fine marks into dots. With ink swatches, the proof estimates transparent inks by multiplying their colours over the stock. With a measured recipe, the separation and proof use the four colours read from the dried strip.

**Save editable edition** packs the working picture and print settings into a `.pull` file. Another shop can **Open edition**, print the same plates, or choose a different pair of inks. The working picture is 600 × 400 pixels, or 400 × 600 in portrait. The registration sliders belong to the proof. The masters always share the same origin.

`one-row-apart press` opens the table by name. `one-row-apart --no-browser` prints the local file URL. With Node.js 18+ installed, the launcher can also make the masters directly. The first command uses the included photograph. The second reads an edition saved at the table.

```sh
one-row-apart plates --out first-pull.pdf
one-row-apart plates market-oranges.pull --out reprint.pdf
```

## Earlier tools

| Command | Workspace |
| --- | --- |
| `one-row-apart booth` | Cueglass live surtitle booth. [Operator’s guide](docs/cueglass.md) |
| `one-row-apart blink` | Third Plate astronomy club blink comparator. [Observing guide](docs/third-plate.md) |
| `one-row-apart mend` | Mendboard repair café floor board. [Run a clinic](#run-a-clinic) |
| `one-row-apart atlas` | Slot Atlas cardboard terrain workshop. [Terrain guide](#slot-atlas) / [kit](docs/kestrel-saddle.pdf) |
| `one-row-apart block` | Crosscount dance rehearsal floor. [Captain’s guide](docs/crosscount.md) |
| `one-row-apart canal` | Liftwater science museum canal lock. [Visitor guide](docs/liftwater.md) |
| `one-row-apart fold` | Pennyfold pocket gamebook press. [Writing and folding guide](docs/pennyfold.md) |
| `one-row-apart animate` | Stillturn stop-motion camera. [Filmmaking guide](docs/stillturn.md) |
| `one-row-apart weave` | Shuttleloom handweaving workbench. [Weaving guide](docs/shuttleloom.md) |
| `one-row-apart radio` | Roomtone community radio editor. [Radio guide](docs/roomtone.md) |
| `one-row-apart host` | Table Relay supper board. [Host guide](docs/table-relay.md) |
| `one-row-apart studio` | SQL reviews and metric sign-off. The SQL commands also run by name. [SQL guide](docs/sql-studio.md) |

### Run a clinic

Open `one-row-apart mend` for the Riverside Repair Café. Enter the owner, item and problem, choose a bench, then **Check in item**. Fixers can update the status or leave a note. **Print slip** gives the owner their ticket number. **Save clinic** writes the benches, tickets, statuses and notes into one JSON file another volunteer can reopen with **Open clinic**. [Open Mendboard](src/one_row_apart/mendboard_assets/index.html)

### Slot Atlas

Open `one-row-apart atlas` to turn a grid of elevations into slotted cardboard ribs. The workshop or `one-row-apart cut SURVEY.csv` prints a full-size kit. [Kestrel Saddle kit](docs/kestrel-saddle.pdf)

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

Node.js 18+ runs the print engine tests under pytest. With Poppler installed, the tests read the ink marks, back credits and trim positions from the PDFs. FFmpeg reads the paper edges and cross centres from the two sample scans. The optional `browser-test` extra exercises picture import, registration, ink sampling, proof strip selection, plate brushing, seam trapping, sheet turns, edition handoffs, press runs, card inspection and back registration in Chromium. [Product vision](VISION.md) · [Roadmap](ROADMAP.md)

MIT © 2026 Fuad Sanin. [License](LICENSE)
