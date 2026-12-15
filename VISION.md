# One Row Apart

A reviewer looking at a change from `COUNT(order_id)` to `COUNT(*)` should be able to answer “Which customer's total changes?” before the refactor ships. Give them the two queries and the schema, and they should be able to hand back a tiny database, the two different answers and a test the author can keep.

Fuad Sanin is building One Row Apart for the analytics engineer maintaining a revenue report, the backend developer changing a query in a SQLite app and the teammate who has to reproduce the discrepancy. They often have the SQL in Git and no production rows they can share. An invented, constraint-valid fixture can travel with the pull request.

## The next two months

| Target | What a reviewer should be able to do | How we'll tell it works |
| --- | --- | --- |
| Dec 15–28 | Run a first check on their own SQL with Python and SQLite alone. Bring in Grok when they want model-guided candidates. | Run the same offline command twice on a nullable join or duplicate-producing refactor. The saved rows and diff agree on both runs. Record catches and misses on the six public cases. |
| Dec 29–Jan 11 | Read the smallest useful version of a noisy witness in a review. | Start with a fixture containing unrelated rows. Repeatedly remove a row if SQLite still accepts the fixture and the queries still differ. Verify the reduced bundle with the standalone replay script. |
| Jan 12–25 | Turn an accepted witness into a regression test for the SQL file the team actually edits. | Export a test with the agreed expected rows. Show it passing on the accepted query and failing when the original regression is reintroduced. |
| Jan 26–Feb 15 | Decide what to try after a miss and where another day of development would help. | Invite maintainers to contribute shareable query pairs. Record the search mode and budget for each run and a replay bundle for each catch. Use a reproducible miss to choose the next fixture pattern or Grok search improvement. |

Longer term, opening a pull request that changes a reporting query should be enough to start the check. The reviewer sees which customer's total moved, opens the tiny database and records the intended output as a test. The next person to edit the query inherits both the test and the example that explains it. Grok can explore cases the local fixtures missed. SQLite decides whether each proposed fixture is valid and whether the outputs differ.
