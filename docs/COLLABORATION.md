# COLLABORATION.md — Two developers, one repo

> Owner: A (IO) · Updated: 2026-12-16 · Rules apply to humans and AI agents ([../AGENTS.md](../AGENTS.md)).

## 1. Roles (two people)
There are exactly **two developers**:
- **Developer A** owns the database, services/engines, backup engine, serializers and cryptography integration, **and also holds the Integration Owner (IO) responsibility**: shared contracts, project configuration, dependencies, documentation consistency, PR integration and final approvals.
- **Developer B** owns UI, navigation, design system, notes presentation, dashboard, planner/statistics presentation, backup screens, document-picker integration and local reminder UI/scheduling.
"IO" is used throughout the docs as a **responsibility held by Dev A, never as a third person**. Each developer runs their own Antigravity install on their own Windows laptop; GitHub is for source control, review and docs only ([ADR-002](DECISIONS.md#adr-002)).

**One exception, pull request 1 only:** the first complete build changes paths of both owners in one pull request and was made on a Mac ([ADR-021](DECISIONS.md#adr-021), **Proposed**). The review rule below is not part of the exception: Dev A reviews and approves it, and nothing is merged before that. Everything in this file applies unchanged to every other pull request.

### Two-person review rule (mandatory)
| PR author | Reviews and approves | Integrates (merges) |
|---|---|---|
| Dev A (including any IO work) | **Dev B** | Dev A, only after B's approval |
| Dev B | **Dev A / IO** | Dev A / IO |
- Nobody approves their own PR. IO authority does not let Dev A approve an A-authored PR. An AI agent's approval does not count.
- Wherever a document says "IO approval": for a change authored by Dev B it means Dev A/IO's approval; for a change authored by Dev A/IO it means Dev B's approval of that PR is the required independent check.
- Decisions proposed by Dev A/IO (ADRs, dependencies, contract or schema changes, backup-format changes) take effect only after Dev B approves the PR. An unresolved objection leaves the previously accepted state unchanged.
- Branch protection (configured in P0-02): PR required, 1 approval, review from Code Owners required, stale approvals dismissed, rules also apply to administrators (so the repository owner cannot bypass), force pushes and branch deletion disabled.

## 2. Git workflow
- `main` is protected: no direct pushes. All work via feature branches and PRs; squash merge; linear history.
- Branch names: `feat/a/<scope>-<desc>`, `feat/b/<scope>-<desc>`, `fix/<a|b>/<desc>`, `docs/<desc>`, `contract/<desc>`, `chore/<desc>`, `spike/<id>-<desc>`. Example: `feat/a/habits-checkin-service`.
- Commits: Conventional Commits (`feat(habits): …`). One logical task per PR; keep PRs small (< ~400 changed lines where possible).
- Before opening a PR: `git fetch && git rebase origin/main`, run `npm run verify` locally, fill the PR template.
- Review and merge follow the **two-person review rule in §1**: the other developer always approves; protected paths (§3) need no extra approver beyond that rule.
- Merge rules: no failing local verification; no unresolved comments; docs updated; CHANGELOG line added; TASKS.md status updated.
- No CI dependency: the local gate is `npm run verify` ([ADR-019](DECISIONS.md#adr-019)).
- Never commit: `android/`, `ios/`, build outputs, keystores, `local.properties`, `.env`, IDE-private settings, real user data.

<a id="3-file-ownership"></a>
## 3. File ownership
"Required approver" is always the **other** developer (§1). "A (IO)" = owned by Dev A in the IO capacity. Paths match [ARCHITECTURE.md §3](ARCHITECTURE.md#3-repository-tree-owners-in-brackets-final).
| Path | Owner | Required approver | Notes |
|---|---|---|---|
| `README.md`, `BRAIN.md`, `AGENTS.md`, `TASKS.md`, `CHANGELOG.md` | A (IO) | B | B proposes updates via PR; A/IO integrates |
| `docs/` (default) | A (IO) | B | per-file authors below |
| `docs/DATABASE.md`, `docs/SCHEMA.md`, `docs/BACKUP_FORMAT.md`, `docs/BACKUP_RESTORE.md`, `docs/SECURITY.md` | A | B | |
| `docs/DESIGN.md` | B | A | |
| `docs/API-CONTRACTS.md`, `docs/DECISIONS.md`, `docs/TECH_STACK.md` | A (IO) | B | B comments on every change |
| `.github/` | A (IO) | B | |
| `scripts/` | A (IO) | B | |
| `app.config.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, lint/format/jest config | A (IO) | B | dependency changes only here |
| `android-config/` | A | B | backup rules, config plugin |
| `assets/` | B | A | no network assets |
| `tests/fixtures/` | A | B | |
| `src/app/` | B | A | thin routes |
| `src/design-system/` | B | A | |
| `src/core/contracts/` | A (IO) | B | mirrors API-CONTRACTS.md |
| `src/core/db/` (schema, migrations, DbGate, registry, compose) | A | B | schema change = `contract/` PR |
| `src/core/{time,ids,result,preferences,logger}/` | A | B | |
| `src/features/{tasks,habits,notes,planner,stats}/data/` | A | B | |
| `src/features/{tasks,habits,notes,planner,stats}/ui/` | B | A | |
| `src/features/dashboard/ui/`, `src/features/settings/ui/` | B | A | |
| `src/features/backup/engine/` | A | B | crypto/format changes: B reviews closely |
| `src/features/backup/platform/`, `src/features/backup/ui/` | B | A | |
`__tests__/` folders follow the owner of their parent folder. A file with no row is owned by A (IO) until assigned.

## 4. Avoiding overlap
- Parallel work starts only after the relevant contract is merged. Ownership is by path; never edit a file you do not own — open an issue (`contract_change` or `feature_request`) or request the change in the owner's PR.
- Schema, navigation root, dependencies and shared config are single-writer (A, B, IO respectively) as above. Navigation root (`src/app/_layout`) is B's; new routes by A are requested via issue.
- Two PRs must not modify the same file; if unavoidable, IO sequences them.

## 5. Contract changes
Follow [API-CONTRACTS.md C-13](API-CONTRACTS.md#c-13); the reviewer is always the other developer (§1). Breaking a merged contract without the process is a blocker defect.

## 6. Agent session starter (paste at the beginning of every Antigravity agent session)
```
You are working as Dev <A|B> on this repo. First read AGENTS.md, BRAIN.md, TASKS.md and the docs relevant to the task
(see the table in AGENTS.md). Inspect the repo before editing; do not assume files exist. Only edit files owned by Dev <A|B>
(docs/COLLABORATION.md §3). No dependency or contract changes without IO approval. When finished, report: changed files,
decisions, tests, blockers, next steps. Task: <paste task ID and acceptance criteria from docs/ROADMAP.md>
```
(Do not assume the IDE loads AGENTS.md automatically; always include the starter.)

## 7. Communication
Disagreements about contracts or ADRs are settled between A and B under the review rule in §1; decisions are recorded in DECISIONS.md. Blockers are raised in the PR or an issue, not worked around.
