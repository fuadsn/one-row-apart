# Table Relay

Table Relay seats a community supper. Check people in, keep a facilitator at each table, and give everyone a fresh group at the next course. The host runs the evening from a local browser board that remembers who has already shared a table.

## Open the host board

From a checkout, open [the host board](src/one_row_apart/table_relay_assets/index.html) from disk in your browser. The board runs offline, including seating, saving and reopening a supper.

With Python 3.11 or newer, you can also install the launcher and open the board from any directory.

```sh
python3 -m pip install -e .
one-row-apart
```

`one-row-apart host --no-browser` prints the local file URL.

## Run two courses at Juniper Hall

1. The board opens with nine guests and twelve chairs. Asha stays at **Window**, Inez at **Garden** and Tom at **Hearth**. Choose **Seat round 1** to call the tables. The assignments become part of the supper's history.
2. Enter **Nell** under **Guest name** and choose **Check in**. Round one still shows the people who sat together. Choose **Prepare round 2**. All ten guests have seats, the three hosts stay put, and the preview shows **12 first-time pairs · 0 repeat pairs**.
3. Choose **Seat round 2**. Use **View seating** to look back at round one, or **Print tables** for a copy to put on the wall.
4. Choose **Save supper**. Open the host board on another laptop and choose **Open supper** to load the downloaded JSON. The next preview uses the same guest list, fixed tables and meeting history.

## Host your own supper

Choose **New supper**, name your tables, enter the chair counts and paste the names of people already here, one per line. You can start with an empty guest list. Use **Check in** for arrivals, clear **Here** when someone steps out, and use **Stay at** to give someone a fixed table. Guests with identical names have distinct guest numbers.

The board seats everyone marked here or explains what prevents the round. It checks the room's capacity and each fixed table, gives a lone host company where possible, and spreads groups across the available tables. It tries up to 32 seating orders to reduce previous meetings. When a pair meets again, expand **See repeat tablemates** to see who and how often. Some rooms and fixed seats make repeats unavoidable.

Only **Seat round** records meetings. A preview, a change in attendance or a later course leaves earlier assignments intact. Reloading normally restores the current tab. Save a supper file before closing the tab or changing devices. Each supper supports up to 16 named tables with 2–16 chairs each, 128 guests on the list and 32 seated rounds.

## Development

```sh
python3 -m pip install -e '.[test]'
python3 -m pytest -q
```

With Node.js 18+ on PATH, pytest also runs the seating engine against complete suppers, late arrivals, repeat pairings and capacity conflicts. The optional `browser-test` extra and Chromium exercise the host controls and file handoff.

The [roadmap](ROADMAP.md) follows a supper from one room to a neighborhood of hosts. The [SQL Studio guide](docs/sql-studio.md) covers the earlier SQL review workspace, signed metric suites, branch impact, search and replay commands.

MIT © 2026 Fuad Sanin. [License](LICENSE)
