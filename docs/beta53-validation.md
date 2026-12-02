# Beta 53 validation

Date: 2026-11-13. Local package only; no GitHub publication or personal-profile installation.

## Implemented

- Conversation-persistent scope selection: My Library, a captured collection (direct members), or captured selected papers. Missing scope objects fail closed. Queue restoration revalidates scope. Filtering precedes metadata/author pagination; attachment reads and previous-paper resolution respect scope. Scope changes invalidate cached paging. Large selected scopes keep their membership local instead of duplicating it in model context.
- Four editable quick tasks retain an existing draft and do not send automatically.
- Per-answer copy includes citation mapping, source excerpts and local Zotero links.
- Per-answer note preview requires a target paper and confirmation. It writes through the existing executor and exposes undo. Note HTML is escaped.
- Native validation exposed an existing undo deadlock: trashTx opened a transaction inside an existing transaction. It now uses trash inside that transaction.

## Verification

- TypeScript: passed.
- Prettier and ESLint: passed.
- Vitest: 473 passed, 1 existing startup test skipped; 69 test files passed, 1 skipped.
- Isolated Zotero 10 native harness: 39 passed. New native checks cover editable quick tasks without submission, nonduplicated scope menus, narrow layout, detached-window note preview, cancel/confirm, citation copy, real collection-filtered search, real child-note creation and undo. Opt-in model/download/network probes remain disabled, so this is not a live provider-API verification.
- Production build: passed.
- Package scan: 259 entries; 232 inherited license files match the previous release; no forbidden profile/database/test paths or credential/test-fixture patterns found.
- 43 pre-existing XPI files retain their original SHA-256 values.
- 39 protected ranking/semantic/budget/default files are unchanged. In the retrieval adapter, 18 ranking-related functions and MAX constants are byte-identical to the baseline; changes add scope filtering only.
- No index rebuild, provider-setting change, paid API request, or personal-library write was performed. Native database writes used synthetic objects in the isolated scaffold profile.

## Package

- File: releases/zaichat-0.8.0-beta.53.xpi
- Bytes: 44734811
- SHA-256: 509afdcc90ab4e84ecd7bdff6acac68a120271a1378dc3fdf4e1623078ebb1e6
- SHA-256 sidecar: releases/zaichat-0.8.0-beta.53.xpi.sha256

## Boundaries

Scope is a filter, not a new ranking mode. Semantic recall still uses its original bounded pool and can return fewer hits in a narrow scope. Collection scope excludes subcollections. Selecting a scope again refreshes the captured host selection; moving the Zotero selection alone does not. Out-of-scope attached context and ephemeral selections are omitted in restricted scopes. Notes currently preserve Markdown notation as text plus clickable source links, and support child notes in My Library.

Detailed local audits and the preliminary validation package are retained under .scaffold/beta53-work. The delivered package was rehashed after the native test run.
