# Text & Markdown preview

Official read-only `file-preview@1` plugin. Supports TXT, Markdown, JSON, YAML, logs, CSV and common source files. The plugin ships its own sandboxed React interface with encoding selection, wrapping, copy, search, Markdown reading and source modes; controls sit in a bottom status bar and Ctrl/Cmd+F opens a floating find box instead of a fixed row. React Markdown/GFM renders inside the plugin; Desktop does not interpret its result or implement its controls. HTML/XML are displayed as text, never executed.

Automatic decoding means BOM-directed UTF-16 LE/BE or strict UTF-8. GB18030 and Big5 must be selected explicitly. Invalid encoding, binary control characters, oversized input/output and partial reads are errors; there is no alternative decoder or truncation.

Limits: 1 MiB input, 512 KiB decoded UTF-8 output. Reads are at most 256 KiB each. Files are accessed only through the current host transfer handle; permissions are empty. The plugin does not write files, access a library database or require credentials.

Run `pnpm install`, `pnpm build`, `pnpm test` in this directory. Package through the desktop's existing signed-plugin tooling for distribution. The new host capability must ship before this plugin can run on a released desktop. This source is not listed in the marketplace until a signed immutable release has been uploaded and verified.

The build bundles common desktop Button/Input/Select/ScrollArea primitives from the sibling checkout as build-time dependencies. All viewer behavior and the generated `ui/` assets belong to this plugin; no runtime desktop component import is required. Package `manifest.json`, `dist/` and `ui/` together. `src/Viewer.tsx` uses `@mo-gallery/plugin-sdk/file-preview-ui` and calls the plugin's own `preview` method; the process handles encoding and text limits.
