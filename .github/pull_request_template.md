## Summary
<!-- What and why, one paragraph. Link the TASKS.md ID (e.g. P2-01) and ROADMAP acceptance criteria. -->

## Author
- [ ] I am Dev A (incl. IO work) / Dev B (circle one) and every changed file is in my owned paths (docs/COLLABORATION.md §3)
- [ ] I am NOT approving my own PR: Dev A/IO's PRs are approved by Dev B; Dev B's PRs are approved by Dev A/IO
- [ ] No unrelated refactoring

## Changed areas
- [ ] Schema / migration  - [ ] Contract (`contract/` PR)  - [ ] Backup format / crypto  - [ ] Dependencies  - [ ] Config / manifest  - [ ] UI  - [ ] Docs only

## Verification (run locally on Windows)
- [ ] `npm run verify` passes
- [ ] Tested on emulator / physical device (state which): 
- [ ] New/changed behavior has tests; bug fixes have a regression test
- [ ] Offline behavior checked; no network calls added; no new permissions (or ADR linked)

## Data and security
- [ ] New/changed table or column ⇒ DATABASE.md, SCHEMA.md, backup registry, serializer, upcaster/fixture, round-trip test updated
- [ ] No secrets, keys, passphrases, note content, or backup paths in logs/code
- [ ] No custom cryptography; crypto only through `CryptoPort` (library per ADR-003)
- [ ] UI copy complies with docs/BACKUP_RESTORE.md §9 (if applicable)

## Documentation
- [ ] Docs updated for changed architecture/contracts/commands
- [ ] BRAIN.md current state, TASKS.md status, CHANGELOG.md updated
- [ ] ADR added/updated if a decision changed (reviewed and approved by the other developer)

## Agent report (if AI-assisted)
Changed files · decisions · tests · blockers · next steps:

## Reviewer (the other developer)
- [ ] Reviewed code, tests, docs and ownership; approved in GitHub (author's own approval does not count)

## Reviewer notes
<!-- Anything risky, follow-ups, screenshots. -->
