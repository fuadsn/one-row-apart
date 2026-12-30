# Crosscount

Block a dance phrase and put it on the rehearsal floor. In the opening quartet, Nia and Sol have eight counts to trade places. Both know where to finish. On count four they land on the same mark.

Crosscount gives dance captains a floor measured in metres, a cast they can move at tempo, and a way to find close passes between formations. Give Nia a passing mark, run the company through the exchange, then send her a personal call card she can walk with her phone in hand.

<img src="side-door.png" width="960" alt="Two floor plans on count four of Side Door. In the original exchange Nia and Sol coincide. In the revised phrase Nia is 1.5 metres farther upstage and Sol stays on the original path.">

## Open the rehearsal floor

From a checkout, open the local HTML file directly. The floor, score editor and call cards work offline. [Open Crosscount](../src/one_row_apart/crosscount_assets/index.html)

With Python 3.11 or newer, install the launcher and run it from any directory.

```sh
python3 -m pip install -e .
one-row-apart block
```

`one-row-apart block --no-browser` prints its local file URL.

## Rehearse Side Door

1. In **Spacing check**, select **Nia and Sol**. The playhead goes to count 4, where they are 0 m apart. Both are 5 m from the left tape and 2 m from the front tape.
2. Under **Formations**, leave the count at 4, name it **Passing mark**, and choose **Add formation**. The new formation captures everyone where they were already headed.
3. With Nia selected in **Cast marks**, set **From front tape (m)** to **3.5** and choose **Place mark**. Sol keeps the original path. Every pair now meets the 1 m target throughout the phrase.
4. Select **00 Places**, then **Run phrase** to watch the revised sixteen counts at 96 counts per minute. Choose **Get Nia's call card**. Open the downloaded HTML on another device and use **Next call** to walk her marks, or **Print all calls** for a paper copy. [Nia's revised call card](side-door-nia.html)

The floor reads left to right from the audience, with the front tape at the bottom. Dancers move in straight lines at a steady pace between marks. The spacing check measures their closest centre-to-centre distance along each move, including fractions of a count.

## Block your own piece

Choose **New piece**, set the floor dimensions and enter up to sixteen dancers. Select a formation to place dancers by dragging their discs, tapping a new spot for the selected dancer, or entering tape measurements. Taps and drags snap to a quarter metre. Set a formation at a later count to extend the score, up to count 256. Each added formation starts from the cast's positions at that count.

**Rehearsal settings** changes the title, tempo and spacing target. **Undo edit** takes back a misplaced mark or a removed formation. **Save score** gives another captain an editable copy of the whole company. **Open score** restores it on a different floor computer. Browsers that allow local storage also keep the last edited score on reload. Find the original quartet under **New piece → Load Side Door**.
