# AGENTS.md — Mandatory rules for every AI coding agent

> Applies to all agents (Antigravity or otherwise) on both developers' machines. Owner: Dev A (IO). Updated: 2026-12-16.

## 0. Before writing any code
1. Read [BRAIN.md](BRAIN.md), then [TASKS.md](TASKS.md), then the docs for the module you touch (table below). Read relevant contracts in [docs/API-CONTRACTS.md](docs/API-CONTRACTS.md) and relevant ADRs in [docs/DECISIONS.md](docs/DECISIONS.md).
2. **Inspect the repository first** (list directories, open the files you will edit). Never assume a file, function, package or feature exists. Never invent implemented features; if the docs describe it but the repo does not contain it, it is not implemented.
3. There are exactly two developers: **Dev A** (who also holds the Integration Owner / **IO** responsibility) and **Dev B**. Confirm which one you are working for (ask if unclear) and that every file you will change is owned by that developer ([ownership table](docs/COLLABORATION.md#3-file-ownership)). Files owned by someone else: do not edit; propose a change via a `contract/` PR or note it in your report. The only exception is pull request 1 and its review fixes (`claude/full-product-build`, [ADR-021](docs/DECISIONS.md#adr-021), Proposed).

| Touching | Also read |
|---|---|
| database, repositories | DATABASE.md, SCHEMA.md |
| dates, recurrence, stats | ARCHITECTURE.md §Time, SCHEMA.md §Derived rules |
| UI | DESIGN.md, API-CONTRACTS.md |
| backup, crypto, restore | BACKUP_FORMAT.md, BACKUP_RESTORE.md, SECURITY.md |
| setup, builds | TECH_STACK.md |

## 1. Hard rules
- Work on a feature branch; never commit to `main`; one PR per task ([COLLABORATION.md](docs/COLLABORATION.md)).
- **Do not install, upgrade, remove or pin packages**, and do not edit `package.json`, lockfile, `app.config.ts`, `android-config/` without IO (Dev A) approval and the other developer's PR review. Propose packages with name, purpose, license, maintenance, compatibility evidence.
- **Do not change contracts** (`src/core/contracts/**`, API-CONTRACTS.md), the schema, or any ADR decision silently. Use a `contract/` PR. Do not override DECISIONS.md.
- No unrelated refactoring, renaming, formatting sweeps or "improvements". Smallest diff that meets acceptance criteria.
- No speculative features, abstractions or placeholders for things not in the current phase.
- **No network access at runtime**: no `fetch`, sockets, analytics, remote fonts, push tokens, cloud SDKs. Dev-time package downloads from registries only.
- **No cloud dev tooling**: no Expo Go, EAS Build/Update, Snack, browser IDEs. Local Gradle dev builds only.
- Dates only via `core/time`; IDs only via `core/ids`; results via `Result<T,E>`; validation via Zod at boundaries. Never call `new Date()`/`Date.now()` outside `core/time`.
- Never log note content, passphrases, keys, file paths of backups, or user data. Logs carry error codes only.
- **Cryptography**: never write or modify cryptographic primitives. Use only the approved library behind `CryptoPort`. If the candidate fails verification or an API is missing, **stop and report to IO**; do not pick an alternative.
- New persistent table or column ⇒ update DATABASE.md, SCHEMA.md, backup registry, serializer and round-trip test **in the same PR** (backup coverage rule).
- Dev B must not implement serialization, encryption or database access. Dev A must not implement screens.
- Windows-first ([ADR-002](docs/DECISIONS.md#adr-002)): commands are PowerShell; paths short; LF line endings. macOS was used for pull request 1 only and does not replace the Windows checks (S-6).
- Update documentation in the same PR whenever architecture, contracts, ownership, commands or current state change (BRAIN.md current state, TASKS.md, CHANGELOG.md).

## 2. Done means
Typecheck, lint and tests pass locally (`npm run verify`); acceptance criteria in ROADMAP.md for the task are met; docs updated; PR template completed.

## 3. Required final report (every task)
- **Changed files** (path list)
- **Decisions** made or proposed (reference ADR IDs; flag any needing IO)
- **Tests** added/run and results
- **Blockers / contradictions found** in docs or repo
- **Next steps**

## 4. Stop and ask when
Ask the human developer you work for; for IO matters that is Dev A, and the change must still be reviewed and approved by the **other** developer. **Agents never approve PRs, and nobody approves their own PR** (A's PRs need B's approval; B's PRs need A/IO's approval — [COLLABORATION.md §1](docs/COLLABORATION.md)). Stop and ask when:
A contract/ADR must change · a package is needed · a spike fails · docs contradict each other or the repo · the task needs files you do not own · anything touches security, crypto, backup format or schema.
