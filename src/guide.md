# Welcome to CaretFlow

CaretFlow is an **all-in-one** Markdown editor, fast and minimal: what you type is rendered *in place*, with no split preview. Press `Ctrl+/` at any time to see and edit the raw Markdown.

## Quick start

- `Ctrl+O` open a file, `Ctrl+Shift+O` open a folder, `Ctrl+P` jump to any file in the folder
- `Ctrl+Shift+S` save as `.md`, or as `.txt` with the same Markdown in it
- `Ctrl+Shift+P` command palette — every feature is in there
- `Ctrl+Shift+L` toggle the sidebar (outline, files, folder search, cloud files)
- `F8` focus mode, `F9` typewriter mode, `Ctrl+Shift+J` zen mode
- `Ctrl+Shift+R` read-only mode — `Ctrl+Click` (or just click, when read-only) opens links
- Type `/` on an empty line for the block menu
- Prefer Vim? **View → Vim Keybindings** (`Ctrl+Alt+V`) — works in source mode, with `:w`, `:q`, `:wq` and `:Explore` for the file tree (`j` / `k` / `h` / `l`, `Escape` back to the text); line numbers (also relative) under **View → Line Numbers**
- Change any shortcut in **Preferences → Keyboard** (**Help → Customize Shortcuts…**): click it, press the new keys
- Arrange the menus your way in **Help → Customize Menus…**: drag commands in and out, make your own menus and submenus, or start from a template (Minimal, Writer, Student & Academic, Developer & Technical Writer, Note-taker)
- **File → Close File** (`Ctrl+F4`) and **File → Close Folder** start over with an empty document or file tree; **Preferences** (`Ctrl+,`) has fonts, heading spacing, line numbers and more, sorted by topic, with a search field to find any setting
- **Help → Check for Updates…** finds a new version; **Update & Restart** installs it and opens CaretFlow again

## Spelling & grammar

CaretFlow checks your writing as you type, like a word processor: red wavy lines are spelling, blue double lines are grammar (*their/they're*, *could of*, *a apple*, repeated words). Right-click a marked word for suggestions, or press `F7` to go through every issue (`Alt+F7` jumps to the next one). Common typos such as *teh* are fixed while you type; press `Backspace` right after to undo a fix.

The default checker (Harper) runs entirely on your computer. A paragraph in another language is checked in that language: CaretFlow offers its spelling dictionary once, and it works offline from then on. For grammar in German, French, Spanish and other languages, switch to LanguageTool in **Preferences → Writing**, or install the **Advanced Grammar** extension to run it on your own computer.

Words you use often go into the custom dictionary (right-click → **Add to Dictionary**). For a project, put them into a `.caretflow-words` file in its folder (right-click → **Add to Folder Word List**), or into the document itself:

```yaml
---
lang: de
spellcheck-words: [CaretFlow, Typora]
---
```

## Extensions

Bigger optional features are extensions: **Tools → Extensions…** installs them with one click, and until then they stay out of your menus. **Cloud Sync** keeps a folder in sync with your own server, **AI Writing Help** adds suggestions from the AI you choose (or your AI app over MCP: **Help → AI Setup Guide**), the **Typing Test** measures your speed, and **Discord Status** shows on your Discord profile that you are writing (Preferences → Discord chooses what it shows; the file name stays private by default).

## Typing test

With the Typing Test extension installed, `Ctrl+Alt+T` opens a typing test: 15–120 seconds or 10–100 words, optionally with punctuation and numbers, or with text from the open document. **Tools → Typing Speed (WPM)** shows your speed while you write, and **Tools → Typing Cat** adds a small companion (eight styles under **Tools → Cat Style**, or **Make Your Own Cat…** in your own colors).

**View → Theme → New Custom Theme…** makes a theme in your own colors, with a preview; edit or delete your themes in Preferences → Appearance.

## Cloud Sync

Keep a folder in sync between your computers with your own server or storage: WebDAV (Nextcloud, ownCloud, a NAS), S3-compatible storage (B2, R2, MinIO, AWS), or Google Drive, Proton Drive and others through rclone. Install it in **Tools → Extensions…**, then turn it on in **Preferences → Cloud Sync**; CaretFlow has no servers of its own. `Ctrl+Alt+S` syncs now, and the **Cloud** tab in the sidebar (`Ctrl+Shift+4`) shows every file in the cloud with its sync state. When a file changed on both sides, both versions are kept.

## Inline formatting

You can write **bold**, *italic*, ~~strikethrough~~, `inline code`, [links](https://example.com) and inline math like $e^{i\pi} + 1 = 0$.

> Blockquotes look like this.
> They can span several lines.

## Callouts

> [!TIP]
> Paragraph → Callout turns a paragraph into a note, tip, important, warning or caution box.

> [!WARNING]
> Click on the title line to see (and change) the `[!WARNING]` marker.

## Front matter

A block of YAML between two `---` lines at the very top of a file holds its properties (title, author, tags…), as used by Jekyll, Hugo, Obsidian and Pandoc:

```yaml
---
title: My Notes
tags: [work, ideas]
---
```

CaretFlow shows it as a small properties panel; click it to edit. **Insert → Front Matter** (`Ctrl+Alt+F`) adds one.

## Table of contents

A line with just `[TOC]` shows a list of the document's headings. It updates as you write, and a click on an entry goes to that heading. In HTML and PDF exports the entries are links. **Insert → Table of Contents** (`Ctrl+Alt+O`) adds one.

## Lists

1. Ordered item
2. Another item
   - Nested bullet
   - And another

- [x] Task lists
- [ ] Click the checkbox to toggle

## Tables

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` | Insert table |
| `Ctrl+Shift+K` | Code block |
| `Ctrl+Shift+M` | Math block |

## Code

```js
function greet(name) {
  return `Hello, ${name}!`
}
```

Long code lines continue on the next line. To scroll sideways instead, turn off **View → Wrap Code Lines** (`Alt+Z`).

DNA, RNA and protein sequences go in a `fasta` block; each base gets its own color:

```fasta
>seq1 example gene
ATGGCGTACGCTAGCTTAA
```

## Math

Type `$…$` inside a sentence, or `$$…$$` on a line of its own for a formula that stands alone:

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

## Diagrams

```mermaid
graph LR
  A[Write] --> B{Happy?}
  B -- yes --> C[Save]
  B -- no --> A
```

With the **Diagram Editor** extension (Preferences → Extensions), flowcharts can be drawn: click **Diagram** on a diagram (or press `Ctrl+Alt+D`), add boxes, drag from one box to another to connect them and double-click to rename.

## HTML

HTML in a document is shown rendered, the way GitHub shows a README: press <kbd>Ctrl</kbd>+<kbd>S</kbd>, H<sub>2</sub>O, centered headers. Markdown between a `<div align="center">` line and a `</div>` line (with blank lines around both) shows centered and stays editable; the tag lines themselves only show in source mode. A `<details>` section opens and closes with a click on its summary. Click it (or press `Enter` when it is selected) to edit the HTML; `Ctrl+Enter` or clicking elsewhere finishes, `Escape` cancels. Scripts and forms are never run or shown, and the file keeps the HTML exactly as written.

## Pasting

`Ctrl+V` keeps links and formatting from web pages and Word. `Ctrl+Shift+V` (**Paste as Plain Text**) puts in only the text: no links, bold or headings. **Paste as Markdown** (`Ctrl+Alt+Shift+V`) reads the copied text as Markdown; in source mode it turns a copied web page into Markdown. All three are in the right-click menu and under **Edit**.

## Images

Paste an image from the clipboard or drag one in from Explorer. CaretFlow copies it into an `assets` folder next to your document and links it relatively. **Insert → When Adding Images** (or Preferences → Editing) changes that: a `<file name>.assets` folder, a folder of your own, the original path, or embedding the image in the document. Hover an image for a full-screen button; its alt text shows under it with **View → Show Image Alt Text**.

To make an image smaller or larger, right-click it and pick a size from 10% to 200%, or **Custom Size…** for any other percentage or a width in pixels (saved as `width="300"`). With the image clicked, `Ctrl+Alt+=` and `Ctrl+Alt+-` step through the sizes and `Ctrl+Alt+0` brings back the original size (also under **Format → Image Size**). A resized image is saved as `<img src="pic.png" alt="…" style="zoom:50%;" />`, the way Typora writes it, so it shows at that size there and in browsers too.

---

Check page layout with **File → Page Preview** (`Ctrl+Alt+L`), add page breaks with `Ctrl+Enter`, and export with **File → Export as PDF**. **File → Export as Other Format** writes Word (.docx, `Ctrl+Alt+W`), HTML, OpenDocument (.odt), EPUB e-books, LaTeX and plain text.
