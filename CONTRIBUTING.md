# Contributing

Airworthy is built clean-room. These rules apply to every contributor.

## Clean-room rules

1. **The design document is the only design input for code.** If it is unclear, fix the
   document first, then the code.
2. **Never install or run other participants' code.** Do not clone, install, execute or copy
   from other hackathon entries, and do not read their source for reference.
3. **Never name other participants or their projects** in this repository: not in code,
   comments, commit messages, issues, docs or the video.
4. **Frozen fixtures are never edited to fit the code.** The fixtures under
   `test/fixtures/` (`scenarios/`, `held-out/`, `battery/`) are frozen with SHA-256 before
   the engine is written (`npm run verify:frozen`). If a case is wrong or missing, add a new fixture file and
   freeze it; leave the old one untouched.

## Vocabulary lint

User-facing text (UI strings, README, JUDGES, DEVPOST, video script) must be clean under
`npm run lint:vocab`. The word list lives in section 12 of the spec; the check is
case-insensitive. Prefer the plain words the product already uses: known issue, owner,
holding, rests on, needs a decision, fixed in, withdrawn, no owner yet, own it, terms, also in.
Internal identifiers and test names are not user-facing.

## Before you open a pull request

```
npm run check     # frozen fixtures + vocabulary lint + tests
```

All three must be clean. Do not skip hooks.
