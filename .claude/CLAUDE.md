# DayCut

Phone video editor for daily vlogs. `app/` is Quasar, Vue 3 and Capacitor. `backend/` is FastAPI with SQLite.

- What the product does and must keep doing: `docs/SPEC.md`. Read it before changing behaviour.
- Decisions and gotchas from earlier work: @memory.md
- Setup and commands: `README.md`

## How we develop: spec first

1. For a new feature or a change in behaviour, copy `docs/specs/TEMPLATE.md` to `docs/specs/NNN-short-name.md` and fill it in.
2. Get the user's agreement on the spec before writing code.
3. Build it. Turn each acceptance check into a test where possible.
4. Run the checks below.
5. Update `docs/SPEC.md` to match, and set the feature spec's status to Done.
6. When the user asks to commit or push, use the `commit` skill: small commits, one per category and purpose.

Bug fixes, refactors and dependency updates need no feature spec. If a fix shows that `docs/SPEC.md` is wrong, correct it.

## Checks

- App, in `app`: `npm test` and `npm run typecheck`
- Backend, in `backend`: `.venv\Scripts\python -m pytest` (Mac/Linux: `.venv/bin/python -m pytest`)
- Anything the user sees or taps: `npm run e2e -- --build` in `app` with an Android emulator running. The `tester` agent runs it
  and explores the change.
- Anything touching video, sound or native code: also try it on a phone with `npm run qr`

## Memory

When you learn something a later session needs and the code does not show, add it to `.claude/memory.md`: a decision and its
reason, a trap, a constraint. One short entry each. Correct or delete entries that stop being true. No secrets or personal details.
