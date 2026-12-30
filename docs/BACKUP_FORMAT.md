# BACKUP_FORMAT.md — Encrypted backup archive, format versions 1 & 2

> Owner: A · any change needs Dev B's approval · Updated: 2026-12-31 · Status: **Format v2 supports Rich Notes & Attachments** ([ADR-003](DECISIONS.md#adr-003), [ADR-004](DECISIONS.md#adr-004), [ADR-026](DECISIONS.md#adr-026)). Flow: [BACKUP_RESTORE.md](BACKUP_RESTORE.md). Contract: [API-CONTRACTS.md C-9](API-CONTRACTS.md#c-9).

## 1. Overview
One self-contained binary file, extension **`.notelybak`**, MIME `application/octet-stream`, suggested name `notely-backup-YYYYMMDD-HHmm.notelybak` (local time). Content = newline-delimited JSON records, encrypted as a libsodium `secretstream` (XChaCha20-Poly1305) keyed by an Argon2id-derived key from the user's passphrase. No key, passphrase, or device secret is ever written to the file. No compression in v1.

## 2. Container layout (all integers big-endian)
| Offset | Size | Field |
|---|---|---|
| 0 | 4 | magic `4C 53 42 4B` ("LSBK") |
| 4 | 2 | `formatVersion` (uint16) = **1** or **2** |
| 6 | 2 | reserved = 0 (reject if non-zero) |
| 8 | 4 | `H` = header JSON length in bytes (1 ≤ H ≤ 16,384) |
| 12 | H | header JSON, UTF-8, keys sorted, no whitespace |
| 12+H | … | sequence of chunks: `uint32 N` ciphertext length, then `N` bytes ciphertext |
`prefix = bytes[0 .. 12+H)`. The **first chunk's associated data is `prefix`**, so any modification of magic, version, or header fails authentication. Later chunks use empty associated data (secretstream authenticates order). The last chunk carries tag `FINAL`; its absence means truncation. Bytes after the FINAL chunk ⇒ reject.

## 3. Header JSON
```json
{"app":"notely","appVersion":"0.1.0","cipher":{"alg":"xchacha20poly1305-secretstream","chunkPlainBytes":65536,"streamHeaderB64":"<24 bytes>"},
 "createdAtUtcMs":1766000000000,"formatVersion":2,
 "kdf":{"alg":"argon2id13","memlimitBytes":67108864,"opslimit":3,"saltB64":"<16 bytes>"},
 "payload":{"compression":"none","encoding":"ndjson-bin-v2"},"schemaVersion":3}
```
Format version 1 uses `"formatVersion":1` and `"encoding":"ndjson-utf8"`. Readers accept format versions 1 and 2; writers emit format version 2.
All header fields are visible and non-secret (app version, schema version, creation time, KDF parameters). They are authenticated, not encrypted. No key-check value is stored: a wrong passphrase and a tampered file both surface as `AUTH_FAILED` ("wrong passphrase or file modified"). Unknown header keys ⇒ reject. `header.formatVersion` must equal the prefix value; `header.schemaVersion` must equal the manifest's.

## 4. Payload records
Plaintext stream records are formatted as length-neutral NDJSON lines (`ndjson-utf8` in v1) or `ndjson-bin-v2` framed records in v2:
- **Format v1 (`ndjson-utf8`):**
  1. `{"t":"manifest","formatVersion":1,"schemaVersion":1|2,"createdAtUtcMs":…,"tables":{"<table>":{"rows":N},…}}`
  2. Row records `{"t":"row","table":"<name>","d":{…}}`
  3. `{"t":"end","rows":<total>}`
- **Format v2 (`ndjson-bin-v2`):** length-prefixed framing (`[uint8 frameType][uint32 payloadLen][payload]`), frame type `0x01` for UTF-8 JSON control/row lines and frame type `0x02` for raw binary attachment chunks (`[16-byte raw attachmentId][bytes]`):
  1. `manifest` (`formatVersion: 2`, includes `"attachments":{"count":C,"bytes":B}` in addition to `tables`)
  2. `row` records in export order (`folders, tags, notes, note_attachments, note_tags, tasks, habits, habit_schedule_versions, habit_archive_periods, habit_checkins, planner_items, planner_completions, planner_exceptions, preferences`)
  3. For each row in `note_attachments`: `att_start` JSON (`id`, `byteSize`, `sha256`), streaming `0x02` binary chunk frames re-encrypted directly inside the archive secretstream (no base64 inflation, bounded 64 KiB memory), and `att_end` (`id`, `byteSize`, `sha256`)
  4. `end` (`rows`, `attachmentCount`, `attachmentBytes`)

Schema version 3 adds `note_attachments` right after `notes`. Format v1 archives restore into schema v3 with `note_attachments` empty. **Never exported:** `device_state`, migration bookkeeping, `attachments.key.v1`, or FTS/derived structures.
Export runs inside **one read transaction** (consistent snapshot) so manifest counts match rows.

## 5. Cryptography
- Passphrase: UTF-8 after NFKC normalization (min 12 characters, [ADR-005](DECISIONS.md#adr-005)).
- Key: `crypto_pwhash` Argon2id (`argon2id13`), 32-byte output, 16-byte random salt, `opslimit`/`memlimitBytes` from the header.
- AEAD: `crypto_secretstream_xchacha20poly1305`; 24-byte stream header in the file header; tags `MESSAGE` for data chunks, `FINAL` for the last. Ciphertext overhead 17 bytes per chunk.
- All calls go through `CryptoPort`; no custom primitives; randomness from the library CSPRNG. Keys/buffers are wiped after use where the binding allows; JS strings cannot be wiped (documented residual risk).

## 6. Limits and bounds
Validated **before** KDF or decryption work. Final since 2026-12-24.
| Item | Rule |
|---|---|
| File size | ≤ 512 MiB (else `NOT_A_BACKUP`/`INSUFFICIENT_STORAGE` as appropriate) |
| Header length H | 1…16,384 |
| `chunkPlainBytes` | 4,096…1,048,576 (writer default 65,536); chunk ciphertext N ≤ `chunkPlainBytes`+17 and ≥ 17 |
| KDF `alg` | exactly `argon2id13` |
| KDF `opslimit` | 2…10 (creation: calibrated within 2…6) |
| KDF `memlimitBytes` | 64 MiB…256 MiB (creation: 64…128 MiB) |
| Salt / stream header | exactly 16 / 24 bytes after base64 decode |
| Line length | ≤ 4 MiB |
| Total rows | ≤ 2,000,000; per-table counts must equal manifest |
| JSON nesting | ≤ 8 |
| Tables/columns | only known tables/columns for the declared `schemaVersion`; anything else ⇒ `MALFORMED_RECORD` |
| Time | KDF and import are cancellable; no unbounded loops |

## 7. Writer algorithm
1. Validate passphrase; calibrate KDF (cached for the session) within creation bounds.
2. Generate salt; derive key; init stream; build header; write `prefix` to `cache/backup/<name>.notelybak.partial`.
3. Open one read transaction; count rows per table; emit manifest, rows, end through the stream in `chunkPlainBytes` chunks (last = FINAL). Memory use bounded by chunk + current row.
4. fsync, close, rename `.partial` → `.notelybak`. Wipe key. Return `CreatedBackup`.
5. Interrupted writer ⇒ only a `.partial` file exists in cache; it is deleted by the next sweep and never offered to the user.

## 8. Reader algorithm (verify and restore share steps 1–6)
1. Check size, magic, `formatVersion` (unknown higher ⇒ `UNSUPPORTED_FORMAT_VERSION`), reserved, H, header JSON schema (Zod strict), bounds (§6), `schemaVersion` ≤ app's (else `SCHEMA_NEWER_THAN_APP`).
2. Derive key (resource failure ⇒ `KDF_RESOURCE_FAILURE`).
3. Pull first chunk with AD = `prefix`; failure ⇒ `AUTH_FAILED`.
4. Pull remaining chunks in order; any failure ⇒ `AUTH_FAILED`; end of file before FINAL ⇒ `TRUNCATED`; bytes after FINAL ⇒ `MALFORMED_RECORD`.
5. Parse lines, validate each record with Zod for the declared `schemaVersion`; manifest first, end last; counts equal ⇒ else `COUNT_MISMATCH`.
6. Restore only: upcast rows from `schemaVersion` to current ([ADR-016](DECISIONS.md#adr-016)), insert into staging ([BACKUP_RESTORE.md](BACKUP_RESTORE.md)). Verify-only: discard rows.

## 9. Versioning
- `formatVersion` changes only when the container, header semantics, record structure, or crypto change. Readers support all known versions ≤ their own; writers write the latest. v1 is the first version; no v0 exists.
- `schemaVersion` = DB schema version at export time. A schema change needs an upcaster plus a fixture archive (`tests/fixtures/backup/`) and does **not** change `formatVersion`.
- Adding an exported table: update registry, DATABASE.md, SCHEMA.md, §4 list, serializer, coverage test, fixture.
- Never remove support for a released version without an ADR.

## 10. Fixtures
`tests/fixtures/backup/` holds archives per `formatVersion`/`schemaVersion` plus deliberately broken variants (flipped header bit, flipped chunk bit, truncated, reordered/duplicated chunk, oversize KDF params, oversize line, wrong counts). Fixtures use a documented **test-only** passphrase and contain no real data.
