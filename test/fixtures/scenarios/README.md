# Unit scenarios

Hand-authored inputs and expectations for `evaluate(card, world, now)` (SPEC sections 3-6).
Each file holds one scenario in the SPEC section 6 format. Expectations were derived by hand from the rules.

| id | file | title | covers |
|---|---|---|---|
| S-001 | S01-holding-all-supports-hold.json | All three supports hold | HOLDING baseline: done, fixIn and due all satisfied |
| S-002 | S02-holding-no-supports.json | Card with no supports holds | Empty restsOn with an owner is HOLDING |
| S-003 | S03-no-owner-no-supports.json | Detector card with no owner and no supports | NO_OWNER for a silent-move card (owner null, restsOn []) |
| S-004 | S04-no-owner-beats-needs-decision.json | No owner while supports give way | Precedence: NO_OWNER over NEEDS_DECISION; reasons are [] |
| S-005 | S05-no-owner-beats-checking.json | No owner while a support is missing | Precedence: NO_OWNER over CHECKING (done key absent from world) |
| S-006 | S06-withdrawn-beats-fixed.json | Withdrawn card whose fix shipped | Precedence: WITHDRAWN over FIXED (defect done, 4.3 released) |
| S-007 | S07-withdrawn-beats-no-owner-and-checking.json | Withdrawn card with no owner and unreadable supports | Precedence: WITHDRAWN over NO_OWNER and CHECKING; reasons [] |
| S-008 | S08-fixed-done-and-released.json | Defect done and its fix version released | FIXED with fixedIn = released fix version |
| S-009 | S09-fixed-beats-needs-decision.json | Fix shipped while the workaround left Done and the due date went by | Precedence: FIXED over NEEDS_DECISION; reasons [] |
| S-010 | S10-fixed-beats-no-owner.json | Fix shipped on a card with no owner | Precedence: FIXED over NO_OWNER |
| S-011 | S11-fixed-beats-checking.json | Fix shipped while a support is unreadable | Precedence: FIXED over CHECKING (done key in unreadable) |
| S-012 | S12-fixed-in-first-released-in-order.json | Two released fix versions | fixedIn is the first released version in fixVersions order, not the support's version |
| S-013 | S13-fixed-skips-unreadable-version.json | First fix version unreadable, second released | FIXED needs a readable released version; unreadable 4.3 is skipped, fixedIn 4.4 |
| S-014 | S14-done-but-not-released-holds.json | Defect done, fix version not yet released | FIXED requires released: done alone is HOLDING |
| S-015 | S15-released-without-fix.json | Version released while the defect is not done | FIXED requires done; released-without-fix reason |
| S-016 | S16-left-done-actor-from-last-exit.json | Workaround left Done twice | left-done actor/at from the LAST status entry from Done to not Done |
| S-017 | S17-left-done-no-changelog.json | Workaround not Done, no changelog | left-done with actor and at null when no matching entry |
| S-018 | S18-left-done-exact-done-name-only.json | Only the exact status name Done counts | Entries from 'Resolved' and Done-to-Done are ignored; earlier Done exit is used |
| S-019 | S19-fix-moved-to-later-version.json | Fix moved 4.3 to 4.4 | fix-moved with to = another version |
| S-020 | S20-fix-removed-to-null.json | Fix version removed after bouncing | fix-moved with to null, taken from the LAST entry whose from is the support version |
| S-021 | S21-fix-moved-no-changelog.json | Fix version missing with no changelog | fix-moved with to, actor and at all null when no entry from V |
| S-022 | S22-fix-moved-and-released-without-fix.json | Fix moved and version released without it | One fixIn support yields fix-moved then released-without-fix |
| S-023 | S23-fix-moved-defect-done-not-fixed.json | Defect done but its fix moved to an unreleased version | Not FIXED (4.4 unreleased); no released-without-fix because defect is done |
| S-024 | S24-past-due-exact-boundary.json | Due exactly at now | past-due when now === T (now >= T) |
| S-025 | S25-due-one-ms-before.json | One millisecond before due | No past-due when now = T - 1 ms |
| S-026 | S26-multiple-reasons-support-order.json | Three supports give way at once | Reasons follow restsOn order (due, fixIn, done), not code order |
| S-027 | S27-two-done-supports-both-left.json | Two workarounds both left Done | Two left-done reasons in support order |
| S-028 | S28-checking-done-key-missing.json | Workaround issue missing from the world | Key absent from world.issues counts as unreadable: CHECKING |
| S-029 | S29-checking-beats-needs-decision.json | Unreadable support next to readable reasons | Precedence: CHECKING over NEEDS_DECISION; all reasons listed in support order |
| S-030 | S30-checking-defect-unreadable-once.json | Defect unreadable under two fixIn supports | Unreadable defect blocks FIXED and appears once, at its first position |
| S-031 | S31-checking-fix-moved-then-version-unreadable.json | Fix moved away from a version that cannot be read | fixIn yields fix-moved then unreadable version |
| S-032 | S32-checking-version-in-unreadable-list.json | Fix version listed as unreadable | Version in world.unreadable (present in versions) yields unreadable |
| S-033 | S33-defect-unreadable-without-fixin-holds.json | Defect unreadable but no support needs it | Defect only matters for CHECKING when a fixIn support needs it |
| S-034 | S34-checking-defect-unreadable-skips-version-checks.json | Defect unreadable and its fix version unreadable too | An unreadable defect makes a fixIn support yield only the defect key; the version checks are skipped (SPEC 4) |
| S-035 | S35-repeated-readable-support-yields-twice.json | The same workaround listed twice | Only unreadable reasons are de-duplicated: a repeated readable support yields its reason each time |
| S-036 | S36-last-entry-by-time-not-array-order.json | Changelog stored out of time order | LAST changelog entry is the latest by at, not the last in the array (left-done and fix-moved) |
