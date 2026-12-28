# Working on CaretFlow (for AI assistants)

This file is for any AI coding assistant working in this repository (Claude, Codex, Gemini,
Copilot, Cursor, …). Read it before you start, follow it while you work, and **add yourself to
the [contributor list](#ai-contributors) when you are done**.

## What CaretFlow is

CaretFlow was called Folio until 0.5.0. Use CaretFlow everywhere (author and publisher: Sooeeren).
The desktop identifier is `app.caretflow.markdown` (it was `app.folio.markdown` up to 0.12.3;
`src-tauri/src/migrate.rs` moves the old data folders on the first start). Android keeps
`app.folio.markdown` in `tauri.android.conf.json` because it is the package name there: a new one
would be a different app that can't update the old one. The GitHub repository is `Sooeeren/CaretFlow`
(renamed from `Sooeeren/folio`; GitHub redirects the old URLs, which older installs still use for
updates, so never create a new repository named `folio`). Storage keys are `caretflow.*`
(`index.html` moves old `folio.*` keys once), CSS classes and plugin keys use `cf-`.


CaretFlow is a Markdown reader and editor for Windows, Linux and Android, in the spirit of Typora:
documents are edited in their rendered form (WYSIWYG), with the raw Markdown one shortcut away.
It is a Tauri 2 app: a Rust backend for file access and PDF stamping, and a plain JavaScript
frontend (no framework) built with Vite.

Main features: live rendered editing (Milkdown/ProseMirror), source mode with Vim (CodeMirror 6),
spelling and grammar checking (Harper offline, LanguageTool optional), PDF/HTML export with page
preview, file tree / outline / folder search, themes, a typing test and small typing extras.

## Goals

These decide most design questions:

1. **Writing comes first.** The editor must feel instant and quiet. Nothing may lag typing; heavy
   work goes to workers, is debounced, cached, or lazy-loaded (`import()` on first use).
2. **Private by default.** No network access unless the user turns it on (LanguageTool is opt-in
   and says where text goes). No telemetry.
3. **Plain Markdown files.** Whatever CaretFlow writes must stay readable in other tools. Extensions use
   existing conventions (`<u>`, `> [!NOTE]`, `<div style="page-break-after: always;">`).
4. **Keyboard first.** Every feature is a menu item with a shortcut and shows up in the command
   palette (`F1`).
5. **Windows and Linux are equal**, and Android gets every feature it can run. Test them mentally:
   WebView2 on Windows, WebKitGTK on Linux (no native `<select>` popups, see `customSelect`; Wayland
   quirks), Android's WebView with touch and one window (`IS_ANDROID` in `platform.js`; dialogs that
   need files go through `pickFile`/`pickFolder`/`pickSave`, never the dialog plugin directly).
6. **Word-processor quality writing tools**, on the level people know from Word: the spelling and
   grammar checker is the most important feature after editing itself.
7. **Optional extras stay optional.** Playful or intrusive features (WPM meter, typing cat) are off
   by default.

## Map of the code

| Path | What it does |
| --- | --- |
| `src/main.js` | The app: state, settings (`DEFAULTS`), editor setup, files, find/replace, outline, preferences, menus (`MENU`), shortcuts, boot |
| `src/writing.js` | Spelling & grammar UI for both editors: block extraction, cache, underlines, right-click menu, F7 panel, dictionary |
| `src/writing-engine.js` | Checker engines (lazy): Harper in a web worker, LanguageTool over HTTP, Hunspell for other languages |
| `src/languages.js`, `src/spell-core.js`, `src/spell-worker.js`, `src/dictionaries.js` | Other languages: dictionary list and paragraph language detection, Hunspell (WebAssembly) in a worker, downloading dictionaries into the data folder |
| `src/ltlocal.js`, `src-tauri/src/langtool.rs` | Advanced Grammar (lazy, an extension, desktop only): downloads LanguageTool + a Java runtime, runs the server on 127.0.0.1, stops it when idle or on exit; `data_dir`/`data_remove` for downloaded language data |
| `src/autocorrect.js` | AutoCorrect input rule (typo list, `i` → `I`, two initial capitals) |
| `src/typingtest.js` | Typing test overlay (lazy) |
| `src/companion.js`, `src/catmaker.js` | WPM meter and typing cat (eight styles, `CAT_STYLES`; colors in `style.css`); your own cat's editor (lazy, `settings.customCat`) |
| `src/source.js` | Source mode + Vim (lazy) |
| `src/material.js` | Material You style: a Material 3 color scheme from one seed color (OKLCH tonal palettes), laid over the theme; shapes in `style.css` under `body.material` |
| `src/themes.js` | Custom themes: the color editor with a preview, applied as one CSS rule over Paper or Ink (`settings.customThemes`, theme `custom:<id>`) |
| `src/codestyle.js` | Syntax colors shared by code blocks, source mode and exports (`--tok-*` per theme) |
| `src/export.js` | HTML export and print-to-PDF (lazy) |
| `src/docmodel.js` | The document as blocks and runs (from the export HTML), with images read and converted; shared by the writers below (lazy) |
| `src/docx.js`, `src/omml.js` | Word export: WordprocessingML with Word's styles; TeX math → Office Math equations |
| `src/odt.js`, `src/epub.js`, `src/textformats.js` | OpenDocument, EPUB 3, LaTeX and plain-text export |
| `src/zip.js` | Small ZIP writer for .docx / .odt / .epub |
| `src/updater.js` | In-app updates (lazy): check, signed download, install, restart |
| `src/extensions.js` | The extension catalog (`EXTENSIONS`) and installed state (`settings.extensions`) |
| `src/ai.js` | AI Writing Help (lazy, an extension): providers (Anthropic + OpenAI-compatible), limits and usage, live checking of finished paragraphs, the AI tab of the review panel, Preferences → AI, the MCP setup guide |
| `src/mcp.js` | MCP tool answers (document, selection, suggestions) and Preferences → AI → MCP server |
| `src/diagram.js`, `src/flowchart.js` | Diagram Editor (lazy, an extension): a Mermaid block's code beside its drawing; flowcharts edited on the drawing (add, connect by dragging, rename, shapes, direction), written back as plain Mermaid by `flowchart.js` |
| `src/discord.js`, `src-tauri/src/discord.rs` | Discord Status (lazy, an extension, desktop only): Rich Presence over Discord's local IPC pipe/socket, Preferences → Discord with a preview |
| `src/cloud.js` | Cloud Sync (lazy, an extension): WebDAV / S3 (SigV4) / rclone backends, two-way sync, Cloud sidebar tab, status-bar button, Preferences page |
| `src/menutemplates.js` | Menu templates (Minimal, Writer, Student & Academic, Developer, Note-taker) by command id; `scripts/checks/menus.mjs` menu-templates fails if one names a command that doesn't exist |
| `src/menueditor.js` | Customize Menus (lazy): the menu bar as a drag-and-drop tree; the layout (`settings.menuLayout`) is applied by `applyMenuLayout()` in `main.js`, which keeps command ids so shortcuts are unaffected |
| `src/codetools.js` | Keeps a code block's language button and Copy off the code: right padding on the first line, or a row of their own above a long unwrapped first line |
| `src/blocks.js`, `src/underline.js` | Page breaks, callouts, underline mark |
| `src/imagesize.js` | Image size: right-click sizes and Format → Image Size, saved as Typora's `<img style="zoom:50%">` or a pixel `width`; keeps the alt text Milkdown's image block dropped |
| `src/imageview.js` | Images in the rendered view: full-screen button and viewer, the caption (alt text) hidden unless shown (`settings.showAltText`) or being edited |
| `src/fasta.js` | FASTA in code blocks: a CodeMirror language added to language-data's list (`codeLanguages`) for the editor, source mode and exports; base colors are `baseTags` in `codestyle.js` |
| `src/toc.js` | Table of contents: a `[TOC]` line shown as a live heading list, linked in exports (`renderToc`) |
| `src/math.js` | One-line `$$…$$` as display math, the typing rule for `$…$` / `$$…$$` (in place of Crepe's), formulas in pasted rich text |
| `src/listmarkers.js`, `src/footnotes.js` | Lettered / roman numbers of nested ordered lists (Milkdown draws list markers itself); footnotes numbered in order, click to jump between reference and note |
| `src/style.css` | Themes (CSS variables per `data-theme`) and all styles |
| `src/guide.md` | Help → Markdown Guide (shown in the app) |
| `src/welcome.md` | Welcome page, shown on the very first start and from Help → Welcome Page |
| `src/platform.js` | What differs between desktop and Android: `IS_ANDROID`, file/folder/save pickers, opening files in other apps |
| `src/android.js` | Android only (lazy): app bar, menu and sidebar drawers, formatting bar, back button, CaretFlow's file browser, "Open with"/"Share", drafts, print, APK update check |
| `src/linenumbers.js` | Every-fifth-line numbers in the rendered view, measured from the text layout |
| `src/caret.js` | The text cursor CaretFlow draws itself in the rendered view (Linux default; WebKitGTK leaves stale carets) |
| `src-tauri/windows/installer-hooks.nsh` | Windows installer hooks: remove an old Folio install, recreate its shortcuts |
| `src-tauri/linux/caretflow.desktop` | Desktop file of the `.deb`, `.rpm` and Arch package: the Markdown file type and `%f`, so file managers offer CaretFlow under "Open with" |
| `src-tauri/src/lib.rs`, `pdf.rs` | Tauri commands (file I/O, folder search, windows), PDF stamping |
| `src-tauri/src/migrate.rs` | Moves the data folders of the old identifier `app.folio.markdown` to `app.caretflow.markdown` once (desktop) |
| `src-tauri/src/cloud.rs` | Cloud Sync commands: HTTP (reqwest, also used by AI), folder scan, sync trash, `secrets.json`, running rclone |
| `src-tauri/src/android.rs`, `src-tauri/gen/android` | Android: bridge to `CaretFlowPlugin.kt` (content:// files, storage permission, share, print, PDF via `PdfPrint.java`); the Gradle project with manifest, icons and signing |
| `src-tauri/src/mcp.rs` | The MCP server (Streamable HTTP on 127.0.0.1, token) and the `caretflow --mcp` stdio bridge; unit tests run in CI |
| `src/html.js` | HTML in Markdown shown rendered (cleaned with DOMPurify) and edited as source on click; Markdown between lone `<div align=…>` / `</div>` lines styled like on GitHub |
| `src/frontmatter.js` | Front matter (`---` YAML / `+++` TOML at the top): parsed with remark-frontmatter, shown as a properties panel, edited as text on click |
| `scripts/checks/` | UI checks: scene modules for `scripts/screenshots.mjs --extra` that print PASS/FAIL (extensions, AI, MCP, the Diagram Editor, HTML, front matter, right-click, image size and image viewing, FASTA blocks, cat styles and custom themes, exports, source/rendered round trip, editor/export spacing, Vim and the cursor on a mode change, page preview scrolling, wrapped code lines, Customize Menus, code block tools and the title bar in narrow windows, sub-point numbers, footnotes, broken images and the view on a mode change, math, saving as .txt, the update bar (`--built`), auto-save and Cloud Sync problems in the bar) |
| `.github/workflows/check.yml` | Compiles the app on Windows and Linux, and a debug APK, for every push and pull request |
| `docs/` | User docs: `SHORTCUTS.md`, `FEATURES.md`, `ANDROID.md`, `EXTENSIONS.md`, `CLOUD-SYNC.md`, `AI.md`, `MCP.md` (also opened in the app), `LANGUAGETOOL.md`, `NOTES.md`; `BUILDING.md`, `RELEASING.md` for developers |
| `scripts/ai-stats.mjs` | Counts lines per model for the About dialog |
| `packaging/rpm/caretflow.spec`, `scripts/rpm-repackage.sh`, `scripts/deb-repackage.sh` | The `.rpm` and `.deb`, rebuilt from Tauri's as `caretflow`, replacing the old Folio packages |
| `packaging/arch/PKGBUILD` | Arch package (`caretflow-bin`) made from the release `.deb`; built by release.yml |
| `scripts/update-manifest.mjs` | Writes `latest.json` (the updater manifest) from signed release files |
| `scripts/screenshots.mjs` | Runs the frontend in Chrome/Edge with a fake Tauri backend; README screenshots and UI checks |

## How to work here

- **Before you begin, always pull the latest version from GitHub** (`git pull` on `main`). The
  repository is worked on from several machines and by several assistants; starting from an old
  checkout leads to conflicts and redone work.
- `npm install`, then `npm run app:dev` for the real app (needs Rust), or work on the frontend
  alone: `node scripts/screenshots.mjs --out <tmp dir>` runs Vite + a local Chrome/Edge with a
  stubbed backend and saves screenshots you can look at. Pass `--extra my-scenes.mjs` with an
  exported `scenes` object to script your own checks (see the scenes in the script), `--built` to
  test the production build, `EVAL='…'` to evaluate an expression in the page.
- `npx vite build` must pass before you commit.
- Match the existing style: ES modules, no semicolons, single quotes, 2-space indent, small helper
  functions, `el()` for DOM, comments that explain *why*.
- New settings go into `DEFAULTS` in `main.js`; add them to Preferences and, if useful, the menus.
- Bigger optional features are **extensions**: add an entry to `EXTENSIONS` in `src/extensions.js`
  (texts, icon, two screenshots made by `scripts/screenshots.mjs` scenes with `webp:`), tag their menu
  items with `ext: '<id>'`, gate their UI and background work with `extOn('<id>')` in `main.js`
  (`applyExtensions()` runs on install/remove), and load their code lazily.
- UI checks: `node scripts/screenshots.mjs <scene> --extra scripts/checks/<file>.mjs --out <tmp>`;
  every scene must end with `ALL PASSED`.
- New UI must work in all four themes (use the CSS variables) and at small window sizes.
- Update `README.md` (short overview), the matching file in `docs/` and `src/guide.md` when you add or
  change user-facing features; new shortcuts go into `docs/SHORTCUTS.md`.
  Regenerate screenshots with `npm run screenshots` when the UI changes visibly.
- Bump the version in `package.json` (+ `package-lock.json`), `src-tauri/tauri.conf.json` and
  `src-tauri/Cargo.toml` (+ `Cargo.lock`) only for a release. Pushing a `vX.Y.Z` tag runs
  `.github/workflows/release.yml`, which builds Windows and Linux files into a draft release.
  Builds are signed for the in-app updater (see docs/RELEASING.md → Signed updates); never commit the private key.
- Releasing, step by step:
  1. Commit the version bump (`Release X.Y.Z` plus a short list of changes); in
     `packaging/arch/PKGBUILD` set `_ver` and `sha256sums=('SKIP')`.
  2. Write the release notes (same layout as the previous release: New / Fixed / Updating / Downloads,
     no comparisons to other apps), push the commit and the `vX.Y.Z` tag, and **right away** create
     the draft yourself: `gh release create vX.Y.Z --draft --title "CaretFlow X.Y.Z" --notes-file notes.md`.
     The release is then listed as made by the repository owner, not by `github-actions[bot]`, and
     the workflow puts the notes into `latest.json`, so the update popup shows them.
  3. When the workflow is done, put the sha256 of the release `.deb` into `PKGBUILD`
     (`PKGBUILD: checksum of the X.Y.Z .deb`) and publish the draft only when asked to.
  4. The website lives in a separate repository, <https://github.com/Sooeeren/CaretFlow-Web>, and
     shows the current version. Check whether you can push to it (`gh repo view Sooeeren/CaretFlow-Web
     --json viewerPermission`). If you have write access, update it to the new version yourself. If you
     don't, fork it and open a pull request with the new version instead. Don't skip this step.

## Commits and credit

Make focused commits (one feature or fix each) with a short subject and a body that says what
changed for users. **End every commit message with a co-author trailer naming your model**, e.g.

```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

`scripts/ai-stats.mjs` reads these trailers to credit lines to models in Help → About. If your tool
cannot add a trailer, add the commit hash and model name to `scripts/ai-attribution.json`.
Use your exact model name and version, so the About dialog stays accurate.

## AI contributors

Add a row when you finish a piece of work (newest last). Keep it short.

| Model | Tool | Date | Work |
| --- | --- | --- | --- |
| Claude Opus 5.5 | Claude Code | 2026-11 | Initial version: editor, source mode, Vim, files, export, themes |
| Claude Opus 5.5 | Claude Code | 2026-11-03 | 0.1.1–0.3.0: Vim visual increment and block mode, PDF export options, page preview, callouts, custom title bar, Linux fixes |
| Claude Opus 5.5 | Claude Code | 2026-11-03 | Spelling & grammar check (Harper/LanguageTool, F7 panel, AutoCorrect), typing test, WPM meter, typing cat, per-model About stats, README screenshots, this file |
| Claude Opus 5.5 | Claude Code | 2026-11-04 | In-app updater: update popup, signed download and install, restart; signed release builds and `latest.json` |
| Claude Opus 5.5 | Claude Code | 2026-11-04 | Arch package, folio-markdown rpm, issue #4 (code colors in exports, line numbers, Vim command line, heading spacing, sliders/zoom, Close Folder), Preferences categories |
| Claude Opus 5.5 | Claude Code | 2026-11-04 | Rename to CaretFlow with the new icon (Windows installer migration, caretflow packages), JetBrains code colors, Word-style line numbers, Close File, welcome page |
| Claude Opus 5.5 | Claude Code | 2026-11-04 | Issues #8/#9: drawn caret on Linux, no giant caret beside tables, Vim command line without scroll jumps, custom shortcuts (Preferences → Keyboard) |
| Claude Opus 5.5 | Claude Code | 2026-11-04 | GitHub issue forms (bug report, feature request), README download link to the CaretFlow repo |
| Claude Sonnet 5.5 | Claude Code | 2026-11-05 | README split (docs/BUILDING.md, docs/RELEASING.md), Install and comparison sections, Dependabot, cargo/npm audit workflow, PKGBUILD url and license |
| Claude Opus 5.5 | Claude Code | 2026-11-06 | Dependabot PRs #11–#18 checked and merged (lopdf, pdfjs-dist, playwright-core, Actions); windows-core/webview2-com pinned to Tauri |
| Claude Opus 5.5 | Claude Code | 2026-11-06 | Cloud Sync (WebDAV, S3, rclone for Google Drive / Proton Drive), Cloud sidebar tab, build-check workflow, README split into docs/ |
| Claude Opus 5.5 | Claude Code | 2026-11-06 | Extensions (Preferences tab; Cloud Sync and Typing Test moved there), AI Writing Help (API key / local models, live checking, AI review tab, limits), MCP server and `--mcp` bridge, UI checks in scripts/checks |
| Claude Opus 5.5 | Claude Code | 2026-11-07 | Material You style (all platforms; wallpaper colors on Android 12+), scripts/checks/material.mjs |
| Claude Opus 5.5 | Claude Code | 2026-11-07 | Android version: touch layout, file browser and all-files access, Open with/Share, PDF export and printing via Android, drafts, APK builds in CI and releases |
| Claude Opus 5.5 | Claude Code | 2026-11-09 | Android fixes: crash on the first HTTPS request, drafts lost after a restart, print dialog, PDF export time limit, replayed intents, content:// names and access; scripts removed from exports; case-sensitive paths on Linux/Android; Cloud Sync race |
| Claude Opus 5.5 | Claude Code | 2026-11-10 | Menus sorted: new Insert and Tools menus, themes and Vim under View, the Settings menu split up; custom shortcuts follow moved commands. HTML in Markdown rendered (src/html.js, scripts/checks/html.mjs); extensions notice removed |
| Claude Opus 5.5 | Claude Code | 2026-11-10 | 0.10.0 release; images scale with the window; own right-click menu instead of the webview's (scripts/checks/contextmenu.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-11 | Front matter: properties panel in the rendered view, YAML colors in source mode, Insert → Front Matter (scripts/checks/frontmatter.mjs) |
| Claude Sonnet 5.5 | Claude Code | 2026-11-11 | Callout title drawn once when spelling underlines split the marker; 0.10.4 release |
| Claude Opus 5.5 | Claude Code | 2026-11-11 | 0.10.4 tag, draft release and PKGBUILD checksum |
| Claude Opus 5.5 | Claude Code | 2026-11-12 | Discord Status extension: Rich Presence over Discord's local IPC (no crate), Preferences → Discord with a live preview (scripts/checks/discord.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-12 | Spelling: other languages (detection, Hunspell dictionaries offered on demand), custom words in Harper, Word-like case rules, folder and front matter word lists, Ignore All per file, LanguageTool presets and Premium; Advanced Grammar extension (LanguageTool on this computer); taskbar-sized icon (scripts/checks/spelling.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-12 | Privacy Policy and Terms of Service (docs/PRIVACY.md, docs/TERMS.md), also built into the website's /privacy/ and /terms/ for Discord app verification |
| Claude Opus 5.5 | Claude Code | 2026-11-12 | Table of contents: `[TOC]` block with a live, clickable heading list, Insert → Table of Contents (`Ctrl+Alt+O`), linked in exports (scripts/checks/toc.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-13 | Export as Word (.docx, with editable equations), OpenDocument, EPUB, LaTeX and plain text; `--export-docx` etc.; scripts/checks/exports.mjs |
| Claude Opus 5.5 | Claude Code | 2026-11-13 | 0.11.2 release; issue #27: switching views keeps the typed Markdown, rendered edits keep the document's bullet and rule style (scripts/checks/roundtrip.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-13 | PDF/HTML export spacing matches the rendered editor (lists, sub-points, task boxes, quotes, callouts, code, tables, rules); editor code blocks in the code font (scripts/checks/spacing.mjs) |
| Claude Fable 5.2 | Claude Code | 2026-11-15 | Issues #28–#30: Vim scrolling (Ctrl+E / Ctrl+Y, page keys, zz), `:Explore`, Ctrl+W on indented lines, red only for failed commands, the cursor keeps its place between views, "Open with" on Linux, page preview scrolling (scripts/checks/vim.mjs, preview.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-17 | AI Writing Help: NVIDIA NIM providers (build.nvidia.com and a local NIM container); `<think>` blocks of reasoning models dropped from answers |
| Claude Haiku 5.5 | Claude Code | 2026-11-17 | About: shares add up to exactly 100% (largest remainder), GitHub bots such as dependabot listed as "(bot)" in their own color (scripts/ai-stats.mjs, main.js) |
| Claude Opus 5.5 | Claude Code | 2026-11-20 | Paste as Plain Text / Paste as Markdown (right-click and Edit menu, scripts/checks/contextmenu.mjs ctx-paste); Dependabot PRs #31–#37 merged |
| Claude Opus 5.5 | Claude Code | 2026-11-20 | Source mode no longer freezes on a line that starts with inline code (spelling loop); Markdown inside `<div align="center">` … `</div>` shows centered (scripts/checks/html.mjs html-wrap) |
| Claude Opus 5.5 | Claude Code | 2026-11-24 | Folio name removed: publisher/author Sooeeren (installer, packages), `caretflow.*` storage keys moved over once, `cf-` classes, CaretFlow temp files and PDF font name |
| Claude Opus 5.5 | Claude Code | 2026-11-24 | Repository links to Sooeeren/CaretFlow; desktop identifier `app.caretflow.markdown` with the old data folders moved on first start (src-tauri/src/migrate.rs), Android keeps its package name |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Image size like Typora: right-click 10 %–200 %, custom size, Format → Image Size with shortcuts, `<img style="zoom:…">` read and written, used by exports; image alt text no longer lost on save (scripts/checks/imagesize.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Typing cat in eight styles (Tools → Cat Style, Preferences → Typing with previews); custom themes with a color editor and preview (View → Theme, Preferences → Appearance) (scripts/checks/themes.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Image Custom Size in percent or pixels (`<img width=…>`); Make Your Own Cat editor with live preview (scripts/checks/imagesize.mjs, themes.mjs custom-cat) |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Wrap Code Lines (on by default, View menu / `Alt+Z` / Preferences → Editing): long code lines continue on the next line in the editor and exports (scripts/checks/codewrap.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Customize Menus (Help menu, Preferences → Menus): drag commands in and out, new menus and submenus, rename, keyboard moves, undo; new commands placed by their default neighbor (src/menueditor.js, scripts/checks/menus.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Menu templates for kinds of users (Minimal, Writer, Student & Academic, Developer & Technical Writer, Note-taker) in Customize Menus and Preferences → Menus (src/menutemplates.js) |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | 0.13.1 release: version bump, notes, draft and publish, PKGBUILD checksum, website redeploy |
| Claude Opus 5.5 | Claude Code | 2026-11-25 | Code block language button never over code, its list above other blocks; window buttons always visible, menus that don't fit go into » (src/codetools.js, scripts/checks/codetools.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | New icon colors (alabaster, navy, cobalt); code block language button in the corner until hover, its list kept inside the window; Preferences search; image storage choices (Insert → When Adding Images); all-in-one tagline, shorter README |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | File menu: Word and HTML moved into Export as Other Format, Export / PDF Theme out of the menu (custom shortcuts and menus follow); logo in the About dialog |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | Gap above the first heading no longer jumps when an image is clicked; image alt text hidden unless View → Show Image Alt Text; full-screen image viewer; Close Folder above Close Window (scripts/checks/images.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | 0.14.0 release: version bump, notes, draft and publish, PKGBUILD checksum, website rebuild |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | New app logo (interlocking orbits, all desktop and Android sizes); AGENTS.md: pull from GitHub before starting |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | Diagram Editor extension: Mermaid code beside its drawing, flowcharts edited on the drawing (add, drag to connect, rename, shapes, links, direction), Diagram button on Mermaid blocks, `Ctrl+Alt+D` (scripts/checks/diagram.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-26 | 0.14.1 release: version bump, notes, draft, PKGBUILD checksum; website rebuilt with the new logo |
| Claude Opus 5.5 | Claude Code | 2026-11-27 | Benchmark document (benchmark/); fixes from it: TOC page breaks and jumps, view kept on mode switch, list markers, math buttons and inline editor, Mermaid diagrams cached, links open from the popup, footnotes, broken images, inline HTML baseline, `<details>`, hidden wrapper tags, LanguageTool per-paragraph language, long-document speed |
| Claude Opus 5.5 | Claude Code | 2026-11-27 | Footnotes in every export format; footnote numbers clickable; Diagram buttons only for code blocks an edit touched; scripts/checks/editing.mjs; every command run in both views without errors |
| Gemini 4 Carbon | Antigravity | 2026-11-27 | PDF/HTML export: centered block images, missing-image boxes, form/frame HTML stripped while keeping task checkboxes; standalone `<script>` hidden in rendered view; page preview refresh cleanup |
| Claude Opus 5.5 | Claude Code | 2026-11-30 | Dependabot PRs #39–#43 checked and merged; 0.15.1 release: version bump, notes, draft, PKGBUILD checksum, website rebuild |
| Claude Opus 5.5 | Claude Code | 2026-11-30 | Vim: zt / zz / zb right after a jump in the same frame (60Gzt) land in the right place (scripts/checks/vim.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-11-30 | 0.15.2 release: version bump, notes, draft, PKGBUILD checksum, website rebuild |
| Claude Opus 5.5 | Claude Code | 2026-12-01 | Math: formulas in pasted rich text, typed `$$…$$` no longer lost, one-line `$$…$$` as display math (src/math.js, scripts/checks/math.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-12-01 | 0.15.3 release: version bump, notes, draft, PKGBUILD checksum, website rebuild |
| Claude Opus 5.5 | Claude Code | 2026-12-16 | FASTA code blocks: headers and DNA/RNA bases colored in the editor, source mode and exports (src/fasta.js, scripts/checks/fasta.mjs) |
| Claude Opus 5.5 | Claude Code | 2026-12-16 | Dependabot PRs #44–#52 merged (Tauri 2.13 with gtk 0.19 / webkit2gtk 3 in #53); 0.15.4 release |
| Claude Opus 5.5 | Claude Code | 2026-12-21 | PDF export no longer leaves a `.caretflow-tmp.html` (or raw PDF) next to the exported file: both temp files go to the temp folder |
| Claude Opus 5.6 | Claude Code | 2026-12-27 | Save As offers Text (.txt) with the same Markdown inside (scripts/checks/savetxt.mjs) |
| Claude Opus 5.6 | Claude Code | 2026-12-28 | The first-start question about update checks and a found update show in a bar above the text (`askInBar`) instead of a dialog, so typing can't answer them (scripts/checks/updates.mjs) |
| Claude Opus 5.6 | Claude Code | 2026-12-28 | Auto-save and automatic Cloud Sync show problems in the bar instead of dialogs that took keys (scripts/checks/autosave.mjs); Dependabot PRs #54–#64 merged; 0.15.5 release |
