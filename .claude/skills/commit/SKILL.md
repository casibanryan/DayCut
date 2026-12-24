---
name: commit
description: Commit DayCut changes as small commits grouped by category, then push them. Use when the user asks to commit, push, save the work to git or GitHub, or types /commit.
---

# Commit by category

The aim is a history where each commit has one reason and can be found, reviewed or undone alone.

## 1. Look

Run `git status --short` and `git diff`, and read new files. Work out what changed and why. If there is no repository or no remote,
say so. Create a repository, a remote or a GitHub project only when the user has agreed to it.

## 2. Check

Run the checks in `.claude/CLAUDE.md` that match the changes. If one fails, stop and tell the user. Commit failing work only when
they ask for it, and say so in the message.

Never commit secrets, `.env` files, databases, signing keys, `.claude/settings.local.json`, build output, or test results. If one
shows up, add it to `.gitignore` and tell the user.

## 3. Group

One commit per purpose, in this order when they depend on each other:

| Type | For |
|---|---|
| `build` | Dependencies, build settings, scripts for building or installing |
| `feat` | Something new for the user, together with its unit tests |
| `fix` | A bug fix, together with the test that proves it |
| `refactor` | Restructuring that changes no behaviour |
| `test` | Tests that do not belong to a feature or fix in the same push |
| `docs` | README, `docs/SPEC.md`, feature specs |
| `chore` | Claude setup, editor settings, housekeeping |

- Scope is the area: `app`, `backend`, `android`, `ios`, `e2e` or `claude`.
- Two unrelated features are two commits, even in one category.
- `package.json` and `package-lock.json` go together, with the change that needs them.
- When one file holds two purposes and cannot be split cleanly, put it with the larger one and say so in the message.

## 4. Commit

Stage files by name, never with `git add -A` or `git add .`. Check `git diff --cached --stat` before each commit.

Message: `type(scope): what it does`, in the imperative, at most 72 characters, no full stop. Add a body when the reason is not
obvious. End with the attribution line from the session's instructions, if there is one.

```
feat(app): add free music library

Tracks come from Incompetech and are fetched once, so export works offline.
```

## 5. Push

- Run `git fetch` first. If the remote has new commits, rebase, and stop if there are conflicts you cannot resolve safely.
- Push the current branch. Set the upstream on the first push.
- Never force-push, rewrite pushed commits, or skip hooks unless the user asks for exactly that.

## 6. Report

List the commits in order, say whether the push worked, and name anything left uncommitted and why.
