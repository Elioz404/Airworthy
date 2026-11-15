# System battery: what a rule chain gets wrong

Seven hand-authored system cases in the SPEC section 7 format. Each one starts from a set of
known-issue cards and a small Jira world, feeds a sequence of events, and states what must be
true after each step. The eval (`npm run eval`, planned: it lands with the engine) runs every case against the Airworthy system model and
against the five naive rules described in [naive-rules.md](naive-rules.md).

Each file also carries `why_rules_fail`: a concrete account of what the naive chain writes in
that case and why it differs from the expected result. Case B-7 is the honest exception: a
scheduled rule handles a due date that goes by with no event.

The demo project is Planner Web (key PLN): PLN-7 is the workaround task, PLN-118, PLN-212 and
PLN-215 are the bugs shipped as known issues, versions 4.1 and 4.2 are released, 4.3 and 4.4
are not. Account ids: `acc-ana` (Ana R.), `acc-luis` (Luis P.), `acc-sam`, `acc-dev`,
`acc-sup`.

| id | file | title | what it checks |
|---|---|---|---|
| B-1 | B1-two-supports-one-returns.json | Two supports give way, only one comes back | PLN-7 leaves Done, fix moves 4.3 → 4.4, PLN-7 returns: still needs a decision, with fix-moved as the only reason |
| B-2 | B2-one-support-three-cards.json | One support holds up three known issues across two releases and two owners | `holdingUp` on PLN-7 is exactly 3 with owners `acc-ana`, `acc-luis`; all three flip together; JQL count 3 (PLN-230 only relates to PLN-7 and has no card) |
| B-3 | B3-released-without-fix.json | A version is released without the fix done | 4.3 released: PLN-118 and PLN-212 close as fixed, PLN-215 gets released-without-fix and "also in 4.3"; closed cards stay closed when PLN-7 later leaves Done |
| B-4 | B4-bulk-move-one-entry.json | Thirty issues moved out of a version right after its release | 30 issues moved 4.3 → 4.4 within 120 s of the release: exactly one grouped audit entry; a move by another person inside the 120 s joins it; a later move opens a second |
| B-5 | B5-duplicate-out-of-order-events.json | Duplicated and out-of-order events | Two transitions in the same second, repeated event ids and a late, earlier-stamped fix-version change: final state equals that of the de-duplicated world |
| B-6 | B6-cached-property-edited.json | Someone edits the cached property by REST | `propertyTamper` writes a wrong state in both directions and a wrong `holdingUp`: after each step the stored state equals the computed one |
| B-7 | B7-due-date-no-event.json | The due date goes by with no event | `clockAdvance` to the due instant: past-due exactly at T, not one second earlier |

Notes:
- Expectations were derived by hand from SPEC sections 3, 4, 7 and 8, and cross-checked with a
  throwaway reference model before freezing.
- B-2 also states `holdingUpOwners` (`{K: [accountId, ...]}`, distinct owners of the open cards
  resting on K, sorted). It is not one of the step fields listed in SPEC 7.2; a runner that does
  not know it skips it.
- In B-4, the detector creates a card with no owner for each of the 30 bulk-moved bugs (none
  had a card); only three of them are spot-checked. Steps 3 and 4 add `auto-PLN-332` and
  `auto-PLN-331`.
