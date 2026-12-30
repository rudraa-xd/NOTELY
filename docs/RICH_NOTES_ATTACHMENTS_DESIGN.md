# Rich Notes & Attachments — Architecture & Contract Proposal

> **Status:** Proposed (Milestone 1 — awaiting Dev B review and Dev A/IO approval per [COLLABORATION.md §1](COLLABORATION.md#1-roles-two-people))
> **Branch:** `contract/rich-notes-attachments`
> **Author:** Dev A (Rudra, Integration Owner)
> **Updated:** 2026-12-29
> **Proposed ADR:** [ADR-026](DECISIONS.md#adr-026)

> Throughout this document, **Verified Fact** identifies behavior directly observed in the current repository source code, **Recommendation** identifies proposed architecture, and **Unresolved** identifies open decisions requiring human approval before implementation begins.

---

## 1. Feature Overview and Acceptance Criteria

### 1.1 Goal
Transform Notely Notes into lightweight, strictly offline, Notion-style ordered pages supporting mixed Markdown text, inline images (`JPG`, `JPEG`, `PNG`, `WebP`), and inline `PDF` document attachments in exact user-authored sequence.

### 1.2 Functional Acceptance Criteria
1. **Ordered inline composition:** Users can write Markdown text, place the cursor at any position, insert an image or PDF at that position, continue writing above and below the inserted media, and insert additional media at arbitrary positions.
2. **Exact order preservation:** Reading mode, edit mode, note reopening, note archiving/unarchiving, and app restart preserve the exact sequence of paragraphs, headings, lists, images, and PDF cards. No bottom-of-note gallery fallback.
3. **Supported formats:**
   - Images: `JPG` / `JPEG` (`image/jpeg`), `PNG` (`image/png`), `WebP` (`image/webp`) rendered inline in reading mode and as inline blocks in edit mode.
   - Documents: `PDF` (`application/pdf`) rendered as inline attachment cards showing filename and size, and openable through Android's document viewer (`ACTION_VIEW`).
4. **Local encrypted persistence:** Imported files are copied into app-controlled private storage (`Paths.document.uri/attachments/`) and encrypted at rest using approved `NotelySodium` (`libsodium 1.0.22`) `crypto_secretstream_xchacha20poly1305` streams.
5. **Safe removal & lifecycle:** Removing an attachment deletes it cleanly without disturbing surrounding text. Deleting a note removes its attachment rows and encrypted files. Interrupted imports leave neither broken DB rows nor orphaned files.
6. **Offline & backup compatibility:** Zero network calls or permissions. Full encrypted backups (`.notelybak`) include all attachments and their ordering, verify attachment integrity, restore onto a new device with the target device's key, and remain backward-compatible with format v1 backups.
7. **Legacy Markdown compatibility:** All existing plain Markdown notes continue to open, render, search, edit, and back up without data loss.

### 1.3 Verified Baseline Facts (Current Codebase)
- `notes` table ([src/core/db/schema/index.ts](../src/core/db/schema/index.ts)) stores `id`, `folder_id`, `title` (≤ 200), `body` (`TEXT`, capped at `200_000` chars in Zod `NoteInputSchema`), `is_pinned`, `archived_at`, `created_at`, `updated_at`.
- `NoteEditor` ([src/features/notes/ui/note-editor.tsx](../src/features/notes/ui/note-editor.tsx)) currently edits `draft.body` in one multiline `<TextInput>` and renders `MarkdownView` ([src/features/notes/ui/markdown-view.tsx](../src/features/notes/ui/markdown-view.tsx)) using `parseMarkdown()` ([src/features/notes/ui/markdown.ts](../src/features/notes/ui/markdown.ts)).
- `useNoteDraft` ([src/features/notes/ui/use-note-draft.ts](../src/features/notes/ui/use-note-draft.ts)) debounces writes (`500 ms`), serializes updates through a promise `chain`, and flushes on background/unmount.
- `NoteRepository.search()` ([src/features/notes/data/note-repositories.ts](../src/features/notes/data/note-repositories.ts)) runs SQL `LIKE ... ESCAPE '\'` over `title` and `body`, active notes before archived notes (PD-3), subject to the ≤ 300 ms / 5,000-note benchmark gate (ADR-017).

---

## 2. Ordered-Content Architecture Comparison and Recommendation

### 2.1 Why a Single Plain `<TextInput>` Is Insufficient
In React Native on Android, a single multiline `<TextInput>` maps to a native `EditText`, which cannot host interactive inline `<Image>` views or PDF attachment cards inside the text buffer without replacing the entire editor with a heavy native/WebView rich-text engine (explicitly rejected for MVP in [TECH_STACK.md](TECH_STACK.md)).

The persistence model must therefore cleanly support **segmented editing** (multiple Markdown `<TextInput>` segments interleaved with inline media components) while preserving order, Markdown compatibility, search performance, and crash-safe persistence.

### 2.2 Options Evaluated

| Criterion | Option A: Canonical Markdown `notes.body` with reserved block tokens + `note_attachments` | Option B: Normalized `note_blocks` table (`note_id, position, kind, markdown_text, attachment_id`) |
|---|---|---|
| **Cursor-based insertion & splitting** | **High reliability when paired with segmented UI:** UI parses `notes.body` into `NoteSegment[]` (`markdown` \| `attachment`). Inserting at `{ segmentIndex, selection }` splits that text segment into `[before, attachment, after]` and serializes back to `notes.body`. Raw tokens are never exposed in `<TextInput>`. | Same segmented UI needed. On every split/merge/reorder, persistence must re-number or insert/delete multiple `note_blocks` rows. |
| **Ordering guarantees** | Single string (`notes.body`) defines total order atomically in one row update. No cross-row position collisions or partial reorder states. | Relies on integer/fractional `position` column across multiple rows; concurrent/rapid autosaves risk `UNIQUE(note_id, position)` conflicts unless every save replaces all blocks of the note. |
| **Markdown compatibility** | **Native:** Existing Markdown notes (`notes.body`) require zero row migration. `parseMarkdown` adds one block type (`attachment`). | Existing `notes.body` must be split/migrated into `note_blocks`, or dual-read logic maintained indefinitely. |
| **Search (`LIKE`) & previews** | `notes.body` stays the single search target (strip `::att[uuid]` tokens in `plainPreview` and exclude token syntax in `search`). Keeps `substr(body, 1, 200)` list query fast (ADR-017). | Requires either joining/aggregating `note_blocks` across 5,000 notes (hurting the 300 ms search target) or duplicating text in `notes.body` (two sources of truth). |
| **Autosave behavior** | Fits `useNoteDraft` directly: serialized promise chain sends one `notes.update()` per debounce/flush. | Multi-row diffing or full-block replacement on every 500 ms autosave tick. |
| **Editing & deletion** | Removing an attachment splices it from `NoteSegment[]`, merges adjacent Markdown segments seamlessly, and reconciles `note_attachments` in one transaction. | Deleting a block leaves gaps unless re-indexed or fractional-indexed; DB FK prevents orphan IDs automatically. |
| **Migration complexity (v2 → v3)** | **Additive only:** `CREATE TABLE note_attachments (...)`. Zero rewriting of existing `notes` rows. | Must transform every existing `notes` row into `note_blocks` rows during migration v3 and in backup v1/v2→v3 upcasters. |
| **Database integrity** | Logical referential integrity between tokens in `notes.body` and `note_attachments` **must be enforced by `NoteRepository` / `AttachmentService`** (reject unknown/foreign IDs; strip/reconcile on save). | SQLite `FOREIGN KEY (attachment_id)` enforces block-to-attachment links directly at the DDL level. |
| **Low-end Android performance** | 1 row read from `notes` + 1 indexed query on `note_attachments (note_id)`. Minimal SQLite WAL churn on 500 ms autosaves. | Higher WAL write amplification when rewriting/reordering N block rows during continuous typing. |

### 2.3 Recommendation: **Option A (with Strict Segmented Editor & Repository Reconciliation)**
**Recommendation:** Adopt **Option A** — keep `notes.body` as canonical UTF-8 Markdown with reserved standalone block tokens, store attachment metadata in `note_attachments`, and require the UI editor to render ordered `NoteSegment[]` (`markdown` segments + `attachment` blocks) rather than exposing raw tokens in a single `<TextInput>`.

**Token syntax recommendation:** Use an unambiguous, single-line block marker that does not collide with standard Markdown links, HTML comments, or common English search terms (e.g., `"attachment"` or `"image"`):
```text
::notely-att[01941234-5678-7abc-8def-0123456789ab]
```
- **Why this token:**
  - Recognized **only** when appearing as a full trimmed line (`/^::notely-att\[([0-9a-f-]{36})\]$/`).
  - Does not contain words like `image`, `pdf`, or `attachment`, minimizing false hits in SQL `LIKE` search (and `NoteRepository` can additionally normalize/strip tokens or reject raw token spoofing).
  - Human-inspectable in unit tests and UTF-8 NDJSON backups while occupying only 51 bytes per attachment.
- **Strict invariant:** `NoteRepository.create` / `update` validates every `::notely-att[<id>]` token in `body`:
  - Every referenced `<id>` must exist in `note_attachments` **and** belong to that `note_id` (foreign or unknown attachment IDs fail with `VALIDATION_FAILED` / `NOT_FOUND`).
  - Duplicate references to the same `<id>` inside one note are rejected (`VALIDATION_FAILED`) so 1 attachment = 1 position = unambiguous lifecycle.
  - Note `body` cap (`200_000` chars) should either measure text excluding token lines or remain `200_000` (sufficient for ~3,900 tokens if empty, or text-only limit enforced cleanly; see §15).

---

## 3. Database and Attachment Metadata Design

### 3.1 New Table: `note_attachments` (Exported, Schema Version 3)
Added to `src/core/db/schema/index.ts`, `BACKUP_TABLE_REGISTRY` (placed immediately after `notes` in `EXPORTED_TABLES`, before `note_tags`), and [DATABASE.md](DATABASE.md).

```sql
CREATE TABLE `note_attachments` (
  `id` text PRIMARY KEY NOT NULL,
  `note_id` text NOT NULL,
  `kind` text NOT NULL,
  `mime_type` text NOT NULL,
  `file_name` text NOT NULL,
  `byte_size` integer NOT NULL,
  `sha256` text NOT NULL,
  `stream_header_b64` text NOT NULL,
  `width` integer,
  `height` integer,
  `created_at` integer NOT NULL,
  FOREIGN KEY (`note_id`) REFERENCES `notes`(`id`) ON UPDATE no action ON DELETE cascade,
  CONSTRAINT "ck_att_kind" CHECK("note_attachments"."kind" IN ('image', 'pdf')),
  CONSTRAINT "ck_att_mime" CHECK("note_attachments"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  CONSTRAINT "ck_att_kind_mime" CHECK(
    ("note_attachments"."kind" = 'image' AND "note_attachments"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp'))
    OR
    ("note_attachments"."kind" = 'pdf' AND "note_attachments"."mime_type" = 'application/pdf')
  ),
  CONSTRAINT "ck_att_name" CHECK(length("note_attachments"."file_name") BETWEEN 1 AND 255),
  CONSTRAINT "ck_att_size" CHECK("note_attachments"."byte_size" BETWEEN 1 AND 52428800),
  CONSTRAINT "ck_att_sha256" CHECK(length("note_attachments"."sha256") = 64),
  CONSTRAINT "ck_att_header" CHECK(length("note_attachments"."stream_header_b64") = 32),
  CONSTRAINT "ck_att_dims" CHECK(
    ("note_attachments"."width" IS NULL AND "note_attachments"."height" IS NULL)
    OR
    ("note_attachments"."width" > 0 AND "note_attachments"."height" > 0)
  )
);
CREATE INDEX `idx_note_attachments_note` ON `note_attachments` (`note_id`, `created_at`);
```

### 3.2 Column Semantics
- `id`: UUIDv7 (`Id`), also determines the encrypted storage filename: `attachments/<id>.enc`.
- `note_id`: Owning note (`ON DELETE CASCADE`). An attachment belongs to exactly one note.
- `kind`: `'image' | 'pdf'`.
- `mime_type`: Validated against actual file magic bytes on import (never trusted solely from filename extension or Android URI metadata): `'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'`.
- `file_name`: Sanitized display filename (control chars, path separators `/`, `\`, `..`, NUL stripped; truncated safely to 1..255 chars; fallback `'image.jpg'` / `'document.pdf'`). Never used as an OS filesystem path.
- `byte_size`: Exact **plaintext** byte length (`1 .. 52,428,800` = 50 MiB proposed cap; exact cap pending approval in §15).
- `sha256`: Lowercase 64-char hex SHA-256 of the **plaintext** bytes, verified on decryption, backup export, backup verify, and restore.
- `stream_header_b64`: Base64-encoded 24-byte libsodium `secretstream` header (`32` base64 chars, unique per encrypted `.enc` file on the current device).
- `width`, `height`: Optional positive integer dimensions (for images, null for PDFs) to reserve layout height and prevent scroll jump while loading.
- `created_at`: `EpochMs` UTC integer.

### 3.3 Storage Path Convention
App-private directory (never exposed in external storage, excluded from Android backups by [android-config/res/backup_rules.xml](../android-config/res/backup_rules.xml) and [data_extraction_rules.xml](../android-config/res/data_extraction_rules.xml)):
- Live attachments directory: `${Paths.document.uri}/attachments/`
- File naming: `${id}.enc` (and `${id}.enc.partial` during atomic import)
- **Important:** `file_name` is purely display metadata. Disk paths use UUIDv7 `id` only, eliminating path-traversal risks.

---

## 4. Encryption and Key-Management Design

### 4.1 Approved Cryptographic Primitives (No Custom Crypto)
- **Verified Fact:** [modules/notely-sodium](../modules/notely-sodium/android/src/main/cpp/notely_sodium.c) exposes libsodium `1.0.22` via `NotelySodium` (`CryptoPort` in [src/features/backup/engine/ports.ts](../src/features/backup/engine/ports.ts)):
  - `randomBytes(n)` → `randombytes_buf`
  - `deriveKey(passphrase, salt, ops, mem)` → `crypto_pwhash` (`argon2id13`)
  - `streamInitPush(key)` → `crypto_secretstream_xchacha20poly1305_init_push` (returns `24`-byte header + state)
  - `streamPush(state, chunk, ad, final)` → `crypto_secretstream_xchacha20poly1305_push` (`MESSAGE` / `FINAL` tags, `17`-byte per-chunk AEAD overhead)
  - `streamInitPull(key, header)` → `crypto_secretstream_xchacha20poly1305_init_pull`
  - `streamPull(state, ciphertext, ad)` → `crypto_secretstream_xchacha20poly1305_pull`
- **Streaming encryption:** Attachments are encrypted and decrypted in `64 KiB` (`65_536` byte) chunks, keeping native/JS memory bounded regardless of file size.
- **Chunk 0 Associated Data (AD):** Bind each `.enc` file's chunk `0` (first `secretstream` push/pull) to canonical UTF-8 AD:
  `notely-att-v1|${attachmentId}|${noteId}|${sha256}`
  This prevents an attacker with filesystem access from swapping `.enc` files between notes or attachments without failing AEAD authentication.

### 4.2 Critical Finding: `withSelfTest` Gap (Verified)
- **Verified Fact:** In [src/features/backup/engine/self-test.ts](../src/features/backup/engine/self-test.ts), `withSelfTest(c: CryptoPort)` currently wraps **only `deriveKey`**:
  ```ts
  export function withSelfTest(c: CryptoPort): CryptoPort {
    let passed: Promise<boolean> | null = null;
    return {
      ...c,
      async deriveKey(...args) {
        passed ??= passesKnownAnswers(c).catch(() => false);
        if (!(await passed)) throw new CodedError('CRYPTO_UNAVAILABLE');
        return c.deriveKey(...args);
      },
    };
  }
  ```
- **Risk:** Attachment encryption and decryption use `streamInitPush`, `streamPush`, `streamInitPull`, `streamPull`, and `randomBytes` **without calling `deriveKey`**. If a user has not yet run a backup, `passesKnownAnswers(c)` would never have executed, bypassing the fail-closed ADR-020 self-test!
- **Required Fail-Closed Solution:**
  1. Expose an explicit async `ensureCryptoVerified(crypto)` helper (or extend `CryptoPort` / `AttachmentCrypto`) that awaits the cached `passesKnownAnswers(c)` promise **before** any `randomBytes`, `streamInitPush`, or `streamInitPull` call used by attachments.
  2. Additionally, inside `withSelfTest`, once `passed` has resolved to `false` (or has not yet been verified synchronously), refuse `streamInitPush` / `streamInitPull` synchronously with `CRYPTO_UNAVAILABLE` if invoked before async verification passes.
  3. On startup (`DbGate` ready) or lazily before first attachment operation, run and cache `passesKnownAnswers(c)` so verified builds have near-zero latency while failing closed (`CRYPTO_UNAVAILABLE`) if `NotelySodium` is absent, wrong version, or fails vectors.

### 4.3 Attachment Key-Management Comparison

| Dimension | Option 1 (Recommended): Dedicated Master Key in Android Keystore (`expo-secure-store`) | Option 2: Per-Attachment DEK Stored Inside SQLCipher (`note_attachments`) |
|---|---|---|
| **Storage location** | 32-byte key stored in `expo-secure-store` under `attachments.key.v1` (`configureAndroidBackup: false`, alongside `db.key.v1`). | 32-byte random DEK per row inside SQLCipher `note_attachments` table. |
| **Per-file uniqueness** | `crypto_secretstream_xchacha20poly1305_init_push` generates a fresh 24-byte random header (unique subkey + nonce stream) stored in `note_attachments.stream_header_b64`. Safe under libsodium `secretstream` specification. | Unique 24-byte DEK + unique 24-byte header per file. |
| **Separation of privilege (ADR-011)** | **Strong:** Device-only key material never enters the database, never enters `.notelybak` rows, and stays strictly hardware-backed on-device. | DEK lives inside SQLCipher DB; backup serializer must explicitly strip/omit DEK columns or re-wrap them to avoid exporting device keys. |
| **Backup & cross-device restore** | Cleanest model: backup decrypts files with source device's Keystore key and streams plaintext into the passphrase-encrypted `.notelybak`; restore on Device B generates/uses Device B's own `attachments.key.v1` and re-encrypts files with fresh `stream_header_b64` values. | Either exports plaintext attachment streams and mints new DEKs on restore (identical restore effort), or carries source DEKs across devices. |
| **Key rotation** | Straightforward: add `attachments.key.v2` (and optional `key_version` integer column), re-encrypt `.enc` files lazily or in a background maintenance transaction. | Requires updating every row in `note_attachments` (only rotates DEKs if wrapped or re-encrypted). |
| **Erase All Data** | Deletes `attachments/` files **and** removes `attachments.key.v1` from `expo-secure-store` (instant cryptographic erasure of any flash remnants). | Deletes `attachments/` files and DB (`db.key.v1`). |
| **Failure mode if Keystore reset** | Mirrors `DbGate`: if `attachments/` files exist or `note_attachments` rows exist but `attachments.key.v1` is missing, fail closed (`ATTACHMENT_KEY_MISSING`), never silently overwrite the key. | Tied directly to `db.key.v1` / `DbGate`. |

**Recommendation:** **Option 1** (`attachments.key.v1` in `expo-secure-store` + unique per-file `stream_header_b64` in `note_attachments` + chunk-0 AD binding).

---

## 5. Import, Read, and Deletion Lifecycle

### 5.1 Atomic Import Flow (Crash-Safe)
1. **Pick (Dev B platform gateway):** User taps "Insert image" or "Attach PDF" at cursor `{ segmentIndex, selection }` inside `NoteEditor`. System picker (`expo-document-picker`, `copyToCacheDirectory: false`) returns a temporary SAF `content://` URI (`USER_CANCELLED` if dismissed).
2. **Pre-validation & magic-byte sniffing (Dev A):**
   - Check `CryptoPort` verified (`CRYPTO_UNAVAILABLE` if missing/failed self-test).
   - Inspect size (`1 .. MAX_ATTACHMENT_BYTES`) and free disk space (`available >= size * 2 + 32 MiB` margin).
   - Read header bytes from SAF URI / staged read handle and verify **actual magic bytes**:
     - JPEG: `FF D8 FF`
     - PNG: `89 50 4E 47 0D 0A 1A 0A`
     - WebP: `RIFF` + 4 bytes + `WEBP`
     - PDF: `%PDF-`
   - Reject mismatched/unsupported files with `UNSUPPORTED_FILE_TYPE` before persisting anything.
3. **Stream-encrypt to `.partial` (Dev A):**
   - Generate `attachmentId = newId()` (UUIDv7) and load/initialize `attachments.key.v1`.
   - Stream source bytes in `64 KiB` chunks: compute incremental SHA-256 (`sha256` hex) and exact `byteSize`, and encrypt via `secretstream` into `${attachmentsDir}/${attachmentId}.enc.partial` (with chunk-0 AD once `sha256` is known — **note:** to put `sha256` in chunk-0 AD without a 2-pass read of SAF URI, either pass `(attachmentId, noteId, byteSize, mimeType)` as chunk-0 AD and store `sha256` in DB + verify on read, OR read/hash into encrypted cache/stream! Binding `notely-att-v1|${attachmentId}|${noteId}|${mimeType}` in chunk-0 AD and checking `sha256` on plaintext bytes keeps import strictly **single-pass**!).
   - Flush and close `.partial`, then atomically rename `${attachmentId}.enc.partial` → `${attachmentId}.enc`.
4. **Atomic DB commit (Dev A):**
   - If the note is brand-new (not yet persisted by `useNoteDraft`), create the `notes` row + `note_attachments` row + updated `notes.body` (with `::notely-att[<id>]` inserted at the requested cursor/segment position) inside **one SQLite transaction**.
   - If the DB transaction fails for any reason, immediately delete `${attachmentId}.enc` (and `.partial`) in the `catch` block before returning the `Result` error.

### 5.2 Interrupted Import & Startup Orphan Sweep
- **Crash during step 2–3:** Only `.partial` exists; DB has no `note_attachments` row.
- **Crash between rename and DB commit (step 3→4):** `${attachmentId}.enc` exists on disk with no `note_attachments` row.
- **Startup sweep (`AttachmentService.sweepOrphans()`):** Runs on launch **after** `RestoreRecovery` and `DbGate.open()` succeed (never while blocked or restoring!):
  1. Delete any `*.partial` files in `attachments/`.
  2. Query `SELECT id FROM note_attachments`; delete any `<id>.enc` file on disk whose `id` is not in the DB table.
  3. (Defensive check) Flag/handle any `note_attachments` row missing its `.enc` file on disk as `ATTACHMENT_MISSING` in UI without crashing the note screen.

### 5.3 Read & Integrity Verification Flow
- Lookup `note_attachments` row by `attachmentId`.
- Open `${attachmentId}.enc`, initialize `secretstream` pull with `attachments.key.v1` and `row.streamHeaderB64`.
- Pull all chunks verifying chunk-0 AD, `MESSAGE`/`FINAL` tags, no trailing bytes, exact `byteSize`, and incremental `sha256 === row.sha256`.
- On any auth/hash/truncation failure, return `Result` error `ATTACHMENT_CORRUPT` (never display corrupted/tampered data).

### 5.4 Attachment Removal & Note Deletion Lifecycle
**Golden rule:** Always commit the DB deletion **before** unlinking `.enc` from disk.
- **Removing a single attachment (user clicks Remove on media block):**
  1. UI splices attachment out of `NoteSegment[]` and updates `notes.body` (or calls `attachments.removeFromNote(noteId, attachmentId, nextBody)`).
  2. Inside **one DB transaction**: update `notes.body` + `notes.updated_at` and `DELETE FROM note_attachments WHERE id = ? AND note_id = ?`.
  3. After DB commit succeeds, delete `${attachmentId}.enc`. (If app is killed between steps 2 and 3, startup orphan sweep removes the file.)
- **Reconciliation on `NoteRepository.update` (safety net):**
  - If `patch.body` removes a `::notely-att[<id>]` token compared to the stored `body`, either require explicit `removeAttachment` or automatically delete unreferenced `note_attachments` rows inside the update transaction and unlink their `.enc` files after commit. *(Recommended: support automatic reconciliation in `NoteRepository.update` after flush so even undo/discard flows stay consistent, while keeping explicit `AttachmentService.remove` for immediate UI feedback.)*
- **Deleting a note (`NoteRepository.delete`):**
  1. Query `SELECT id FROM note_attachments WHERE note_id = ?` before deleting.
  2. Execute `DELETE FROM notes WHERE id = ?` inside transaction (`ON DELETE CASCADE` removes `note_tags` and `note_attachments`).
  3. After commit, unlink each collected `${id}.enc` file (startup sweep cleans any missed by a crash).
- **Archiving / Editing / Reopening:** `setArchived` and normal text edits keep all `note_attachments` rows and `.enc` files intact.

---

## 6. Image Rendering Architecture

### 6.1 Requirements & Constraints
- Inline rendering in both reading mode (`MarkdownView`) and edit mode (`NoteEditor` media blocks).
- Avoid plaintext temp files on disk ([SECURITY.md §7](SECURITY.md#7-logs-clipboard-screenshots-exports)).
- Preserve original high-resolution bytes for lossless backup/restore.
- Bound RAM usage on low-end 2 GB Android devices.

### 6.2 Proposed Design
1. **Original + Optional Encrypted Display Preview:**
   - Store the exact imported file in `${id}.enc` (never destructively overwrite the user's original image).
   - **Memory concern:** A 12 MP smartphone JPEG/PNG decoded into an Android `Bitmap` can take 48 MB of native heap; base64 `data:` URI adds ~33% string overhead during bridge transfer. Loading 10 full-res images simultaneously in a single `ScrollView` risks OOM on 2 GB RAM devices.
   - **Recommendation:**
     - During import (or lazily on first render), consider generating a display-sized encrypted preview (e.g., max `1440 px` longest edge WebP/JPEG thumbnail stored as `${id}.preview.enc` under the same `secretstream` encryption, **not** exported in `.notelybak` — regenerated lazily on restored devices if needed) **OR** enforce a practical image size/dimension cap on import and decode into a bounded in-memory LRU cache (`max ~24 MiB` total decoded data URIs) in `AttachmentService` / UI hook, loading only visible blocks (`FlatList` / lazy visibility).
     - See §15 (Unresolved) to confirm whether lazy in-memory `data:` URI + strict size cap is sufficient for Milestone 2 or if an encrypted preview/native image fetcher module is preferred.
2. **Rendering path (no plaintext disk files):**
   - `AttachmentService.readImageDataUri(attachmentId)` decrypts the `.enc` stream in memory (verifying AEAD + SHA-256) and returns `data:${mimeType};base64,${base64}` (or `Uint8Array` converted via native/JS).
   - UI passes `{ uri: dataUri }` to `<Image>` using stored `width`/`height` aspect ratio so the scroll position does not jump while images load.
   - When the note screen unmounts, JS drops references to the data URIs so GC reclaims them.

---

## 7. Android PDF Opening Architecture

### 7.1 Android Feasibility & Security Comparison

Opening an encrypted PDF in an external Android PDF viewer (`Intent.ACTION_VIEW`) requires handing Android a `content://` URI with `Intent.FLAG_GRANT_READ_URI_PERMISSION` (`file://` URIs throw `FileUriExposedException` since Android 7 / API 24).

| Dimension | Option A (Recommended): Non-exported `ContentProvider` + Pipe / Proxy FD | Option B: Decrypt to `Paths.cache` + `androidx.core.content.FileProvider` |
|---|---|---|
| **Disk plaintext exposure** | **Zero plaintext bytes written to flash storage.** Decrypted bytes flow in memory through a kernel pipe (`ParcelFileDescriptor.createPipe()`) or `StorageManager.openProxyFileDescriptor` directly to the PDF viewer. | **Writes a plaintext PDF file to `Paths.cache/pdf_open/`** for the duration of external viewing (and until next app launch if the OS kills Notely while the viewer is open). |
| **Alignment with `SECURITY.md §7`** | **Fully compliant** ("no plaintext temp files by design"). | **Violates `SECURITY.md §7`**; requires a formal ADR amending the security policy. |
| **Manifest & `audit:manifest` impact** | Non-exported `<provider android:exported="false" android:grantUriPermissions="true">` in `android-config/`. Passes `scripts/audit-manifest.mjs` (`exported="false"` is ignored by unguarded-exported check; zero new `<uses-permission>` entries). | Also uses non-exported `FileProvider`, zero new permissions, passes `audit:manifest`. |
| **Android PDF viewer compatibility** | **Risk to verify on device:** `ParcelFileDescriptor.createPipe()` is non-seekable (`ESPIPE` on `lseek`). Some PDF viewers (e.g. Pdfium/MuPDF-based viewers) require a seekable FD (`openFile` seekable or `openAssetFile` with length). On Android 8+ (API 26+, and Notely `minSdk` is `24`), `StorageManager.openProxyFileDescriptor` supports seeking, *but* libsodium `secretstream` is sequential unless buffered in memory/native `memfd` or re-sought by chunk. | **100% compatible** with every Android PDF viewer because it provides a normal seekable file descriptor. |

### 7.2 Recommendation & Verification Spike
1. **Prefer Option A** to uphold `SECURITY.md §7` (zero plaintext temp files).
2. **Concrete Option A mechanism:**
   - Implement a non-exported Kotlin `ContentProvider` (`app.notely.workspace.attachments.AttachmentContentProvider`) configured via `android-config/with-notely-android.js` (`android:exported="false"`, `android:grantUriPermissions="true"`).
   - Authorize reads only via short-lived, single-use random opaque tokens (`Map<token, { attachmentId, expiresAt }>`) minted by `AttachmentService.openPdf(attachmentId)` right before launching `Intent(ACTION_VIEW)` with `FLAG_GRANT_READ_URI_PERMISSION`.
   - **Important spike requirement before committing implementation:** Test `ParcelFileDescriptor.createPipe()` vs in-memory/native `ashmem`/`memfd` (`MemoryFile` / `SharedMemory` API 27+ or chunked `ProxyFileDescriptorCallback` API 26+) against common Android PDF viewers (Google Drive PDF Viewer, Chrome, Files by Google) on `Pixel_7_API_37` and a physical phone.
   - If major Android PDF viewers fail on piped FDs and in-memory seekable FDs prove impractical for 50 MiB PDFs on 2 GB devices, escalate via ADR to adopt Option B with encrypted-wipe/bounded cache cleanup.

---

## 8. Backup Format and Compatibility Plan

### 8.1 Verified Constraints of Format Version 1
- **Verified Fact** ([src/features/backup/engine/format.ts](../src/features/backup/engine/format.ts), [BACKUP_FORMAT.md](BACKUP_FORMAT.md)):
  - `FORMAT_VERSION = 1`
  - NDJSON-UTF8 stream only; `LIMITS.lineBytes = 4 MiB`; `LIMITS.fileBytes = 512 MiB`
  - `BACKUP_FORMAT.md §4` explicitly specifies *"No BLOBs in v1"*.
- Putting binary attachments inside `formatVersion = 1` NDJSON `row` records via base64 would breach the 4 MiB line limit for any attachment ≥ 3 MiB and add +33% space/CPU overhead.
- **Conclusion:** **Backup `formatVersion = 2` is required.**

### 8.2 Framing Strategy Comparison

| Strategy | Description | Assessment |
|---|---|---|
| **Chunked encoded-record JSON (NDJSON)** | Split binary files into ~64 KiB base64 chunks inside JSON records `{"t":"att_chunk","id":"...","seq":0,"b64":"..."}`. | Avoids changing text-only NDJSON parser, **but** inflates binary payload size by +33%, allocates strings on every 64 KiB chunk, and still uses base64 encode/decode CPU on every chunk. |
| **Hybrid NDJSON + Length-Prefixed Binary Frames inside `secretstream` (Recommended)** | Keep the existing `LSBK` prefix + header JSON (`formatVersion = 2`) + `secretstream` XChaCha20-Poly1305 encryption. Stream NDJSON records (`manifest`, `row`, `end`) first, followed immediately by a strictly framed binary attachment stream. | **Zero base64 bloat**, true `64 KiB` bounded-memory streaming, strict bounds & per-attachment SHA-256 verification, simple deterministic parser state machine. |

### 8.3 Proposed Format Version 2 Specification
1. **Prefix & Header (`bytes[0 .. 12+H)`):**
   - Magic: `LSBK` (`4C 53 42 4B`), `formatVersion` (uint16) = `2`, `reserved = 0`, `H` (uint32, `1..16_384`).
   - Header JSON adds `payload.encoding: "ndjson-plus-binary-v1"` (or keeps `"ndjson-utf8"`? No — `formatVersion = 2` HeaderSchema uses `encoding: z.literal('ndjson-bin-v2')`), and `payload.attachments` count/bytes summary or keeps counts in `manifest`.
   - Chunk 0 associated data remains `prefix`, authenticating magic, `formatVersion = 2`, header, KDF params, and `schemaVersion`.
2. **Plaintext Stream Layout inside `secretstream`:**
   - **Phase 1 (NDJSON, identical rules to v1, terminated by `\n`):**
     - `{"t":"manifest","formatVersion":2,"schemaVersion":3,"createdAtUtcMs":...,"tables":{...},"attachments":{"count":K,"totalBytes":B}}`
     - `{"t":"row","table":"...","d":{...}}` in `EXPORTED_TABLES` order (`note_attachments` exported with `stream_header_b64` omitted or ignored on restore; `sha256` & `byte_size` exported as authoritative verification metadata).
     - `{"t":"end","rows":<total>}`
   - **Phase 2 (Binary attachment frames, ordered by `note_attachments.id` ASC):**
     - For each expected attachment (`K` total, matching `note_attachments` rows 1:1):
       - Fixed 78-byte frame header:
         - 2-byte magic `41 54` (`"AT"`)
         - 36-byte ASCII UUIDv7 `id` (must match next `note_attachments` row)
         - 8-byte big-endian `uint64` `byteSize` (must match `row.byte_size` and `<= LIMITS.attachmentBytes`)
         - 32-byte raw SHA-256 digest (must match `row.sha256`)
       - Followed by exact `byteSize` raw plaintext attachment bytes streamed in `<= 65_536` byte `secretstream` chunks.
     - Final record/trailer: 4-byte footer `41 45 4E 44` (`"AEND"`), carried on/before the `secretstream` `FINAL` tag. Zero trailing bytes allowed after `FINAL`.
3. **Reader & Export Snapshot Consistency:**
   - **Backward compatibility:** `openArchive` / `readArchive` accepts `formatVersion` `1` and `2`. A `formatVersion = 1` archive restores cleanly into schema v3 with `note_attachments` empty (`upcaster` v2→v3 passes existing tables unchanged).
   - **Export snapshot:** Export opens one SQLite read transaction for DB rows + reads the corresponding `<id>.enc` files (decrypting with `attachments.key.v1`, verifying `sha256`, and streaming plaintext into the backup `secretstream`). If a file disappears or fails hash check during export, abort export cleanly with `FILE_UNREADABLE` / `ATTACHMENT_CORRUPT` and delete `.partial`.
   - **Verify:** `BackupService.verify()` authenticates the entire `secretstream` **and** recomputes SHA-256 and exact byte count of every attachment binary frame without writing anything to disk.
   - **File size cap:** Evaluate raising `LIMITS.fileBytes` for `formatVersion = 2` (e.g., `2 GiB` or device-storage-bounded; see §15).

---

## 9. Restore Staging and Rollback Design

Currently (`restore-journal.ts`, `restore-recovery.ts`, `backup-service.ts`), atomic restore only swaps `app.db` (`live`, `staging`, `rollback`, `failed`). With attachment files on disk, **DB and `attachments/` MUST never be out of sync**.

### 9.1 Extended Restore Paths
- `liveDb`: `SQLite/app.db` · `liveAttachments`: `attachments/`
- `stagingDb`: `restore/staging/app.db` · `stagingAttachments`: `restore/staging/attachments/`
- `rollbackDb`: `restore/rollback/app.db` · `rollbackAttachments`: `restore/rollback/attachments/`
- `failedDb`: `restore/failed/app.db` · `failedAttachments`: `restore/failed/attachments/`

### 9.2 Staging Flow (Zero Touch on Live Data)
1. Pre-create `restore/staging/attachments/`.
2. During `stageRestore` streaming of Phase 2 binary attachment frames:
   - Ensure target device has/creates `attachments.key.v1` in `expo-secure-store`.
   - Stream decrypted attachment bytes from the backup directly through a fresh `secretstream` push under the **target device's** `attachments.key.v1` into `restore/staging/attachments/<id>.enc` (verifying `byteSize` and `sha256` on the fly!).
   - Update `note_attachments.stream_header_b64` in `stagingDb` with the newly generated 24-byte `streamHeaderB64` for this device! (No plaintext attachment bytes ever touch disk during restore.)
3. After `FINAL`, verify:
   - `databaseIsSound(stagingDb)` (`integrity_check`, `foreign_key_check`, `schemaVersion`).
   - Every `note_attachments` row in `stagingDb` has a matching `.enc` file in `stagingAttachments` with exact count match.

### 9.3 Atomic Activation & Interruption Recovery
1. Journal `ACTIVATING`.
2. Close live DB (`wal_checkpoint(TRUNCATE)`).
3. Move `liveDb` → `rollbackDb` **and** move `liveAttachments` → `rollbackAttachments` (create empty dir if `liveAttachments` did not exist).
4. Move `stagingDb` → `liveDb` **and** move `stagingAttachments` → `liveAttachments`.
5. Journal `ACTIVATED_UNCONFIRMED`.
6. Reopen `liveDb` via `DbGate`, run `databaseIsSound` + verify all `note_attachments` files exist in `liveAttachments`.
   - **Pass:** Journal `CONFIRMED`, remove `rollbackDb` + `rollbackAttachments`, clean `staging` + `journal`.
   - **Fail / App Killed Mid-Swap (`RestoreRecovery`):**
     - `promoteRollback` checks **both** `rollbackDb` health **and** `rollbackAttachments` completeness before moving `liveDb`+`liveAttachments` → `failed/` and restoring `rollbackDb`+`rollbackAttachments` → `live/`.
     - Never leave a state with new DB + old attachments or old DB + new attachments.

### 9.4 Storage Estimation & Erase All Data
- **`storage-estimate.ts`:**
  - `dbStagingBytes = ceil(dbArchivePayloadBytes * 1.6)`
  - `attachmentStagingBytes = archiveAttachmentTotalBytes` (`1.0x`, since encrypted `.enc` files have negligible 17B/64KiB framing overhead, not 1.6x SQLite page overhead)
  - `recoveryBytes = includeRecoveryBackup ? (liveDbBytes + liveAttachmentsBytes) : 0`
  - `requiredBytes = dbStagingBytes + walBytes + attachmentStagingBytes + recoveryBytes + marginBytes`
- **`eraseAllData` (`startup.ts` / `db-gate.ts`):**
  - Must delete `liveAttachments/`, `stagingAttachments/`, `rollbackAttachments/`, `failedAttachments/`, AND remove `attachments.key.v1` from `expo-secure-store` alongside `db.key.v1`.

---

## 10. Draft Service / API Contracts (Proposed for `src/core/contracts/`)

> Draft TypeScript interfaces below follow [API-CONTRACTS.md C-1](API-CONTRACTS.md#c-1): `async`, return `Result<T, AppError>`, Zod-validated inputs, camelCase entities, no thrown exceptions.

```ts
// --- Primitives & Entities (entities.ts / primitives.ts) ---
export type AttachmentKind = 'image' | 'pdf';
export type AttachmentMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf';

export interface NoteAttachment {
  id: Id;
  noteId: Id;
  kind: AttachmentKind;
  mimeType: AttachmentMime;
  fileName: string;
  byteSize: number;
  sha256: string;
  width: number | null;
  height: number | null;
  createdAt: EpochMs;
}
// Note: `streamHeaderB64` is internal storage metadata in SQLite, not needed by UI.

// --- Additional Error Codes (result.ts) ---
export type AttachmentErrorCode =
  | 'UNSUPPORTED_FILE_TYPE'
  | 'ATTACHMENT_TOO_LARGE'
  | 'ATTACHMENT_CORRUPT'
  | 'ATTACHMENT_MISSING'
  | 'ATTACHMENT_KEY_MISSING'
  | 'NO_VIEWER_APP';

// --- AttachmentService (A implements in features/notes/data; B consumes) ---
export interface ImportAttachmentInput {
  /** Null when inserting into an unsaved draft: service creates the note + attachment atomically. */
  noteId: Id | null;
  /** Used only when creating a new note atomically with the first attachment. */
  draft?: { title?: string; bodyBefore: string; bodyAfter: string; folderId?: Id | null; tagIds?: Id[] };
  /** Temporary readable URI or cache path produced by the platform picker. */
  sourcePath: string;
  suggestedFileName: string;
  declaredMimeType?: string | null;
  dimensions?: { width: number; height: number } | null;
}

export interface ImportedAttachmentResult {
  note: Note;
  attachment: NoteAttachment;
  /** Canonical block marker inserted between bodyBefore and bodyAfter. */
  token: string;
}

export interface AttachmentService {
  importPickedFile(input: ImportAttachmentInput): Promise<Result<ImportedAttachmentResult>>;
  listForNote(noteId: Id): Promise<Result<NoteAttachment[]>>;
  /** Decrypts, verifies SHA-256, and returns a memory data URI for inline <Image> display. */
  readImageDataUri(attachmentId: Id): Promise<Result<string>>;
  /** Mints a short-lived content:// URI (Option A) or scoped opener handle for Android ACTION_VIEW. */
  preparePdfOpenUri(attachmentId: Id): Promise<Result<{ contentUri: string; mimeType: 'application/pdf'; fileName: string }>>;
  /** Atomically updates note body and deletes the attachment row, then unlinks the .enc file. */
  removeFromNote(noteId: Id, attachmentId: Id, nextBody: string): Promise<Result<Note>>;
  /** Startup maintenance: removes *.partial files and .enc files absent from note_attachments. */
  sweepOrphans(): Promise<Result<{ removedFiles: number }>>;
}

// --- NoteAttachmentGateway (B implements in features/notes/platform; UI triggers) ---
export interface PickedAttachmentFile {
  cachePath: string;
  displayName: string;
  mimeType: string | null;
  byteSize: number;
}

export interface NoteAttachmentGateway {
  pickImage(): Promise<Result<PickedAttachmentFile, FileGatewayError>>;
  pickPdf(): Promise<Result<PickedAttachmentFile, FileGatewayError>>;
  openAndroidDocument(contentUri: string, mimeType: string): Promise<Result<void>>;
  deletePickedCacheFile(cachePath: string): Promise<void>;
}
```

### Transaction Boundaries Summary
- **`importPickedFile`:** File validation + streaming encryption to `.partial` + atomic rename `.partial` → `.enc` occur **before** opening the SQLite transaction; SQLite transaction inserts `notes` (if new) + `note_attachments` + updates `notes.body`. Transaction rollback triggers immediate `.enc` unlink.
- **`removeFromNote`:** SQLite transaction updates `notes.body` + `notes.updated_at` + deletes `note_attachments` row; `.enc` unlink occurs **after** `COMMIT`.
- **`NoteRepository.update`:** If `patch.body` omits any previously attached `attachmentId`, reconciles by deleting those `note_attachments` rows in the same transaction and unlinking `.enc` files after `COMMIT`.
- **`NoteRepository.delete`:** Reads `note_attachments` IDs, deletes `notes` row (cascades `note_attachments`), then unlinks `.enc` files after `COMMIT`.

---

## 11. Security Threat and Failure Analysis

| Threat / Failure Mode | Mitigation | Residual Risk |
|---|---|---|
| **Plaintext attachment files left on flash storage** | Every imported file is encrypted in 64 KiB chunks via `NotelySodium` `secretstream` under Keystore-backed `attachments.key.v1`. Images render via in-memory `data:` URI; PDFs stream via non-exported `ContentProvider` (Option A). | External PDF viewer app may cache the PDF in its own private storage once opened by the user. |
| **File-swap / tampering between attachments** | AEAD chunk-0 AD binds `(attachmentId, noteId, mimeType)` + full plaintext `sha256` verified on every read/backup/restore. | Rooted OS can read Keystore/RAM while app is unlocked. |
| **Crypto binding broken / missing** | `withSelfTest` extended so `streamInitPush`/`streamInitPull`/`randomBytes` fail closed with `CRYPTO_UNAVAILABLE` if known-answer vectors fail. | — |
| **Path traversal via malicious `file_name`** | `file_name` is sanitized and used for display only; disk paths use generated UUIDv7 `id`. | — |
| **Malicious / polyglot file disguised by extension** | Magic-byte inspection (`FF D8 FF`, `89 50 4E 47`, `RIFF..WEBP`, `%PDF-`) and size bounds enforced before storage. | Malformed PDF exploiting external viewer (handled by user's Android PDF viewer sandbox). |
| **Crash during import / deletion** | `.partial` rename + DB transaction order + startup `sweepOrphans()`. | Crash between DB commit and file unlink leaves an orphan `.enc` until next launch sweep. |
| **Interrupted restore mixes old DB and new attachments** | `staging/attachments` + `rollback/attachments` + `failed/attachments` swapped and verified alongside `app.db` in `RestoreRecovery`. | Hardware flash failure. |
| **Android cloud/USB backup leaks attachments** | `Paths.document.uri/attachments/` is covered by existing `exclude domain="file" path="."` in `backup_rules.xml` & `data_extraction_rules.xml`. | OEM migration tools (documented in [SECURITY.md §8](SECURITY.md#8-android-backup-behavior)). |
| **Log leakage** | `core/logger` logs error codes only; never log `file_name`, attachment paths, keys, or note text (`scripts/check-logs.mjs`). | — |

---

## 12. File Ownership and Implementation Responsibilities

Per [COLLABORATION.md §3](COLLABORATION.md#3-file-ownership) and [ARCHITECTURE.md §3](ARCHITECTURE.md#3-repository-tree-owners-in-brackets-final):

| Area / Path | Owner | Approver | Scope |
|---|---|---|---|
| `docs/DATABASE.md`, `SCHEMA.md`, `BACKUP_FORMAT.md`, `BACKUP_RESTORE.md`, `SECURITY.md`, `API-CONTRACTS.md`, `DECISIONS.md` | Dev A (IO) | Dev B | Spec updates, `contract/` PR, ADR-026 |
| `src/core/contracts/*` | Dev A (IO) | Dev B | `NoteAttachment`, `AttachmentService`, `NoteAttachmentGateway`, error codes |
| `src/core/db/schema/index.ts`, `migrations/`, `backup-registry.ts`, `compose.ts`, `db-gate.ts`, `expo-platform.ts` | Dev A | Dev B | `note_attachments` DDL, migration v3, `attachments.key.v1` lifecycle, startup orphan sweep wiring |
| `src/features/notes/data/*` | Dev A | Dev B | `AttachmentService`, encrypted file store, magic-byte & SHA-256 verification, `NoteRepository` token validation/reconciliation |
| `src/features/backup/engine/*`, `tests/fixtures/backup/*` | Dev A | Dev B | `withSelfTest` fix, `formatVersion = 2` writer/reader, v1/v2→v3 upcasters, attachment staging/rollback/storage estimate, fixtures |
| `modules/notely-attachment-provider/` (or inside `modules/`), `android-config/` | Dev A | Dev B | Non-exported Android `ContentProvider` (`ACTION_VIEW` PDF streaming) & manifest plugin; `audit:manifest` verification |
| `docs/DESIGN.md`, `src/design-system/*` | Dev B | Dev A (IO) | Media card tokens, image preview framing, PDF card UI |
| `src/features/notes/ui/*` | Dev B | Dev A (IO) | Segmented `NoteEditor` (`NoteSegment[]` split/merge at cursor), `MarkdownView` inline media blocks, `useNoteDraft` attachment wiring, picker/open triggers |
| `src/features/notes/platform/*` (or `backup/platform/`) | Dev B | Dev A (IO) | `NoteAttachmentGateway` implementation (`expo-document-picker`, Android `Intent` invocation) |
| `src/core/services/index.tsx`, `src/app/*` | Dev B | Dev A (IO) | Expose `attachments` & `noteAttachmentFiles` in `AppServices`, error copy in `describeError` |

---

## 13. Migration Plan from Existing Schema Version 2

1. **Preserve all existing data:** Migration v3 adds `note_attachments` (`CREATE TABLE` + `CREATE INDEX`) without altering or rewriting any rows in `notes`, `folders`, `tags`, `note_tags`, or other v2 tables.
2. **Drizzle & bundling:** Update `src/core/db/schema/index.ts`, run `npm run db:generate` (which runs `drizzle-kit generate && node scripts/bundle-migrations.mjs`) to generate `0002_*.sql` and update `src/core/db/migrations/index.ts`.
3. **Backup registry & schema history:**
   - Register `note_attachments` in `BACKUP_TABLE_REGISTRY` right after `notes`.
   - Add `V3` schema definition in `src/features/backup/engine/row-schemas.ts` and upcaster `2: (table, row) => [{ table, row }]` (v2 archives have zero attachments).
   - Add `schemaVersion = 2` and `schemaVersion = 3` test fixtures under `tests/fixtures/backup/`.
4. **Backward compatibility:** Verify `migrate()` upgrades a populated v1 and v2 DB cleanly to v3, and `BackupService` restores v1/v2 `formatVersion = 1` archives into v3 with `note_attachments` empty.

---

## 14. Detailed Testing Matrix

| ID | Area | Level | Verification Target |
|---|---|---|---|
| **A-01** | Coverage & naming | Data | Extend `B-01` & `B-29`: `note_attachments` registered in `BACKUP_TABLE_REGISTRY` after `notes`; camelCase ↔ snake_case round-trip. |
| **A-02** | Self-test gating | Unit | Extending `self-test.test.ts`: broken `streamInitPush`, `streamInitPull`, or `randomBytes` causes attachment crypto operations to fail closed with `CRYPTO_UNAVAILABLE` even without calling `deriveKey`. |
| **A-03** | File validation | Data | Reject unsupported MIME/extensions and mismatched magic bytes (e.g. `.jpg` containing `%PDF-` or executable bytes); enforce size ceiling. |
| **A-04** | Encrypted at-rest storage | Data+Device | Imported `.enc` file contains no plaintext magic bytes (`FF D8 FF`, `%PDF-`) or filename; tampering with 1 byte of `.enc`, header, or swapping `.enc` between notes fails with `ATTACHMENT_CORRUPT`. |
| **A-05** | Crash-safe import & orphan sweep | Data | Simulate failure before/during DB commit: no broken DB row left, `.partial` and orphan `.enc` cleaned by `sweepOrphans()`. |
| **A-06** | Ordered content & reconciliation | Unit+Data | Split/insert/remove segments preserve exact order; removing attachment leaves surrounding text intact; `NoteRepository.update` rejects foreign/duplicate tokens and cleans removed tokens; `NoteRepository.delete` cascades rows and deletes `.enc` files. |
| **A-07** | Legacy Markdown & search | Data | Existing v2 notes without attachments read, edit, preview, and pass `NoteRepository.search` (≤ 300 ms / 5,000 notes); `plainPreview` strips `::notely-att[...]` tokens. |
| **A-08** | Backup format v2 round-trip | Data+Crypto | Populated DB with mixed-order notes, multiple JPG/PNG/WebP/PDF attachments → backup (`formatVersion = 2`) → restore on simulated second device with a different `attachments.key.v1` → bit-exact attachment SHA-256, file bytes, order, and metadata restored. |
| **A-09** | Format v1 backward compatibility | Data | Existing `formatVersion = 1` (`schemaVersion = 1` and `2`) fixtures restore cleanly into `schemaVersion = 3`. |
| **A-10** | Backup v2 tamper/truncation | Crypto | Flip bit in binary attachment frame header/bytes, truncate mid-attachment, mismatch `byteSize`/`sha256`, append trailing bytes → rejected (`AUTH_FAILED` / `TRUNCATED` / `MALFORMED_RECORD` / `COUNT_MISMATCH`), live DB & attachments untouched. |
| **A-11** | Interrupted restore (DB + attachments) | Data+Device | Fault-inject kills during staging attachments, between `app.db` and `attachments/` moves in `ACTIVATING`, and during rollback: `RestoreRecovery` always leaves complete old state or complete new state, never mixed. |
| **A-12** | Erase All Data | Data+Device | Removes `attachments/` files, `attachments.key.v1`, DB, and DB key. |
| **A-13** | UI ordered editing & preview | Component+Device | Cursor insertion between paragraphs, multiple images + PDF, typing before/after media, reading mode order, removing attachment, restart persistence on `Pixel_7_API_37` offline. |
| **A-14** | Android PDF viewer & manifest audit | Device+Script | Open encrypted PDF in Android viewer via `ContentProvider` offline; zero plaintext cache files left in app storage (`B-16`); `npm run audit:manifest` passes with no `INTERNET` or unguarded exported components. |

---

## 15. Unresolved Decisions Requiring Approval

1. **Prior Proposed ADRs ([DECISIONS.md](DECISIONS.md)):** `ADR-020` through `ADR-025` remain `Proposed` and still require Dev A's formal review approval.
2. **ADR-026 Approval (Dev A proposes, Dev B reviews):** Approve Option A ordered block tokens + `note_attachments` table, `attachments.key.v1` in `expo-secure-store`, `formatVersion = 2` hybrid backup framing, and Option A `ContentProvider` PDF streaming.
3. **PDF Viewer Pipe vs. Seekable FD Verification:** Confirm via a pre-implementation spike on `Pixel_7_API_37` and a physical Android device whether `ParcelFileDescriptor.createPipe()` works across target Android PDF viewers or if an in-memory/API 26+ `ProxyFileDescriptor` (or Option B `FileProvider` with ADR amending `SECURITY.md §7`) is required.
4. **Numeric Product Bounds (Dev A + Dev B):**
   - Maximum size per attachment (proposed: `25 MiB` or `50 MiB`) and max attachments per note (proposed: `50`).
   - Maximum backup archive limit for `formatVersion = 2` (`LIMITS.fileBytes` is currently `512 MiB` — propose raising to `2 GiB` or keeping `512 MiB` if attachment cap is conservative).
   - Image inline memory/thumbnail strategy: lazy in-memory `data:` URI with LRU cache vs. encrypted downscaled preview file (`<id>.preview.enc`) for large photos.
5. **Android Intent Launcher Package vs. Local Native Helper:** Decide whether launching `ACTION_VIEW` for PDFs uses a tiny method inside our local `modules/` Kotlin module (zero new npm dependency) or adds `expo-intent-launcher` (requires dependency acceptance review).
