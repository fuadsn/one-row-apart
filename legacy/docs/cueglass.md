# Cueglass

Call the captions for a live play. Cueglass gives a small theatre two windows on one laptop. The operator sees the script, a private cue to watch for and the next line on standby. On the projector, the audience sees the words when the operator calls them. When the curtain falls, the company can take home subtitles timed to that performance.

![A 12-second cue diagram from The Parcel Room. The private standby moves ahead while the audience holds its line. A blackout interrupts cue 03 before the same words return.](parcel-room-calls.gif)

## Call the first scene

Open the local HTML file directly in a browser, or install the launcher with Python 3.11 or later. The booth runs from disk on a single laptop with an extended display. The audience monitor also works for a one-screen rehearsal. [Open Cueglass](../src/one_row_apart/cueglass_assets/index.html)

```sh
python3 -m pip install -e .
one-row-apart booth
```

1. *The Parcel Room* opens with **Inez turns the brass key** on standby. Choose **Open audience window**, move that black window to the projector and double-click it for full screen. Return keyboard focus to the booth.
2. Choose **Start take** when the camera starts. Press **G** on Inez’s turn of the key. Her first line appears in English and French, and the second cue goes on standby.
3. Suppose the actors skip a line. Select **Inez taps the glass** in the running order. The audience keeps reading the first line until you press **G** again. The arrow keys also move standby.
4. Press **B** to black out for a pause. Press **B** again to restore the last line, or **G** to go straight to the cue on standby. Use **On screen** to call both languages or just one. A cue with no translation uses its original wording.
5. Choose **Finish take** at curtain. The screen clears. **Download VTT** saves the words and times from the audience output, including language changes and repeated calls. Download each take you want to keep before closing the tab.

In the 12-second sample take, cue 02 was skipped. Cue 03 went dark at 6.500 seconds, returned at 8.250 and switched to French at 9.000. A video player can use the resulting five captions as a subtitle track. [Sample take](../examples/parcel-room-rehearsal.vtt) · [WebVTT format](https://www.w3.org/TR/webvtt1/)

`one-row-apart booth` opens Cueglass by name. `one-row-apart booth --no-browser` prints its local file URL.

## Bring the company’s script

Choose **Edit script** to write in the booth, or **Open text file** to bring a UTF-8 script from another operator. A `#` line names the show, `##` begins a scene and `@` introduces the private cue. The original audience text follows. Each optional translation line begins with `|`.

```text
# Matinée
## The platform

@ Bea folds the timetable
You kept my seat.
| Tu m’as gardé une place.

@ The porter closes the door
[The latch clicks.]
| [Un déclic.]
```

Use up to two lines per language and 80 characters per line. A show can contain 500 cues in a file of up to 512 KiB. **Apply to booth** checks the script, clears the screen and puts its first cue on standby. A line-numbered error lets you fix a draft while the loaded show stays callable after you close the editor. **Save script** downloads an editable `.cue.txt` file to take to the next venue.
