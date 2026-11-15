# Held-out unit scenarios

These ten files (`H01` to `H10`) were written independently, from `docs/SPEC.md` alone,
without looking at the engine or at the other scenario files. Each expectation follows
mechanically from SPEC sections 3, 4 and 6.

They exist to check the engine against cases it was not tuned on.

Rules:

- Never edit these files to make the code green. If a held-out scenario does not match, fix
  the code.
- If a scenario seems to contradict the spec, raise it and settle it in the spec first;
  only then may the scenario change, with the reason written in the change.
- Same format as `test/fixtures/scenarios/*.json` (SPEC section 6). `hash` and
  `evaluatedAt` are checked by the runner, not stored here.

Change log:

- 2026-11-14: reworded the first rule above (wording only, no scenario changed) so this
  README uses the plain vocabulary of SPEC section 12. Ids keep the `H-NN` pattern that SPEC
  section 6 now states.
