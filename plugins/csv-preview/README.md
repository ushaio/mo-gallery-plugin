# CSV & TSV viewer

A read-only, plugin-owned table viewer for Emulsion Desktop's `file-preview@1` interface. Install this directory from the client's plugin settings. Desktop opens the plugin that declares the format, so `.csv` and `.tsv` files default to this viewer; the Text & Markdown plugin can stay installed for source viewing and can be picked from the viewer's plugin dropdown (the choice is remembered per extension).

## Features

- CSV/TSV table with sticky headings and original record numbers.
- Explicit comma, tab, semicolon and pipe delimiters. CSV starts with comma; TSV starts with tab.
- First record as heading toggle, duplicate/empty heading support, and visible missing-versus-empty fields.
- Case-insensitive row search across the entire file, stable per-column string sorting with numeric-aware comparison, and original-order reset.
- Pages of 1, 5, 10, 25, 50, 100 or 200 records; default 50.
- Select a cell to inspect and copy its full value. Ctrl/Cmd+F opens a floating search box with a match count and previous/next stepping (Enter / Shift+Enter also step) through matching cells on the current page; Esc closes it and clears the query, so the full table returns; arrow keys move between cells; Ctrl/Cmd+C copies the focused cell. Record/column counts and all controls sit in the bottom status bar next to paging.
- Strict UTF-8 or BOM-directed UTF-16 decoding; explicit UTF-8/UTF-16LE/UTF-16BE/GB18030/Big5 options.
- Theme and language follow Desktop. Original file contents are never edited. All values remain strings, including leading zeros, large identifiers, dates and formula-like text.

## Limits and errors

Input: 16 MiB; data records: 100,000; columns: 256; parsed fields including headings: 1,000,000; each field: 64 KiB of UTF-8; response including column labels: 2.5 MiB. Invalid quoting, decoding and exceeded budgets fail explicitly. Large pages ask the user to choose fewer records; a single record or its headings exceeding the response budget cannot be displayed. No silent truncation, parser substitution or encoding guessing.

One terminal record separator is not a data record; other blank records are preserved. Ragged rows remain intact, with a shape notice rather than inserted fields. The displayed record number is a logical CSV record, not a physical line when quoted values contain newlines. A blank heading is displayed as “Column N” without changing its stored value.

## Development

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm build
```

The Node process uses Papa Parse. It reads only the current transfer handle through `context.read`; the browser calls the plugin's `table` method through `createFilePreviewClient`. Search, sort, paging, parsing and the whole UI are implemented here. Each request reparses the bounded file; no persistent cache or data directory is needed.

`@mo-gallery/plugin-sdk` and common Button/Input/Select/ScrollArea primitives are build-time dependencies from the sibling `emulsion` checkout. The output bundles these dependencies and does not import Desktop code at runtime. The plugin requests no permissions and does not access arbitrary filesystem paths or the network.

Package `manifest.json`, `dist/main.mjs`, `ui/index.html`, `ui/viewer.js`, `ui/viewer.css`, `ui/tailwind.css` and this README together. Local builds are not listed in the marketplace; signed immutable releases must be published and verified before changing `index.json`.
