# A release desk for reporting teams

## By 31 December 2026

Before a reporting change ships, the person accountable for the number can answer three questions. Which promise does this change affect? What would a customer or a store actually see? Who agreed to ship that behavior?

Start with a weekly release. Ada has placed zero orders, yet the proposed customer report gives her one. The retail team's store total still holds. A newly added forecast has no signed example. The release lead can put the customer decision in front of its owner, keep the retail evidence, and ask for a first example for the forecast. Each person can do their part without reading a SQL diff or accessing production data.

The year-end deliverable is a **release decision a teammate can reproduce**. Opening that decision in a fresh checkout should recover the exact revision, the affected owners, the examples they saw and the outcome they accepted. A fix should close the original failure. An intentional redefinition should preserve the old promise and record who accepted its replacement.

| Date | What the team should be able to demonstrate |
| --- | --- |
| Dec 21 | Open one branch impact report for multiple owners. Replay each affected promise at the merge base and proposed commit, and show changed SQL that still needs an example. |
| Dec 24 | Give an owner a broken example, let them request a fix or propose a revised expectation with a reason, and hand the decision back with its evidence. |
| Dec 28 | Rehearse a second revision. Follow the same promise through a fix and surface decisions that need another look after their evidence changes. |
| Dec 31 | Publish one portable release record. From a clean checkout a teammate can explain why the release went ahead, identify outstanding coverage, and rerun the accepted examples. |

## After December

In January, build the contract library from the releases teams actually reviewed. An owner should be able to find “a customer with no orders,” add a second customer, and use that scenario across reports to discover another definition that needs a decision.

In February, let teams follow a published number back through successive releases. Start with a changed total, find the first release that changed the example, read the owner's reason and replay it locally.

Keep the evidence small enough to inspect. Preserve duplicate rows, empty tables and errors. Keep a signed example, a search miss and an uncovered report distinguishable wherever a release decision travels.
