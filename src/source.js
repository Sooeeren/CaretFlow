// Source-code mode: a lean CodeMirror 6 markdown editor (lazy-loaded).
import { EditorView, keymap, panels, drawSelection, highlightActiveLine, dropCursor, highlightSpecialChars, gutter, GutterMarker, highlightActiveLineGutter } from '@codemirror/view'
import { EditorState, EditorSelection, Compartment } from '@codemirror/state'
import { vim, getCM, Vim } from '@replit/codemirror-vim'
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { yamlFrontmatter } from '@codemirror/lang-yaml'
import { syntaxHighlighting, HighlightStyle, indentOnInput, bracketMatching } from '@codemirror/language'
import {
  search,
  SearchQuery,
  setSearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
  highlightSelectionMatches,
} from '@codemirror/search'
import { tags as t } from '@lezer/highlight'
import { codeStyle } from './codestyle.js'

const style = HighlightStyle.define([
  { tag: t.heading1, fontWeight: '700', fontSize: '1.35em', color: 'var(--fg-strong)' },
  { tag: t.heading2, fontWeight: '700', fontSize: '1.2em', color: 'var(--fg-strong)' },
  { tag: [t.heading3, t.heading4, t.heading5, t.heading6], fontWeight: '700', color: 'var(--fg-strong)' },
  { tag: t.strong, fontWeight: '700', color: 'var(--fg-strong)' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.link, t.url], color: 'var(--link)' },
  { tag: t.monospace, color: 'var(--code-fg)' },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator, t.labelName], color: 'var(--muted)' },
  { tag: t.quote, color: 'var(--quote)', fontStyle: 'italic' },
  { tag: t.list, color: 'var(--accent)' },
])

class LineNumber extends GutterMarker {
  constructor(text) {
    super()
    this.text = text
  }
  eq(other) {
    return other.text === this.text
  }
  toDOM() {
    return document.createTextNode(this.text)
  }
}

/**
 * Line numbers. `opts`: null (none) or { relative, every }: `relative` shows the distance from the
 * cursor's line (which keeps its own number, like Vim's `number` + `relativenumber`); `every: 5`
 * numbers only every fifth line.
 */
function lineNumbers(opts) {
  if (!opts) return []
  const label = (state, n) => {
    if (opts.relative) {
      const cur = state.doc.lineAt(state.selection.main.head).number
      return n === cur ? String(n) : String(Math.abs(n - cur))
    }
    return opts.every > 1 && n % opts.every ? '' : String(n)
  }
  return [
    gutter({
      class: 'cm-lineNumbers',
      lineMarker(view, line) {
        const text = label(view.state, view.state.doc.lineAt(line.from).number)
        return text ? new LineNumber(text) : null
      },
      lineMarkerChange: (u) => !!opts.relative && u.selectionSet,
      initialSpacer: (view) => new LineNumber(String(view.state.doc.lines)),
      updateSpacer: (spacer, u) => (u.docChanged ? new LineNumber(String(u.view.state.doc.lines)) : spacer),
    }),
    highlightActiveLineGutter(),
  ]
}

/** Register Vim ex commands (:w, :q, …) once. `h` = { save, close, forceClose, toggleMode, quickOpen, open, explore } */
let exDefined = false
export function defineVimCommands(h) {
  if (exDefined) return
  exDefined = true
  const bang = (p) => /!/.test(p?.argString || '') || p?.bang
  Vim.defineEx('write', 'w', async (_cm, p) => {
    const arg = (p?.argString || '').trim()
    if (arg && arg !== '!') await h.saveAs(arg)
    else await h.save()
  })
  Vim.defineEx('quit', 'q', (_cm, p) => (bang(p) ? h.forceClose() : h.close()))
  Vim.defineEx('wq', 'wq', async () => {
    if (await h.save()) h.forceClose()
  })
  Vim.defineEx('xit', 'x', async () => {
    if (await h.save()) h.forceClose()
  })
  Vim.defineEx('edit', 'e', (_cm, p) => {
    const arg = (p?.argString || '').trim()
    arg ? h.open(arg) : h.quickOpen()
  })
  // after the command line has closed: it still reaches for the editor that the switch removes
  const toggleMode = () => setTimeout(() => h.toggleMode(), 0)
  Vim.defineEx('preview', 'pre', toggleMode)
  Vim.defineEx('wysiwyg', 'wys', toggleMode)
  // netrw's file explorer is the Files tab here, with Vim keys while it was opened this way
  for (const [name, short] of [
    ['Explore', 'Ex'],
    ['Lexplore', 'Lex'],
    ['Vexplore', 'Vex'],
  ])
    Vim.defineEx(name, short, () => h.explore())

  // Insert-mode CTRL-W as in Vim: on a line that holds only indentation it deletes back to the
  // start of that line. The plugin's own went on into the line above and took its last word too.
  Vim.defineAction('cfDeleteWordBefore', (cm) => deleteWordBefore(cm.cm6))
  Vim.mapCommand('<C-w>', 'action', 'cfDeleteWordBefore', {}, { context: 'insert' })

  // Visual-mode number increment, missing from the Vim plugin:
  //   {Visual}CTRL-A / CTRL-X   add/subtract [count] to the first number on every selected line
  //   {Visual}g CTRL-A / g CTRL-X   progressive: line n gets n×[count]
  Vim.defineAction('cfVisualIncrement', visualIncrement)
  for (const [keys, increase, progressive] of [
    ['<C-a>', true, false],
    ['<C-x>', false, false],
    ['g<C-a>', true, true],
    ['g<C-x>', false, true],
  ])
    Vim.mapCommand(keys, 'action', 'cfVisualIncrement', { increase, progressive }, { context: 'visual', isEdit: true })
}

const isBlank = (c) => /\s/.test(c)
const isWordChar = (c) => /[\p{L}\p{N}_]/u.test(c)
/** How many characters CTRL-W deletes before column `col` of `text`: blanks, then one word or one run of punctuation. */
function wordBefore(text, col) {
  let i = col
  while (i > 0 && isBlank(text[i - 1])) i--
  if (i > 0) {
    const word = isWordChar(text[i - 1])
    while (i > 0 && !isBlank(text[i - 1]) && isWordChar(text[i - 1]) === word) i--
  }
  return col - i
}

function deleteWordBefore(view) {
  const { state } = view
  view.dispatch(
    state.changeByRange((r) => {
      const line = state.doc.lineAt(r.head)
      // at the start of a line it joins the line above, as Backspace does
      const n = r.head > line.from ? wordBefore(line.text, r.head - line.from) : r.head > 0 ? 1 : 0
      return { changes: { from: r.head - n, to: r.head }, range: EditorSelection.cursor(r.head - n) }
    }),
    { scrollIntoView: true, userEvent: 'delete.backward' },
  )
}

// What the Vim plugin reports through the same channel as its errors: "3 lines yanked", :registers,
// the value of an option, … Only these texts are failures.
const VIM_ERROR = /^(E\d+:|\w*Error\b|Invalid\b|Unknown\b|No (such|match|matches|previous|word)\b|Not an editor command|Argument\b.*\brequired|Regular Expression missing|Substitutions should be|Mark not set|Pattern not found)/

/**
 * Fit the Vim plugin to this editor (issues #28, #29):
 *  - CaretFlow scrolls the whole document area; CodeMirror's own scroll element never scrolls here.
 *    The plugin measured and moved that element, so CTRL-E / CTRL-Y and zz / zt / zb did nothing,
 *    CTRL-D took a whole page and CTRL-F went to the end of the document.
 *  - it prints every message in red, also "3 lines yanked".
 */
function fitVim(cm, view, scroller) {
  if (scroller) {
    // the plugin's "local" coordinates start at the top of the text
    const top = () => scroller.getBoundingClientRect().top - view.contentDOM.getBoundingClientRect().top
    // The scrolling of a command just before (60G) waits for the next frame, and the first question
    // about the layout carries it out. The plugin reads where the text is and then asks, so with
    // both in one frame (a mapping, fast typing) 60Gzt was off by that scroll: settle it first.
    const settle = () => view.elementAtHeight(0) // any layout question does
    for (const name of ['charCoords', 'coordsChar']) {
      const measure = cm[name].bind(cm)
      cm[name] = (...args) => {
        settle()
        return measure(...args)
      }
    }
    cm.getScrollInfo = () => {
      settle()
      return {
        left: scroller.scrollLeft,
        top: top(),
        height: scroller.scrollHeight,
        width: scroller.scrollWidth,
        clientHeight: scroller.clientHeight,
        clientWidth: scroller.clientWidth,
      }
    }
    cm.scrollTo = (_x, y) => {
      settle()
      if (y != null) scroller.scrollTop += y - top()
    }
    // CTRL-F / CTRL-B: this is only asked for a move by pages. The text moves by a page (less two
    // lines, as in Vim) and the cursor with it, so it stays where it was in the window.
    const findPosV = cm.findPosV.bind(cm)
    cm.findPosV = (start, amount, unit, goalColumn) => {
      if (unit !== 'page') return findPosV(start, amount, unit, goalColumn)
      const page = Math.max(view.defaultLineHeight, scroller.clientHeight - 2 * view.defaultLineHeight)
      let range = EditorSelection.cursor(cm.indexFromPos(start), 1, undefined, goalColumn)
      for (let i = Math.round(Math.abs(amount)); i > 0; i--) range = view.moveVertically(range, amount > 0, page)
      scroller.scrollTop += Math.round(amount) * page
      return cm.posFromIndex(range.head)
    }
  }
  const notify = cm.openNotification.bind(cm)
  cm.openNotification = (node, options) => {
    for (const m of node.matches?.('.cm-vim-message') ? [node] : node.querySelectorAll?.('.cm-vim-message') || []) {
      m.style.color = ''
      m.classList.toggle('cm-vim-error', VIM_ERROR.test(m.textContent.trim()))
    }
    return notify(node, options)
  }
}

const posLess = (a, b) => a.line < b.line || (a.line === b.line && a.ch < b.ch)

export function visualIncrement(cm, args, vimState) {
  const step = BigInt((args.increase ? 1 : -1) * (args.repeat || 1))
  // One segment (line + column range) per selected line. Block mode yields one range per line.
  const byLine = new Map()
  for (const r of cm.listSelections()) {
    const [from, to] = posLess(r.head, r.anchor) ? [r.head, r.anchor] : [r.anchor, r.head]
    for (let ln = from.line; ln <= to.line; ln++) {
      const len = cm.getLine(ln).length
      const s = vimState.visualLine ? 0 : ln === from.line ? from.ch : 0
      const e = vimState.visualLine ? len : ln === to.line ? Math.max(to.ch, s + 1) : len
      if (!byLine.has(ln)) byLine.set(ln, { ln, s, e })
    }
  }
  const segs = [...byLine.values()].sort((a, b) => a.ln - b.ln)
  if (!segs.length) return
  let k = 0
  cm.operation(() => {
    for (const g of segs) {
      const text = cm.getLine(g.ln)
      const m = /(-?)(\d+)/.exec(text.slice(g.s, g.e))
      if (!m) continue
      k++
      const numStart = g.s + m.index + m[1].length
      // a '-' directly after a word character is not a sign (e.g. "item-3")
      const neg = m[1] === '-' && !(numStart - 1 > 0 && /\w/.test(text[numStart - 2]))
      const value = (neg ? -1n : 1n) * BigInt(m[2]) + step * BigInt(args.progressive ? k : 1)
      let digits = (value < 0n ? -value : value).toString()
      if (m[2].length > 1 && m[2][0] === '0') digits = digits.padStart(m[2].length, '0')
      const from = neg ? numStart - 1 : numStart
      cm.replaceRange((value < 0n ? '-' : '') + digits, { line: g.ln, ch: from }, { line: g.ln, ch: numStart + m[2].length })
    }
  })
  Vim.exitVisualMode(cm, false)
  cm.setCursor({ line: segs[0].ln, ch: segs[0].s })
}

/**
 * `scroller`: the element that scrolls the document (Vim's scroll commands move it);
 * `cursor`: where the cursor starts, as an offset into `text`.
 */
export function createSource(parent, { text, onChange, onSelection, vim: vimOn = false, numbers = null, onVimMode, extensions = [], panelHost = null, scroller = null, cursor = 0 }) {
  const vimSlot = new Compartment()
  const numberSlot = new Compartment()
  let numberKey = JSON.stringify(numbers)
  let vimListener = null
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      selection: { anchor: Math.max(0, Math.min(cursor || 0, text.length)) },
      extensions: [
        vimSlot.of(vimOn ? vim({ status: false }) : []), // must precede other keymaps
        // The Vim : command line lives below the scroll area: inside it, focusing its input
        // scrolled the document to the panel's place at the end of the text
        panelHost ? panels({ bottomContainer: panelHost }) : [],
        numberSlot.of(lineNumbers(numbers)),
        // Vim visual-block mode (and block insert) is built on multiple selections
        EditorState.allowMultipleSelections.of(true),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        EditorView.lineWrapping,
        // a YAML block at the top is front matter, not a heading
        yamlFrontmatter({ content: markdown({ base: markdownLanguage, codeLanguages: languages }) }),
        syntaxHighlighting(style),
        syntaxHighlighting(codeStyle), // code inside fences: same colors as code blocks and exports
        search({ top: true, createPanel: () => ({ dom: document.createElement('span') }) }),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        extensions,
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onChange?.(u.state.doc.toString())
          if (u.selectionSet || u.docChanged) onSelection?.(u)
        }),
      ],
    }),
  })

  const attachVim = () => {
    const cm = getCM(view)
    if (!cm || vimListener) return
    fitVim(cm, view, scroller)
    vimListener = (e) => onVimMode?.(e.mode === 'visual' && e.subMode ? `visual ${e.subMode}` : e.mode)
    cm.on('vim-mode-change', vimListener)
    onVimMode?.('normal')
  }
  if (vimOn) attachVim()

  const api = {
    view,
    vimOn: () => vimOn,
    setVim(on) {
      if (on === vimOn) return
      vimOn = on
      vimListener = null
      view.dispatch({ effects: vimSlot.reconfigure(on ? vim({ status: false }) : []) })
      if (on) attachVim()
      else onVimMode?.(null)
    },
    setNumbers(opts) {
      const key = JSON.stringify(opts)
      if (key === numberKey) return
      numberKey = key
      view.dispatch({ effects: numberSlot.reconfigure(lineNumbers(opts)) })
    },
    /** true when Vim is in normal/visual mode (not inserting) */
    vimNormal() {
      const st = vimOn && getCM(view)?.state.vim
      return !!st && !st.insertMode
    },
    getText: () => view.state.doc.toString(),
    setText(s) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: s } })
    },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
    undo: () => undo(view),
    redo: () => redo(view),

    // ── editing helpers ──
    wrap(before, after = before) {
      const { state } = view
      view.dispatch(
        state.changeByRange((r) => {
          const text = state.sliceDoc(r.from, r.to)
          const outer = state.sliceDoc(r.from - before.length, r.to + after.length)
          if (outer.startsWith(before) && outer.endsWith(after) && r.from >= before.length) {
            return {
              changes: [
                { from: r.from - before.length, to: r.from },
                { from: r.to, to: r.to + after.length },
              ],
              range: EditorSelection.range(r.from - before.length, r.to - before.length),
            }
          }
          return {
            changes: { from: r.from, to: r.to, insert: before + text + after },
            range: EditorSelection.range(r.from + before.length, r.to + before.length),
          }
        }),
      )
      view.focus()
    },
    linePrefix(prefix, re) {
      const { state } = view
      const changes = []
      const seen = new Set()
      for (const r of state.selection.ranges) {
        for (let pos = r.from; pos <= r.to; ) {
          const line = state.doc.lineAt(pos)
          if (!seen.has(line.number)) {
            seen.add(line.number)
            const m = re.exec(line.text)
            const cur = m ? m[0] : ''
            const next = cur === prefix ? '' : prefix
            changes.push({ from: line.from, to: line.from + cur.length, insert: next })
          }
          pos = line.to + 1
        }
      }
      view.dispatch({ changes })
      view.focus()
    },
    /** Move into the front matter, adding one at the top first; `add(text)` gives { text, cursor }. */
    frontMatter(add) {
      const { text, cursor } = add(view.state.doc.toString())
      if (text !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, insert: text.slice(0, text.length - view.state.doc.length) } })
      view.dispatch({ selection: { anchor: cursor }, effects: EditorView.scrollIntoView(cursor, { y: 'start', yMargin: 60 }) })
      view.focus()
    },
    insert(text) {
      view.dispatch(view.state.replaceSelection(text))
      view.focus()
    },
    selectedText() {
      const r = view.state.selection.main
      return view.state.sliceDoc(r.from, r.to)
    },
    gotoLine(n) {
      const line = view.state.doc.line(Math.max(1, Math.min(n, view.state.doc.lines)))
      view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 60 }) })
      view.focus()
    },
    cursorLine: () => view.state.doc.lineAt(view.state.selection.main.head).number,
    cursorOffset: () => view.state.selection.main.head,
    /** Where the cursor is on screen (y, in the window). Text far outside the window is not laid out yet: an estimate then. */
    cursorTop() {
      const head = view.state.selection.main.head
      return view.coordsAtPos(head)?.top ?? view.documentTop + view.lineBlockAt(head).top
    },
    lineTop(n) {
      const line = view.state.doc.line(Math.max(1, Math.min(n, view.state.doc.lines)))
      return view.lineBlockAt(line.from).top
    },
    centerCursor(scroller) {
      const c = view.coordsAtPos(view.state.selection.main.head)
      if (!c) return
      const r = scroller.getBoundingClientRect()
      scroller.scrollTop += c.top - (r.top + r.height / 2)
    },

    // ── search ──
    search(q, opts) {
      const query = new SearchQuery({
        search: q,
        caseSensitive: !!opts.cs,
        regexp: !!opts.regex,
        wholeWord: !!opts.word,
        replace: opts.replace ?? '',
      })
      view.dispatch({ effects: setSearchQuery.of(query) })
      return query
    },
    countMatches(query) {
      if (!query.search || !query.valid) return { total: 0, index: -1 }
      const sel = view.state.selection.main
      let total = 0
      let index = -1
      const cur = query.getCursor(view.state)
      for (let r = cur.next(); !r.done; r = cur.next()) {
        if (r.value.from === sel.from && r.value.to === sel.to) index = total
        total++
        if (total > 9999) break
      }
      return { total, index }
    },
    findNext: () => findNext(view),
    findPrev: () => findPrevious(view),
    replaceNext: () => replaceNext(view),
    replaceAll: () => replaceAll(view),
  }
  return api
}
