import { Crepe } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import './style.css'

import { editorViewCtx, serializerCtx, parserCtx, commandsCtx, remarkStringifyOptionsCtx } from '@milkdown/kit/core'
import { callCommand, $prose, $inputRule } from '@milkdown/kit/utils'
import { Plugin, PluginKey, Selection, TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { Slice, Fragment, DOMParser as PMDOMParser } from '@milkdown/kit/prose/model'
import * as cmk from '@milkdown/kit/preset/commonmark'
import * as gfm from '@milkdown/kit/preset/gfm'
import { undoCommand, redoCommand } from '@milkdown/kit/plugin/history'
import { toggleLinkCommand } from '@milkdown/kit/component/link-tooltip'

import { invoke, convertFileSrc } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { openUrl } from '@tauri-apps/plugin-opener'
import { IS_ANDROID, pickFile, pickFolder, pickSave, pickImage, openPath as osOpenPath, reveal as revealItemInDir, canReveal } from './platform.js'

import * as P from './paths.js'
import { underline as underlinePlugin, toggleUnderlineCommand, underlineSchema } from './underline.js'
import { syntaxHighlighting } from '@codemirror/language'
import { codeStyle, TOKEN_VARS } from './codestyle.js'
import { codeLanguages } from './fasta.js'
import { createLineNumbers } from './linenumbers.js'
import { drawnCaretPlugin } from './caret.js'
import { htmlRendering } from './html.js'
import { watchCodeTools } from './codetools.js'
import { watchImageTools, showImageFull, editCaption } from './imageview.js'
import appIcon from '../src-tauri/icons/128x128@2x.png' // the About dialog's logo
import { imageSizeConfig, imageSizeRemark, imageSizePlugin, selectedImage, setImageZoom, setImageWidth, stepZoom, zoomOf, IMAGE_ZOOMS, MAX_WIDTH } from './imagesize.js'
import { frontmatter as frontmatterPlugin, frontmatterCommand, sourceFrontmatter } from './frontmatter.js'
import { pageBreak as pageBreakPlugin, insertPageBreakCommand, PAGE_BREAK_HTML, callouts as calloutPlugins, calloutConfig, CALLOUTS } from './blocks.js'
import { toc as tocPlugin, insertTocCommand, TOC_MARKDOWN, slugify } from './toc.js'
import { listMarkers } from './listmarkers.js'
import { mathPlugins } from './math.js'
import { footnotePlugin } from './footnotes.js'
import { registerSource, sourceChanged, documentLoaded, blockHelpers, openAiPanel, currentIssues } from './writing.js'
import { initWriting, writingPlugin, writingSourceExtension, writingSettingsChanged, writingStatus, togglePanel as toggleWritingPanel, nextIssueMenu, dictionaryEditor, languagesEditor, WORDS_FILE } from './writing.js'
import { autocorrectRule } from './autocorrect.js'
import { initCompanion, companionSettingsChanged, companionKey, CAT_STYLES, catPreview } from './companion.js'
import { isInstalled, setInstalled, EXTENSIONS } from './extensions.js'
import { applyMaterial, SEEDS as MATERIAL_SEEDS, ripples } from './material.js'
import { applyCustomTheme, findCustomTheme, baseTheme, editTheme, BUILT_IN_THEMES } from './themes.js'
import aiStats from './ai-stats.json'
import { version as APP_VERSION } from '../package.json'

const UNDERLINE_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path fill="currentColor" d="M5 21v-2h14v2H5Zm7-4q-2.525 0-3.925-1.575T6.675 11.2V3h2.55v8.35q0 1.4.775 2.275T12 14.5q1.225 0 1.988-.875t.762-2.275V3h2.55v8.2q0 2.65-1.4 4.225T12 17Z"/></svg>'
import guideMd from './guide.md?raw'
import welcomeMd from './welcome.md?raw'

// ════════════════════════════════════════ state & settings
const $ = (s) => document.querySelector(s)
const html = document.documentElement
const scroller = $('#scroller')
const win = getCurrentWindow()

const IS_LINUX = /Linux/i.test(navigator.userAgent) && !/Android/i.test(navigator.userAgent)
const DEFAULTS = {
  theme: 'paper', // paper | sepia | ink | slate | system | custom:<id>
  customThemes: [], // your own themes: { id, name, colors: { bg, fg, … }, font } (themes.js)
  material: false, // Material You style over the theme (material.js)
  materialSeed: '#6750a4', // its seed color
  materialSystem: true, // Android 12+: the seed comes from the wallpaper colors
  font: 'auto',
  fontSize: 16,
  lineHeight: 1.7,
  headingSpacing: 1, // multiplies the space above/below headings (editor and exports)
  width: 860,
  wide: false,
  autoSave: IS_ANDROID, // Android may close a background app at any moment
  spellcheck: true, // CaretFlow's own spelling & grammar check (writing.js)
  wcGrammar: true,
  wcStyle: false,
  wcEngine: 'harper', // 'harper' (offline, English) | 'languagetool' (HTTP, 30+ languages)
  wcDialect: 'american',
  ltLanguage: 'auto',
  ltServer: 'https://api.languagetool.org',
  wcIgnoreUpper: true,
  wcIgnoreDigits: true,
  wcDictionary: [],
  wcDicts: [], // Hunspell dictionaries downloaded for other languages (languages.js ids)
  wcOfferDicts: true, // offer a dictionary when a paragraph is in another language
  wcDeclined: [], // languages the offer was declined for good
  wcIgnored: {}, // "Ignore All" per file: path -> ['rule|word', …]
  ltUser: '', // LanguageTool Premium username (the API key is in secrets.json)
  ltLocalMemory: 1024, // Advanced Grammar: Java memory in MB
  ltLocalIdleStop: true,
  ltLocalNgrams: true,
  wcDisabledRules: ['OxfordComma'], // opinionated; Word doesn't require it either
  autocorrect: true,
  autoCapitalize: false,
  wpm: false, // typing-speed meter in the status bar
  bongo: false, // the typing cat
  catStyle: 'classic', // its look (companion.js CAT_STYLES)
  customCat: null, // your own cat: colors, marks, blush (catmaker.js)
  reopenLast: true,
  readonlyDefault: false,
  imageStore: 'assets', // pasted / dropped images: IMAGE_STORE below
  imageDir: 'assets', // the custom folder (imageStore 'custom'); ${filename} = the document's name
  imageDotSlash: false, // write ./assets/x.png instead of assets/x.png
  imageCopyAll: false, // also copy images that already sit in the document's folder
  nestedLists: true, // sub-points get their own bullet shapes and a softer color
  showAltText: false, // image captions (the alt text) under images; off: shown while being edited
  wrapCode: true, // long code lines continue on the next line instead of scrolling sideways (editor and exports)
  drawnCaret: IS_LINUX, // CaretFlow draws the caret in the rendered view (WebKitGTK leaves stale carets behind)
  sidebar: true,
  sidebarTab: 'outline',
  sidebarWidth: 260,
  focus: false,
  typewriter: false,
  vim: false,
  vimLineNumbers: true, // line numbers in source mode while Vim keys are on
  relativeLineNumbers: false, // … counted from the cursor's line (Vim's relativenumber)
  fifthLineNumbers: false, // number every fifth line: in the rendered view, and in source mode without Vim
  lastMode: 'wysiwyg', // editor mode at the last switch; Vim users get source mode back on start
  startInSource: false,
  exportTheme: 'paper', // 'paper' | 'sepia' | 'current' — PDF/print & HTML export palette
  nativeTitlebar: false, // mirrored from Rust's ui.json at startup (decides decorations)
  customCSS: '',
  keybindings: {}, // action id ('Group/Label') → shortcut, '' = none; only changed ones are stored
  menuLayout: null, // your own menu bar (Customize Menus): { menus: [{ label, items: [id | '-' | { label, items }] }], known: [ids] }; null = the default
  updateCheck: null, // look for new versions on startup: null = not asked yet (no network until the user agrees)
  updateSkip: '', // version the user chose to skip
  updatedFrom: '', // set right before installing an update; shows "updated" once on the next start
  // Cloud Sync (cloud.js): off until the user turns it on and chooses their own server
  cloudEnabled: false,
  cloudProvider: 'webdav', // 'webdav' | 's3' | 'rclone'
  cloudUrl: '', // WebDAV folder URL
  cloudUser: '',
  s3Endpoint: '',
  s3Region: 'us-east-1',
  s3Bucket: '',
  s3Prefix: '',
  s3AccessKey: '', // the secret key and passwords live in Rust's secrets.json, not here
  rcloneRemote: '', // e.g. 'gdrive:Notes'
  rclonePath: '',
  cloudLocal: '', // the local folder that is kept in sync
  cloudFiles: 'notes', // 'notes' (Markdown and images) | 'all'
  cloudExclude: '',
  cloudAuto: true, // on startup, after saving, when back online
  cloudInterval: 15, // minutes, 0 = off
  cloudDeletes: true, // deletions reach the other side (local ones go to the sync trash)
  cloudConflict: 'both', // 'both' | 'local' | 'remote'
  // AI Writing Help (ai.js, an extension): limits are deliberately careful by default
  aiEnabled: false,
  aiProvider: 'anthropic', // a preset id in ai.js PRESETS
  aiBaseUrls: {}, // provider id → address the user entered (custom and local servers); else the preset's
  aiModel: '',
  aiMaxOut: 400, // max output tokens per request
  aiMaxChars: 2000, // max text per request
  aiPerHour: 30,
  aiPerDay: 150,
  aiTokensDay: 100000,
  aiTemperature: 0.2,
  aiParallel: 1,
  aiFix: true, // AI spelling & grammar
  aiFixWhen: 'leave', // 'leave' (a paragraph you finished) | 'pause' | 'manual'
  aiFixLevel: 'balanced', // 'relaxed' | 'balanced' | 'strict'
  aiRec: true, // recommendations
  aiRecWhen: 'leave',
  aiRecLevel: 'balanced',
  aiRecAspects: ['clarity', 'concise', 'words'], // + 'tone', 'structure', 'consistency'
  aiTone: '', // '' | 'neutral' | 'formal' | 'friendly' | 'academic' | 'technical'
  aiLanguage: 'auto',
  aiInstructions: '',
  aiContext: true, // send the paragraph before as context
  aiPause: 4, // seconds of not typing before a paragraph is sent
  aiMinChars: 30, // shorter paragraphs are never sent
  aiGuideBanner: true, // "Need help setting up MCP?" at the top of Preferences → AI
  mcpEnabled: false, // the local MCP server (mcp.js / mcp.rs)
  mcpPort: 38457,
  extensions: [], // installed extensions (extensions.js): 'cloud' | 'typing' | 'ai' | 'discord'
  // Discord Status (discord.js): only once the extension is installed; the file name stays private by default
  discordEnabled: true,
  discordFileName: false,
  discordWords: true,
  discordMode: true,
  discordElapsed: true,
  discordButton: true,
  discordAppId: '', // empty = CaretFlow's own Discord application
  androidStorageAsked: false, // Android: asked once for "All files access" (android.js)
}
// No saved settings yet: CaretFlow's very first start (shows the welcome page)
const FIRST_RUN = (() => {
  try {
    return localStorage.getItem('caretflow.settings') === null
  } catch {
    return false
  }
})()
const SAVED = readJSON('caretflow.settings', {}) // as stored, to tell what an older version didn't know yet
const settings = { ...DEFAULTS, ...SAVED }
// up to 0.13 images had a folder and a "copy dropped images" switch; now they are one choice
if (SAVED.imageStore === undefined && (SAVED.imageDir !== undefined || SAVED.copyImages !== undefined)) {
  settings.imageStore = SAVED.copyImages === false ? 'original' : (SAVED.imageDir || 'assets') === 'assets' ? 'assets' : 'custom'
}
delete settings.copyImages
let recent = readJSON('caretflow.recent', [])
/** Is this extension installed? Things without an extension (id undefined) always are. */
const extOn = (id) => !id || isInstalled(settings, id)

function readJSON(k, d) {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? d
  } catch {
    return d
  }
}
function saveSettings() {
  if (S.cli) return
  try {
    localStorage.setItem('caretflow.settings', JSON.stringify(settings))
  } catch {}
}

const S = {
  path: null, // current file
  root: null, // folder shown in the file tree
  mode: 'wysiwyg', // or 'source'
  dirty: false,
  baseline: '', // markdown representation considered "clean" for the active mode (null = dirty until saved)
  diskText: '', // last loaded/saved file text (normalized \n)
  rendered: null, // { text, md }: what the rendered editor was made from, and its Markdown then (wysiwygText)
  eol: '\n',
  mtime: 0,
  readonly: false,
  externalChange: false,
  cli: false,
  vimMode: null, // 'normal' | 'insert' | 'visual …' | 'replace' while Vim is active in source mode
}

let crepe = null
let source = null // lazy source-mode API
let sourceMod = null

// ════════════════════════════════════════ diagnostics
const log = (...a) => invoke('log_line', { line: `${new Date().toISOString()} ${a.map((x) => (x instanceof Error ? x.stack || x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}` }).catch(() => {})
addEventListener('error', (e) => log('error:', e.error || e.message))
addEventListener('unhandledrejection', (e) => log('unhandled:', e.reason instanceof Error ? e.reason : String(e.reason)))

// ════════════════════════════════════════ small utilities
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const debounce = (fn, ms) => {
  let t
  return (...a) => {
    clearTimeout(t)
    t = setTimeout(() => fn(...a), ms)
  }
}
const isDark = () => ['ink', 'slate'].includes(html.dataset.theme)
const isMdPath = (p) => ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx', 'txt'].includes(P.extname(p))
const isImgPath = (p) => ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'avif', 'ico'].includes(P.extname(p))

let toastT
function toast(msg, ms = 1600) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toastT)
  toastT = setTimeout(() => t.classList.remove('show'), ms)
}

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v)
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v)
  }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k))
  return e
}

// ════════════════════════════════════════ modal dialogs
function dialog({ title, body = '', buttons = [{ label: 'OK', value: true, primary: true }], input, wide, onMount }) {
  return new Promise((resolve) => {
    const m = $('#modal')
    const box = el('div', { class: 'modal-box' + (wide ? ' wide' : '') })
    if (title) box.append(el('h3', {}, title))
    if (typeof body === 'string') {
      if (body) box.append(el('p', {}, body))
    } else box.append(body)
    let inp
    if (input) {
      inp = el('input', { type: 'text', value: input.value ?? '', placeholder: input.placeholder ?? '', spellcheck: 'false' })
      box.append(inp)
    }
    const done = (v) => {
      m.hidden = true
      m.innerHTML = ''
      document.removeEventListener('keydown', onKey, true)
      resolve(input && v !== undefined && v !== false && v !== null ? (v === true ? inp.value : v) : v)
    }
    const row = el('div', { class: 'modal-btns' })
    for (const b of buttons) row.append(el('button', { class: b.primary ? 'primary' : '', onclick: () => done(b.value) }, b.label))
    box.append(row)
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        done(buttons.find((b) => b.cancel)?.value ?? null)
      } else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        e.preventDefault()
        e.stopPropagation()
        done(buttons.find((b) => b.primary)?.value ?? true)
      }
    }
    document.addEventListener('keydown', onKey, true)
    m.append(box)
    m.hidden = false
    // a block body: an on-handler that returns false cancels the event, which broke dragging
    // sliders and selecting text anywhere inside dialogs
    m.onmousedown = (e) => {
      if (e.target === m) done(buttons.find((b) => b.cancel)?.value ?? null)
    }
    onMount?.(box, done)
    ;(inp || row.querySelector('.primary') || row.lastChild)?.focus()
    if (inp) {
      inp.select()
      if (input.selectStem) inp.setSelectionRange(0, inp.value.replace(/\.[^.]+$/, '').length)
    }
  })
}

/** Synchronous dirty check (the editor's change listener is debounced). */
function syncDirty() {
  try {
    const t = S.mode === 'source' ? source?.getText() : crepe?.getMarkdown()
    if (t != null) setDirty(S.baseline === null ? true : t !== S.baseline)
  } catch {}
  return S.dirty
}

async function confirmDiscard() {
  if (!syncDirty()) return true
  const r = await dialog({
    title: 'Unsaved changes',
    body: `Do you want to save the changes to “${S.path ? P.basename(S.path) : 'Untitled'}”?`,
    buttons: [
      { label: 'Cancel', value: 'cancel', cancel: true },
      { label: "Don't Save", value: 'discard' },
      { label: 'Save', value: 'save', primary: true },
    ],
  })
  if (r === 'save') return await save()
  return r === 'discard'
}

// ════════════════════════════════════════ editor (WYSIWYG)
const findKey = new PluginKey('find')
const find = { query: '', cs: false, word: false, regex: false }

function buildRegex(q, o) {
  if (!q) return null
  try {
    let src = o.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (o.word) src = `\\b(?:${src})\\b`
    return new RegExp(src, 'g' + (o.cs ? '' : 'i') + 'u')
  } catch {
    return null
  }
}

function findMatches(doc, re) {
  const res = []
  if (!re) return res
  doc.descendants((node, pos) => {
    if (res.length > 9999) return false
    if (!node.isTextblock) return true
    let text = ''
    const map = []
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text.length; i++) map.push(pos + 1 + offset + i)
        text += child.text
      } else {
        map.push(pos + 1 + offset)
        text += '￼'
      }
    })
    map.push(pos + 1 + node.content.size)
    re.lastIndex = 0
    for (let m; (m = re.exec(text)); ) {
      if (!m[0].length) {
        re.lastIndex++
        continue
      }
      res.push({ from: map[m.index], to: map[m.index + m[0].length - 1] + 1, text: m[0] })
    }
    return false
  })
  return res
}

const findPlugin = $prose(
  () =>
    new Plugin({
      key: findKey,
      state: {
        init: () => ({ re: null, matches: [], current: -1, deco: DecorationSet.empty }),
        apply(tr, prev, _old, state) {
          const meta = tr.getMeta(findKey) || {}
          let { re, matches, current } = prev
          if ('re' in meta) re = meta.re
          if ('re' in meta || tr.docChanged) matches = findMatches(state.doc, re)
          if ('current' in meta) current = meta.current
          if (current >= matches.length) current = matches.length ? 0 : -1
          if (current < 0 && matches.length && 're' in meta) current = 0
          const decos = []
          matches.forEach((m, i) => decos.push(Decoration.inline(m.from, m.to, { class: i === current ? 'find-hit current' : 'find-hit' })))
          if (settings.focus) {
            const $f = state.selection.$from
            if ($f.depth >= 1) decos.push(Decoration.node($f.before(1), $f.after(1), { class: 'is-focused' }))
          }
          const deco = decos.length ? DecorationSet.create(state.doc, decos) : DecorationSet.empty
          return { re, matches, current, deco }
        },
      },
      props: {
        decorations: (state) => findKey.getState(state).deco,
        handlePaste(view, event) {
          const files = [...(event.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
          if (!files.length || S.readonly) return false
          event.preventDefault()
          ;(async () => {
            for (const f of files) insertImage(await storeImageFile(f), P.stem(f.name) || 'image')
          })()
          return true
        },
      },
      view: () => ({ update: (view, prev) => onViewUpdate(view, prev) }),
    }),
)

function onViewUpdate(view, prev) {
  const selChanged = !prev.selection.eq(view.state.selection)
  if (view.state.doc !== prev.doc) scheduleDocInfo()
  if (selChanged || view.state.doc !== prev.doc) {
    if (settings.typewriter && view.hasFocus()) centerAt(view.coordsAtPos(view.state.selection.head))
    scheduleActiveHeading()
  }
}

function centerAt(c) {
  if (!c) return
  const r = scroller.getBoundingClientRect()
  scroller.scrollTop += c.top - (r.top + r.height / 2)
}

let mmId = 0
let mermaidP = null
// Rendered diagrams by theme and text: when Milkdown draws a block again (an edit nearby, the
// block scrolled back into view, switching views) the diagram is there at once, at its full
// height, instead of "Loading…" and a jump of everything below it
const mermaidCache = new Map()
const MERMAID_CACHE_MAX = 60

function loadMermaid() {
  mermaidP ||= import('mermaid').then((m) => m.default)
  return mermaidP.then((mermaid) => {
    mermaid.initialize({ startOnLoad: false, theme: isDark() ? 'dark' : 'default', securityLevel: 'strict', flowchart: { htmlLabels: false } })
    return mermaid
  })
}

/** A diagram as SVG markup, or an error message as HTML (cached). */
async function renderMermaid(content) {
  const key = (isDark() ? 'd' : 'l') + content
  const hit = mermaidCache.get(key)
  if (hit) return hit
  const mermaid = await loadMermaid()
  const id = 'mmd' + ++mmId
  let html
  try {
    html = (await mermaid.render(id, content)).svg
  } catch (e) {
    document.getElementById('d' + id)?.remove()
    html = `<pre class="mermaid-error">${esc(String(e?.message || e))}</pre>`
  }
  mermaidCache.set(key, html)
  while (mermaidCache.size > MERMAID_CACHE_MAX) mermaidCache.delete(mermaidCache.keys().next().value)
  return html
}

function renderPreview(lang, content, apply) {
  if ((lang || '').toLowerCase() !== 'mermaid' || !content.trim()) return null
  const hit = mermaidCache.get((isDark() ? 'd' : 'l') + content)
  if (hit) return hit
  renderMermaid(content).then(apply)
  return undefined
}

function resolveSrc(url) {
  if (!url || /^(https?:|data:|blob:|asset:|tauri:|file:)/i.test(url) || url.startsWith('http://asset.localhost')) return url
  const p = P.decodeSrc(url)
  const abs = P.isAbs(p) ? p : S.path ? P.join(P.dirname(S.path), p) : null
  return abs ? convertFileSrc(abs) : url
}

function view() {
  return crepe ? crepe.editor.ctx.get(editorViewCtx) : null
}

// Crepe gives each image a fixed pixel height, measured once when it loads, so a narrower window
// crops it instead of scaling it. Turn that height into an aspect ratio: the image keeps its
// shape (also one the user dragged taller or shorter) at any width.
function scaleImagesWithWidth(root) {
  const fit = (img) => {
    const h = parseFloat(img.style.height)
    const origin = parseFloat(img.dataset.origin)
    if (!h || !origin || !img.naturalWidth) return
    img.style.aspectRatio = String(((img.naturalWidth / img.naturalHeight) * origin) / h)
    img.style.height = ''
  }
  new MutationObserver((muts) => {
    for (const m of muts) if (m.target.matches?.('.milkdown-image-block img')) fit(m.target)
  }).observe(root, { subtree: true, attributes: true, attributeFilter: ['style'] })
}

// ── writing check (spelling, grammar, AutoCorrect)
const writingProse = $prose(() => writingPlugin())
const caretProse = $prose(() => drawnCaretPlugin(scroller, () => settings.drawnCaret))
const isEnglishCheck = () => settings.wcEngine !== 'languagetool' || /^en/i.test(settings.ltLanguage || '')
const autocorrectInput = $inputRule(() => autocorrectRule(() => ({ enabled: settings.autocorrect, capitalize: settings.autoCapitalize, english: isEnglishCheck() })))
const run = (cmd, payload) => crepe?.editor.action(callCommand(cmd.key, payload))
const imageSizeProse = imageSizePlugin({ onMenu: (v, pos, e) => imageMenu(e.clientX, e.clientY, pos) })

async function createEditor(markdown) {
  if (crepe) {
    const old = crepe
    crepe = null
    await old.destroy()
  }
  const root = $('#wysiwyg')
  root.innerHTML = ''
  // long documents: blocks out of view skip style, layout and paint (style.css). Set before the
  // editor is built, or each of hundreds of code blocks measuring itself lays out the whole document
  root.classList.toggle('cf-big', countBlocks(markdown) > 400)
  const c = new Crepe({
    root,
    defaultValue: markdown,
    features: { [Crepe.Feature.TopBar]: false, [Crepe.Feature.AI]: false },
    featureConfigs: {
      [Crepe.Feature.ImageBlock]: { onUpload: storeImageFile, proxyDomURL: resolveSrc },
      // codeStyle instead of Crepe's default One Dark theme, so code looks like it does in exports
      [Crepe.Feature.CodeMirror]: { theme: syntaxHighlighting(codeStyle), languages: codeLanguages, renderPreview, previewOnlyByDefault: true },
      [Crepe.Feature.Placeholder]: { text: 'Start writing…  (type / for blocks)', mode: 'doc' },
      [Crepe.Feature.Toolbar]: {
        // add Underline to the selection toolbar, next to bold / italic / strikethrough
        buildToolbar: (builder) => {
          builder.getGroup('formatting').addItem('underline', {
            icon: UNDERLINE_ICON,
            label: 'Underline',
            shortcut: 'Ctrl+U',
            active: (ctx) => ctx.get(commandsCtx).call(cmk.isMarkSelectedCommand.key, underlineSchema.type(ctx)),
            onRun: (ctx) => ctx.get(commandsCtx).call(toggleUnderlineCommand.key),
          })
        },
      },
    },
  })
  // write list bullets and rules the way this document already does (`-` unless it uses `*` or `+`)
  const style = markdownStyle(markdown)
  c.editor.config((ctx) => ctx.update(remarkStringifyOptionsCtx, (o) => ({ ...o, ...style })))
  c.editor.config(calloutConfig).config(imageSizeConfig).use(imageSizeRemark).use(imageSizeProse).use(underlinePlugin).use(pageBreakPlugin).use(tocPlugin({ jump: (h) => jumpToHeading(h) })).use(mathPlugins).use(listMarkers).use(footnotePlugin).use(htmlRendering({ resolveSrc })).use(frontmatterPlugin).use(calloutPlugins).use(findPlugin).use(writingProse).use(caretProse).use(autocorrectInput)
  c.on((api) => api.updated((_ctx, doc, prev) => c === crepe && onDocUpdated(doc, prev)))
  await c.create()
  crepe = c
  cleanDoc = null
  S.rendered = { text: markdown, md: c.getMarkdown() }
  if (root.classList.contains('cf-big')) settleHeights(root)
  // the Diagram buttons go onto code blocks as edits touch them (watchDiagramButtons): a new
  // document's blocks get theirs once it is on the page
  if (extOn('diagram')) requestAnimationFrame(diagramButtons)
  if (S.readonly) c.setReadonly(true)
  return c
}

/** About how many blocks Markdown text makes (paragraphs, list items, table rows count once per run). */
function countBlocks(text) {
  let n = 0
  for (let i = text.indexOf('\n\n'); i >= 0 && n <= 400; i = text.indexOf('\n\n', i + 2)) n++
  return n
}

/**
 * Blocks of a long document that were never on screen have a guessed height (style.css), so the
 * scroll bar would jump while scrolling. Once the app is idle, every block is laid out one time and
 * keeps its real height from then on.
 */
function settleHeights(root) {
  const go = () => {
    if (!root.classList.contains('cf-big') || !root.isConnected) return
    // the block at the top of the window stays where it is while the heights above it become real
    const pm = root.querySelector('.ProseMirror')
    const top = scroller.getBoundingClientRect().top
    const at = pm && [...pm.children].find((b) => b.getBoundingClientRect().bottom > top)
    const before = at?.getBoundingClientRect().top
    root.classList.add('cf-measure-all')
    if (at && before != null) scroller.scrollTop += at.getBoundingClientRect().top - before
    requestAnimationFrame(() => root.classList.remove('cf-measure-all'))
  }
  if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 3000 })
  else setTimeout(go, 500)
}

/** Bullet and rule characters a document uses, for the Markdown the rendered editor writes */
function markdownStyle(text) {
  // front matter (---) and code blocks don't count
  const t = text.replace(/^(---|\+\+\+)\r?\n[\s\S]*?\r?\n\1[ \t]*(\r?\n|$)/, '').replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '')
  const bullet = /^[ \t]*([-*+])[ \t]+(?:\[[ xX]\][ \t]+)?\S/m.exec(t)?.[1] || '-'
  const rule = /^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/m.exec(t)?.[1] || '-'
  return { bullet, rule }
}

/**
 * The rendered editor's Markdown. While nothing was edited there it is the exact text the editor
 * was made from, so switching to source mode or saving never rewrites what was typed (issue #27:
 * `-` bullets came back as `*`).
 */
function wysiwygText() {
  if (!crepe) return ''
  const md = crepe.getMarkdown()
  return S.rendered && md === S.rendered.md ? S.rendered.text : md
}

// The document as it was when last saved (or opened), once an edit shows it: going back to it
// (undo) makes the file clean again without turning the whole document into Markdown
let cleanDoc = null
const BIG_DOC = 150000 // positions; above this, edits are compared as documents only

/** After edits in the rendered editor (Milkdown calls this a moment after typing stops). */
function onDocUpdated(doc, prev) {
  if (!S.dirty && S.baseline !== null && !cleanDoc) cleanDoc = prev
  if (cleanDoc && doc.eq(cleanDoc)) {
    setDirty(false)
    cleanDoc = doc
  } else if (S.baseline === null || doc.content.size > BIG_DOC) setDirty(true)
  // small documents: the Markdown decides, so an edit typed back the way it was is clean too
  else setDirty(crepe.getMarkdown() !== S.baseline)
  scheduleAutoSave()
}

function setDirty(d) {
  // saved or opened: the next edit notes the new clean document
  if (!d) cleanDoc = null
  if (d === S.dirty) return
  S.dirty = d
  updateTitle()
}

// ════════════════════════════════════════ source mode
async function ensureSourceMod() {
  if (sourceMod) return sourceMod
  sourceMod = await import('./source.js')
  const resolve = (name) => (P.isAbs(name) ? name : P.join(S.path ? P.dirname(S.path) : S.root || '', name))
  sourceMod.defineVimCommands({
    save: () => save(),
    saveAs: (name) => saveAs(resolve(/\.\w+$/.test(name) ? name : name + '.md')),
    close: () => win.close(),
    forceClose: () => {
      S.dirty = false
      S.baseline = null
      win.destroy()
    },
    toggleMode: () => toggleSource(),
    quickOpen: () => quickOpen(),
    open: (name) => openFile(resolve(name)),
    explore: () => toggleExplore(),
  })
  return sourceMod
}

function setVimMode(m) {
  S.vimMode = m
  updateFlags()
}

// ── the cursor keeps its place when the mode changes (issue #29)
// Only Milkdown's own parser and serializer know where a place in the Markdown is in the rendered
// document. So a copy of the text, with a character that is nowhere in it at the cursor, goes through
// them, and the cursor is where that character comes out. Punctuation, so emphasis next to it still
// parses; the document itself is never touched.
const CURSOR_MARKS = ['\u2E3B', '\u2E3A', '\u29D8', '\u2999'] // rare punctuation
const cursorMark = (text) => CURSOR_MARKS.find((m) => !text.includes(m))
const CURSOR_MAX = 2e6 // characters; a longer document keeps the part of the text in view instead

/**
 * The offset in `text` of the place between `before` and `after`, which are another writing of the
 * same Markdown: the rendered editor's own, while `text` is what was typed (`*` or `-` bullets,
 * `__` or `**`, escapes, numbering …). Letters are the same in both, so they are counted.
 */
function alignOffset(before, after, text) {
  if (before + after === text) return before.length
  let letters = 0
  let end = 0
  for (const m of before.matchAll(/\p{L}/gu)) {
    letters++
    end = m.index + m[0].length
  }
  let at = 0
  if (letters) {
    at = text.length
    let n = 0
    for (const m of text.matchAll(/\p{L}/gu))
      if (++n === letters) {
        at = m.index + m[0].length
        break
      }
  }
  // what follows the last letter, as far as both agree: digits, punctuation, the start of a new block
  const tail = before.slice(end)
  let k = 0
  while (k < tail.length && text[at + k] === tail[k]) k++
  return at + k
}

/** Where the rendered editor's cursor is in `text`, the document's Markdown (an offset), or null. */
function cursorToSource(text) {
  const v = view()
  if (!v) return null
  // a document that was only opened, never clicked into: the very start, as before
  if (!v.hasFocus() && v.state.selection.eq(Selection.atStart(v.state.doc))) return 0
  return posToSource(text, v.state.selection.head)
}

/** Where the rendered editor's position `pos` is in `text`, the document's Markdown (an offset), or null. */
function posToSource(text, pos) {
  const v = view()
  const mark = cursorMark(text)
  if (!v || !mark || text.length > CURSOR_MAX) return null
  try {
    const doc = v.state.tr.insertText(mark, pos).doc
    const md = crepe.editor.action((ctx) => ctx.get(serializerCtx)(doc))
    const at = md.indexOf(mark)
    return at < 0 ? null : alignOffset(md.slice(0, at), md.slice(at + mark.length), text)
  } catch {
    return null
  }
}

/** Where the offset `at` of `text` is in the rendered editor made from that text (a position), or null. */
function cursorToRendered(text, at) {
  const v = view()
  const mark = cursorMark(text)
  if (!v || !mark || text.length > CURSOR_MAX) return null
  const bol = text.lastIndexOf('\n', at - 1) + 1
  const eol = text.indexOf('\n', at) < 0 ? text.length : text.indexOf('\n', at)
  // inside `- `, `> ` or `## ` the mark would turn the line into something else: go behind them
  const lead = /^[ \t]*(?:>[ \t]?)*(?:(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?|#{1,6}[ \t]+)?/.exec(text.slice(bol, eol))[0].length
  // in a link's address, a table's rule or a fence line the mark is not text: try the ends of the line
  for (const o of new Set([Math.max(at, Math.min(bol + lead, eol)), eol, bol])) {
    try {
      const doc = crepe.editor.action((ctx) => ctx.get(parserCtx)(text.slice(0, o) + mark + text.slice(o)))
      let pos = null
      doc.descendants((n, p) => {
        if (pos == null && n.isText && n.text.includes(mark)) pos = p + n.text.indexOf(mark)
        return pos == null
      })
      if (pos != null) return Math.min(pos, v.state.doc.content.size)
    } catch {}
  }
  return null
}

/** The cursor's height in the window (also when it is scrolled out of view), or null. */
function cursorTop() {
  try {
    return (S.mode === 'source' ? source?.cursorTop() : view()?.coordsAtPos(view().state.selection.head).top) ?? null
  } catch {
    return null
  }
}

/** How far below the top of the document area the cursor is, when it can be seen there (else null). */
function cursorY() {
  const top = cursorTop()
  const box = scroller.getBoundingClientRect()
  return top != null && top >= box.top && top <= box.bottom - 16 ? top - box.top : null
}

/**
 * The place at the top of the window when the cursor is out of view, so the other mode can show
 * the same lines: a position in the rendered editor, or an offset in source mode, and its height.
 */
function topAnchor() {
  const box = scroller.getBoundingClientRect()
  for (const dy of [12, 40, 90, 160]) {
    const y = box.top + dy
    try {
      if (S.mode === 'source' && source) {
        const cm = source.view
        const at = cm.posAtCoords({ x: cm.contentDOM.getBoundingClientRect().left + 8, y }, false)
        const top = cm.coordsAtPos(at)?.top
        if (at != null && top != null) return { at, y: top - box.top }
      } else if (view()) {
        const v = view()
        const r = v.dom.getBoundingClientRect()
        const hit = v.posAtCoords({ left: r.left + Math.min(r.width / 2, 120), top: y })
        if (!hit) continue
        const top = v.coordsAtPos(hit.pos).top
        return { at: hit.pos, y: top - box.top }
      }
    } catch {}
  }
  return null
}

/** The height in the window of an offset in source mode / a position in the rendered editor. */
function placeTop(at) {
  try {
    if (S.mode === 'source' && source) {
      const cm = source.view
      return cm.coordsAtPos(at)?.top ?? cm.documentTop + cm.lineBlockAt(at).top
    }
    return view()?.coordsAtPos(at).top ?? null
  } catch {
    return null
  }
}

/**
 * After a mode change: what was at height `y` (the cursor, or the line at the top of the window)
 * comes back to that height, or else the same part of the text as before. Images and diagrams in
 * the rendered view load a moment later and change the height of what is above, so the place is
 * kept until the page settles or the user scrolls, types or clicks.
 */
function restoreView(getTop, y, ratio) {
  if (y == null || !getTop) return requestAnimationFrame(() => setScrollRatio(ratio))
  const place = () => {
    const top = getTop()
    if (top != null) scroller.scrollTop += top - scroller.getBoundingClientRect().top - y
  }
  let done = false
  const ro = new ResizeObserver(() => !done && place())
  const stop = () => {
    if (done) return
    done = true
    ro.disconnect()
    for (const ev of ['wheel', 'mousedown', 'keydown', 'touchstart']) window.removeEventListener(ev, stop, true)
  }
  for (const ev of ['wheel', 'mousedown', 'keydown', 'touchstart']) window.addEventListener(ev, stop, true)
  setTimeout(stop, 2500)
  // twice: source mode lays out only the text near the window, so the first step is an estimate
  requestAnimationFrame(() => {
    place()
    requestAnimationFrame(() => {
      place()
      const content = S.mode === 'source' ? source?.view.contentDOM : view()?.dom
      if (content && !done) ro.observe(content)
    })
  })
}

async function enterSource() {
  const mod = await ensureSourceMod()
  const ratio = scrollRatio()
  // the rendered editor reports changes a moment after they happen: ask it, or the last words
  // typed before a quick switch would be dropped for the text on disk
  if (!S.dirty && crepe && S.baseline !== null && crepe.getMarkdown() !== S.baseline) setDirty(true)
  const text = S.dirty ? wysiwygText() : S.diskText
  const clean = !S.dirty
  let y = cursorY()
  const cursor = cursorToSource(text)
  // the cursor is out of view: keep the line at the top of the window instead
  const anchor = y == null || cursor == null ? topAnchor() : null
  const anchorAt = anchor ? posToSource(text, anchor.at) : null
  if (crepe) {
    const old = crepe
    crepe = null
    await old.destroy()
  }
  $('#wysiwyg').hidden = true
  $('#wysiwyg').innerHTML = ''
  const host = $('#source')
  host.hidden = false
  host.innerHTML = ''
  source = mod.createSource(host, {
    text,
    vim: settings.vim,
    numbers: lineNumberOpts(),
    extensions: [writingSourceExtension()],
    panelHost: $('#source-panels'),
    scroller,
    cursor: cursor ?? 0,
    onVimMode: setVimMode,
    onChange: (t) => {
      setDirty(S.baseline === null ? true : t !== S.baseline)
      scheduleDocInfo()
      scheduleAutoSave()
    },
    onSelection: () => {
      if (settings.typewriter && source?.view.hasFocus) source.centerCursor(scroller)
      scheduleActiveHeading()
    },
  })
  S.mode = 'source'
  S.baseline = clean ? text : null
  source.view.contentDOM.spellcheck = false // CaretFlow checks spelling itself (writing.js)
  if (S.readonly) source.view.contentDOM.contentEditable = 'false'
  if (anchorAt != null) restoreView(() => placeTop(anchorAt), anchor.y, ratio)
  else restoreView(cursor == null ? null : cursorTop, y, ratio)
  source.focus()
  afterModeSwitch()
}

async function exitSource() {
  const ratio = scrollRatio()
  const text = source.getText()
  const clean = !S.dirty
  const y = cursorY()
  const at = source.cursorOffset()
  const anchor = y == null ? topAnchor() : null
  source.destroy()
  source = null
  setVimMode(null)
  $('#source').hidden = true
  $('#source').innerHTML = ''
  $('#wysiwyg').hidden = false
  S.mode = 'wysiwyg'
  await createEditor(text)
  S.baseline = clean ? crepe.getMarkdown() : null
  const pos = cursorToRendered(text, at)
  const v = view()
  const putCursor = () => {
    if (pos == null || !v || v !== view()) return
    const sel = Selection.near(v.state.doc.resolve(Math.min(pos, v.state.doc.content.size)))
    if (!sel.eq(v.state.selection)) v.dispatch(v.state.tr.setSelection(sel))
  }
  putCursor()
  // typing goes on where it stopped (not on Android, where that would bring up the keyboard)
  if (!IS_ANDROID) v?.focus()
  // Crepe's list items note the selection while they are put on the page and set it again a frame
  // later, which would be the start of the document: put the cursor back after that
  requestAnimationFrame(putCursor)
  const anchorPos = anchor ? cursorToRendered(text, anchor.at) : null
  if (anchorPos != null) restoreView(() => placeTop(anchorPos), anchor.y, ratio)
  else restoreView(pos == null ? null : cursorTop, y, ratio)
  afterModeSwitch()
}

/** Line numbers for source mode (see source.js lineNumbers) */
function lineNumberOpts() {
  if (settings.vim) return settings.vimLineNumbers ? { relative: settings.relativeLineNumbers, every: 1 } : null
  return settings.fifthLineNumbers ? { relative: false, every: 5 } : null
}

function afterModeSwitch() {
  settings.lastMode = S.mode
  saveSettings()
  $('#st-mode').classList.toggle('on', S.mode === 'source')
  if (!$('#findbar').hidden) runFind()
  scheduleDocInfo()
}

const toggleSource = () => (S.mode === 'source' ? exitSource() : enterSource())

const scrollRatio = () => scroller.scrollTop / Math.max(1, scroller.scrollHeight - scroller.clientHeight)
const setScrollRatio = (r) => (scroller.scrollTop = r * (scroller.scrollHeight - scroller.clientHeight))

// ════════════════════════════════════════ document text
function currentText() {
  if (S.mode === 'source') return source.getText()
  return wysiwygText()
}

async function loadText(text, { keepScroll = false } = {}) {
  const top = scroller.scrollTop
  S.diskText = text
  if (S.mode === 'source') {
    source.setText(text)
    S.baseline = text
  } else {
    await createEditor(text)
    S.baseline = crepe.getMarkdown()
  }
  S.dirty = false
  documentLoaded()
  scroller.scrollTop = keepScroll ? top : 0
  updateTitle()
  scheduleDocInfo(true)
}

// ════════════════════════════════════════ file operations
function normalizeEol(t) {
  return t.replace(/\r\n?/g, '\n')
}

async function openFile(p, { force = false } = {}) {
  try {
    if (await invoke('is_dir', { path: p })) return setRoot(p, true)
    if (!force && !(await confirmDiscard())) return false
    const raw = await invoke('read_text', { path: p })
    S.eol = raw.includes('\r\n') ? '\r\n' : '\n'
    S.path = p
    S.mtime = await invoke('mtime', { path: p }).catch(() => 0)
    S.readonly = settings.readonlyDefault
    hideNotice()
    // a file another Android app handed over (content://) has no folder to show
    if (!P.isUri(p) && (!S.root || !P.isInside(p, S.root))) S.root = P.dirname(p)
    await loadText(normalizeEol(raw))
    addRecent(p)
    renderTree()
    applyReadonly()
    if (settings.startInSource && S.mode === 'wysiwyg') await enterSource()
    return true
  } catch (e) {
    toast('Could not open file: ' + e, 3000)
    return false
  }
}

/** File → Close File: an empty, unsaved document takes its place (the folder stays open) */
async function closeFile() {
  if (!(await confirmDiscard())) return false
  S.path = null
  S.mtime = 0
  S.eol = '\n'
  S.readonly = false
  hideNotice()
  await loadText('')
  applyReadonly()
  renderTree()
  updateTitle()
  focusEditor()
  return true
}

async function newFile() {
  if (!(await confirmDiscard())) return
  S.path = null
  S.mtime = 0
  S.eol = '\n'
  S.readonly = false
  hideNotice()
  await loadText('')
  applyReadonly()
  renderTree()
  focusEditor()
}

async function openFileDialog() {
  const p = await pickFile({
    defaultPath: S.path ? P.dirname(S.path) : S.root || undefined,
    filters: [
      { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdx', 'txt'] },
      { name: 'All files', extensions: ['*'] },
    ],
  })
  if (p) await openFile(p)
}

async function openFolderDialog() {
  const p = await pickFolder({ defaultPath: S.root || undefined })
  if (p) setRoot(p, true)
}

/**
 * quiet: no dialogs (saving while Android puts the app in the background); false when not saved.
 * auto: auto-save, while people type: problems show in the bar above the text, because a dialog would
 * take their keys, and Enter would overwrite what another program wrote.
 */
async function save({ quiet = false, auto = false } = {}) {
  if (!S.path) return quiet ? false : saveAs()
  const text = currentText()
  try {
    const m = await invoke('mtime', { path: S.path }).catch(() => 0)
    if (S.mtime && m && m !== S.mtime) {
      if (quiet) return false
      if (auto) {
        noteExternalChange(m)
        return false
      }
      const r = await dialog({
        title: 'File changed on disk',
        body: `“${P.basename(S.path)}” was modified by another program since it was opened. Overwrite it?`,
        buttons: [
          { label: 'Cancel', value: false, cancel: true },
          { label: 'Overwrite', value: true, primary: true },
        ],
      })
      if (!r) return false
    }
    await writeDoc(S.path, text)
    toast('Saved')
    return true
  } catch (e) {
    log('save failed:', e)
    if (auto) noteSaveFailed(e)
    else if (!quiet) await dialog({ title: 'Save failed', body: String(e) })
    return false
  }
}

/** Stays until a save works; auto-save goes on trying after every edit. */
function noteSaveFailed(e) {
  showNotice(`“${P.basename(S.path)}” could not be saved: ${e?.message || e}`, [
    { label: 'Try Again', fn: () => save() },
    { label: 'Save As…', fn: () => saveAs() },
  ])
}

async function writeDoc(path, text) {
  const out = (text.endsWith('\n') ? text : text + '\n').replace(/\n/g, S.eol)
  S.mtime = await invoke('write_text', { path, content: out })
  cloudSaved(path)
  S.diskText = text
  // the rendered editor compares its own Markdown with the baseline (see onDocUpdated)
  S.baseline = S.mode === 'wysiwyg' && crepe ? crepe.getMarkdown() : text
  S.externalChange = false
  hideNotice()
  setDirty(false)
  updateTitle()
}

async function saveAs(target) {
  const suggested = S.path || P.join(S.root || '', (firstHeading() || 'Untitled').replace(/[\\/:*?"<>|]+/g, '').slice(0, 60) + '.md')
  // .txt gets the same Markdown, only the ending differs. The current type comes first: Windows
  // starts with it and adds its ending to a name typed without one (Linux keeps the name as typed).
  const filters = [
    { name: 'Markdown', extensions: ['md', 'markdown'] },
    { name: 'Text', extensions: ['txt'] },
  ]
  if (P.extname(suggested) === 'txt') filters.reverse()
  const p = typeof target === 'string' ? target : await pickSave({ defaultPath: suggested, filters })
  if (!p) return false
  const text = currentText()
  const oldPath = S.path
  const oldDir = S.path ? P.dirname(S.path) : null
  S.path = p
  try {
    await writeDoc(p, text)
  } catch (e) {
    // still the old file: Save and auto-save must not go on writing to the place that failed
    S.path = oldPath
    updateTitle()
    await dialog({ title: 'Save failed', body: String(e) })
    return false
  }
  addRecent(p)
  if (!P.isUri(p) && (!S.root || !P.isInside(p, S.root))) S.root = P.dirname(p)
  renderTree()
  if (oldDir !== P.dirname(p) && S.mode === 'wysiwyg') {
    // re-render so relative images resolve against the new location
    await loadText(text, { keepScroll: true })
  }
  toast('Saved')
  return true
}

const autoSave = debounce(() => {
  if (settings.autoSave && S.path && S.dirty && !S.externalChange) save({ auto: true })
}, 1200)
function scheduleAutoSave() {
  if (settings.autoSave) autoSave()
}

async function reloadFromDisk() {
  if (!S.path) return
  if (!(await confirmDiscard())) return
  await openFile(S.path, { force: true })
}

function addRecent(p) {
  if (S.cli) return // headless exports must not touch the user's recent files
  recent = [p, ...recent.filter((r) => !P.samePath(r, p))].slice(0, 20)
  try {
    localStorage.setItem('caretflow.recent', JSON.stringify(recent))
  } catch {}
}

// Watch the current file for external modifications
async function checkExternal() {
  if (!S.path || document.hidden) return
  let m
  try {
    m = await invoke('mtime', { path: S.path })
  } catch {
    return
  }
  if (!S.mtime || m === S.mtime || S.externalChange) return
  if (!syncDirty()) {
    const raw = await invoke('read_text', { path: S.path })
    S.mtime = m
    const text = normalizeEol(raw)
    if (text !== S.diskText) {
      await loadText(text, { keepScroll: true })
      toast('Reloaded — file changed on disk')
    }
  } else noteExternalChange(m)
}

/** The file has another change (time m) than the one with unsaved edits here; auto-save waits for the answer. */
function noteExternalChange(m) {
  S.externalChange = true
  showNotice('This file was changed by another program.', [
    { label: 'Reload', fn: () => openFile(S.path, { force: true }) },
    {
      label: 'Keep mine',
      fn: () => {
        S.mtime = m
        S.externalChange = false
        hideNotice()
        scheduleAutoSave()
      },
    },
  ])
}

let barAnswer = null // resolves the question in the bar (askInBar), if there is one
let barId = ''
function showNotice(msg, actions = []) {
  answerBar() // another notice takes its place
  const n = $('#notice')
  n.innerHTML = ''
  n.append(el('span', {}, msg), el('span', { class: 'spacer' }))
  for (const a of actions) n.append(el('button', { onclick: a.fn }, a.label))
  n.hidden = false
}
const hideNotice = () => {
  if (!barAnswer) $('#notice').hidden = true
}
/**
 * A question nobody asked for, in the bar above the text: it comes up while people already type, and
 * a dialog would take those keys (Enter picked its main button, Escape in Vim turned it down).
 * It stays until a button is clicked, also when files are opened or saved. → the button's value, or
 * null if another notice took its place or closeBar(id) took it away.
 */
function askInBar(id, msg, buttons) {
  return new Promise((resolve) => {
    const click = (value) => () => {
      answerBar(value)
      if (!IS_ANDROID) focusEditor() // there it would open the keyboard
    }
    showNotice(
      msg,
      buttons.map((b) => ({ label: b.label, fn: click(b.value) })),
    )
    barAnswer = resolve
    barId = id
  })
}
const closeBar = (id) => barId === id && answerBar()
function answerBar(value = null) {
  if (!barAnswer) return
  const resolve = barAnswer
  barAnswer = null
  $('#notice').hidden = true
  resolve(value)
}

// ════════════════════════════════════════ images
// What happens to a pasted or dropped image (Preferences → Editing, Insert → When Adding Images)
const IMAGE_STORE = [
  ['assets', 'Copy to ./assets'],
  ['docname', 'Copy to ./‹file name›.assets'],
  ['custom', 'Copy to a custom folder'],
  ['original', 'Keep the original path'],
  ['embed', 'Embed in the document (Base64)'],
]
/** The folder images are copied to: next to the document, or an absolute path of the user's. */
function imageFolder() {
  const name = P.stem(S.path)
  // custom, and where pasted images go under "original"
  let dir = (settings.imageDir || 'assets').replace(/\$\{filename\}/g, name)
  if (settings.imageStore === 'docname') dir = name + '.assets'
  else if (settings.imageStore === 'assets') dir = 'assets'
  return P.join(P.dirname(S.path), dir.trim().replace(/[\\/]+$/, '') || 'assets')
}
/** How the document links to an image file: relative where it can be, else the full path. */
function imageLink(abs) {
  const rel = P.relative(P.dirname(S.path), abs)
  if (rel == null) return P.encodeSrc(abs)
  return P.encodeSrc(settings.imageDotSlash && !rel.startsWith('.') ? './' + rel : rel)
}
const dataUrl = (blob) =>
  new Promise((res) => {
    const r = new FileReader()
    r.onload = () => res(r.result)
    r.readAsDataURL(blob)
  })
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif' }

/** A pasted image (no file on disk): saved into the image folder, or embedded. */
async function storeImageFile(file) {
  // an untitled document has no folder yet, so its images are embedded until it is saved
  if (!S.path || settings.imageStore === 'embed') return await dataUrl(file)
  const ext = P.extname(file.name) || (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')
  const base = (P.stem(file.name) || 'image').replace(/[^\w.-]+/g, '-').slice(0, 40)
  const name = `${base}-${Date.now().toString(36)}.${ext}`
  const target = P.join(imageFolder(), name)
  const data = Array.from(new Uint8Array(await file.arrayBuffer()))
  await invoke('write_bytes', { path: target, data })
  return imageLink(target)
}

/** A dropped or chosen image file: linked where it is, copied to the image folder, or embedded. */
async function srcForDroppedImage(abs) {
  if (settings.imageStore === 'embed') {
    const ext = P.extname(abs).toLowerCase()
    return await dataUrl(new Blob([await invoke('read_bytes', { path: abs })], { type: IMAGE_MIME[ext] || 'image/png' }))
  }
  if (!S.path) return P.encodeSrc(abs)
  const docDir = P.dirname(S.path)
  const dir = imageFolder()
  const copy = settings.imageStore !== 'original' && !P.isInside(abs, dir) && (settings.imageCopyAll || !P.isInside(abs, docDir))
  if (copy) {
    let target = P.join(dir, P.basename(abs))
    if (await invoke('exists', { path: target })) target = P.join(dir, `${P.stem(abs)}-${Date.now().toString(36)}.${P.extname(abs)}`)
    await invoke('copy_file', { from: abs, to: target })
    abs = target
  }
  return imageLink(abs)
}

function insertImage(src, alt = '', pos) {
  if (S.mode === 'source') return source.insert(`![${alt}](${src})`)
  const v = view()
  if (!v) return
  if (pos != null) v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(pos))))
  run(cmk.insertImageCommand, { src, alt })
}

// ── image size (imagesize.js): the clicked image, right-click or Format → Image Size
const imageTarget = () => (inSource() ? null : selectedImage(view()))
const hasImage = () => !S.readonly && !!imageTarget()
const imageZoom = () => {
  const t = imageTarget()
  return t ? zoomOf(t.node) : null
}
/** The image's own size in pixels, once it has loaded. */
function naturalSize(pos) {
  const img = view()?.nodeDOM(pos)?.querySelector?.('img')
  return img?.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null
}
/** The size as a percentage; for a width in pixels, what that is of the image's own width. */
function percentOf(node, pos) {
  const z = zoomOf(node)
  if (z != null) return z
  const n = naturalSize(pos)
  return n ? Math.round((node.attrs.width / n.w) * 100) : 100
}
/** zoom: a percentage, or a function of the current one */
function resizeImage(zoom, pos = imageTarget()?.pos) {
  const v = view()
  const node = pos == null ? null : v?.state.doc.nodeAt(pos)
  if (S.readonly || node?.type.name !== 'image-block') return toast('Click an image first')
  setImageZoom(v, pos, typeof zoom === 'function' ? zoom(percentOf(node, pos)) : zoom)
  v.focus()
}
/** Custom Size…: a percentage or a width in pixels (written as width="…", which GitHub shows too). */
async function customImageSize(pos = imageTarget()?.pos) {
  const node = pos == null ? null : view()?.state.doc.nodeAt(pos)
  if (S.readonly || node?.type.name !== 'image-block') return toast('Click an image first')
  const nat = naturalSize(pos)
  let unit = node.attrs.width ? 'px' : '%'
  const input = el('input', { type: 'number', min: 1, step: 1, class: 'is-num', value: String(node.attrs.width || zoomOf(node)) })
  const hint = el('small', { class: 'is-hint' })
  const showHint = () => {
    const n = parseFloat(input.value) || 0
    if (!nat) return (hint.textContent = unit === '%' ? '5 to 400 % of the normal size' : 'Width in pixels')
    const w = unit === '%' ? Math.round((nat.w * n) / 100) : Math.round(n)
    hint.textContent = `Original ${nat.w} × ${nat.h} px` + (n > 0 ? ` · now ${w} × ${Math.round((w * nat.h) / nat.w)} px` : '')
  }
  // switching the unit converts the number, so the size stays the same
  const unitSel = customSelect([['%', 'Percent'], ['px', 'Pixels wide']], unit, (u) => {
    const n = parseFloat(input.value) || 0
    if (nat && n > 0) input.value = String(u === 'px' ? Math.round((nat.w * n) / 100) : Math.round((n / nat.w) * 100))
    unit = u
    showHint()
  })
  input.oninput = showHint
  showHint()
  const ok = await dialog({
    title: 'Image size',
    body: el('div', { class: 'image-size-dlg' }, el('div', { class: 'is-row' }, input, unitSel), hint),
    buttons: [
      { label: 'Cancel', value: false, cancel: true },
      { label: 'Resize', value: true, primary: true },
    ],
    onMount: () => setTimeout(() => input.select()),
  })
  if (!ok) return
  const n = parseFloat(String(input.value).replace(',', '.'))
  if (!(n > 0)) return toast(unit === '%' ? 'Enter a number, like 40' : 'Enter a width, like 320')
  const v = view()
  if (v.state.doc.nodeAt(pos)?.type.name !== 'image-block') return
  if (unit === 'px') setImageWidth(v, pos, Math.min(n, MAX_WIDTH))
  else setImageZoom(v, pos, n)
  v.focus()
}
function imageMenu(x, y, pos) {
  const node = view().state.doc.nodeAt(pos)
  const cur = zoomOf(node) // null: a width in pixels
  const keys = (label) => ACTIONS.find((a) => a.group === 'Format › Image Size' && a.label === label)?.keys || undefined
  showContextMenu(x, y, [
    { title: 'Image size', chips: IMAGE_ZOOMS.map((z) => [`${z}%`, () => resizeImage(z, pos), z === cur]) },
    ['Zoom Image In', () => resizeImage((z) => stepZoom(z, 1), pos), keys('Zoom Image In')],
    ['Zoom Image Out', () => resizeImage((z) => stepZoom(z, -1), pos), keys('Zoom Image Out')],
    ['Custom Size…', () => customImageSize(pos)],
    ['Original Size', () => resizeImage(100, pos), keys('100%'), cur !== 100],
    '-',
    ['View Full Screen', () => showImageFull(view().nodeDOM(pos)?.querySelector?.('img'))],
    ['Edit Alt Text', () => editCaption(view().nodeDOM(pos))],
    '-',
    ['Copy', () => document.execCommand('copy'), 'Ctrl+C'],
    ['Cut', () => document.execCommand('cut'), 'Ctrl+X'],
    ['Delete Image', () => view().dispatch(view().state.tr.delete(pos, pos + view().state.doc.nodeAt(pos).nodeSize))],
  ])
}

async function insertImageDialog() {
  const p = await pickImage()
  if (p) insertImage(await srcForDroppedImage(p), P.stem(p))
}

// ════════════════════════════════════════ links
async function openLink(href) {
  if (!href) return
  if (/^(https?:|mailto:)/i.test(href)) return openUrl(href)
  if (href.startsWith('#')) return jumpToSlug(decodeURIComponent(href.slice(1)))
  const [pathPart, hash] = href.split('#')
  const p = P.decodeSrc(pathPart)
  const abs = P.isAbs(p) ? p : S.path ? P.join(P.dirname(S.path), p) : p
  if (isMdPath(abs) || (await invoke('exists', { path: abs + '.md' }).catch(() => false))) {
    const target = isMdPath(abs) ? abs : abs + '.md'
    if (await openFile(target)) {
      if (hash) setTimeout(() => jumpToSlug(decodeURIComponent(hash)), 50)
    }
    return
  }
  osOpenPath(abs).catch((e) => toast(String(e)))
}


function jumpToSlug(slug) {
  const h = collectHeadings().find((h) => slugify(h.text) === slug.toLowerCase() || h.text.toLowerCase() === slug.toLowerCase())
  if (h) jumpToHeading(h)
}

// ════════════════════════════════════════ outline
let headingsCache = []
function collectHeadings() {
  const out = []
  if (S.mode === 'source' && source) {
    const lines = source.getText().split('\n')
    let fence = null
    lines.forEach((ln, i) => {
      const f = /^\s*(```|~~~)/.exec(ln)
      if (f) fence = fence ? (ln.trim().startsWith(fence) ? null : fence) : f[1]
      if (fence) return
      const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(ln)
      if (m) out.push({ level: m[1].length, text: m[2].replace(/[*_`]/g, ''), line: i + 1 })
    })
  } else {
    const v = view()
    v?.state.doc.descendants((n, pos) => {
      if (n.type.name === 'heading') out.push({ level: n.attrs.level, text: n.textContent, pos })
      return !n.isTextblock && n.type.name !== 'code_block'
    })
  }
  return out
}
const firstHeading = () => collectHeadings()[0]?.text

function renderOutline() {
  headingsCache = collectHeadings()
  const box = $('#outline')
  box.innerHTML = ''
  if (!headingsCache.length) {
    box.append(el('div', { class: 'sb-hint' }, 'No headings yet. Start a line with # to create one.'))
    return
  }
  const min = Math.min(...headingsCache.map((h) => h.level))
  headingsCache.forEach((h, i) => {
    box.append(
      el(
        'div',
        { class: `ol-item l${h.level - min + 1}`, style: `padding-left:${8 + (h.level - min) * 14}px`, 'data-i': i, title: h.text, onclick: () => jumpToHeading(h) },
        h.text || '(empty heading)',
      ),
    )
  })
  updateActiveHeading()
}

function headingTop(h) {
  if (h.line != null) return source ? source.lineTop(h.line) + $('#source').offsetTop : 0
  const v = view()
  const dom = v?.nodeDOM(h.pos)
  // a position from before an edit can point at text now: no element, no height
  if (!dom?.getBoundingClientRect) return 0
  return dom.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
}

function jumpToHeading(h) {
  if (h.line != null) {
    source?.gotoLine(h.line)
    return
  }
  const v = view()
  if (!v) return
  // the cursor first: giving the editor the focus may scroll, which would cut the glide short
  try {
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, h.pos + 1 + v.state.doc.nodeAt(h.pos).content.size)))
    v.focus({ preventScroll: true })
  } catch {}
  glideTo(() => Math.max(0, headingTop(h) - 24))
}

/**
 * Smooth scrolling to a place that may move on the way: diagrams and images above it get their
 * height while the page scrolls past them. When the glide stops short, a last step goes the rest
 * of the way (unless the user took over the scrolling).
 */
function glideTo(target, tries = 2) {
  scroller.scrollTo({ top: target(), behavior: 'smooth' })
  if (!tries) return
  let over = false
  const end = (check) => {
    if (over) return
    over = true
    scroller.removeEventListener('scrollend', onEnd)
    for (const ev of ['wheel', 'mousedown', 'keydown', 'touchstart']) window.removeEventListener(ev, cancel, true)
    if (!check) return
    const t = Math.min(target(), scroller.scrollHeight - scroller.clientHeight)
    if (Math.abs(t - scroller.scrollTop) > 2) glideTo(target, tries - 1)
  }
  const onEnd = () => end(true)
  const cancel = () => end(false)
  scroller.addEventListener('scrollend', onEnd)
  for (const ev of ['wheel', 'mousedown', 'keydown', 'touchstart']) window.addEventListener(ev, cancel, true)
  // no scrollend (already there, or a webview without the event): look once a moment later
  setTimeout(onEnd, 1200)
}

function updateActiveHeading() {
  const items = $('#outline').querySelectorAll('.ol-item')
  if (!items.length) return
  const y = scroller.scrollTop + 90
  let idx = 0
  for (let i = 0; i < headingsCache.length; i++) {
    if (headingTop(headingsCache[i]) <= y) idx = i
    else break
  }
  items.forEach((it, i) => it.classList.toggle('active', i === idx))
}
const scheduleActiveHeading = debounce(updateActiveHeading, 80)

// ════════════════════════════════════════ word count & doc info
const countWords = (t) => {
  const cjk = (t.match(/[぀-ヿ㐀-䶿一-鿿가-힯]/g) || []).length
  const words = (t.replace(/[぀-ヿ㐀-䶿一-鿿가-힯]/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length
  return words + cjk
}
function updateCount() {
  let text
  let sel = ''
  if (S.mode === 'source' && source) {
    text = source.getText()
    sel = source.selectedText()
  } else {
    const v = view()
    if (!v) return
    text = v.state.doc.textBetween(0, v.state.doc.content.size, '\n', ' ')
    const { from, to, empty } = v.state.selection
    if (!empty && v.hasFocus() && v.state.selection instanceof TextSelection) sel = v.state.doc.textBetween(from, to, '\n', ' ')
  }
  const w = countWords(text)
  S.words = w
  const min = Math.max(1, Math.round(w / 230))
  const st = $('#st-count')
  st.textContent = sel ? `${countWords(sel).toLocaleString()} of ${w.toLocaleString()} words` : `${w.toLocaleString()} words · ${min} min read`
  st.title = `${text.length.toLocaleString()} characters\n${text.replace(/\s/g, '').length.toLocaleString()} characters (no spaces)\n${text.split('\n').length.toLocaleString()} lines`
}

const docInfo = debounce(() => {
  renderOutline()
  updateCount()
}, 180)
function scheduleDocInfo(now) {
  if (pagePreviewOpen()) schedulePreview()
  if (now) {
    renderOutline()
    updateCount()
  } else docInfo()
}
document.addEventListener('selectionchange', debounce(updateCount, 200))

// ════════════════════════════════════════ file tree
/** Empty the file tree (and folder search), as if no file had been opened. */
async function closeFolder() {
  if (!S.root) return
  // a document from that folder closes too: saving it or New File would bring the folder back
  if (S.path && P.isInside(S.path, S.root) && !(await closeFile())) return
  S.root = null
  quickCache = null
  $('#search-input').value = ''
  $('#search-results').innerHTML = ''
  renderTree()
  toast('Folder closed')
}

function setRoot(p, showFiles) {
  S.root = p
  renderTree()
  if (showFiles) {
    setSidebar(true)
    setTab('files')
  }
  quickCache = null
}

async function renderTree() {
  const tree = $('#tree')
  const root = S.root
  $('#root-name').textContent = root ? P.basename(root) || root : 'No folder'
  $('#root-name').title = root || ''
  $('#btn-closefolder').hidden = !root
  $('#btn-closefolder2').hidden = !root
  if (!root) {
    tree.innerHTML = ''
    tree.append(el('div', { class: 'tree-empty' }, 'Open a file or folder (Ctrl+Shift+O) to browse documents here.'))
    return
  }
  const open = new Set(readJSON('caretflow.openDirs', []))
  const frag = document.createDocumentFragment()
  await renderDir(root, frag, open, 0)
  tree.innerHTML = ''
  tree.append(frag)
  if (exploreOn()) exploreSelect([...tree.querySelectorAll('.tree-row')].find((r) => r.title === explore.path))
}

// ── :Explore (Vim): the Files tab, with Vim keys until it is closed again (issue #29)
let explore = null // set while the file tree was opened by :Explore: { sidebar, tab } as they were before, path of the selected row
const exploreOn = () => !!explore && settings.sidebar && settings.sidebarTab === 'files'
const treeRows = () => [...$('#tree').querySelectorAll('.tree-row')].filter((r) => r.offsetParent)

function exploreSelect(row) {
  for (const r of $('#tree').querySelectorAll('.tree-row.kb')) r.classList.remove('kb')
  if (!row || !explore) return
  row.classList.add('kb')
  row.scrollIntoView({ block: 'nearest' })
  explore.path = row.title
}

/** `:Explore` opens the file tree and moves the keyboard there; `:Explore` again closes it. */
function toggleExplore() {
  if (exploreOn()) {
    const before = explore
    explore = null
    exploreSelect(null)
    // what the sidebar showed before, if that was something else; otherwise it closes
    if (before.sidebar && before.tab !== 'files') setTab(before.tab)
    else setSidebar(false)
    return focusEditor()
  }
  explore = { sidebar: settings.sidebar, tab: settings.sidebarTab, path: null }
  setSidebar(true)
  setTab('files')
  const rows = treeRows()
  exploreSelect(rows.find((r) => r.classList.contains('current')) || rows[0])
  // Vim's command line hands the keyboard back to the text as it closes: take it after that
  setTimeout(() => exploreOn() && $('#tree').focus({ preventScroll: true }), 0)
}

/** Keys in the file tree while it was opened by `:Explore`: j k h l, gg, G, Enter, Escape. */
function exploreKey(e) {
  if (!exploreOn() || e.ctrlKey || e.altKey || e.metaKey) return
  const rows = treeRows()
  const cur = rows.find((r) => r.classList.contains('kb'))
  const i = rows.indexOf(cur)
  const go = (n) => rows.length && exploreSelect(rows[Math.max(0, Math.min(rows.length - 1, n))])
  const isOpen = (row) => row.classList.contains('dir') && !row.nextElementSibling.hidden
  const g = explore.g
  explore.g = false
  switch (e.key) {
    case 'j':
    case 'ArrowDown':
      go(i + 1)
      break
    case 'k':
    case 'ArrowUp':
      go(Math.max(0, i - 1))
      break
    case 'G':
      go(rows.length - 1)
      break
    case 'g':
      if (g) go(0)
      else explore.g = true
      break
    case 'l':
    case 'ArrowRight':
    case 'Enter':
    case 'o':
      if (!cur) break
      if (!cur.classList.contains('dir')) {
        // a file: open it and go on writing; the tree stays until :Explore closes it
        Promise.resolve(cur.onclick()).then(() => exploreOn() && focusEditor())
      } else if (isOpen(cur) && /^(l|ArrowRight)$/.test(e.key)) go(i + 1)
      else cur.onclick()
      break
    case 'h':
    case 'ArrowLeft':
      if (!cur) break
      if (isOpen(cur)) cur.onclick()
      else if (cur.parentElement.classList.contains('tree-kids')) exploreSelect(cur.parentElement.previousElementSibling)
      break
    case 'Escape':
      focusEditor()
      break
    default:
      return
  }
  e.preventDefault()
  e.stopPropagation()
}

async function renderDir(dir, parent, open, depth) {
  let entries = []
  try {
    entries = await invoke('list_dir', { path: dir })
  } catch {}
  if (!entries.length && depth === 0) parent.append(el('div', { class: 'tree-empty' }, 'No markdown files in this folder.'))
  for (const e of entries) {
    const isCur = P.samePath(S.path, e.path)
    const row = el(
      'div',
      { class: 'tree-row' + (e.dir ? ' dir' : '') + (isCur ? ' current' : ''), title: e.path },
      el('span', { class: 'tw' }, e.dir ? (open.has(e.path) ? '▾' : '▸') : ''),
      el('span', { class: 'nm' }, e.dir ? e.name : e.name.replace(/\.(md|markdown)$/i, '')),
    )
    parent.append(row)
    let kids = null
    if (e.dir) {
      kids = el('div', { class: 'tree-kids' })
      parent.append(kids)
      if (open.has(e.path)) await renderDir(e.path, kids, open, depth + 1)
      else kids.hidden = true
    }
    row.onclick = async () => {
      if (!e.dir) return openFile(e.path)
      const o = new Set(readJSON('caretflow.openDirs', []))
      if (o.has(e.path)) {
        o.delete(e.path)
        kids.hidden = true
        row.firstChild.textContent = '▸'
      } else {
        o.add(e.path)
        kids.innerHTML = ''
        await renderDir(e.path, kids, o, depth + 1)
        kids.hidden = false
        row.firstChild.textContent = '▾'
      }
      localStorage.setItem('caretflow.openDirs', JSON.stringify([...o].slice(-200)))
    }
    row.oncontextmenu = (ev) => {
      ev.preventDefault()
      const items = e.dir
        ? [
            ['New File Here…', () => createFileIn(e.path)],
            ['Set as Root Folder', () => setRoot(e.path)],
            '-',
            canReveal && ['Reveal in Explorer', () => revealItemInDir(e.path)],
            ['Copy Path', () => navigator.clipboard.writeText(e.path)],
          ]
        : [
            ['Open', () => openFile(e.path)],
            !IS_ANDROID && ['Open in New Window', () => invoke('new_window', { path: e.path })],
            '-',
            ['Rename…', () => renameFile(e.path)],
            canReveal && ['Reveal in Explorer', () => revealItemInDir(e.path)],
            ['Copy Path', () => navigator.clipboard.writeText(e.path)],
          ]
      showContextMenu(ev.clientX, ev.clientY, items.filter(Boolean))
    }
  }
}

async function createFileIn(dir) {
  dir ||= S.root
  if (!dir) return newFile() // no folder open: a new, unsaved document
  const name = await dialog({
    title: 'New file',
    input: { value: 'Untitled.md', selectStem: true },
    buttons: [
      { label: 'Cancel', value: null, cancel: true },
      { label: 'Create', value: true, primary: true },
    ],
  })
  if (!name) return
  const p = P.join(dir, /\.\w+$/.test(name) ? name : name + '.md')
  if (await invoke('exists', { path: p })) return toast('A file with that name already exists', 2500)
  if (!(await confirmDiscard())) return
  await invoke('write_text', { path: p, content: '' })
  cloudSaved(p)
  await openFile(p, { force: true })
  focusEditor()
}

async function renameFile(p) {
  const name = await dialog({
    title: 'Rename',
    input: { value: P.basename(p), selectStem: true },
    buttons: [
      { label: 'Cancel', value: null, cancel: true },
      { label: 'Rename', value: true, primary: true },
    ],
  })
  if (!name || name === P.basename(p)) return
  const target = P.join(P.dirname(p), name)
  try {
    await invoke('rename_path', { from: p, to: target })
    cloudSaved(target)
    if (P.samePath(S.path, p)) {
      S.path = target
      S.mtime = await invoke('mtime', { path: target })
      addRecent(target)
      updateTitle()
    }
    renderTree()
    quickCache = null
  } catch (e) {
    toast('Rename failed: ' + e, 3000)
  }
}

// ════════════════════════════════════════ folder search
const runFolderSearch = debounce(async () => {
  const q = $('#search-input').value.trim()
  const box = $('#search-results')
  box.innerHTML = ''
  const root = S.root
  if (!q) return
  if (!root) return box.append(el('div', { class: 'sb-hint' }, 'Open a folder first.'))
  const hits = await invoke('search_files', { root, query: q })
  if (!hits.length) return box.append(el('div', { class: 'sb-hint' }, 'No results.'))
  let lastFile = null
  const ql = q.toLowerCase()
  for (const h of hits) {
    if (h.path !== lastFile) {
      lastFile = h.path
      box.append(el('div', { class: 'sr-file', title: h.path }, P.relative(root, h.path) || P.basename(h.path)))
    }
    const i = h.text.toLowerCase().indexOf(ql)
    const item = el('div', { class: 'sr-item' }, el('span', { class: 'ln' }, String(h.line)))
    if (i >= 0) item.append(h.text.slice(0, i), el('b', {}, h.text.slice(i, i + q.length)), h.text.slice(i + q.length))
    else item.append(h.text)
    item.onclick = async () => {
      if (!P.samePath(S.path, h.path) && !(await openFile(h.path))) return
      openFind(false, q)
    }
    box.append(item)
  }
  if (hits.length >= 500) box.append(el('div', { class: 'sb-hint' }, 'Showing the first 500 matches.'))
}, 250)

// ════════════════════════════════════════ find & replace
function openFind(replace = false, preset) {
  const fb = $('#findbar')
  fb.hidden = false
  $('#replace-row').hidden = !replace && $('#replace-row').hidden
  if (replace) $('#replace-row').hidden = false
  const inp = $('#find-input')
  const selected = preset ?? selectedPlainText()
  if (selected && !selected.includes('\n') && selected.length < 200) inp.value = selected
  inp.focus()
  inp.select()
  runFind()
}

function selectedPlainText() {
  if (S.mode === 'source') return source?.selectedText() || ''
  const v = view()
  if (!v || v.state.selection.empty) return ''
  return v.state.doc.textBetween(v.state.selection.from, v.state.selection.to, ' ')
}

function closeFind() {
  $('#findbar').hidden = true
  if (S.mode === 'source') source?.search('', {})
  else {
    const v = view()
    v?.dispatch(v.state.tr.setMeta(findKey, { re: null, current: -1 }))
  }
  focusEditor()
}

let cmQuery = null
function runFind(jump = true) {
  find.query = $('#find-input').value
  const opts = { cs: find.cs, word: find.word, regex: find.regex, replace: $('#replace-input').value }
  let total = 0
  let index = -1
  if (S.mode === 'source' && source) {
    cmQuery = source.search(find.query, opts)
    if (jump && find.query) {
      const { view: cmv } = source
      const head = cmv.state.selection.main.from
      cmv.dispatch({ selection: { anchor: head } })
      source.findNext()
    }
    ;({ total, index } = source.countMatches(cmQuery))
  } else {
    const v = view()
    if (!v) return
    const re = buildRegex(find.query, find)
    let current = 0
    if (re && jump) {
      const ms = findMatches(v.state.doc, re)
      const from = v.state.selection.from
      current = Math.max(0, ms.findIndex((m) => m.from >= from))
    }
    v.dispatch(v.state.tr.setMeta(findKey, { re, current }))
    const st = findKey.getState(v.state)
    total = st.matches.length
    index = st.current
    if (jump && index >= 0) revealMatch(index)
  }
  showFindCount(total, index)
}

function showFindCount(total, index) {
  $('#find-count').textContent = find.query ? (total ? `${index + 1 || '?'} of ${total > 9999 ? '9999+' : total}` : 'No results') : ''
  $('#find-input').classList.toggle('nomatch', !!find.query && !total)
}

function revealMatch(i) {
  const v = view()
  const m = findKey.getState(v.state).matches[i]
  if (!m) return
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, m.from, m.to)).setMeta(findKey, { current: i }))
  const c = v.coordsAtPos(m.from)
  const r = scroller.getBoundingClientRect()
  if (c.top < r.top + 60 || c.bottom > r.bottom - 60) centerAt(c)
}

function findStep(dir) {
  if ($('#findbar').hidden) return openFind()
  if (S.mode === 'source') {
    dir > 0 ? source.findNext() : source.findPrev()
    const { total, index } = source.countMatches(cmQuery)
    return showFindCount(total, index)
  }
  const v = view()
  const st = findKey.getState(v.state)
  if (!st.matches.length) return
  const i = (st.current + dir + st.matches.length) % st.matches.length
  revealMatch(i)
  showFindCount(st.matches.length, i)
}

function expandReplacement(m, rep) {
  if (!find.regex) return rep
  const re = buildRegex(find.query, find)
  return m.text.replace(new RegExp(re.source, re.flags.replace('g', '')), rep)
}

function replaceOne() {
  if (S.readonly) return
  const rep = $('#replace-input').value
  if (S.mode === 'source') {
    source.search(find.query, { ...find, replace: rep })
    source.replaceNext()
    const { total, index } = source.countMatches(cmQuery)
    return showFindCount(total, index)
  }
  const v = view()
  const st = findKey.getState(v.state)
  const m = st.matches[st.current]
  if (!m) return
  const text = expandReplacement(m, rep)
  v.dispatch(text ? v.state.tr.insertText(text, m.from, m.to) : v.state.tr.delete(m.from, m.to))
  const st2 = findKey.getState(v.state)
  if (st2.matches.length) revealMatch(Math.min(st.current, st2.matches.length - 1))
  showFindCount(st2.matches.length, findKey.getState(v.state).current)
}

function replaceAllMatches() {
  if (S.readonly) return
  const rep = $('#replace-input').value
  if (S.mode === 'source') {
    source.search(find.query, { ...find, replace: rep })
    source.replaceAll()
    const { total, index } = source.countMatches(cmQuery)
    return showFindCount(total, index)
  }
  const v = view()
  const ms = findKey.getState(v.state).matches
  if (!ms.length) return
  let tr = v.state.tr
  for (let i = ms.length - 1; i >= 0; i--) {
    const t = expandReplacement(ms[i], rep)
    tr = t ? tr.insertText(t, ms[i].from, ms[i].to) : tr.delete(ms[i].from, ms[i].to)
  }
  v.dispatch(tr)
  toast(`Replaced ${ms.length} occurrence${ms.length === 1 ? '' : 's'}`)
  showFindCount(findKey.getState(v.state).matches.length, -1)
}

// ════════════════════════════════════════ formatting commands
const inSource = () => S.mode === 'source' && source
const blockInfo = () => {
  const v = view()
  const $f = v.state.selection.$from
  return { v, node: $f.parent, $f }
}

function heading(n) {
  if (inSource()) return source.linePrefix(n ? '#'.repeat(n) + ' ' : '', /^#{1,6}\s+/)
  const { node } = blockInfo()
  if (n === 0 || (node.type.name === 'heading' && node.attrs.level === n)) run(cmk.turnIntoTextCommand)
  else run(cmk.wrapInHeadingCommand, n)
}
function headingStep(d) {
  if (inSource()) {
    const line = source.view.state.doc.lineAt(source.view.state.selection.main.head).text
    const lvl = (/^(#{1,6})\s/.exec(line) || [, ''])[1].length
    const next = lvl === 0 ? (d < 0 ? 6 : 0) : lvl + (d < 0 ? -1 : 1)
    return source.linePrefix(next >= 1 && next <= 6 ? '#'.repeat(next) + ' ' : '', /^#{1,6}\s+/)
  }
  const { node } = blockInfo()
  const lvl = node.type.name === 'heading' ? node.attrs.level : 0
  // d<0 = promote (bigger), d>0 = demote (smaller)
  const next = lvl === 0 ? (d < 0 ? 6 : 0) : lvl + (d < 0 ? -1 : 1)
  if (next >= 1 && next <= 6) run(cmk.wrapInHeadingCommand, next)
  else if (lvl) run(cmk.turnIntoTextCommand)
}
const mark = (cmd, md) => () => (inSource() ? source.wrap(md[0], md[1] ?? md[0]) : run(cmd))

function codeBlock(lang = '') {
  if (inSource()) return source.insert('\n```' + lang + '\n' + source.selectedText() + '\n```\n')
  run(cmk.createCodeBlockCommand, lang)
}

/** Edit the front matter (title, author, tags… at the top of the file), adding it if missing. */
function frontMatter() {
  if (inSource()) return source.frontMatter(sourceFrontmatter)
  run(frontmatterCommand)
}

// ── page breaks & callouts
function pageBreak() {
  if (inSource()) return source.insert('\n' + PAGE_BREAK_HTML + '\n\n')
  run(insertPageBreakCommand)
  if (pagePreviewOpen()) schedulePreview()
}

/** A [TOC] line: a live list of the headings here and in exports. */
function tableOfContents() {
  if (inSource()) return source.insert('\n' + TOC_MARKDOWN + '\n\n')
  run(insertTocCommand)
}

/** Wrap the current block (or selection) in a GitHub-style alert: > [!WARNING] … */
function callout(kind) {
  const marker = `[!${kind.toUpperCase()}]`
  if (inSource()) {
    const sel = source.selectedText()
    const body = (sel || '').split('\n').map((l) => '> ' + l).join('\n')
    return source.insert(`\n> ${marker}\n${sel ? body : '> '}\n`)
  }
  const v = view()
  if (!v) return
  const { schema } = v.state
  const $f = v.state.selection.$from
  // inside an existing quote: just (re)set its marker
  for (let d = $f.depth; d > 0; d--) {
    if ($f.node(d).type.name === 'blockquote') {
      const bq = $f.node(d)
      const start = $f.start(d) + 1 // inside first paragraph
      const m = /^\[!(note|tip|important|warning|caution)\][ \t]*/i.exec(bq.firstChild.textContent)
      const tr = m ? v.state.tr.insertText(marker, start, start + m[0].trimEnd().length) : v.state.tr.insert($f.start(d), schema.nodes.paragraph.create(null, schema.text(marker)))
      v.dispatch(tr)
      return v.focus()
    }
  }
  const block = $f.depth >= 1 ? $f.node(1) : null
  const from = $f.depth >= 1 ? $f.before(1) : $f.pos
  const to = $f.depth >= 1 ? $f.after(1) : $f.pos
  const head = schema.nodes.paragraph.create(null, schema.text(marker))
  let quote
  let tr
  if (block && !block.isTextblock) {
    // lists, tables, code…: keep the block intact and put it inside the callout
    try {
      quote = schema.nodes.blockquote.createChecked(null, [head, block])
      tr = v.state.tr.replaceWith(from, to, quote)
    } catch {
      quote = schema.nodes.blockquote.create(null, [head, schema.nodes.paragraph.create()])
      tr = v.state.tr.insert(from, quote)
    }
    v.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(from + 1 + head.nodeSize + 1))).scrollIntoView())
    return v.focus()
  }
  // paragraphs/headings: their text becomes the callout body (inline marks are kept)
  const content = block && block.content.size ? schema.nodes.paragraph.create(null, block.content) : schema.nodes.paragraph.create()
  quote = schema.nodes.blockquote.create(null, [head, content])
  tr = block ? v.state.tr.replaceWith(from, to, quote) : v.state.tr.insert(from, quote)
  // caret at the end of the body paragraph
  const end = from + 1 + head.nodeSize + 1 + content.content.size
  v.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView())
  v.focus()
}

/** Insert a code block with content (replaces the current block if it is an empty paragraph). */
function insertCodeBlock(lang, code) {
  if (inSource()) return source.insert('\n```' + lang + '\n' + code + '\n```\n')
  const v = view()
  if (!v) return
  const { schema } = v.state
  const node = schema.nodes.code_block.create({ language: lang }, code ? schema.text(code) : null)
  const $f = v.state.selection.$from
  let tr = v.state.tr
  if ($f.parent.type.name === 'paragraph' && $f.parent.content.size === 0 && $f.depth >= 1) {
    tr = tr.replaceWith($f.before(), $f.after(), node)
  } else tr = tr.replaceSelectionWith(node)
  v.dispatch(tr.scrollIntoView())
  v.focus()
}

const MERMAID_TEMPLATES = [
  ['Flowchart', 'Processes and decisions', 'flowchart LR\n  A[Start] --> B{Is it working?}\n  B -- Yes --> C[Great]\n  B -- No --> D[Debug]\n  D --> B'],
  ['Sequence', 'Messages between participants', 'sequenceDiagram\n  participant U as User\n  participant A as App\n  participant S as Server\n  U->>A: Click save\n  A->>S: PUT /doc\n  S-->>A: 200 OK\n  A-->>U: Saved ✓'],
  ['Class', 'Classes and relationships', 'classDiagram\n  class Animal {\n    +String name\n    +move()\n  }\n  class Dog {\n    +bark()\n  }\n  Animal <|-- Dog'],
  ['State', 'States and transitions', 'stateDiagram-v2\n  [*] --> Draft\n  Draft --> Review: submit\n  Review --> Draft: changes requested\n  Review --> Published: approve\n  Published --> [*]'],
  ['Entity relationship', 'Database tables', 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||--|{ LINE_ITEM : contains\n  PRODUCT ||--o{ LINE_ITEM : "ordered in"'],
  ['Gantt', 'Project schedule', 'gantt\n  title Project plan\n  dateFormat YYYY-MM-DD\n  section Design\n    Research      :a1, 2026-01-05, 7d\n    Mockups       :after a1, 5d\n  section Build\n    Implementation:2026-01-19, 14d\n    Testing       :7d'],
  ['Pie chart', 'Parts of a whole', 'pie title Time spent\n  "Writing" : 45\n  "Editing" : 30\n  "Research" : 25'],
  ['Mindmap', 'Ideas around a topic', 'mindmap\n  root((CaretFlow))\n    Editing\n      WYSIWYG\n      Source mode\n    Export\n      PDF\n      HTML\n    Themes'],
  ['Timeline', 'Events in order', 'timeline\n  title Release history\n  2026-10 : 0.1.0 first release\n  2026-11 : 0.1.1 Vim fixes\n          : RPM package'],
  ['User journey', 'Steps and satisfaction', 'journey\n  title Writing a document\n  section Draft\n    Open CaretFlow: 5: Me\n    Write outline: 3: Me\n  section Finish\n    Export PDF: 4: Me'],
  ['Git graph', 'Branches and merges', 'gitGraph\n  commit\n  branch feature\n  checkout feature\n  commit\n  commit\n  checkout main\n  merge feature\n  commit'],
  ['Quadrant', 'Two-axis comparison', 'quadrantChart\n  title Effort vs impact\n  x-axis Low effort --> High effort\n  y-axis Low impact --> High impact\n  quadrant-1 Plan\n  quadrant-2 Do now\n  quadrant-3 Skip\n  quadrant-4 Delegate\n  Feature A: [0.3, 0.8]\n  Feature B: [0.7, 0.6]\n  Feature C: [0.2, 0.2]'],
]

/**
 * Crepe's theme hides its selection toolbar with `.milkdown:has(.milkdown-link-preview[…])`: a
 * :has() on the root of the whole document, so the browser checked it again on every change
 * anywhere in it, about 100 ms per keystroke in a long file. style.css does the same with a
 * sibling selector; the slow rule goes.
 */
function dropSlowCrepeRules() {
  for (const sheet of document.styleSheets) {
    let rules
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    for (let i = rules.length - 1; i >= 0; i--) if (/^\.milkdown:has\(/.test(rules[i].selectorText || '')) sheet.deleteRule(i)
  }
}

async function mermaidGallery() {
  const grid = el('div', { class: 'mm-grid' })
  let closeDialog
  const cards = [['Blank diagram', 'Start from scratch', 'flowchart TD\n  A --> B']].concat(MERMAID_TEMPLATES).map(([name, desc, code], i) => {
    const prev = el('div', { class: 'mm-prev' }, i === 0 ? el('span', { class: 'mm-blank' }, '+') : el('span', { class: 'mm-loading' }, '…'))
    const card = el('button', { class: 'mm-card', type: 'button' }, prev, el('b', {}, name), el('small', {}, desc))
    card.onclick = () => {
      closeDialog?.(true)
      // with the Diagram Editor, the template opens there and goes into the document on Done
      if (extOn('diagram') && !S.readonly) return editDiagram(i === 0 ? NEW_DIAGRAM : code)
      insertCodeBlock('mermaid', i === 0 ? '' : code)
    }
    grid.append(card)
    return { prev, code, i }
  })
  const p = dialog({
    title: 'Insert Mermaid diagram',
    body: el('div', {}, el('p', { class: 'mm-intro' }, 'Pick a template to start from — you can edit it right after inserting.'), grid),
    wide: true,
    buttons: [{ label: 'Cancel', value: null, cancel: true }],
    onMount: (_b, done) => (closeDialog = done),
  })
  // render previews one by one (mermaid is loaded lazily)
  const mermaid = await loadMermaid()
  for (const c of cards) {
    if (c.i === 0 || $('#modal').hidden) continue
    try {
      const { svg } = await mermaid.render('mmg' + ++mmId, c.code)
      c.prev.innerHTML = svg
    } catch {
      c.prev.textContent = ''
    }
  }
  return p
}
function blockquote() {
  if (inSource()) return source.linePrefix('> ', /^>\s?/)
  run(cmk.wrapInBlockquoteCommand)
}
function list(kind) {
  if (inSource()) return source.linePrefix(kind === 'ol' ? '1. ' : kind === 'task' ? '- [ ] ' : '- ', /^(\s*)([-*+]|\d+\.)\s(\[[ xX]\]\s)?/)
  if (kind === 'ol') return run(cmk.wrapInOrderedListCommand)
  const v = view()
  let $f = v.state.selection.$from
  const inList = () => {
    for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'list_item') return d
    return 0
  }
  if (!inList()) run(cmk.wrapInBulletListCommand)
  if (kind === 'task') {
    $f = v.state.selection.$from
    const d = inList()
    if (d) {
      const n = $f.node(d)
      v.dispatch(v.state.tr.setNodeMarkup($f.before(d), undefined, { ...n.attrs, checked: n.attrs.checked == null ? false : null }))
    }
  }
}
// ── tables
/** Ask for a table size with a hover grid (like word processors) plus exact inputs. */
function pickTableSize() {
  const MAXR = 10
  const MAXC = 10
  let rows = 3
  let cols = 3
  const grid = el('div', { class: 'tsize-grid' })
  const label = el('div', { class: 'tsize-label' })
  const rIn = el('input', { type: 'number', min: 1, max: 100, value: rows })
  const cIn = el('input', { type: 'number', min: 1, max: 30, value: cols })
  const paint = () => {
    for (const cell of grid.children) cell.classList.toggle('on', +cell.dataset.r < rows && +cell.dataset.c < cols)
    label.textContent = `${cols} × ${rows}  (columns × rows, incl. header)`
  }
  for (let r = 0; r < MAXR; r++)
    for (let c = 0; c < MAXC; c++) {
      const cell = el('div', { 'data-r': r, 'data-c': c })
      cell.onmouseenter = () => {
        rows = r + 1
        cols = c + 1
        rIn.value = rows
        cIn.value = cols
        paint()
      }
      grid.append(cell)
    }
  rIn.oninput = () => ((rows = Math.max(1, Math.min(100, +rIn.value || 1))), paint())
  cIn.oninput = () => ((cols = Math.max(1, Math.min(30, +cIn.value || 1))), paint())
  paint()
  const body = el(
    'div',
    { class: 'tsize' },
    grid,
    label,
    el('div', { class: 'tsize-inputs' }, el('label', {}, 'Columns ', cIn), el('label', {}, 'Rows ', rIn)),
  )
  return dialog({
    title: 'Insert table',
    body,
    buttons: [
      { label: 'Cancel', value: null, cancel: true },
      { label: 'Insert', value: 'ok', primary: true },
    ],
    onMount: (_box, done) => grid.addEventListener('click', () => done('ok')),
  }).then((r) => (r ? { rows, cols } : null))
}

async function table() {
  const size = await pickTableSize()
  if (!size) return focusEditor()
  const { rows, cols } = size
  if (inSource()) {
    const line = (cells) => '| ' + cells.join(' | ') + ' |'
    const head = line(Array.from({ length: cols }, (_, i) => `Column ${i + 1}`))
    const sep = line(Array(cols).fill('---'))
    const body = Array.from({ length: Math.max(0, rows - 1) }, () => line(Array(cols).fill(' ')))
    return source.insert('\n' + [head, sep, ...body].join('\n') + '\n')
  }
  focusEditor()
  run(gfm.insertTableCommand, { row: rows, col: cols })
}

/** Locate the table/row/cell around the cursor. */
function tableContext(state) {
  const $f = state.selection.$from
  for (let d = $f.depth; d > 1; d--) {
    const n = $f.node(d)
    if (n.type.name === 'table_cell' || n.type.name === 'table_header') {
      return { tablePos: $f.before(d - 2), table: $f.node(d - 2), row: $f.index(d - 2), col: $f.index(d - 1) }
    }
  }
  return null
}
function cellInside(doc, tablePos, r, c) {
  const t = doc.nodeAt(tablePos)
  if (!t || r >= t.childCount) return null
  let pos = tablePos + 1
  for (let i = 0; i < r; i++) pos += t.child(i).nodeSize
  const row = t.child(r)
  pos += 1
  for (let j = 0; j < Math.min(c, row.childCount - 1); j++) pos += row.child(j).nodeSize
  return pos + 1
}
function selectCell(v, tablePos, r, c) {
  const p = cellInside(v.state.doc, tablePos, r, c)
  if (p == null) return
  v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(p))).scrollIntoView())
  v.focus()
}

/** Enter in a table cell moves down a row; in the last row it adds a new row first. */
function tableEnter() {
  const v = view()
  const ctx = v && tableContext(v.state)
  if (!ctx) return false
  if (ctx.row === ctx.table.childCount - 1) run(gfm.addRowAfterCommand)
  selectCell(view(), ctx.tablePos, ctx.row + 1, ctx.col)
  return true
}

/** Hover "+" buttons below / beside a table to add a row or column at the end. */
function wireTablePlus() {
  const addRow = el('button', { class: 'table-plus row', title: 'Add row (or press Enter in the last row)' }, '+')
  const addCol = el('button', { class: 'table-plus col', title: 'Add column' }, '+')
  $('#scroller').append(addRow, addCol)
  let current = null
  const hide = () => {
    addRow.hidden = addCol.hidden = true
    current = null
  }
  hide()
  const place = (block) => {
    const tbl = block.querySelector('table') || block
    const r = tbl.getBoundingClientRect()
    const sr = scroller.getBoundingClientRect()
    const top = r.top - sr.top + scroller.scrollTop
    const left = r.left - sr.left
    Object.assign(addRow.style, { top: top + r.height + 4 + 'px', left: left + 'px', width: r.width + 'px' })
    Object.assign(addCol.style, { top: top + 'px', left: left + r.width + 4 + 'px', height: r.height + 'px' })
    addRow.hidden = addCol.hidden = S.readonly
    current = block
  }
  scroller.addEventListener('mousemove', (e) => {
    if (S.mode !== 'wysiwyg') return hide()
    if (e.target.closest('.table-plus')) return
    const block = e.target.closest('.milkdown-table-block')
    if (block) return place(block)
    if (!current) return
    // keep the buttons while the pointer travels from the table to them
    const r = (current.querySelector('table') || current).getBoundingClientRect()
    if (e.clientX > r.right + 36 || e.clientY > r.bottom + 36 || e.clientX < r.left - 8 || e.clientY < r.top - 8) hide()
  })
  scroller.addEventListener('scroll', () => current && place(current), { passive: true })
  const act = (kind) => {
    const v = view()
    const cell = current?.querySelector('td, th')
    if (!v || !cell) return
    const pos = v.posAtDOM(cell, 0)
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(pos))))
    const ctx = tableContext(v.state)
    if (!ctx) return
    const lastRow = ctx.table.childCount - 1
    const lastCol = ctx.table.child(0).childCount - 1
    if (kind === 'row') {
      selectCell(v, ctx.tablePos, lastRow, 0)
      run(gfm.addRowAfterCommand)
      selectCell(view(), ctx.tablePos, lastRow + 1, 0)
    } else {
      selectCell(v, ctx.tablePos, 0, lastCol)
      run(gfm.addColAfterCommand)
      selectCell(view(), ctx.tablePos, 0, lastCol + 1)
    }
    requestAnimationFrame(() => current && place(current))
  }
  for (const [b, kind] of [
    [addRow, 'row'],
    [addCol, 'col'],
  ]) {
    b.onmousedown = (e) => e.preventDefault()
    b.onclick = () => act(kind)
  }
}
function hr() {
  if (inSource()) return source.insert('\n---\n')
  run(cmk.insertHrCommand)
}
function link() {
  if (inSource()) {
    const t = source.selectedText()
    return source.insert(/^https?:\/\//.test(t) ? `[](${t})` : `[${t}]()`)
  }
  run(toggleLinkCommand)
}
function mathBlock() {
  if (inSource()) return source.insert('\n$$\n' + source.selectedText() + '\n$$\n')
  run(cmk.createCodeBlockCommand, 'latex')
}
function inlineMath() {
  if (inSource()) return source.wrap('$', '$')
  const v = view()
  const { from, to } = v.state.selection
  const t = v.state.doc.textBetween(from, to) || 'x'
  const type = v.state.schema.nodes.math_inline
  if (type) {
    v.dispatch(v.state.tr.replaceSelectionWith(type.create({ value: t })))
    v.focus()
  } else toast('Type $…$ to insert inline math')
}
function clearFormat() {
  if (inSource()) return
  const v = view()
  const { from, to } = v.state.selection
  v.dispatch(v.state.tr.removeMark(from, to))
}
function undo() {
  inSource() ? source.undo() : run(undoCommand)
}
function redo() {
  inSource() ? source.redo() : run(redoCommand)
}

function selectionMarkdown() {
  if (inSource()) return source.selectedText() || source.getText()
  let md = ''
  crepe.editor.action((ctx) => {
    const v = ctx.get(editorViewCtx)
    const { from, to, empty } = v.state.selection
    if (empty) return (md = crepe.getMarkdown())
    const slice = v.state.doc.slice(from, to)
    const schema = v.state.schema
    try {
      let content = slice.content
      if (content.firstChild?.isInline) content = schema.nodes.paragraph.create(null, content)
      md = ctx.get(serializerCtx)(schema.topNodeType.create(null, content))
    } catch {
      md = v.state.doc.textBetween(from, to, '\n')
    }
  })
  return md
}

async function copyMarkdown() {
  await navigator.clipboard.writeText(selectionMarkdown())
  toast('Copied as Markdown')
}

// ════════════════════════════════════════ export
/** Theme used for exports: a light print palette by default, or the editor's current theme. */
function exportThemeName() {
  return settings.exportTheme === 'current' ? html.dataset.theme : settings.exportTheme || 'paper'
}
const DARK_THEMES = ['ink', 'slate']

function themeVars(theme = exportThemeName()) {
  // Read the palette of `theme` by switching the root attribute for one synchronous style read
  const prev = html.dataset.theme
  // a custom theme lies over its base theme; only "Same as editor" exports it
  const custom = html.dataset.custom
  if (custom && settings.exportTheme !== 'current') delete html.dataset.custom
  if (theme !== prev) html.dataset.theme = theme
  const cs = getComputedStyle(html)
  const vars = [
    '--bg', '--fg', '--fg-strong', '--muted', '--chrome', '--border', '--link', '--code-bg', '--code-fg', '--quote', '--quote-bar',
    '--doc-font', '--doc-size', '--doc-width', '--doc-lh', '--heading-space', '--font-mono', '--font-ui',
    ...TOKEN_VARS,
  ]
    .map((v) => `${v}:${cs.getPropertyValue(v)}`)
    .join(';')
  if (theme !== prev) html.dataset.theme = prev
  if (custom) html.dataset.custom = custom
  return vars + `;color-scheme:${DARK_THEMES.includes(theme) ? 'dark' : 'light'}`
}

async function exportHtml() {
  const target = await pickSave({
    defaultPath: S.path ? S.path.replace(/\.[^.\\/]+$/, '') + '.html' : 'document.html',
    filters: [{ name: 'HTML', extensions: ['html'] }],
  })
  if (!target) return
  await exportHtmlTo(target)
  toast('Exported ' + P.basename(target))
}

const checkLocalImage = (path) => invoke('exists', { path }).catch(() => true)

async function exportHtmlTo(target) {
  const { toHtml } = await import('./export.js')
  const out = await toHtml(currentText(), {
    nestedLists: settings.nestedLists,
    wrapCode: settings.wrapCode,
    title: docTitle(),
    docDir: S.path && !P.isUri(S.path) ? P.dirname(S.path) : '',
    targetDir: P.dirname(target),
    imageExists: checkLocalImage,
    themeVars: themeVars(),
    dark: DARK_THEMES.includes(exportThemeName()),
  })
  await invoke('write_text', { path: target, content: out })
}

const docTitle = () => firstHeading() || (S.path ? P.stem(S.path) : 'Document')

// ── Word, OpenDocument, EPUB, LaTeX and plain text (writers in docx.js, odt.js, epub.js, textformats.js)
const FORMATS = {
  docx: { name: 'Word document', ext: 'docx' },
  odt: { name: 'OpenDocument text', ext: 'odt' },
  epub: { name: 'EPUB e-book', ext: 'epub' },
  tex: { name: 'LaTeX', ext: 'tex' },
  txt: { name: 'Plain text', ext: 'txt' },
}

async function exportAs(fmt) {
  const f = FORMATS[fmt]
  const target = await pickSave({
    defaultPath: (S.path && !P.isUri(S.path) ? S.path.replace(/\.[^.\\/]+$/, '') : P.stem(S.path || '') || 'document') + '.' + f.ext,
    filters: [{ name: f.name, extensions: [f.ext] }],
  })
  if (!target) return
  toast('Exporting…', 30000)
  try {
    await exportFormatTo(fmt, target)
    toast('Exported ' + P.basename(target))
  } catch (e) {
    log(fmt + ' export failed:', e)
    $('#toast').classList.remove('show')
    await dialog({ title: `${f.name} export failed`, body: String(e?.message || e) })
  }
}

async function exportFormatTo(fmt, target) {
  const md = currentText()
  const docDir = S.path && !P.isUri(S.path) ? P.dirname(S.path) : ''
  const readFile = async (path) => new Uint8Array(await invoke('read_bytes', { path }))
  const { buildModel } = await import('./docmodel.js')
  // code colors from the light Paper palette: these files are printed and read on white
  const vars = themeVars('paper')
  const model = await buildModel(md, { docDir, readFile, themeVars: vars, title: docTitle() })
  // page size, margins, header, footer and page numbers: the same as for PDFs (File → Export as PDF)
  const p = { ...PDF_DEFAULTS, ...(settings.pdf || {}) }
  const [w, h] = PAPER[p.paper] || PAPER.a4
  const fill = Object.fromEntries(Object.entries({ author: p.author, subject: p.subject, keywords: p.keywords }).filter(([, v]) => v))
  model.meta = { ...fill, ...model.meta } // front matter wins over the PDF settings
  const o = {
    page: { paper: p.paper, widthMm: w, heightMm: h, landscape: !!p.landscape, marginMm: +p.margin || 18 },
    header: expandPlaceholders(p.header, model.meta),
    footer: expandPlaceholders(p.footer, model.meta),
    pageNumbers: p.pageNumbers || '',
  }
  let out
  if (fmt === 'docx') out = await (await import('./docx.js')).toDocx(model, o)
  else if (fmt === 'odt') out = await (await import('./odt.js')).toOdt(model, o)
  else if (fmt === 'epub') out = await (await import('./epub.js')).toEpub(md, model, { docDir, readFile, themeVars: vars, lang: navigator.language?.split('-')[0] })
  else {
    const tf = await import('./textformats.js')
    const text =
      fmt === 'tex'
        ? tf.toLatex(model, {
            ...o,
            // images stay files next to the document, referenced from the .tex
            imagePath: (src) => {
              if (/^(https?|data|blob):/i.test(src) || !docDir) return null
              const raw = P.decodeSrc(src)
              const abs = P.isAbs(raw) ? raw : P.join(docDir, raw)
              return P.isUri(target) ? null : P.relative(P.dirname(target), abs) || abs
            },
          })
        : tf.toPlainText(model)
    return invoke('write_text', { path: target, content: text })
  }
  const path = btoa(String.fromCharCode(...new TextEncoder().encode(target)))
  await invoke('write_binary', out, { headers: { path } })
}

// ── PDF export (direct to file, with page numbers / header / footer / properties)
const PAPER = { a4: [210, 297, 'A4'], letter: [215.9, 279.4, 'Letter'], legal: [215.9, 355.6, 'Legal'], a5: [148, 210, 'A5'], a3: [297, 420, 'A3'] }
const PDF_DEFAULTS = {
  paper: 'a4',
  landscape: false,
  margin: 18,
  pageNumbers: 'n/N',
  header: '',
  footer: '',
  skipFirst: false,
  author: '',
  subject: '',
  keywords: '',
  openAfter: true,
}

/** Expand {title} {file} {date} {author} placeholders. */
function expandPlaceholders(s, meta) {
  const date = new Date().toLocaleDateString()
  return (s || '')
    .replace(/\{title\}/gi, meta.title || '')
    .replace(/\{file\}/gi, S.path ? P.basename(S.path) : 'Untitled')
    .replace(/\{date\}/gi, date)
    .replace(/\{author\}/gi, meta.author || '')
}

function pdfOptionsFor(p, overrides = {}) {
  p = { ...PDF_DEFAULTS, ...p, ...overrides }
  const [w, h] = PAPER[p.paper] || PAPER.a4
  const meta = { title: p.title ?? docTitle(), author: p.author }
  return {
    pageWidthMm: w,
    pageHeightMm: h,
    landscape: !!p.landscape,
    marginMm: +p.margin || 18,
    pageNumbers: p.pageNumbers || '',
    header: expandPlaceholders(p.header, meta),
    footer: expandPlaceholders(p.footer, meta),
    skipFirstPage: !!p.skipFirst,
    title: meta.title || '',
    author: p.author || '',
    subject: p.subject || '',
    keywords: p.keywords || '',
  }
}

async function exportPdfTo(out, options) {
  const { toHtml } = await import('./export.js')
  const htmlDoc = await toHtml(currentText(), {
    nestedLists: settings.nestedLists,
    wrapCode: settings.wrapCode,
    title: options.title || docTitle(),
    docDir: S.path && !P.isUri(S.path) ? P.dirname(S.path) : '',
    resolveForView: IS_ANDROID ? P.fileUrl : convertFileSrc,
    imageExists: checkLocalImage,
    themeVars: themeVars(),
    dark: DARK_THEMES.includes(exportThemeName()),
    inlineKatex: true,
    forPdf: true,
  })
  // in the temp folder, not next to the PDF: a crash or a locked file would leave it in the user's folder
  const tmp = P.join(await invoke('temp_dir'), `export-${Date.now().toString(36)}.caretflow-tmp.html`)
  await invoke('write_text', { path: tmp, content: htmlDoc })
  try {
    await invoke('export_pdf', { url: convertFileSrc(tmp), out, options, html: tmp })
  } finally {
    invoke('remove_temp', { path: tmp }).catch(() => {})
  }
}

/** @param settingsOnly  just edit the saved PDF settings (used by the page preview) */
async function exportPdfDialog(settingsOnly = false) {
  const p = { ...PDF_DEFAULTS, ...(settings.pdf || {}) }
  const meta = { title: docTitle(), subject: '', keywords: p.keywords }
  const row = (label, hint, control) => el('div', { class: 'pref-row' }, el('label', {}, label, hint ? el('small', {}, hint) : null), control)
  const text = (val, ph, w = '220px') => el('input', { type: 'text', value: val, placeholder: ph, spellcheck: 'false', style: `width:${w}` })
  const toggleEl = (on) => el('input', { type: 'checkbox', checked: on })

  const paper = customSelect(Object.entries(PAPER).map(([k2, v]) => [k2, v[2]]), p.paper, (v) => (p.paper = v))
  const orient = customSelect([['p', 'Portrait'], ['l', 'Landscape']], p.landscape ? 'l' : 'p', (v) => (p.landscape = v === 'l'))
  const margin = customSelect([[10, 'Narrow (10 mm)'], [18, 'Normal (18 mm)'], [25, 'Wide (25 mm)']], p.margin, (v) => (p.margin = +v))
  const nums = customSelect(
    [['', 'None'], ['n', '1'], ['n/N', '1 / 5'], ['page n of N', 'Page 1 of 5']],
    p.pageNumbers,
    (v) => (p.pageNumbers = v),
  )
  const theme = customSelect([['paper', 'Paper (light)'], ['sepia', 'Sepia'], ['current', 'Same as editor']], settings.exportTheme, (v) => {
    settings.exportTheme = v
    saveSettings()
  })
  const header = text(p.header, 'e.g. {title}')
  const footer = text(p.footer, 'e.g. {author} · {date}')
  const skipFirst = toggleEl(p.skipFirst)
  const title = text(meta.title, 'Document title')
  const author = text(p.author, 'Your name')
  const subject = text('', 'Optional')
  const keywords = text(p.keywords, 'comma, separated')
  const openAfter = toggleEl(p.openAfter)

  const section = (t) => el('div', { class: 'pdf-section' }, t)
  const body = el(
    'div',
    {},
    section('Page'),
    row('Paper size', null, paper),
    row('Orientation', null, orient),
    row('Margins', null, margin),
    row('Theme', null, theme),
    section('Header & footer'),
    row('Page numbers', 'Bottom right, or centered when there is no footer text', nums),
    row('Header', 'Centered at the top of each page', header),
    row('Footer', 'Bottom left', footer),
    row('Skip on first page', null, skipFirst),
    el('div', { class: 'pdf-hint' }, 'Placeholders: {title} {file} {date} {author}'),
    section('Document properties'),
    row('Title', null, title),
    row('Author', null, author),
    row('Subject', null, subject),
    row('Keywords', null, keywords),
    section(''),
    row('Open PDF after export', null, openAfter),
  )
  const go = await dialog({
    title: settingsOnly ? 'PDF page settings' : 'Export as PDF',
    body,
    wide: true,
    buttons: [
      { label: 'Cancel', value: false, cancel: true },
      { label: settingsOnly ? 'Apply' : 'Export PDF…', value: true, primary: true },
    ],
  })
  if (!go) return
  Object.assign(p, {
    header: header.value,
    footer: footer.value,
    skipFirst: skipFirst.checked,
    author: author.value,
    keywords: keywords.value,
    openAfter: openAfter.checked,
  })
  settings.pdf = { ...p } // remembered for next time (title/subject are per document)
  saveSettings()
  if (pagePreviewOpen()) schedulePreview(0)
  if (settingsOnly) return
  const out = await pickSave({
    defaultPath: S.path ? S.path.replace(/\.[^.\\/]+$/, '') + '.pdf' : (title.value || 'document').replace(/[\\/:*?"<>|]+/g, '') + '.pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  })
  if (!out) return
  toast('Exporting PDF…', 20000)
  try {
    await exportPdfTo(out, pdfOptionsFor(p, { title: title.value, subject: subject.value }))
    toast('Exported ' + P.basename(out))
    if (p.openAfter) osOpenPath(out).catch(() => {})
  } catch (e) {
    log('pdf export failed:', e)
    await dialog({ title: 'PDF export failed', body: String(e) })
  }
}

// ── page preview: the real PDF (same pipeline as Export as PDF), rendered with pdf.js
const PV = { open: false, doc: null, busy: false, pending: false, zoom: 0, file: null, token: 0, fitScale: 1, scrolled: 0, drawing: false, timer: 0 }
const pagePreviewOpen = () => PV.open
const pvStatus = (t) => ($('#pv-status').textContent = t)

function togglePagePreview() {
  PV.open ? closePagePreview() : openPagePreview()
}
function openPagePreview() {
  PV.open = true
  $('#pagepreview').hidden = false
  $('#pv-resizer').hidden = false
  html.style.setProperty('--pv-width', (settings.pvWidth || 520) + 'px')
  pvStatus('Rendering…')
  schedulePreview(0)
}
// pdf.js v5 puts destroy() on the loadingTask rather than on the resolved PDFDocumentProxy
const destroyPdf = (doc) => (doc?.destroy?.() ?? doc?.loadingTask?.destroy?.())?.catch?.(() => {})

function closePagePreview() {
  PV.open = false
  PV.token++
  clearTimeout(PV.timer)
  $('#pagepreview').hidden = true
  $('#pv-resizer').hidden = true
  $('#pv-pages').innerHTML = ''
  destroyPdf(PV.doc)
  PV.doc = null
  if (PV.file) invoke('remove_temp', { path: PV.file }).catch(() => {})
  PV.file = null
}
let pvTimer
function schedulePreview(ms = 1500) {
  clearTimeout(pvTimer)
  pvTimer = setTimeout(refreshPreview, ms)
}
async function refreshPreview() {
  if (!PV.open) return
  if (PV.busy) {
    PV.pending = true
    return
  }
  PV.busy = true
  pvStatus('Updating…')
  try {
    PV.file ||= P.join(await invoke('temp_dir'), `caretflow-preview-${Math.random().toString(36).slice(2, 10)}.pdf`)
    await exportPdfTo(PV.file, pdfOptionsFor(settings.pdf))
    if (!PV.open) return
    const bytes = await invoke('read_bytes', { path: PV.file })
    const pdfjs = await loadPdfjs()
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes) }).promise
    if (!PV.open) return await destroyPdf(doc)
    const old = PV.doc
    PV.doc = doc
    await layoutPages()
    await destroyPdf(old)
    pvStatus(`${doc.numPages} page${doc.numPages === 1 ? '' : 's'}`)
  } catch (e) {
    log('page preview failed:', e)
    pvStatus('Preview failed — ' + String(e).slice(0, 80))
  } finally {
    PV.busy = false
    if (PV.pending) {
      PV.pending = false
      schedulePreview(200)
    }
  }
}
let pdfjsP
function loadPdfjs() {
  pdfjsP ||= (async () => {
    // legacy build: polyfills new JS APIs (Map.getOrInsertComputed, Math.sumPrecise…) that
    // WebKitGTK on many Linux distros doesn't have yet
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
    const { default: workerSrc } = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc
    return pdfjs
  })()
  return pdfjsP
}
/** (Re)build the page list. Old canvases stay as stand-ins until the new page is drawn (no flicker). */
async function layoutPages() {
  const doc = PV.doc
  if (!doc) return
  const box = $('#pv-pages')
  const ratio = box.scrollTop / Math.max(1, box.scrollHeight - box.clientHeight)
  const token = ++PV.token
  const oldCanvases = [...box.querySelectorAll('.pv-page canvas')]
  const first = await doc.getPage(1)
  PV.fitScale = Math.max(0.15, (box.clientWidth - 40) / first.getViewport({ scale: 1 }).width)
  const scale = PV.zoom || PV.fitScale
  $('#pv-zoom').textContent = PV.zoom ? Math.round(PV.zoom * 100) + '%' : 'Fit'
  const dpr = devicePixelRatio || 1
  const frag = document.createDocumentFragment()
  for (let i = 1; i <= doc.numPages; i++) {
    const page = i === 1 ? first : await doc.getPage(i)
    if (token !== PV.token) return
    const vp = page.getViewport({ scale })
    // A page is a whole number of screen pixels in size and its canvas has exactly that many: a
    // canvas that is stretched by a fraction of a pixel is resampled every time it is painted, and
    // scrolling paints it again and again (issue #30)
    const w = Math.max(1, Math.round(vp.width * dpr))
    const h = Math.max(1, Math.round(vp.height * dpr))
    const wrap = el('div', { class: 'pv-page', style: `width:${w / dpr}px;height:${h / dpr}px` }, el('span', { class: 'pv-num' }, String(i)))
    if (oldCanvases[i - 1]) wrap.prepend(oldCanvases[i - 1])
    wrap._page = page
    wrap._w = w
    wrap._h = h
    frag.append(wrap)
  }
  box.innerHTML = ''
  box.append(frag)
  box.scrollTop = ratio * Math.max(0, box.scrollHeight - box.clientHeight)
  drawPages()
}

// pdf.js paints a page on the main thread, so one that is drawn while the list moves makes the
// scrolling stutter, most of all on Linux, where WebKitGTK paints without the GPU (issue #30).
// Pages are drawn one after the other while nothing scrolls: the visible ones first, then outwards
// from there, so that a page is usually ready before it is scrolled to.
const PV_IDLE = 120 // ms without scrolling before the next page is drawn
const PV_PIXELS = 48e6 // canvas pixels kept at most (about 190 MB); pages far away give theirs back
function drawPages() {
  clearTimeout(PV.timer)
  if (!PV.open || PV.drawing) return
  const idle = PV_IDLE - (performance.now() - PV.scrolled)
  if (idle > 0) return void (PV.timer = setTimeout(drawPages, idle))
  const box = $('#pv-pages')
  const seen = box.getBoundingClientRect()
  const pages = [...box.querySelectorAll('.pv-page')]
    .map((wrap) => {
      const r = wrap.getBoundingClientRect()
      const canvas = wrap.querySelector('canvas')
      return { wrap, canvas, away: Math.max(0, r.top - seen.bottom, seen.top - r.bottom), pixels: canvas ? canvas.width * canvas.height : 0 }
    })
    .sort((a, b) => a.away - b.away)
  const next = pages.find((p) => !p.wrap._drawn)
  if (!next) return
  // make room: the pages farthest away give up their canvas, but none that is nearer than this one
  const need = next.wrap._w * next.wrap._h
  let used = pages.reduce((n, p) => n + p.pixels, 0) - next.pixels
  for (let i = pages.length - 1; used + need > PV_PIXELS && i >= 0 && pages[i].away > next.away; i--) {
    const p = pages[i]
    if (!p.canvas) continue
    used -= p.pixels
    p.canvas.width = p.canvas.height = 0 // gives the memory back at once
    p.canvas.remove()
    p.wrap._drawn = false
  }
  if (used + need > PV_PIXELS && next.away > 0) return // all that fits is drawn; scrolling there continues
  PV.drawing = true
  drawPage(next.wrap, PV.token).finally(() => {
    PV.drawing = false
    PV.timer = setTimeout(drawPages, 0)
  })
}
async function drawPage(wrap, token) {
  if (token !== PV.token) return
  wrap._drawn = true // also when it fails: no endless retries
  const vp = wrap._page.getViewport({ scale: wrap._w / wrap._page.getViewport({ scale: 1 }).width })
  const canvas = document.createElement('canvas')
  canvas.width = wrap._w
  canvas.height = wrap._h
  try {
    await wrap._page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport: vp }).promise
  } catch (e) {
    return log('pdf page render failed:', e)
  }
  if (token !== PV.token) return
  wrap.querySelector('canvas')?.remove()
  wrap.prepend(canvas)
  if (PV.debug) {
    PV.debug = false
    log('preview: rendered', PV.doc?.numPages, 'pages; first canvas', canvas.width + 'x' + canvas.height)
  }
}
function wirePagePreview() {
  $('#pv-close').onclick = closePagePreview
  $('#pv-refresh').onclick = () => schedulePreview(0)
  $('#pv-settings').onclick = () => exportPdfDialog(true)
  $('#pv-export').onclick = () => exportPdfDialog()
  const zoomBy = (f) => {
    PV.zoom = Math.max(0.25, Math.min(3, (PV.zoom || PV.fitScale) * f))
    layoutPages()
  }
  $('#pv-zoom-in').onclick = () => zoomBy(1.2)
  $('#pv-zoom-out').onclick = () => zoomBy(1 / 1.2)
  $('#pv-zoom').onclick = () => {
    PV.zoom = 0
    layoutPages()
  }
  $('#pv-zoom').title = 'Click to fit width'
  $('#pv-pages').addEventListener(
    'scroll',
    () => {
      PV.scrolled = performance.now()
      drawPages() // once the list is still again
    },
    { passive: true },
  )
  new ResizeObserver(debounce(() => PV.open && !PV.zoom && PV.doc && layoutPages(), 150)).observe($('#pv-pages'))
  const rz = $('#pv-resizer')
  rz.onmousedown = (e) => {
    e.preventDefault()
    rz.classList.add('drag')
    const move = (ev) => {
      settings.pvWidth = Math.max(280, Math.min(innerWidth - 360, innerWidth - ev.clientX))
      html.style.setProperty('--pv-width', settings.pvWidth + 'px')
    }
    const up = () => {
      rz.classList.remove('drag')
      removeEventListener('mousemove', move)
      removeEventListener('mouseup', up)
      saveSettings()
    }
    addEventListener('mousemove', move)
    addEventListener('mouseup', up)
  }
  addEventListener('beforeunload', () => PV.file && invoke('remove_temp', { path: PV.file }))
}

// ── about
// Shares in tenths of a percent, rounded so the shown values add up to exactly 100.0
// (largest remainder method). Rounding each row on its own could leave the table at 99.8 or 100.1.
function sharesInTenths(counts, total) {
  const exact = counts.map((n) => Math.floor((n * 1000) / total))
  let left = 1000 - exact.reduce((a, b) => a + b, 0)
  const order = counts.map((n, i) => [((n * 1000) % total) / total, i]).sort((a, b) => b[0] - a[0])
  for (let k = 0; k < order.length && left > 0; k++, left--) exact[order[k][1]]++
  return exact
}
const fmtTenths = (t) => (t / 10).toFixed(1) + '%'
function showAbout() {
  const s = aiStats
  const body = el(
    'div',
    { class: 'about' },
    el('p', {}, 'The all-in-one Markdown editor. Fast, minimal, complete.'),
    el('p', { class: 'about-sub' }, 'Built with Tauri, ProseMirror (Milkdown), CodeMirror, KaTeX, Mermaid and pdf.js.'),
  )
  if (s && !s.unavailable && s.total && s.byAuthor) {
    const bar = (p, kind) => el('div', { class: 'ai-bar' }, el('span', { class: kind, style: `width:${Math.min(100, p)}%` }))
    const rows = [...s.byAuthor]
    if (s.uncommitted) rows.push({ name: 'Not committed yet', kind: 'pending', lines: s.uncommitted })
    const shares = sharesInTenths(
      rows.map((a) => a.lines),
      s.total,
    )
    // the hero figure is the sum of the AI rows as shown, so it matches the table
    const aiTenths = rows.reduce((sum, a, i) => sum + (a.kind === 'ai' ? shares[i] : 0), 0)
    const tbl = el('div', { class: 'ai-table' }, el('b', {}, 'Written by'), el('b', {}, 'Lines'), el('b', {}, 'Share'), el('b', {}, ''))
    rows.forEach((a, i) => {
      const ap = (a.lines / s.total) * 100
      const label = { human: ' (person)', bot: ' (bot)' }[a.kind]
      tbl.append(
        el('span', { class: 'ai-who' }, el('i', { class: 'ai-dot ' + a.kind }), a.name, label ? el('small', {}, label) : null),
        el('span', {}, a.lines.toLocaleString()),
        el('span', {}, fmtTenths(shares[i])),
        bar(ap, a.kind),
      )
    })
    body.append(
      el('h4', {}, 'Who wrote CaretFlow'),
      el('div', { class: 'ai-hero' }, el('b', {}, s.total.toLocaleString()), el('span', {}, `lines of code and docs, ${fmtTenths(aiTenths)} of them written by AI models`)),
      tbl,
      el(
        'p',
        { class: 'about-note' },
        `Counted with git blame when this build was made (commit ${s.commit}, ${s.files} files). Each line is credited to the commit that last changed it: to the AI model named in that commit's "Co-Authored-By" line, otherwise to the person who made the commit. Blank lines, lock files and images are not counted.`,
      ),
    )
  } else body.append(el('p', { class: 'about-note' }, 'AI statistics are not available in this build.'))
  dialog({
    title: `CaretFlow ${APP_VERSION}`,
    body,
    wide: true,
    buttons: [{ label: 'Close', value: true, primary: true, cancel: true }],
    onMount: (box) => {
      box.classList.add('about-dialog')
      box.prepend(el('img', { class: 'about-logo', src: appIcon, alt: '' }))
    },
  })
}

// ── updates (lazy, see updater.js). Automatic checks only after the user agreed once.
/** An update found by an automatic check, announced in the bar; true when the user wants to see it. */
async function announceUpdate(version) {
  if (!$('#notice').hidden) return false // offered again at the next check
  const r = await askInBar('update', `CaretFlow ${version} is available. You have ${APP_VERSION}.`, [
    { label: 'Later', value: false },
    { label: 'Show Update…', value: true },
  ])
  return r === true
}

async function checkUpdates(manual) {
  if (manual) closeBar('update') // its dialog comes up now
  // Android: a new APK on GitHub, installed by Android itself
  if (IS_ANDROID) return (await import('./android.js')).checkForUpdates({ manual, announce: announceUpdate })
  const { checkForUpdates } = await import('./updater.js')
  const ctx = { el, dialog, toast, settings, saveSettings, confirmDiscard, openUrl, announce: announceUpdate, version: APP_VERSION }
  return checkForUpdates(ctx, { manual })
}

function noteUpdated() {
  if (!settings.updatedFrom) return
  // Folio was renamed to CaretFlow in 0.6.0
  const renamed = /^0\.[0-5]\./.test(settings.updatedFrom)
  if (settings.updatedFrom !== APP_VERSION) toast(renamed ? `Folio is now CaretFlow ${APP_VERSION}: same app, new name` : `CaretFlow was updated to ${APP_VERSION}`, renamed ? 6000 : 3500)
  settings.updatedFrom = ''
  saveSettings()
}

async function startupUpdateCheck() {
  if (import.meta.env.DEV) return
  if (!$('#modal').hidden) return // e.g. --about; ask next time
  if (settings.updateCheck === null) {
    if (!$('#notice').hidden) return // something about the document comes first; ask next time
    const r = await askInBar(
      'updateCheck',
      'Look on GitHub for a new version when CaretFlow starts? Only the version file is downloaded; nothing about you or your documents is sent. You can change this in Preferences.',
      [
        { label: 'No Thanks', value: false },
        { label: 'Check Automatically', value: true },
      ],
    )
    if (r === null) return // not answered
    settings.updateCheck = r
    saveSettings()
  }
  if (!settings.updateCheck) return
  autoCheck()
  // CaretFlow often stays open for days
  setInterval(autoCheck, 12 * 3600e3)
}

// every window is its own process: only one of them checks (and pops up) per half hour
function autoCheck() {
  if (!settings.updateCheck) return
  const last = +localStorage.getItem('caretflow.updateChecked') || 0
  if (Date.now() - last < 30 * 60e3) return
  try {
    localStorage.setItem('caretflow.updateChecked', String(Date.now()))
  } catch {}
  checkUpdates(false)
}

async function printDoc() {
  toast('Preparing…')
  const { toHtml, printHtml } = await import('./export.js')
  const title = S.path ? P.stem(S.path) : firstHeading() || 'Document'
  const out = await toHtml(currentText(), {
    nestedLists: settings.nestedLists,
    wrapCode: settings.wrapCode,
    title,
    docDir: S.path && !P.isUri(S.path) ? P.dirname(S.path) : '',
    resolveForView: IS_ANDROID ? P.fileUrl : convertFileSrc,
    imageExists: checkLocalImage,
    themeVars: themeVars(),
    dark: DARK_THEMES.includes(exportThemeName()),
    inlineKatex: true,
  })
  // Android's WebView has no window.print(): its own print dialog takes the page instead
  if (IS_ANDROID) return (await import('./android.js')).printHtml(out, title)
  await printHtml(out)
}

async function copyHtml() {
  const { toHtml } = await import('./export.js')
  const full = await toHtml(selectionMarkdown(), {
    themeVars: themeVars(),
    resolveForView: convertFileSrc,
    imageExists: checkLocalImage,
    docDir: S.path && !P.isUri(S.path) ? P.dirname(S.path) : '',
  })
  const body = /<body>([\s\S]*)<\/body>/.exec(full)[1]
  await navigator.clipboard.write([
    new ClipboardItem({ 'text/html': new Blob([body], { type: 'text/html' }), 'text/plain': new Blob([body], { type: 'text/plain' }) }),
  ])
  toast('Copied as HTML')
}

// ════════════════════════════════════════ view settings
// Word-style line numbers in the rendered view (View → Line Numbers → Every Fifth Line)
const wvLines = createLineNumbers($('#wysiwyg'), $('#scroller'))

function applySettings() {
  let t = settings.theme
  if (t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'ink' : 'paper'
  const custom = findCustomTheme(settings.customThemes, t)
  if (custom) t = baseTheme(custom)
  else if (!BUILT_IN_THEMES.some(([id]) => id === t)) t = 'paper' // a deleted custom theme
  html.dataset.theme = t
  applyCustomTheme(custom)
  applyMaterial(settings.material, materialSeed(), DARK_THEMES.includes(t))
  const st = html.style
  st.setProperty('--doc-size', settings.fontSize + 'px')
  st.setProperty('--doc-lh', settings.lineHeight)
  st.setProperty('--heading-space', settings.headingSpacing)
  st.setProperty('--doc-width', settings.width + 'px')
  st.setProperty('--sb-width', settings.sidebarWidth + 'px')
  if (settings.font === 'auto') st.removeProperty('--doc-font')
  else st.setProperty('--doc-font', { sans: 'var(--font-sans)', serif: 'var(--font-serif)', mono: 'var(--font-mono)' }[settings.font] || settings.font)
  document.body.classList.toggle('wide', settings.wide)
  document.body.classList.toggle('focus-mode', settings.focus)
  document.body.classList.toggle('no-sidebar', !settings.sidebar)
  document.body.classList.toggle('drawn-caret', settings.drawnCaret)
  document.body.classList.toggle('nested-lists', settings.nestedLists)
  document.body.classList.toggle('wrap-code', settings.wrapCode)
  document.body.classList.toggle('cf-hide-captions', !settings.showAltText)
  view()?.dispatch(view().state.tr) // show or hide the drawn caret
  $('#wysiwyg').spellcheck = false // CaretFlow checks spelling itself (writing.js)
  if (source) {
    source.setVim(settings.vim)
    source.setNumbers(lineNumberOpts())
  }
  document.body.classList.toggle('vim-on', settings.vim)
  wvLines.set(settings.fifthLineNumbers ? 5 : 0)
  wvLines.refresh() // font size, width, spacing … change where lines wrap
  companionSettingsChanged()
  discordP?.then((m) => m.refresh())
  let css = $('#custom-css')
  if (!css) document.head.append((css = el('style', { id: 'custom-css' })))
  css.textContent = settings.customCSS || ''
  updateFlags()
  saveSettings()
}

// Android 12+ wallpaper color (android_system_color), for the Material You style
let systemSeed = null
const materialSeed = () => (settings.materialSystem && systemSeed) || settings.materialSeed

/** Preferences → Appearance: the Material You seed color */
function materialColors() {
  const box = el('span', { class: 'm-seeds' })
  const draw = () => {
    box.innerHTML = ''
    if (systemSeed)
      box.append(
        el('button', { type: 'button', class: 'm-seed wall' + (settings.materialSystem ? ' on' : ''), title: 'Wallpaper colors', style: `--c:${systemSeed}`, onclick: () => pick(null) }),
      )
    for (const c of MATERIAL_SEEDS)
      box.append(el('button', { type: 'button', class: 'm-seed' + (!(settings.materialSystem && systemSeed) && settings.materialSeed === c ? ' on' : ''), title: c, style: `--c:${c}`, onclick: () => pick(c) }))
    const hex = el('input', { type: 'text', value: settings.materialSeed, spellcheck: 'false', maxlength: 7, class: 'm-hex', title: 'Any color as #rrggbb' })
    hex.onchange = () => /^#[0-9a-f]{6}$/i.test(hex.value.trim()) && pick(hex.value.trim().toLowerCase())
    box.append(hex)
  }
  const pick = (c) => {
    settings.materialSystem = !c
    if (c) settings.materialSeed = c
    applySettings()
    draw()
  }
  draw()
  return box
}

function updateFlags() {
  const f = $('#st-flags')
  f.innerHTML = ''
  if (settings.vim && S.mode === 'source' && S.vimMode)
    f.append(el('span', { class: 'vim-flag', title: 'Vim keybindings — :w save, :q close, :wq both, :pre back to WYSIWYG' }, `VIM · ${S.vimMode.toUpperCase()}`))
  else if (settings.vim) f.append(el('span', { title: 'Vim keybindings are active in source mode (Ctrl+/)', style: 'opacity:.6' }, 'VIM'))
  if (S.readonly) f.append(el('span', { title: 'Read-only (Ctrl+Shift+R)' }, 'Read-only'))
  if (settings.focus) f.append(el('span', { title: 'Focus mode (F8)' }, 'Focus'))
  if (settings.typewriter) f.append(el('span', { title: 'Typewriter mode (F9)' }, 'Typewriter'))
  if (settings.autoSave) f.append(el('span', { title: 'Auto-save is on' }, 'Auto-save'))
}

// ── custom themes (themes.js)
const themeHost = () => ({ el, dialog, customSelect, toast })
const activeCustom = () => findCustomTheme(settings.customThemes, settings.theme)

function customThemeMenu() {
  if (!settings.customThemes.length) return [{ label: 'None yet', enabled: () => false }]
  return settings.customThemes.map((t) => k(t.name, null, () => setTheme('custom:' + t.id), { checked: () => settings.theme === 'custom:' + t.id }))
}
/** A new theme, starting from the colors you see now. */
async function newCustomTheme() {
  const cur = activeCustom()
  const from = cur || (settings.theme === 'system' ? html.dataset.theme : settings.theme)
  const t = await editTheme(themeHost(), null, from)
  if (!t) return
  settings.customThemes = [...settings.customThemes, t]
  setTheme('custom:' + t.id)
}
async function editCustomTheme(id = activeCustom()?.id) {
  const old = settings.customThemes.find((t) => t.id === id)
  if (!old) return toast('Pick a custom theme first')
  const t = await editTheme(themeHost(), old)
  if (!t) return
  settings.customThemes = settings.customThemes.map((x) => (x.id === id ? t : x))
  setTheme('custom:' + t.id)
}
async function deleteCustomTheme(id) {
  const t = settings.customThemes.find((x) => x.id === id)
  if (!t) return
  const ok = await dialog({
    title: `Delete “${t.name}”?`,
    body: 'The theme is removed from CaretFlow. Your documents are not changed.',
    buttons: [
      { label: 'Cancel', value: false, cancel: true },
      { label: 'Delete', value: true, primary: true },
    ],
  })
  if (!ok) return
  settings.customThemes = settings.customThemes.filter((x) => x.id !== id)
  if (settings.theme === 'custom:' + id) setTheme(baseTheme(t))
  else saveSettings()
}

/** Preferences is a dialog itself: step out of it for the theme dialog, then come back. */
const fromPrefs = (fn, page = 'appearance') => async () => {
  closePrefs?.(true)
  await fn()
  openPrefs(page)
}
/** Preferences → Appearance: the theme choice and your custom themes. */
function themePrefs(row) {
  const selBox = el('span', {})
  const list = el('div', { class: 'ct-list' })
  const draw = () => {
    const opts = [['paper', 'Paper'], ['sepia', 'Sepia'], ['ink', 'Ink (dark)'], ['slate', 'Slate (dark)'], ...settings.customThemes.map((t) => ['custom:' + t.id, t.name]), ['system', 'Follow system']]
    selBox.replaceChildren(customSelect(opts, settings.theme, (v) => (setTheme(v), draw())))
    list.replaceChildren(
      ...settings.customThemes.map((t) =>
        el(
          'div',
          { class: 'ct-item' + (settings.theme === 'custom:' + t.id ? ' on' : '') },
          el('span', { class: 'ct-swatch', style: `--a:${t.colors.bg};--b:${t.colors.fg};--c:${t.colors.accent}`, title: 'Use this theme', onclick: () => (setTheme('custom:' + t.id), draw()) }),
          el('span', { class: 'ct-name' }, t.name),
          el('button', { type: 'button', onclick: fromPrefs(() => editCustomTheme(t.id)) }, 'Edit…'),
          el('button', { type: 'button', onclick: fromPrefs(() => deleteCustomTheme(t.id)) }, 'Delete'),
        ),
      ),
      el('button', { type: 'button', class: 'ct-new', onclick: fromPrefs(newCustomTheme) }, 'New Theme…'),
    )
  }
  draw()
  return [row('Theme', null, selBox), row('Custom themes', 'Your own colors. New themes start from the one you use now', list)]
}

function setTheme(t) {
  settings.theme = t
  applySettings()
  mermaidP = null
  // Re-render to refresh diagram colors
  if (S.mode === 'wysiwyg' && crepe && currentText().includes('```mermaid')) {
    const md = wysiwygText()
    const clean = !S.dirty
    const top = scroller.scrollTop
    createEditor(md).then(() => {
      S.baseline = clean ? crepe.getMarkdown() : null
      scroller.scrollTop = top
    })
  }
}

const WRITING_KEYS = ['spellcheck', 'wcGrammar', 'wcStyle', 'autocorrect']
const toggle = (k) => () => {
  settings[k] = !settings[k]
  applySettings()
  if (WRITING_KEYS.includes(k)) {
    writingSettingsChanged()
    toast({ spellcheck: 'Spelling & grammar check', wcGrammar: 'Grammar check', wcStyle: 'Style suggestions', autocorrect: 'AutoCorrect' }[k] + (settings[k] ? ' on' : ' off'))
  }
  const v = view()
  if (k === 'focus' && v) v.dispatch(v.state.tr.setMeta(findKey, {}))
  if (k === 'typewriter' || k === 'focus') toast(`${k === 'focus' ? 'Focus' : 'Typewriter'} mode ${settings[k] ? 'on' : 'off'}`)
}

async function toggleVim() {
  settings.vim = !settings.vim
  applySettings()
  if (settings.vim && S.mode !== 'source') {
    const r = await dialog({
      title: 'Vim keybindings on',
      body: 'Vim keys work in source-code mode (Ctrl+/). Switch to source mode now?\n\nTip: :w saves, :q closes, :wq does both, :pre returns to the rendered view.',
      buttons: [
        { label: 'Not now', value: false, cancel: true },
        { label: 'Switch to source mode', value: true, primary: true },
      ],
    })
    if (r) await enterSource()
  } else toast(settings.vim ? 'Vim keybindings on' : 'Vim keybindings off')
  if (inSource()) source.focus()
}

function zoom(d) {
  settings.fontSize = d === 0 ? 16 : Math.max(10, Math.min(32, settings.fontSize + d))
  applySettings()
  toast(`Font size ${settings.fontSize}px`, 900)
}

function setSidebar(show = !settings.sidebar) {
  settings.sidebar = show
  applySettings()
}
function setTab(tab) {
  settings.sidebarTab = tab
  for (const b of document.querySelectorAll('.sb-tabs button')) b.classList.toggle('active', b.dataset.tab === tab)
  for (const p of document.querySelectorAll('.sb-pane')) p.classList.toggle('active', p.id === 'sb-' + tab)
  saveSettings()
  if (tab === 'search') setTimeout(() => $('#search-input').focus(), 0)
  if (tab === 'cloud') loadCloud()
}
const showTab = (tab) => () => {
  if (settings.sidebar && settings.sidebarTab === tab && tab !== 'search') return setSidebar(false)
  setSidebar(true)
  setTab(tab)
}

// ════════════════════════════════════════ cloud sync (cloud.js, loaded once it is turned on)
let cloudP = null
function loadCloud() {
  cloudP ||= import('./cloud.js').then((m) => {
    m.initCloud({
      settings,
      saveSettings,
      el,
      toast,
      dialog,
      askInBar,
      closeBar,
      log,
      customSelect,
      showContextMenu,
      openFile,
      openPrefs,
      currentPath: () => S.path,
      currentRoot: () => S.root,
      showCloudTab: showTab('cloud'),
      cloudUiChanged: applyCloudUi,
      // a sync downloaded or removed this file
      fileChanged: (p) => {
        if (P.samePath(S.path, p)) checkExternal()
        if (S.root && P.isInside(p, S.root)) renderTree()
        quickCache = null
      },
    })
    m.statusButton($('#st-cloud'))
    m.renderPane($('#sb-cloud'))
    return m
  })
  return cloudP
}
function cloudSaved(path) {
  if (extOn('cloud') && settings.cloudEnabled) loadCloud().then((m) => m.noteSaved(path))
}
async function cloudSyncNow() {
  if (!settings.cloudEnabled) return openPrefs('cloud')
  ;(await loadCloud()).sync()
}
/** Show the Cloud tab and status-bar button only while Cloud Sync is on. */
function applyCloudUi() {
  const on = extOn('cloud') && settings.cloudEnabled
  $('#tab-cloud').hidden = !on
  $('#st-cloud').hidden = !on
  if (on) loadCloud().then((m) => m.start())
  else {
    cloudP?.then((m) => m.stop())
    if (settings.sidebarTab === 'cloud') setTab('files')
  }
}

/**
 * Updating from 0.7.0, which had no extensions: Cloud Sync stays installed if it was on; the typing
 * test doesn't (its personal bests stay saved). There used to be a notice about this; by now
 * everyone has seen it.
 */
function migrateExtensions() {
  if (FIRST_RUN || 'extensions' in SAVED) return
  settings.extensions = settings.cloudEnabled ? ['cloud'] : []
  saveSettings()
  applyExtensions()
}

// ════════════════════════════════════════ AI Writing Help (ai.js, loaded once installed and turned on)
let aiP = null
function loadAi() {
  aiP ||= import('./ai.js').then((m) => {
    m.initAi({
      settings,
      saveSettings,
      log,
      toast,
      el,
      dialog,
      customSelect,
      installed: () => extOn('ai'),
      openOptions: () => openPrefs('ai'),
      openDoc: (md) => (closePrefs?.(true), openBuiltin(md)),
      aiToggled: applyAi,
    })
    m.setOnChange(sourceChanged)
    registerSource(m.aiSource)
    return m
  })
  return aiP
}
/** Tools → AI commands: they need AI Writing Help turned on and set up. */
const aiCmd = (fn) => async () => {
  if (!settings.aiEnabled) {
    toast('Turn on AI writing help first (Preferences → AI)', 2600)
    return openPrefs('ai')
  }
  const m = await loadAi()
  const h = blockHelpers()
  if (h) fn(m, h)
}
/** Preferences → AI: built by ai.js, which loads the first time it's needed (no network). */
function aiPrefs(row) {
  const box = el('div', {}, el('p', { class: 'about-note' }, 'Loading…'))
  Promise.all([loadAi(), loadMcp()]).then(([m]) => box.replaceWith(m.prefsPage(row)))
  return box
}

// ════════════════════════════════════════ MCP (mcp.js + Rust mcp.rs, part of AI Writing Help)
let mcpP = null
function loadMcp() {
  mcpP ||= Promise.all([import('./mcp.js'), loadAi()]).then(([m, ai]) => {
    const blocks = () => blockHelpers()?.blocks() || []
    m.initMcp({
      settings,
      saveSettings,
      el,
      toast,
      showNotice,
      hideNotice,
      installed: () => extOn('ai'),
      onChange: sourceChanged,
      openGuide: () => ai.openSetupGuide(),
      doc: () => ({ path: S.path || null, title: S.path ? P.basename(S.path) : firstHeading() || 'Untitled', markdown: currentText(), selection: { text: selectedPlainText() } }),
      selection: () => {
        const h = blockHelpers()
        const i = h ? h.caretBlock() : -1
        return { text: selectedPlainText(), block: i >= 0 ? h.blocks()[i].text : '' }
      },
      writingIssues: currentIssues,
      currentPath: () => S.path || null,
      plainText: () => blocks().map((b) => b.text).join('\n'),
    })
    registerSource(m.mcpSource)
    ai.setMcpSection(m.prefsSection)
    return m
  })
  return mcpP
}
/** The MCP server runs while AI Writing Help is installed and MCP is turned on. */
function applyMcp() {
  if (extOn('ai') && settings.mcpEnabled) loadMcp().then((m) => m.startMcp())
  else mcpP?.then((m) => m.stopMcp())
}

/** AI findings appear or disappear with the extension and its on/off switch. */
function applyAi() {
  if (extOn('ai') && settings.aiEnabled) loadAi().then(() => sourceChanged())
  else if (aiP) aiP.then((m) => (m.stop(), sourceChanged()))
}

// ════════════════════════════════════════ Discord Status (discord.js, loaded once installed and turned on)
let discordP = null
const discordOn = () => !IS_ANDROID && extOn('discord') && settings.discordEnabled
function loadDiscord() {
  return (discordP ||= import('./discord.js'))
}
const discordHost = () => ({
  settings,
  version: APP_VERSION,
  doc: () => ({
    name: S.path ? P.basename(S.path) : null,
    words: S.words || 0,
    mode: S.mode === 'source' ? (settings.vim ? 'Source mode (Vim)' : 'Source mode') : '',
  }),
})
function applyDiscord() {
  if (discordOn()) loadDiscord().then((m) => m.startDiscord(discordHost()))
  else discordP?.then((m) => m.stopDiscord())
}
function toggleDiscord() {
  settings.discordEnabled = !settings.discordEnabled
  applyDiscord()
  saveSettings()
  toast(settings.discordEnabled ? 'Showing your status on Discord' : 'Discord status hidden')
}

/** Preferences → Discord: what the status shows, and whether CaretFlow reaches Discord. */
function discordPrefs(row, chk) {
  const state = el('p', { class: 'about-note' }, 'Not connected')
  const preview = el('div', {})
  loadDiscord().then((m) => {
    preview.replaceWith(m.previewCard(el, discordHost()))
    const show = () => (state.textContent = discordOn() ? m.statusText() : 'Off')
    show()
    // stops listening at the first change after Preferences closed
    const off = m.onStatus(() => (state.isConnected ? show() : off()))
  })
  const on = chk('discordEnabled')
  on.addEventListener('change', applyDiscord)
  const id = el('input', { type: 'text', class: 'fsel', value: settings.discordAppId, placeholder: 'CaretFlow’s', spellcheck: 'false', style: 'width:200px' })
  id.onchange = () => {
    settings.discordAppId = id.value.trim()
    saveSettings()
    discordP?.then((m) => m.refresh())
  }
  return el(
    'div',
    {},
    el('p', { class: 'about-note' }, 'CaretFlow tells the Discord app on this computer what to show on your profile. Nothing goes over the network from CaretFlow itself; Discord shows it to people who can see your activity.'),
    row('Show my status on Discord', 'Discord must be running on this computer, with “Share your detected activities” on in its Activity Privacy settings', on),
    state,
    preview,
    row('Show the file name', 'Off: “Writing a Markdown document”', chk('discordFileName')),
    row('Show the word count', null, chk('discordWords')),
    row('Show source mode and Vim', null, chk('discordMode')),
    row('Show how long I’ve been on this document', null, chk('discordElapsed')),
    row('Show a “Get CaretFlow” button', 'Lets others open the CaretFlow website from your profile', chk('discordButton')),
    row('Discord application ID', 'Only to use your own application from the Discord Developer Portal', id),
  )
}

// ════════════════════════════════════════ Advanced Grammar (ltlocal.js: LanguageTool on this computer)
let ltP = null
let ltMod = null
const ltLocalOn = () => !IS_ANDROID && extOn('ltlocal')
function loadLtLocal() {
  return (ltP ||= import('./ltlocal.js').then((m) => {
    m.initLtLocal({ settings, saveSettings, el, toast, customSelect, changed: () => writingSettingsChanged(true) })
    ltMod = m
    // the checker asked before this module was there: ask again, which starts the server
    if (settings.wcEngine === 'languagetool' && settings.ltServer === 'local') writingSettingsChanged()
    return m
  }))
}
function applyLtLocal() {
  if (!ltLocalOn()) {
    ltMod?.stop()
    if (settings.ltServer === 'local') {
      settings.ltServer = DEFAULTS.ltServer
      settings.wcEngine = 'harper'
    }
  }
  writingSettingsChanged()
}

/** After installing or removing an extension: shortcuts, tabs and background work follow. */
function applyExtensions() {
  applyKeybindings()
  applyLtLocal()
  applyDiscord()
  applyCloudUi()
  applyAi()
  applyMcp()
  if (!extOn('typing') && typingTestOpen()) ttMod.closeTypingTest()
  if (!extOn('diagram') && diagramOpen()) dgMod.closeDiagram(false)
  diagramButtons()
  saveSettings()
}

function applyReadonly() {
  crepe?.setReadonly(S.readonly)
  if (source) source.view.contentDOM.contentEditable = S.readonly ? 'false' : 'true'
  document.body.classList.toggle('readonly', S.readonly)
  updateFlags()
}
function toggleReadonly() {
  S.readonly = !S.readonly
  applyReadonly()
  toast(S.readonly ? 'Read-only' : 'Editing enabled')
}

async function toggleFullscreen() {
  await win.setFullscreen(!(await win.isFullscreen()))
}
let onTop = false
async function toggleOnTop() {
  onTop = !onTop
  await win.setAlwaysOnTop(onTop)
  toast(onTop ? 'Always on top' : 'Always on top off')
}
function toggleZen() {
  document.body.classList.toggle('app-zen')
}

// ── custom title bar: menus share one row with the window buttons (default on every OS).
//    The decorations themselves are chosen by Rust when the window is created.
const OS = IS_ANDROID ? 'android' : IS_LINUX ? 'linux' : /Windows/i.test(navigator.userAgent) ? 'windows' : 'mac'
// Fluent glyphs on Windows (Segoe Fluent Icons / MDL2), SVG elsewhere
const WIN_GLYPHS = { min: '', max: '', restore: '', close: '' }
function applyTitlebar() {
  document.body.classList.add('os-' + OS)
  const custom = !settings.nativeTitlebar
  document.body.classList.toggle('custom-titlebar', custom)
  if (OS === 'windows') {
    $('#wc-min').innerHTML = `<span class="glyph">${WIN_GLYPHS.min}</span>`
    $('#wc-close').innerHTML = `<span class="glyph">${WIN_GLYPHS.close}</span>`
  }
  if (custom) syncMaximized()
}
async function syncMaximized() {
  const max = await win.isMaximized().catch(() => false)
  document.body.classList.toggle('maximized', max)
  $('#wc-max').title = max ? 'Restore' : 'Maximize'
  if (OS === 'windows') $('#wc-max').innerHTML = `<span class="glyph">${max ? WIN_GLYPHS.restore : WIN_GLYPHS.max}</span>`
  else
    $('#wc-max').innerHTML = max
      ? '<svg viewBox="0 0 10 10"><rect x="1.5" y="3" width="5.5" height="5.5" rx="1"/><path d="M3.5 3V2.2a.7.7 0 0 1 .7-.7h3.6a.7.7 0 0 1 .7.7v3.6a.7.7 0 0 1-.7.7H7"/></svg>'
      : '<svg viewBox="0 0 10 10"><rect x="1.5" y="1.5" width="7" height="7" rx="1"/></svg>'
}
function wireTitlebar() {
  $('#wc-min').onclick = () => win.minimize()
  $('#wc-max').onclick = () => win.toggleMaximize()
  $('#wc-close').onclick = () => win.close()
  for (const b of document.querySelectorAll('#win-controls button')) b.onmousedown = (e) => e.preventDefault()
  for (const edge of document.querySelectorAll('#resize-edges div'))
    edge.onmousedown = (e) => {
      if (e.button !== 0) return
      e.preventDefault()
      win.startResizeDragging(edge.dataset.dir).catch((err) => log('resize failed:', err))
    }
  win.onResized(debounce(() => !settings.nativeTitlebar && syncMaximized(), 100))
}
async function toggleNativeTitlebar() {
  const native = !settings.nativeTitlebar
  await invoke('set_native_titlebar', { native })
  settings.nativeTitlebar = native
  saveSettings()
  if (OS === 'windows') {
    // Win32 can switch decorations on a live window
    await win.setDecorations(native).catch((e) => log('setDecorations failed:', e))
    applyTitlebar()
    return
  }
  // GTK can't reliably add decorations back to a mapped window (this used to leave the
  // window with no buttons at all), so the new title bar applies on restart.
  const r = await dialog({
    title: 'Restart to apply',
    body: `CaretFlow will use the ${native ? 'system' : 'CaretFlow'} title bar after a restart.`,
    buttons: [
      { label: 'Later', value: false, cancel: true },
      { label: 'Restart now', value: true, primary: true },
    ],
  })
  if (r && (await confirmDiscard())) {
    S.dirty = false
    await invoke('restart', { path: S.path })
  }
}

function updateTitle() {
  const name = S.path ? P.basename(S.path) : 'Untitled'
  // phones: the app bar has room for the file name only
  $('#tb-title').textContent = `${name}${S.dirty ? ' •' : ''}${IS_ANDROID ? '' : ' — CaretFlow'}`
  win.setTitle(`${name}${S.dirty ? ' •' : ''} — CaretFlow`).catch(() => {})
  discordP?.then((m) => m.refresh())
  const sp = $('#st-path')
  sp.textContent = (S.dirty ? '● ' : '') + (S.path || 'Untitled — not saved yet')
  sp.title = S.path && canReveal ? 'Click to reveal in Explorer' : ''
}

function focusEditor() {
  if (inSource()) source.focus()
  else view()?.focus()
}

// ════════════════════════════════════════ Diagram Editor (diagram.js, an extension)
let dgMod = null
const diagramOpen = () => !!dgMod?.isOpen()
const NEW_DIAGRAM = 'flowchart TD\n  A[Start] --> B[Next step]'

/** Edits the Mermaid block at the caret, or (with `code`, or outside one) a new diagram that is inserted on Done. */
async function editDiagram(code) {
  if (!extOn('diagram') || S.readonly) return
  const t = code == null ? diagramAtCaret() : null
  openDiagramEditor(t ? t.code : (code ?? NEW_DIAGRAM), !t, (c) => (t ? t.apply(c) : insertCodeBlock('mermaid', c)))
}

async function openDiagramEditor(code, isNew, onDone) {
  dgMod ||= await import('./diagram.js')
  closeMenus()
  const host = { el, isDark, mermaid: () => (mermaidP ||= import('mermaid').then((m) => m.default)), onClose: () => focusEditor() }
  dgMod.openDiagram(host, { code, isNew, onDone })
}

// the Mermaid block around the caret: its code and how to replace it
function diagramAtCaret() {
  if (inSource()) {
    const text = source.getText()
    const at = source.cursorOffset()
    for (const m of text.matchAll(/^(```|~~~)[ \t]*mermaid\b[^\n]*\n(?:([\s\S]*?)\n)?\1[ \t]*$/gm)) {
      if (at < m.index || at > m.index + m[0].length) continue
      const from = m.index + m[0].indexOf('\n') + 1
      const to = from + (m[2] ?? '').length
      const empty = m[2] == null
      return { code: m[2] ?? '', apply: (c) => source.view.dispatch({ changes: { from, to, insert: empty ? c + '\n' : c } }) }
    }
    return null
  }
  const v = view()
  if (!v) return null
  const sel = v.state.selection
  if (sel.node) return mermaidBlockAt(sel.from)
  const $f = sel.$from
  for (let d = $f.depth; d > 0; d--) if ($f.node(d).type.name === 'code_block') return mermaidBlockAt($f.before(d))
  return null
}

function mermaidBlockAt(pos) {
  const node = view()?.state.doc.nodeAt(pos)
  if (node?.type.name !== 'code_block' || (node.attrs.language || '').toLowerCase() !== 'mermaid') return null
  return {
    code: node.textContent,
    apply(code) {
      const v = view()
      const n = v?.state.doc.nodeAt(pos)
      if (n?.type.name !== 'code_block') return
      v.dispatch(v.state.tr.replaceWith(pos + 1, pos + n.nodeSize - 1, code ? v.state.schema.text(code) : []).scrollIntoView())
    },
  }
}

// the block a "Diagram" button or double-click belongs to
function editDiagramBlock(block) {
  const v = view()
  if (!v || !extOn('diagram') || S.readonly) return
  let at = null
  try {
    const p = v.posAtDOM(block, 0)
    at = [p, p - 1].map(mermaidBlockAt).find(Boolean)
  } catch {}
  if (at) openDiagramEditor(at.code, false, at.apply)
}

// a "Diagram" button on every Mermaid block in the rendered view while the extension is installed
/** Adds or removes the button of one code block (Milkdown draws its tools, so it can drop the button again). */
function diagramButton(b, on = extOn('diagram') && !S.readonly) {
  const tools = b.querySelector(':scope > .tools')
  if (!tools) return
  const mm = /^mermaid\b/i.test(tools.querySelector('.language-button')?.textContent.trim() || '')
  const btn = tools.querySelector('.cf-dg-btn')
  if (on && mm && !btn) {
    const nb = el('button', { type: 'button', class: 'cf-dg-btn', title: 'Edit in the Diagram Editor (Ctrl+Alt+D)', onmousedown: (e) => e.preventDefault() }, 'Diagram')
    nb.addEventListener('click', (e) => {
      e.stopPropagation()
      editDiagramBlock(b)
    })
    tools.insertBefore(nb, tools.querySelector('.tools-button-group'))
  } else if (btn && !(on && mm)) btn.remove()
}
/** Every code block: when the extension is installed or removed, or read-only mode changes. */
function diagramButtons() {
  const on = extOn('diagram') && !S.readonly
  for (const b of document.querySelectorAll('#wysiwyg .milkdown-code-block')) diagramButton(b, on)
}
function watchDiagramButtons(root) {
  // only the code blocks an edit touched: looking at all of them after every keystroke made typing
  // lag in a long document with many code blocks
  let touched = new Set()
  let queued = false
  new MutationObserver((muts) => {
    if (!extOn('diagram')) return
    for (const m of muts) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement
      const b = t?.closest('.milkdown-code-block')
      if (b) touched.add(b)
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1 || b) continue
        if (n.matches('.milkdown-code-block')) touched.add(n)
        else if (n.firstElementChild) for (const c of n.querySelectorAll('.milkdown-code-block')) touched.add(c)
      }
    }
    if (queued || !touched.size) return
    queued = true
    requestAnimationFrame(() => {
      queued = false
      const blocks = touched
      touched = new Set()
      for (const b of blocks) if (b.isConnected) diagramButton(b)
    })
  }).observe(root, { childList: true, subtree: true, characterData: true })
  // double-clicking a drawn diagram opens it too
  root.addEventListener('dblclick', (e) => {
    const b = e.target.closest?.('.milkdown-code-block')
    if (b && e.target.closest('.preview-panel') && b.querySelector('.cf-dg-btn')) editDiagramBlock(b)
  })
}

// ════════════════════════════════════════ typing test & companions
let ttMod = null
const typingTestOpen = () => !!ttMod?.isOpen()
async function typingTest() {
  if (!extOn('typing')) return
  ttMod ||= await import('./typingtest.js')
  if (ttMod.isOpen()) return ttMod.closeTypingTest()
  closeMenus()
  ttMod.openTypingTest({ el, docText: () => currentText(), onKey: companionKey, onClose: () => focusEditor() })
}

/** Keystrokes that count as writing (for the WPM meter and the cat). */
function isTypingKey(e) {
  if (S.readonly || !e.target.closest?.('.ProseMirror, .cm-content')) return false
  if (S.mode === 'source' && settings.vim && source?.vimNormal()) return false
  return true
}

/** Your own cat: the editor (catmaker.js, lazy). Saving picks it and shows the cat. */
async function makeCat() {
  const { editCat } = await import('./catmaker.js')
  const start = settings.catStyle === 'custom' ? null : settings.catStyle
  const c = await editCat({ el, dialog, customSelect }, settings.customCat, start)
  if (!c) return false
  settings.customCat = c
  setCatStyle('custom')
  return true
}
/** Picking a style also shows the cat: you want to see the one you picked. */
function setCatStyle(id) {
  if (id === 'custom' && !settings.customCat) return makeCat() // nothing made yet
  settings.catStyle = id
  settings.bongo = true
  applySettings()
}
function catStylePicker() {
  const box = el('span', { class: 'cat-styles' })
  // the cat editor is a dialog, like Preferences: step out of Preferences and come back
  const maker = async () => {
    closePrefs?.(true)
    await makeCat()
    openPrefs('typing')
  }
  const draw = () => {
    box.replaceChildren(
      ...CAT_STYLES.map(([id, label]) =>
        el(
          'button',
          {
            type: 'button',
            class: 'cat-style' + (settings.catStyle === id ? ' on' : ''),
            title: label,
            'aria-label': label,
            onclick: () => (id === 'custom' && !settings.customCat ? maker() : (setCatStyle(id), draw())),
          },
          catPreview(id, 56),
          el('small', {}, label),
        ),
      ),
      el('button', { type: 'button', class: 'cat-style cat-make', title: 'Make your own cat', onclick: maker }, el('span', { class: 'cat-make-icon' }, '✎'), el('small', {}, settings.customCat ? 'Edit Your Own…' : 'Make Your Own…')),
    )
  }
  draw()
  return box
}

// ════════════════════════════════════════ preferences
function setImageStore(id) {
  settings.imageStore = id
  saveSettings()
  // a custom folder needs a name: Preferences opens where it is typed
  if (id === 'custom' && settings.imageDir === DEFAULTS.imageDir) openPrefs('editing')
}

/** Preferences → Editing: where pasted and dropped images go. */
function imagePrefs(row, chk) {
  const folder = el('input', { type: 'text', value: settings.imageDir, spellcheck: 'false', placeholder: 'images or ${filename}-images', style: 'width:180px' })
  folder.onchange = () => {
    settings.imageDir = folder.value.trim() || DEFAULTS.imageDir
    saveSettings()
  }
  const folderRow = row('Custom folder', 'Next to the document, or a full path. ${filename} is the document’s name. Pasted images go here under “Keep the original path” too', folder)
  const show = () => (folderRow.hidden = !['custom', 'original'].includes(settings.imageStore))
  const store = customSelect(IMAGE_STORE, settings.imageStore, (v) => {
    settings.imageStore = v
    saveSettings()
    show()
  })
  show()
  return [
    row('When adding images', 'What happens to an image you paste, drop or insert. Untitled documents embed images until they are saved', store),
    folderRow,
    row('Copy images from the document’s folder too', 'Off: an image already next to the document is linked where it is', chk('imageCopyAll')),
    row('Start relative paths with ./', 'Write ./assets/image.png instead of assets/image.png', chk('imageDotSlash')),
  ]
}

function openPrefs(section) {
  const row = (label, hint, control) => el('div', { class: 'pref-row' }, el('label', {}, label, hint ? el('small', {}, hint) : null), control)
  const sel = (key, opts, onChange) =>
    customSelect(opts, settings[key], (v) => {
      settings[key] = v
      onChange ? onChange(v) : applySettings()
    })
  const chk = (key) => {
    const c = el('input', { type: 'checkbox', checked: settings[key] })
    c.onchange = () => {
      settings[key] = c.checked
      applySettings()
      if (WRITING_KEYS.includes(key) || key.startsWith('wc')) writingSettingsChanged()
    }
    return c
  }
  const num = (key, min, max, step, unit) => {
    const wrap = el('span', {})
    const out = el('span', { style: 'min-width:48px;display:inline-block;text-align:right;color:var(--muted)' })
    const r = el('input', { type: 'range', min, max, step, value: settings[key] })
    const show = () => {
      out.textContent = settings[key] + unit
      r.style.setProperty('--fill', ((settings[key] - min) / (max - min)) * 100 + '%')
    }
    r.oninput = () => {
      settings[key] = +r.value
      show()
      applySettings()
    }
    show()
    wrap.append(r, out)
    return wrap
  }
  const css = el('textarea', { class: 'pref-css', spellcheck: 'false', placeholder: '/* Custom CSS, e.g. */\n#wysiwyg .ProseMirror h1 { color: tomato; }' })
  css.value = settings.customCSS
  css.oninput = debounce(() => {
    settings.customCSS = css.value
    applySettings()
  }, 300)

  const titlebar = el('input', { type: 'checkbox', checked: settings.nativeTitlebar })
  titlebar.onchange = () => titlebar.checked !== settings.nativeTitlebar && toggleNativeTitlebar()

  const PAGES = [
    ['general', 'General', [
      el('p', { class: 'about-note ext-hint' }, 'More features (Cloud Sync, AI writing help, a typing test): ', el('button', { type: 'button', class: 'wc-link', onclick: () => show('extensions') }, 'Extensions…')),
      row('Reopen last file on startup', null, chk('reopenLast')),
      row('Check for updates automatically', 'On startup, ask GitHub whether a new version is out. Only the version file is downloaded; nothing is sent', chk('updateCheck')),
      IS_ANDROID ? null : row('Use system title bar', 'Off = CaretFlow draws its own title bar matching the theme', titlebar),
    ]],
    ['extensions', 'Extensions', [extensionsPage()]],
    ['appearance', 'Appearance', [
      ...themePrefs(row),
      row('Material You style', 'Rounded shapes and colors made from one color, in the light or dark of the theme above', chk('material')),
      row('Material color', systemSeed ? 'The first one follows your wallpaper' : null, materialColors()),
      row('Document font', null, sel('font', [['auto', 'Theme default'], ['sans', 'Sans-serif'], ['serif', 'Serif'], ['mono', 'Monospace']])),
      row('Font size', 'Ctrl+Shift+= / Ctrl+Shift+-', num('fontSize', 11, 28, 1, 'px')),
      row('Line height', null, num('lineHeight', 1.3, 2.2, 0.05, '')),
      row('Heading spacing', 'Space above and below headings, also in exports', num('headingSpacing', 0.5, 2, 0.1, '×')),
      row('Content width', null, num('width', 560, 1400, 20, 'px')),
      row('Full-width content', 'Ignore the width above', chk('wide')),
    ]],
    ['editing', 'Editing', [
      row('Auto-save', 'Save automatically a moment after you stop typing', chk('autoSave')),
      row('Open files read-only', 'Reader mode — toggle with Ctrl+Shift+R', chk('readonlyDefault')),
      ...imagePrefs(row, chk),
      row('Style sub-points differently', 'Nested list items get hollow or square bullets, numbers in a softer color and slightly smaller text', chk('nestedLists')),
      row('Show image alt text', 'The caption under each image (its alt text). Off: shown only while you edit it, from the image’s caption button or right-click', chk('showAltText')),
      row('Wrap long code lines', 'Lines in code blocks continue on the next line instead of scrolling sideways, also in exports (Alt+Z)', chk('wrapCode')),
      row('Draw the text cursor', 'CaretFlow draws the blinking cursor itself instead of the system. On by default on Linux, where the system cursor can leave copies behind', chk('drawnCaret')),
    ]],
    ['source', 'Source & Vim', [
      row('Open files in source mode', 'Show raw Markdown instead of the rendered view when opening (Ctrl+/ switches)', chk('startInSource')),
      row('Vim keybindings', 'Normal/insert/visual modes and :w :q :wq in source mode. CaretFlow starts in source mode again if you quit there', chk('vim')),
      row('Line numbers in Vim mode', null, chk('vimLineNumbers')),
      row('Relative line numbers', 'In Vim mode: count from the cursor’s line, like :set relativenumber', chk('relativeLineNumbers')),
      row('Number every fifth line', 'Like Word: in the rendered view, and in source mode without Vim', chk('fifthLineNumbers')),
    ]],
    ['keys', 'Keyboard', [keyboardPrefs()]],
    ['menus', 'Menus', menuPrefs(row)],
    ['writing', 'Writing', [writingPrefs(row, chk, sel)]],
    extOn('ai') ? ['ai', 'AI', [aiPrefs(row)]] : null,
    ['typing', 'Typing', [
      row('Show typing speed (WPM)', 'Words per minute over the last 10 seconds, in the status bar', chk('wpm')),
      row('Typing cat', 'A cat in the corner that taps along while you type', chk('bongo')),
      row('Cat style', null, catStylePicker()),
    ]],
    extOn('cloud') ? ['cloud', 'Cloud Sync', [cloudPrefs(row)]] : null,
    extOn('discord') && !IS_ANDROID ? ['discord', 'Discord', [discordPrefs(row, chk)]] : null,
    ltLocalOn() ? ['ltlocal', 'Advanced Grammar', [ltLocalPrefs(row, chk)]] : null,
    ['export', 'Export', [
      row('Export / PDF theme', 'Colors used for Print / Export PDF and HTML export', sel('exportTheme', [['paper', 'Paper (light)'], ['sepia', 'Sepia'], ['current', 'Same as editor']], () => saveSettings())),
    ]],
    ['css', 'Custom CSS', [el('p', { class: 'about-note' }, 'Applied on top of the theme while you type.'), css]],
  ]

  // a list of categories on the left, one page at a time on the right
  const nav = el('div', { class: 'prefs-nav' })
  const pages = el('div', { class: 'prefs-pages' })
  const tabs = {}
  const show = (id) => {
    if (!tabs[id]) id = 'general'
    if (search.value) clearSearch()
    for (const [k, t] of Object.entries(tabs)) {
      t.btn.classList.toggle('on', k === id)
      t.page.hidden = k !== id
    }
    shown = id
    pages.scrollTop = 0
    try {
      localStorage.setItem('caretflow.prefsPage', id)
    } catch {}
  }
  // Search: every page with a hit shows at once, with only the rows that match
  const search = el('input', { type: 'search', class: 'prefs-search', placeholder: 'Search settings', spellcheck: 'false', 'aria-label': 'Search settings' })
  const none = el('p', { class: 'about-note prefs-none', hidden: true }, 'No settings match.')
  let shown = 'general' // the page to return to when the search is cleared
  const clearSearch = () => {
    search.value = ''
    filter()
  }
  const filter = () => {
    const q = search.value.trim().toLowerCase()
    pages.classList.toggle('searching', !!q)
    nav.classList.toggle('searching', !!q)
    for (const x of pages.querySelectorAll('.cf-miss')) x.classList.remove('cf-miss')
    // Keyboard has a filter of its own over its commands: the search types into it
    for (const kb of pages.querySelectorAll('.kb-filter')) {
      kb.value = q
      kb.dispatchEvent(new Event('input'))
    }
    if (!q) {
      none.hidden = true
      for (const [k, t] of Object.entries(tabs)) t.page.hidden = k !== shown
      return
    }
    const words = q.split(/\s+/)
    const hit = (text) => words.every((w) => text.toLowerCase().includes(w))
    let any = false
    for (const [, t] of Object.entries(tabs)) {
      const title = t.btn.textContent
      const rows = [...t.page.querySelectorAll('.pref-row')].filter((r) => hit(title + ' ' + r.textContent))
      const kb = t.page.querySelector('.kb-filter')
      const found = rows.length > 0 || (kb ? hit(title) || !!t.page.querySelector('.kb-row') : hit(title + ' ' + t.page.textContent))
      // only the matching rows: hide what holds none of them (notes, subheadings, other rows)
      if (rows.length && !hit(title)) {
        const keep = (x) => rows.some((r) => r === x || x.contains(r) || r.contains(x))
        for (const x of t.page.querySelectorAll(':scope > *:not(h4), :scope > * *')) if (!keep(x)) x.classList.add('cf-miss')
      }
      t.page.hidden = !found
      t.btn.classList.toggle('hit', found)
      any ||= found
    }
    none.hidden = any
    pages.scrollTop = 0
  }
  search.addEventListener('input', filter)
  // the dialog takes Enter and Escape before the field sees them (a capture handler on document);
  // this one on window runs first: Escape empties the search before it closes Preferences, Enter
  // stays in the field
  const searchKeys = (e) => {
    if (e.target !== search) return
    if (e.key === 'Escape' && search.value) {
      e.preventDefault()
      e.stopImmediatePropagation()
      clearSearch()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  }
  window.addEventListener('keydown', searchKeys, true)
  nav.append(search)
  pages.append(none)

  for (const [id, label, rows] of PAGES.filter(Boolean)) {
    const btn = el('button', { type: 'button', onclick: () => show(id) }, label)
    const page = el('div', { class: 'prefs-page' }, el('h4', {}, label), ...rows)
    tabs[id] = { btn, page }
    nav.append(btn)
    pages.append(page)
  }
  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    if (e.target === search) return
    const ids = Object.keys(tabs)
    const cur = ids.indexOf(shown)
    const next = ids[(cur + (e.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length]
    show(next)
    tabs[next].btn.focus()
  })
  let last = 'general'
  try {
    last = localStorage.getItem('caretflow.prefsPage') || last
  } catch {}
  show(section || last)

  let mine = null
  dialog({
    title: 'Preferences',
    body: el('div', { class: 'prefs' }, nav, pages),
    wide: true,
    buttons: [{ label: 'Done', value: true, primary: true, cancel: true }],
    onMount: (box, done) => {
      box.classList.add('prefs-dialog')
      closePrefs = mine = done
      // type to search right away (not on Android, where focusing pops up the keyboard)
      if (!IS_ANDROID) setTimeout(() => search.focus())
    },
    // only forget the window if it is still this one: after Install/Remove a new one has taken its
    // place by the time this runs, and forgetting that one opened a second window beside it
  }).then(() => {
    window.removeEventListener('keydown', searchKeys, true)
    closePrefs === mine && (closePrefs = null)
  })
}
let closePrefs = null
/** Rebuild Preferences on the same page (an extension added or removed a page). */
function reopenPrefs(section) {
  closePrefs?.(true)
  openPrefs(section)
}

// ════════════════════════════════════════ Preferences → Extensions
let extDetail = null // id shown in the detail view, kept across the rebuild after Install/Remove
function extensionsPage() {
  const box = el('div', { class: 'ext-page' })
  const icon = (x) => {
    const i = el('span', { class: 'ext-icon' })
    i.innerHTML = x.icon // our own SVG from extensions.js
    return i
  }
  const button = (x) => {
    const on = extOn(x.id)
    return el('button', { type: 'button', class: 'ext-act' + (on ? '' : ' primary'), onclick: (e) => (e.stopPropagation(), toggleExtension(x)) }, on ? 'Remove' : 'Install')
  }
  const grid = () => {
    box.innerHTML = ''
    box.append(el('p', { class: 'about-note' }, 'Optional features. They come with CaretFlow, so installing needs no download; until then they stay out of your menus and never load.'))
    const g = el('div', { class: 'ext-grid' })
    for (const x of EXTENSIONS) {
      if (IS_ANDROID && x.desktop) continue // needs a program Android can't reach (the Discord app's local IPC)
      const card = el(
        'div',
        { class: 'ext-card' + (extOn(x.id) ? ' on' : ''), tabindex: '0', onclick: () => detail(x), onkeydown: (e) => e.key === 'Enter' && e.target === card && detail(x) },
        el('div', { class: 'ext-top' }, icon(x), extOn(x.id) ? el('span', { class: 'ext-badge' }, 'Installed') : null),
        el('div', { class: 'ext-name' }, x.name),
        el('p', { class: 'ext-tag' }, x.tagline),
        button(x),
      )
      g.append(card)
    }
    box.append(g)
  }
  const detail = (x) => {
    extDetail = x.id
    box.innerHTML = ''
    let i = 0
    const img = el('img', { src: x.shots[0], alt: `${x.name} screenshot` })
    const dots = el('div', { class: 'ext-dots' })
    const go = (n) => {
      i = (n + x.shots.length) % x.shots.length
      img.src = x.shots[i]
      dots.querySelectorAll('button').forEach((d, k) => d.classList.toggle('on', k === i))
    }
    x.shots.forEach((_, k) => dots.append(el('button', { type: 'button', class: k ? '' : 'on', title: `Screenshot ${k + 1}`, onclick: () => go(k) })))
    const shots = el(
      'div',
      { class: 'ext-shots', tabindex: '0', onkeydown: (e) => (e.key === 'ArrowLeft' ? go(i - 1) : e.key === 'ArrowRight' ? go(i + 1) : null) },
      img,
      el('button', { type: 'button', class: 'ext-prev', title: 'Previous', onclick: () => go(i - 1) }, '‹'),
      el('button', { type: 'button', class: 'ext-next', title: 'Next', onclick: () => go(i + 1) }, '›'),
    )
    const after =
      extOn(x.id) &&
      {
        cloud: ['Open Cloud Sync settings', () => reopenPrefs('cloud')],
        ai: ['Open AI settings', () => reopenPrefs('ai')],
        typing: ['Start the typing test', () => (closePrefs?.(true), typingTest())],
        discord: ['Open Discord settings', () => reopenPrefs('discord')],
      }[x.id]
    box.append(
      el('button', { type: 'button', class: 'ext-back wc-link', onclick: () => ((extDetail = null), grid()) }, '← Back'),
      el('div', { class: 'ext-head' }, icon(x), el('div', {}, el('div', { class: 'ext-name' }, x.name), el('p', { class: 'ext-tag' }, x.tagline)), after ? el('button', { type: 'button', class: 'ext-after', onclick: after[1] }, after[0]) : '', button(x)),
      el('div', { class: 'ext-detail' }, shots, dots),
      el('p', { class: 'ext-desc' }, x.description),
      el('h5', {}, 'What it adds'),
      el('ul', { class: 'ext-adds' }, ...x.adds.map((a) => el('li', {}, a))),
      el('h5', {}, 'Network'),
      el('p', { class: 'ext-net' }, x.network),
    )
  }
  const x = EXTENSIONS.find((e) => e.id === extDetail)
  x ? detail(x) : grid()
  return box
}

/** Install or remove an extension from the Extensions page. */
async function toggleExtension(x) {
  const on = extOn(x.id)
  const busy = { cloud: () => settings.cloudEnabled, ai: () => settings.aiEnabled || settings.mcpEnabled, typing: () => typingTestOpen() }[x.id]?.()
  if (on && busy) {
    const what = {
      cloud: 'Sync stops; your files stay where they are.',
      ai: 'AI checking and the MCP server stop.',
      typing: 'The open typing test closes.',
    }[x.id]
    // the confirm takes Preferences' place in the modal; Preferences comes back afterwards
    closePrefs?.(true)
    const ok = await dialog({
      title: `Remove ${x.name}?`,
      body: `${what} Install it again any time; its settings are kept.`,
      buttons: [
        { label: 'Cancel', value: false, cancel: true },
        { label: 'Remove', value: true, primary: true },
      ],
    })
    if (!ok) return openPrefs('extensions')
  }
  setInstalled(settings, x.id, !on)
  applyExtensions()
  toast(on ? `${x.name} removed` : `${x.name} installed`)
  reopenPrefs('extensions')
}

/** Preferences → Cloud Sync: built by cloud.js, which loads the first time the page is needed. */
function cloudPrefs(row) {
  const box = el('div', {}, el('p', { class: 'about-note' }, 'Loading…'))
  // loading it does nothing on the network: sync only starts once it is turned on and set up
  loadCloud().then((m) => box.replaceWith(m.prefsPage(row)))
  return box
}

/** The template names for Preferences → Menus; the list itself loads with the editor. */
const TEMPLATE_NAMES = [['minimal', 'Minimal'], ['writer', 'Writer'], ['academic', 'Student & Academic'], ['developer', 'Developer & Technical Writer'], ['notes', 'Note-taker']]
function templatePicker() {
  return customSelect([['', 'Choose…'], ...TEMPLATE_NAMES], '', (id) => id && fromPrefs(() => customizeMenus(id), 'menus')())
}

/** Preferences → Menus: the button to the menu editor, and the way back to the default menus. */
function menuPrefs(row) {
  const custom = !!settings.menuLayout
  const note = el('span', {}, custom ? 'You use your own menus.' : 'You use the default menus.')
  const reset = el('button', { type: 'button', class: 'fsel', disabled: !custom }, 'Reset to Default')
  reset.onclick = () => {
    resetMenus()
    reset.disabled = true
    note.textContent = 'You use the default menus.'
  }
  return [
    el('p', { class: 'about-note' }, 'Drag commands into the menus and out of them, make your own menus and submenus, rename and reorder them. Commands that are in no menu still work with their shortcut and from the command palette (F1).'),
    row('Menu bar', note, el('span', { class: 'me-pref-btns' }, el('button', { type: 'button', class: 'fsel', onclick: fromPrefs(() => customizeMenus(), 'menus') }, 'Customize Menus…'), reset)),
    row('Start from a template', 'Menus made for a kind of work. It opens in the editor, where you can change it before saving', templatePicker()),
  ]
}

/** Preferences → Keyboard: every menu command with its shortcut; click one and press new keys. */
function keyboardPrefs() {
  const kb = () => (settings.keybindings ||= {})
  const filter = el('input', { type: 'search', class: 'kb-filter', placeholder: 'Filter commands or keys…', spellcheck: 'false' })
  const list = el('div', { class: 'kb-list' })
  const resetAll = el('button', { type: 'button', class: 'fsel' }, 'Reset all')
  let recording = null // { a, btn, stop }

  const set = (a, keys) => {
    if (keys === a.defaultKeys) delete kb()[a.id]
    else kb()[a.id] = keys || ''
  }
  const changed = () => {
    applyKeybindings()
    saveSettings()
    draw()
  }
  const assign = (a, keys) => {
    // a shortcut does one thing: whatever had it loses it (the same command in two menus may share it)
    const other = keys && ACTIONS.find((o) => o !== a && o.fn !== a.fn && o.keys && canon(o.keys) === keys)
    if (other) {
      set(other, '')
      toast(`${keys} was the shortcut for ${other.group} › ${other.label}, which now has none`, 4500)
    }
    set(a, keys)
    changed()
  }
  const record = (a, btn) => {
    recording?.stop()
    btn.classList.add('recording')
    btn.textContent = 'Press keys…'
    const onKey = (e) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) return stop(true)
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        stop()
        return assign(a, '')
      }
      const combo = recordCombo(e)
      if (!combo) return
      // a plain letter, digit or editing key would steal it from typing
      if (/^(Shift\+)?(.|Enter|Tab|Arrow\w+|Home|End|Page\w+)$/.test(combo)) {
        btn.textContent = 'Add Ctrl or Alt…'
        return
      }
      stop()
      assign(a, combo)
    }
    const stop = (redraw) => {
      window.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown, true)
      recording = null
      if (redraw) draw()
    }
    const onDown = (e) => e.target !== btn && stop(true)
    // window capture runs before the dialog's own Esc/Enter handling (on document)
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown, true)
    recording = { a, btn, stop }
  }

  const draw = () => {
    recording?.stop()
    const q = filter.value.trim().toLowerCase()
    const rows = []
    let group = null
    for (const a of ACTIONS) {
      if (!extOn(a.ext)) continue
      if (q && !`${a.group} ${a.label} ${a.keys || ''}`.toLowerCase().includes(q)) continue
      if (a.group !== group) rows.push(el('div', { class: 'kb-group' }, (group = a.group)))
      const custom = a.id in kb()
      const btn = el('button', { type: 'button', class: 'kb-keys' + (a.keys ? '' : ' none'), title: 'Click, then press the new shortcut. Backspace removes it, Esc cancels' }, a.keys || 'None')
      btn.onclick = () => record(a, btn)
      const reset = el('button', { type: 'button', class: 'kb-reset', title: `Back to ${a.defaultKeys || 'no shortcut'}`, hidden: !custom }, '↺')
      reset.onclick = () => {
        delete kb()[a.id]
        // the default may be in use by another command now
        const other = a.defaultKeys && ACTIONS.find((o) => o !== a && o.fn !== a.fn && o.keys && canon(o.keys) === canon(a.defaultKeys))
        if (other) set(other, '')
        changed()
      }
      rows.push(el('div', { class: 'kb-row' + (custom ? ' custom' : '') }, el('span', { class: 'kb-label' }, a.label), reset, btn))
    }
    if (!rows.length) rows.push(el('p', { class: 'about-note' }, 'No command matches.'))
    list.replaceChildren(...rows)
    resetAll.disabled = !Object.keys(kb()).length
  }
  filter.oninput = draw
  resetAll.onclick = () => {
    settings.keybindings = {}
    changed()
  }
  draw()
  return el(
    'div',
    { class: 'kb-prefs' },
    el('p', { class: 'about-note' }, 'Click a shortcut and press the keys you want. Backspace removes it, Esc cancels. Vim keys in source mode are not affected.'),
    el('div', { class: 'kb-top' }, filter, resetAll),
    list,
  )
}

function writingPrefs(row, chk, sel) {
  const changed = () => {
    saveSettings()
    writingSettingsChanged()
    showLt()
  }
  // the server: the free public one, LanguageTool on this computer (Docker, or the Advanced Grammar
  // extension), or any other address
  const PUBLIC = DEFAULTS.ltServer
  const DOCKER = 'http://localhost:8081'
  const presets = [
    [PUBLIC, 'Public server (languagetool.org)'],
    [DOCKER, 'On this computer (Docker, port 8081)'],
    ...(ltLocalOn() ? [['local', 'On this computer (Advanced Grammar)']] : []),
    ['custom', 'Other address…'],
  ]
  const preset = () => (presets.some(([v]) => v === settings.ltServer && v !== 'custom') ? settings.ltServer : 'custom')
  const server = el('input', { type: 'text', value: preset() === 'custom' ? settings.ltServer : '', placeholder: 'https://languagetool.example.com', spellcheck: 'false', style: 'width:220px' })
  server.onchange = () => {
    settings.ltServer = server.value.trim() || PUBLIC
    changed()
  }
  const serverPick = customSelect(presets, preset(), (v) => {
    if (v === 'custom') {
      customRow.hidden = false
      server.focus()
      return
    }
    settings.ltServer = v
    changed()
  })
  const customRow = row('Server address', 'Your text is sent here', server)
  // Premium: username plus API key (languagetool.org → Account → API); the key stays out of the settings file
  const user = el('input', { type: 'text', value: settings.ltUser, placeholder: 'you@example.com', spellcheck: 'false', style: 'width:220px' })
  user.onchange = () => {
    settings.ltUser = user.value.trim()
    saveSettings()
    writingSettingsChanged(true)
  }
  const key = el('input', { type: 'password', placeholder: 'Only with a Premium account', spellcheck: 'false', style: 'width:220px' })
  invoke('secret_get', { key: 'lt:apiKey' })
    .then((v) => v && (key.value = v))
    .catch(() => {})
  key.onchange = async () => {
    await invoke('secret_set', { key: 'lt:apiKey', value: key.value.trim() }).catch((e) => toast(String(e)))
    writingSettingsChanged(true)
  }
  const LT_LANGS = [
    ['auto', 'Detect automatically'],
    ['en-US', 'English (US)'],
    ['en-GB', 'English (UK)'],
    ['de-DE', 'German (Germany)'],
    ['de-AT', 'German (Austria)'],
    ['de-CH', 'German (Switzerland)'],
    ['fr', 'French'],
    ['es', 'Spanish'],
    ['it', 'Italian'],
    ['pt-PT', 'Portuguese (Portugal)'],
    ['pt-BR', 'Portuguese (Brazil)'],
    ['nl', 'Dutch'],
    ['pl-PL', 'Polish'],
    ['sv', 'Swedish'],
    ['da-DK', 'Danish'],
    ['uk-UA', 'Ukrainian'],
    ['ru-RU', 'Russian'],
    ['ca-ES', 'Catalan'],
  ]
  const ltRows = [
    row('Language', 'For LanguageTool', sel('ltLanguage', LT_LANGS, changed)),
    row('LanguageTool server', 'Your text is sent here. The free public server allows about 20 checks a minute; one on this computer has no limit (docs/LANGUAGETOOL.md)', serverPick),
    customRow,
    row('Premium username', 'Optional: the email address of your LanguageTool Premium account', user),
    row('Premium API key', 'Stored on this computer only, outside the editor’s storage', key),
  ]
  const harperRows = [row('English variant', null, sel('wcDialect', [['american', 'American'], ['british', 'British'], ['canadian', 'Canadian'], ['australian', 'Australian'], ['indian', 'Indian']], changed))]
  const showLt = () => {
    const lt = settings.wcEngine === 'languagetool'
    for (const r of ltRows) r.hidden = !lt
    for (const r of harperRows) r.hidden = lt
    customRow.hidden = !lt || preset() !== 'custom'
  }
  showLt()
  const rules = el('span', {})
  const drawRules = () => {
    rules.innerHTML = ''
    const n = (settings.wcDisabledRules || []).length
    rules.append(el('span', { style: 'color:var(--muted);margin-right:8px' }, n ? `${n} turned off` : 'All on'))
    if (n) {
      const b = el('button', { class: 'fsel' }, 'Turn all back on')
      b.onclick = () => {
        settings.wcDisabledRules = []
        changed()
        drawRules()
      }
      rules.append(b)
    }
  }
  drawRules()
  return el(
    'div',
    { 'data-section': 'writing' },
    row('Check spelling & grammar as you type', 'F7 reviews all issues, Alt+F7 jumps to the next one', chk('spellcheck')),
    row('Check grammar', 'Agreement, wrong words (their/there, could of), punctuation, repeated words', chk('wcGrammar')),
    row('Style suggestions', 'Wordiness, redundancy and readability hints', chk('wcStyle')),
    row(
      'Checker',
      'Harper runs on your computer and never sends text anywhere. LanguageTool supports German, French, Spanish and more',
      sel('wcEngine', [['harper', 'Harper (offline, English)'], ['languagetool', 'LanguageTool (online, 30+ languages)']], changed),
    ),
    ...harperRows,
    ...ltRows,
    row('Ignore words in UPPERCASE', null, chk('wcIgnoreUpper')),
    row('Ignore words with numbers', null, chk('wcIgnoreDigits')),
    row('Rules', 'Rules turned off from the right-click menu', rules),
    row('AutoCorrect while typing', 'Fixes common typos (teh → the, dont → don’t, i → I) in English. Backspace right after undoes it', chk('autocorrect')),
    row('Capitalize first letter of sentences', 'Part of AutoCorrect', chk('autoCapitalize')),
    el('div', { class: 'pref-sub' }, 'Custom dictionary', el('small', {}, `Words that are never marked as misspelled, one per line. A word in lowercase also allows “Word” and “WORD”. Per folder: a ${WORDS_FILE} file; per document: spellcheck-words in the front matter`)),
    dictionaryEditor(),
    el('div', { class: 'pref-sub' }, 'Other languages', el('small', {}, 'With Harper, paragraphs in other languages are checked with these dictionaries, offline. Downloaded once from cdn.jsdelivr.net')),
    row('Offer a dictionary for other languages', 'When a paragraph is in a language without one', chk('wcOfferDicts')),
    languagesEditor(),
  )
}

// ════════════════════════════════════════ menus & commands
const ACTIONS = []
const k = (label, keys, fn, opt = {}) => ({ label, keys, fn, ...opt })
const MENU = [
  {
    label: 'File',
    items: [
      k('New', 'Ctrl+N', newFile),
      k('New Window', 'Ctrl+Shift+N', () => invoke('new_window', { path: null })),
      k('New File in Folder…', null, () => createFileIn()),
      '-',
      k('Open…', 'Ctrl+O', openFileDialog),
      k('Quick Open…', 'Ctrl+P', () => quickOpen()),
      { label: 'Open Recent', sub: () => recentMenu() },
      k('Open Folder…', 'Ctrl+Shift+O', openFolderDialog),
      {
        label: 'When Opening Files',
        sub: [
          k('Open Files in Source Mode', null, toggle('startInSource'), { checked: () => settings.startInSource }),
          k('Open Files Read-only', null, toggle('readonlyDefault'), { checked: () => settings.readonlyDefault }),
          k('Reopen Last File on Startup', null, toggle('reopenLast'), { checked: () => settings.reopenLast }),
        ],
      },
      '-',
      k('Save', 'Ctrl+S', save),
      k('Save As…', 'Ctrl+Shift+S', saveAs),
      k('Auto-save', null, toggle('autoSave'), { checked: () => settings.autoSave }),
      k('Rename…', null, () => S.path && renameFile(S.path), { enabled: () => !!S.path }),
      k('Reload from Disk', null, reloadFromDisk, { enabled: () => !!S.path }),
      k('Close File', 'Ctrl+F4', closeFile, { enabled: () => !!S.path || S.dirty }),
      k('Sync Now', 'Ctrl+Alt+S', cloudSyncNow, { hint: 'Cloud Sync', ext: 'cloud' }),
      '-',
      k('Export as PDF…', 'Ctrl+Alt+E', exportPdfDialog),
      {
        // everything but PDF, the export most people want; the PDF theme is in the PDF dialog
        // and Preferences → Export
        label: 'Export as Other Format',
        sub: [
          k('Word (.docx)…', 'Ctrl+Alt+W', () => exportAs('docx')),
          k('HTML…', null, exportHtml),
          k('OpenDocument Text (.odt)…', null, () => exportAs('odt')),
          k('EPUB E-book (.epub)…', null, () => exportAs('epub')),
          k('LaTeX (.tex)…', null, () => exportAs('tex')),
          k('Plain Text (.txt)…', null, () => exportAs('txt')),
        ],
      },
      k('Page Preview', 'Ctrl+Alt+L', togglePagePreview, { checked: () => pagePreviewOpen() }),
      k('Print…', 'Ctrl+Alt+P', printDoc),
      k('Share…', null, () => import('./android.js').then((m) => m.shareDoc()), { android: true }),
      '-',
      k('Reveal in Explorer', null, () => S.path && revealItemInDir(S.path), { enabled: () => !!S.path }),
      k('Copy File Path', null, () => S.path && navigator.clipboard.writeText(S.path).then(() => toast('Path copied')), { enabled: () => !!S.path }),
      '-',
      k('Preferences…', 'Ctrl+,', openPrefs),
      k('Close Folder', null, closeFolder, { enabled: () => !!S.root }),
      k('Close Window', 'Ctrl+W', () => win.close()),
    ],
  },
  {
    label: 'Edit',
    items: [
      k('Undo', 'Ctrl+Z', undo, { native: true }),
      k('Redo', 'Ctrl+Y', redo, { native: true }),
      '-',
      k('Paste as Plain Text', 'Ctrl+Shift+V', () => pasteInto(currentEditTarget(), 'plain')),
      k('Paste as Markdown', 'Ctrl+Alt+Shift+V', () => pasteInto(currentEditTarget(), 'markdown')),
      '-',
      k('Copy as Markdown', 'Ctrl+Shift+C', copyMarkdown),
      k('Copy as HTML', null, copyHtml),
      '-',
      k('Find…', 'Ctrl+F', () => openFind(false)),
      k('Replace…', 'Ctrl+H', () => openFind(true)),
      k('Find Next', 'F3', () => findStep(1)),
      k('Find Previous', 'Shift+F3', () => findStep(-1)),
      k('Find in Folder…', 'Ctrl+Shift+F', () => {
        setSidebar(true)
        setTab('search')
        const s = selectedPlainText()
        if (s) {
          $('#search-input').value = s
          runFolderSearch()
        }
      }),
      '-',
      k('Read-only Mode', 'Ctrl+Shift+R', toggleReadonly, { checked: () => S.readonly }),
    ],
  },
  {
    // what kind of block the current paragraph is
    label: 'Paragraph',
    items: [
      ...[1, 2, 3, 4, 5, 6].map((n) => k(`Heading ${n}`, `Ctrl+${n}`, () => heading(n))),
      k('Paragraph', 'Ctrl+0', () => heading(0)),
      k('Promote Heading', 'Ctrl+=', () => headingStep(-1)),
      k('Demote Heading', 'Ctrl+-', () => headingStep(1)),
      '-',
      k('Ordered List', 'Ctrl+Shift+[', () => list('ol')),
      k('Bullet List', 'Ctrl+Shift+]', () => list('ul')),
      k('Task List', 'Ctrl+Shift+X', () => list('task')),
      '-',
      k('Quote', 'Ctrl+Shift+Q', blockquote),
      { label: 'Callout', sub: Object.entries(CALLOUTS).map(([kind, label]) => k(label, null, () => callout(kind))) },
    ],
  },
  {
    // new things placed at the cursor
    label: 'Insert',
    items: [
      k('Link', 'Ctrl+K', link),
      k('Image…', 'Ctrl+Shift+I', insertImageDialog),
      { label: 'When Adding Images', sub: IMAGE_STORE.map(([id, label]) => k(label.replace('‹file name›', 'File Name'), null, () => setImageStore(id), { checked: () => settings.imageStore === id })) },
      '-',
      k('Table', 'Ctrl+T', table),
      k('Code Block', 'Ctrl+Shift+K', () => codeBlock()),
      k('Math Block', 'Ctrl+Shift+M', mathBlock),
      k('Mermaid Diagram…', 'Ctrl+Shift+D', mermaidGallery),
      k('Edit Diagram…', 'Ctrl+Alt+D', () => editDiagram(), { ext: 'diagram' }),
      '-',
      k('Horizontal Rule', 'Ctrl+Shift+H', hr),
      k('Page Break', 'Ctrl+Enter', pageBreak),
      '-',
      k('Table of Contents', 'Ctrl+Alt+O', tableOfContents),
      k('Front Matter', 'Ctrl+Alt+F', frontMatter),
    ],
  },
  {
    label: 'Format',
    items: [
      k('Bold', 'Ctrl+B', mark(cmk.toggleStrongCommand, ['**'])),
      k('Italic', 'Ctrl+I', mark(cmk.toggleEmphasisCommand, ['*'])),
      k('Underline', 'Ctrl+U', mark(toggleUnderlineCommand, ['<u>', '</u>'])),
      k('Strikethrough', 'Alt+Shift+5', mark(gfm.toggleStrikethroughCommand, ['~~'])),
      '-',
      k('Inline Code', 'Ctrl+Shift+`', mark(cmk.toggleInlineCodeCommand, ['`'])),
      k('Inline Math', 'Ctrl+Shift+E', inlineMath),
      '-',
      {
        label: 'Image Size',
        sub: [
          ...IMAGE_ZOOMS.map((z) => k(`${z}%`, z === 100 ? 'Ctrl+Alt+0' : null, () => resizeImage(z), { enabled: hasImage, checked: () => imageZoom() === z })),
          '-',
          k('Zoom Image In', 'Ctrl+Alt+=', () => resizeImage((z) => stepZoom(z, 1)), { enabled: hasImage }),
          k('Zoom Image Out', 'Ctrl+Alt+-', () => resizeImage((z) => stepZoom(z, -1)), { enabled: hasImage }),
          k('Custom Image Size…', null, () => customImageSize(), { enabled: hasImage }),
        ],
      },
      '-',
      k('Clear Formatting', 'Ctrl+\\', clearFormat),
    ],
  },
  {
    label: 'View',
    items: [
      k('Source Code Mode', 'Ctrl+/', toggleSource, { checked: () => S.mode === 'source' }),
      k('Vim Keybindings', 'Ctrl+Alt+V', toggleVim, { checked: () => settings.vim, hint: 'Vim keys in source-code mode' }),
      {
        label: 'Line Numbers',
        sub: [
          k('In Vim Mode', null, toggle('vimLineNumbers'), { checked: () => settings.vimLineNumbers }),
          k('Relative (Vim Mode)', null, toggle('relativeLineNumbers'), { checked: () => settings.relativeLineNumbers }),
          k('Every Fifth Line', null, toggle('fifthLineNumbers'), { checked: () => settings.fifthLineNumbers, hint: 'Rendered view, and source mode without Vim' }),
        ],
      },
      '-',
      k('Sidebar', 'Ctrl+Shift+L', () => setSidebar(), { checked: () => settings.sidebar }),
      k('Outline', 'Ctrl+Shift+1', showTab('outline')),
      k('Files', 'Ctrl+Shift+2', showTab('files')),
      k('Search', 'Ctrl+Shift+3', showTab('search')),
      k('Cloud Files', 'Ctrl+Shift+4', () => (settings.cloudEnabled ? showTab('cloud')() : openPrefs('cloud')), { ext: 'cloud' }),
      '-',
      {
        label: 'Theme',
        sub: [
          ['paper', 'Paper'],
          ['sepia', 'Sepia'],
          ['ink', 'Ink'],
          ['slate', 'Slate'],
          ['system', 'Follow System'],
        ]
          .map(([id, l]) => k(l, null, () => setTheme(id), { checked: () => settings.theme === id }))
          .concat([
            '-',
            { label: 'Custom Themes', sub: () => customThemeMenu() },
            k('New Custom Theme…', null, () => newCustomTheme()),
            k('Edit Custom Theme…', null, () => editCustomTheme(), { enabled: () => !!findCustomTheme(settings.customThemes, settings.theme) }),
          ])
          .concat(['-', k('Material You Style', null, toggle('material'), { checked: () => settings.material, hint: 'Colors and color choice: Preferences → Appearance' })]),
      },
      k('Full-width Content', null, toggle('wide'), { checked: () => settings.wide }),
      k('Wrap Code Lines', 'Alt+Z', toggle('wrapCode'), { checked: () => settings.wrapCode }),
      k('Show Image Alt Text', null, toggle('showAltText'), { checked: () => settings.showAltText }),
      k('Zoom In', 'Ctrl+Shift+=', () => zoom(1)),
      k('Zoom Out', 'Ctrl+Shift+-', () => zoom(-1)),
      k('Actual Size', 'Ctrl+Shift+9', () => zoom(0)),
      '-',
      k('Focus Mode', 'F8', toggle('focus'), { checked: () => settings.focus }),
      k('Typewriter Mode', 'F9', toggle('typewriter'), { checked: () => settings.typewriter }),
      k('Zen Mode (hide chrome)', 'Ctrl+Shift+J', toggleZen),
      k('Full Screen', 'F11', toggleFullscreen),
      '-',
      k('Always on Top', null, toggleOnTop, { checked: () => onTop }),
      k('Use System Title Bar', null, toggleNativeTitlebar, { checked: () => settings.nativeTitlebar }),
      '-',
      k('Command Palette…', 'Ctrl+Shift+P', () => commandPalette()),
    ],
  },
  {
    label: 'Tools',
    items: [
      k('Spelling & Grammar…', 'F7', toggleWritingPanel),
      k('Next Spelling or Grammar Issue', 'Alt+F7', () => nextIssueMenu()),
      k('Check Spelling & Grammar', null, toggle('spellcheck'), { checked: () => settings.spellcheck, hint: 'Underline issues as you type' }),
      k('AutoCorrect While Typing', null, toggle('autocorrect'), { checked: () => settings.autocorrect }),
      '-',
      k('AI: Check Paragraph', 'Ctrl+Alt+K', aiCmd((m, h) => m.commands.checkCaret(h)), { ext: 'ai' }),
      k('AI: Check Document', null, aiCmd((m, h) => m.commands.checkAll(h)), { ext: 'ai' }),
      k('AI: Next Suggestion', 'Shift+Alt+F7', aiCmd(() => nextIssueMenu(true)), { ext: 'ai' }),
      k('AI: Review Panel', null, aiCmd(() => openAiPanel()), { ext: 'ai' }),
      '-',
      k('Typing Test…', 'Ctrl+Alt+T', typingTest, { ext: 'typing' }),
      k('Typing Speed (WPM)', null, toggle('wpm'), { checked: () => settings.wpm }),
      k('Typing Cat', null, toggle('bongo'), { checked: () => settings.bongo }),
      {
        label: 'Cat Style',
        sub: [...CAT_STYLES.map(([id, l]) => k(l, null, () => setCatStyle(id), { checked: () => settings.catStyle === id })), '-', k('Make Your Own Cat…', null, () => makeCat())],
      },
      '-',
      k('Cloud Sync…', null, () => openPrefs('cloud'), { checked: () => settings.cloudEnabled, ext: 'cloud' }),
      k('Discord Status', null, toggleDiscord, { checked: () => settings.discordEnabled, ext: 'discord' }),
      k('Extensions…', null, () => openPrefs('extensions')),
      k('Preferences…', 'Ctrl+,', openPrefs),
    ],
  },
  {
    label: 'Help',
    items: [
      k('Welcome Page', null, openWelcome),
      k('Markdown Guide', null, openGuide),
      k('AI Setup Guide', null, () => loadAi().then((m) => m.openSetupGuide()), { ext: 'ai' }),
      '-',
      k('Command Palette…', 'F1', () => commandPalette()),
      k('Keyboard Shortcuts', 'Shift+F1', showShortcuts),
      k('Customize Shortcuts…', null, () => openPrefs('keys')),
      k('Customize Menus…', null, () => customizeMenus()),
      '-',
      k('Check for Updates…', null, () => checkUpdates(true)),
      k('Check for Updates Automatically', null, toggle('updateCheck'), { checked: () => settings.updateCheck }),
      k('About CaretFlow', null, showAbout),
    ],
  },
]

/** Show one of CaretFlow's own pages (Markdown Guide, Welcome) as an unsaved, unchanged document */
async function openBuiltin(md, { ask = true } = {}) {
  if (ask && !(await confirmDiscard())) return
  S.path = null
  S.mtime = 0
  S.readonly = false
  await loadText(md)
  S.baseline = S.mode === 'source' ? md : crepe.getMarkdown()
  applyReadonly()
  renderTree()
}
function openGuide() {
  return openBuiltin(guideMd)
}
function openWelcome() {
  return openBuiltin(welcomeMd)
}

function recentMenu() {
  if (!recent.length) return [{ label: 'No recent files', enabled: () => false }]
  return [
    ...recent.map((p) => k(P.basename(p), null, () => openFile(p), { hint: P.dirname(p) })),
    '-',
    k('Clear Recent', null, () => {
      recent = []
      localStorage.setItem('caretflow.recent', '[]')
    }),
  ]
}

// Windows and title bars belong to the desktop; Share… to Android (one full-screen window there)
const DESKTOP_ONLY = ['New Window', 'Close Window', 'Reveal in Explorer', 'Always on Top', 'Full Screen', 'Use System Title Bar']
const forPlatform = (items) =>
  items
    .filter((it) => typeof it !== 'object' || (IS_ANDROID ? !DESKTOP_ONLY.includes(it.label) : !it.android))
    .map((it) => (Array.isArray(it.sub) ? { ...it, sub: forPlatform(it.sub) } : it))
for (const m of MENU) m.items = forPlatform(m.items)

/** The items a menu shows now: extensions that aren't installed left out, and no separator
 *  at either end or twice in a row (what's left when every item between two is hidden). */
function menuItems(list) {
  const out = []
  for (const it of typeof list === 'function' ? list() : list) {
    if (it !== '-' && it.ext && !extOn(it.ext)) continue
    if (it === '-' && (!out.length || out.at(-1) === '-')) continue
    out.push(it)
  }
  if (out.at(-1) === '-') out.pop()
  return out
}

// collect all actions for keyboard & palette. The menu items themselves, so a changed shortcut
// shows up in the menus, the palette and the shortcut list alike. Fixed submenus (themes, line
// numbers) count too; their group reads "View › Theme".
function collectActions(items, menu, path, group) {
  for (const it of items) {
    if (typeof it !== 'object' || !it.fn) continue
    it.menu = menu
    it.group = group
    it.id = `${path}/${it.label}`
    it.defaultKeys = it.keys
    ACTIONS.push(it)
  }
  // submenus after the menu's own items, so each group is listed once (Preferences → Keyboard)
  for (const it of items)
    if (Array.isArray(it.sub)) collectActions(it.sub, menu, `${path}/${it.label}`, `${group} › ${it.label}`)
}
for (const m of MENU) collectActions(m.items, m.label, m.label, m.label)

// ── custom menus (Customize Menus, menueditor.js). What can be placed: every command, by the same
// id as its shortcut (its default menu path), and every submenu filled when it opens (Open Recent,
// Custom Themes). Fixed submenus are just folders of those. Commands left out of every menu still
// work from their shortcut and the command palette.
const UNITS = new Map()
function collectUnits(items, path) {
  for (const it of items) {
    if (typeof it !== 'object') continue
    if (it.fn) UNITS.set(it.id, it)
    else if (typeof it.sub === 'function') {
      it.id = `${path}/${it.label}`
      it.group = path.replaceAll('/', ' › ')
      UNITS.set(it.id, it)
    } else if (Array.isArray(it.sub)) collectUnits(it.sub, `${path}/${it.label}`)
  }
}
for (const m of MENU) collectUnits(m.items, m.label)

/** The default menus in the saved form, made fresh each time (the editor changes what it gets). */
function defaultLayout() {
  const conv = (items) =>
    items.flatMap((it) => {
      if (it === '-') return ['-']
      if (it.id && UNITS.has(it.id)) return [it.id]
      if (Array.isArray(it.sub)) return [it.ext ? { label: it.label, items: conv(it.sub), ext: it.ext } : { label: it.label, items: conv(it.sub) }]
      return []
    })
  return MENU.map((m) => ({ label: m.label, items: conv(m.items) }))
}
const layoutIds = (items, out = []) => {
  for (const x of items) typeof x === 'string' ? x !== '-' && out.push(x) : x && layoutIds(x.items, out)
  return out
}

/** Commands that came with a newer version than your layout: placed after the command or submenu
 *  they follow in the default menus (at the same level), else at the end of the menu that has their
 *  default menu's name. */
function addNewCommands(l) {
  const known = new Set(l.known || [])
  const fresh = new Set([...UNITS.keys()].filter((id) => !known.has(id)))
  if (!fresh.size) return false
  const placed = new Set(layoutIds(l.menus))
  // where an id, or a submenu by its name, sits in your layout: [list, index]
  const find = (x, list) => {
    for (let i = 0; i < list.length; i++) {
      const y = list[i]
      if (typeof x === 'string' ? y === x : y?.label === x.label && y.items) return [list, i]
      const r = y && typeof y === 'object' && find(x, y.items)
      if (r) return r
    }
    return null
  }
  const walk = (items, parent) => {
    items.forEach((x, i) => {
      if (x && typeof x === 'object') return walk(x.items, x)
      if (!fresh.has(x) || placed.has(x)) return
      let at = null
      for (let j = i - 1; j >= 0 && !at; j--) if (items[j] !== '-') at = find(items[j], l.menus)
      if (at) at[0].splice(at[1] + 1, 0, x)
      else {
        const home = find(parent, l.menus) // the menu or submenu of that name
        home?.[0][home[1]].items.push(x)
      }
      placed.add(x)
    })
  }
  for (const m of defaultLayout()) walk(m.items, m)
  l.known = [...new Set([...known, ...UNITS.keys()])]
  return true
}

/** A saved layout as menu items: ids become the commands themselves (their checks, keys, enabled
 *  state), folders become submenus. Ids this version or platform doesn't have are skipped. */
function fromLayout(items) {
  const out = []
  for (const x of items) {
    if (x === '-') out.push('-')
    else if (typeof x === 'string') UNITS.has(x) && out.push(UNITS.get(x))
    else if (x?.items) {
      const sub = fromLayout(x.items)
      out.push({ label: x.label, ext: x.ext, sub: () => (menuItems(sub).length ? sub : [{ label: 'Empty', enabled: () => false }]) })
    }
  }
  return out
}

/** A saved layout names moved commands (MOVED) by their new ids; true if it changed. */
function renameMoved(l) {
  let changed = false
  const walk = (items) =>
    items.forEach((x, i) => {
      if (x && typeof x === 'object') return walk(x.items)
      if (MOVED[x]) (items[i] = MOVED[x]), (changed = true)
    })
  for (const m of l.menus) walk(m.items)
  if (l.known) l.known = l.known.map((x) => MOVED[x] ?? x)
  return changed
}

let menuBar = MENU // what the menu bar and Android's menu drawer show
function applyMenuLayout() {
  const l = settings.menuLayout
  if (l?.menus && (renameMoved(l) | addNewCommands(l))) saveSettings()
  menuBar = l?.menus ? l.menus.map((m) => ({ label: m.label, items: fromLayout(m.items) })) : MENU
  closeMenus()
  buildMenubar()
}

async function customizeMenus(template) {
  const { editMenus } = await import('./menueditor.js')
  const units = [...UNITS.values()].map((u) => ({ id: u.id, label: u.label, group: u.group, keys: u.keys, sub: !u.fn, off: !extOn(u.ext) }))
  const menus = await editMenus({ el, dialog, units, layout: settings.menuLayout?.menus || defaultLayout(), defaults: defaultLayout(), template })
  if (!menus) return false
  const same = JSON.stringify(menus) === JSON.stringify(defaultLayout())
  settings.menuLayout = same ? null : { menus, known: [...new Set([...(settings.menuLayout?.known || []), ...UNITS.keys()])] }
  saveSettings()
  applyMenuLayout()
  toast(same ? 'Default menus' : 'Menus saved')
  return true
}
function resetMenus() {
  settings.menuLayout = null
  saveSettings()
  applyMenuLayout()
  toast('Default menus')
}

/** Custom shortcuts are saved by menu path; when a command moved to another menu (0.10.0 sorted
 *  the menus), its shortcut follows it to the command with the same name. */
// Commands that moved and changed their name (0.13.2): custom shortcuts and menus follow them
const MOVED = {
  'File/Export as Word (.docx)…': 'File/Export as Other Format/Word (.docx)…',
  'File/Export as HTML…': 'File/Export as Other Format/HTML…',
}
function migrateKeybindings(kb) {
  let moved = false
  for (const old of Object.keys(kb)) {
    // Sepia is also an export theme, so the theme commands move by path
    const id = MOVED[old] ?? old.replace(/^Themes\//, 'View/Theme/')
    if (id !== old) {
      if (!(id in kb)) kb[id] = kb[old]
      delete kb[old]
      moved = true
    }
    if (ACTIONS.some((a) => a.id === id)) continue
    const label = id.slice(id.lastIndexOf('/') + 1)
    const to = ACTIONS.find((a) => a.label === label)
    if (to && !(to.id in kb)) kb[to.id] = kb[id]
    if (to) {
      delete kb[id]
      moved = true
    }
  }
  return moved
}

// ── menubar rendering
let openMenu = null
function buildMenubar() {
  const bar = $('#menus')
  bar.replaceChildren()
  for (const m of menuBar) {
    const root = el('div', { class: 'menu-root' })
    const btn = el('button', {}, m.label)
    root.append(btn)
    btn.onmousedown = (e) => {
      e.preventDefault()
      openMenu === root ? closeMenus() : showMenu(root, m.items)
    }
    btn.onmouseenter = () => openMenu && openMenu !== root && showMenu(root, m.items)
    root._menu = m
    bar.append(root)
  }
  fitMenubar()
}

/** The window buttons always stay visible: menus that don't fit beside them (a narrow window, many
 *  custom menus) move into a » menu at the end, as submenus. The title gives way first. */
function fitMenubar() {
  const bar = $('#menus')
  const roots = [...bar.children].filter((r) => r._menu)
  const was = roots.filter((r) => r.hidden).length
  bar.querySelector('.menu-more')?.remove()
  for (const r of roots) r.hidden = false
  const head = $('#menubar')
  const controls = $('#win-controls').getBoundingClientRect().width
  const pad = parseFloat(getComputedStyle(head).paddingLeft) || 0
  const room = head.clientWidth - controls - pad - (document.body.classList.contains('custom-titlebar') ? 16 : 0)
  if (bar.scrollWidth > room && roots.length) {
    const more = el('div', { class: 'menu-root menu-more' })
    const btn = el('button', { title: 'More menus' }, '»')
    more.append(btn)
    bar.append(more)
    const hidden = []
    for (let i = roots.length - 1; i > 0 && bar.scrollWidth > room; i--) {
      roots[i].hidden = true
      hidden.unshift(roots[i]._menu)
    }
    if (!hidden.length) more.remove()
    else {
      const items = hidden.map((m) => ({ label: m.label, sub: m.items }))
      btn.onmousedown = (e) => {
        e.preventDefault()
        openMenu === more ? closeMenus() : showMenu(more, items)
      }
      btn.onmouseenter = () => openMenu && openMenu !== more && showMenu(more, items)
    }
  }
  // an open menu whose button just moved or disappeared
  if (openMenu && (openMenu.hidden || was !== roots.filter((r) => r.hidden).length)) closeMenus()
}
function listenMenus() {
  new ResizeObserver(() => fitMenubar()).observe($('#menubar'))
  document.addEventListener('mousedown', (e) => {
    if (openMenu && !e.target.closest('.menu-root')) closeMenus()
    if (!e.target.closest('#ctxmenu')) $('#ctxmenu').hidden = true
  })
}

function buildPop(items) {
  const pop = el('div', { class: 'menu-pop' })
  for (const it of menuItems(items)) {
    if (it === '-') {
      pop.append(el('div', { class: 'menu-sep' }))
      continue
    }
    const enabled = it.enabled ? it.enabled() : true
    const b = el(
      'button',
      { class: 'menu-item' + (it.checked?.() ? ' checked' : '') + (enabled ? '' : ' disabled') + (it.sub ? ' has-sub' : ''), title: it.hint || '' },
      el('span', { class: 'lbl' }, it.label),
      it.keys ? el('span', { class: 'kbd' }, it.keys) : null,
    )
    if (it.sub) {
      b.onmouseenter = () => {
        pop.querySelectorAll(':scope > .menu-pop').forEach((p) => p.remove())
        pop.querySelectorAll('.sub-open').forEach((x) => x.classList.remove('sub-open'))
        const sp = buildPop(it.sub)
        sp.style.top = b.offsetTop - 6 + 'px'
        b.classList.add('sub-open')
        pop.append(sp)
        fitPop(sp)
      }
    } else {
      b.onmouseenter = () => {
        pop.querySelectorAll(':scope > .menu-pop').forEach((p) => p.remove())
        pop.querySelectorAll('.sub-open').forEach((x) => x.classList.remove('sub-open'))
      }
      b.onmousedown = (e) => e.preventDefault()
      b.onclick = () => {
        closeMenus()
        it.fn?.()
      }
    }
    pop.append(b)
  }
  return pop
}

function showMenu(root, items) {
  closeMenus()
  openMenu = root
  root.classList.add('open')
  const pop = buildPop(items)
  root.append(pop)
  fitPop(pop)
}
/** A menu taller than the window (File on a small screen) gets tighter rows; one that would leave
 *  the window on the right (the » menu, a submenu near the edge) moves left until it fits. */
function fitPop(pop) {
  if (pop.getBoundingClientRect().bottom > innerHeight) pop.classList.add('tight')
  let r = pop.getBoundingClientRect()
  const sub = !!pop.parentElement.closest('.menu-pop')
  // too narrow for a menu and its submenu side by side: the menu goes to the left edge, so a
  // submenu laid over it at the right still leaves the labels to point at
  if (!sub && r.right > innerWidth - 4 && innerWidth < r.width * 2 + 12) {
    pop.style.right = 'auto'
    pop.style.left = pop.offsetLeft + 4 - r.left + 'px'
    return
  }
  if (r.right <= innerWidth - 4) return
  // a submenu first tries the other side of its menu
  if (sub) {
    pop.classList.add('flip')
    if (pop.getBoundingClientRect().left >= 4) return
    pop.classList.remove('flip')
  }
  // then it moves left until it fits, lying over the right part of its menu
  pop.style.right = 'auto'
  pop.style.left = pop.offsetLeft - (r.right - (innerWidth - 4)) + 'px'
  const l = pop.getBoundingClientRect().left
  if (l < 4) pop.style.left = pop.offsetLeft + 4 - l + 'px'
}
function closeMenus() {
  if (!openMenu) return
  openMenu.classList.remove('open')
  openMenu.querySelector('.menu-pop')?.remove()
  openMenu = null
}

/**
 * Self-drawn dropdown. Native <select> popups are GTK popovers on Linux (a known source
 * of WebKitGTK hangs on Wayland) and look out of place, so CaretFlow draws its own.
 * @param opts [[value, label], …]
 */
function customSelect(opts, value, onChange) {
  let cur = String(value)
  const label = () => (opts.find(([v]) => String(v) === cur) || opts[0])[1]
  const btn = el('button', { type: 'button', class: 'fsel' }, el('span', {}, label()))
  btn.value = cur
  btn.onclick = (e) => {
    e.preventDefault()
    e.stopPropagation()
    const m = $('#ctxmenu')
    if (!m.hidden && m.dataset.owner === 'fsel') {
      m.hidden = true
      return
    }
    m.innerHTML = ''
    m.dataset.owner = 'fsel'
    for (const [v, l] of opts) {
      const it = el('button', { class: 'menu-item' + (String(v) === cur ? ' checked' : '') }, el('span', { class: 'lbl' }, l))
      it.onmousedown = (ev) => ev.preventDefault()
      it.onclick = (ev) => {
        ev.stopPropagation()
        m.hidden = true
        cur = String(v)
        btn.value = cur
        btn.firstChild.textContent = l
        onChange(v)
      }
      m.append(it)
    }
    m.hidden = false
    const r = btn.getBoundingClientRect()
    m.style.minWidth = r.width + 'px'
    m.style.left = Math.min(r.left, innerWidth - m.offsetWidth - 8) + 'px'
    const below = r.bottom + 4
    m.style.top = (below + m.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - m.offsetHeight - 4) : below) + 'px'
  }
  return btn
}

function showContextMenu(x, y, items) {
  $('#ctxmenu').dataset.owner = ''
  const m = $('#ctxmenu')
  m.innerHTML = ''
  // items: '-', [label, fn, keys?, enabled?] or { title, chips: [[label, fn, on?]] } (a row of
  // small buttons, like the image sizes)
  for (const it of items) {
    if (it === '-') {
      m.append(el('div', { class: 'menu-sep' }))
      continue
    }
    if (it.chips) {
      m.append(
        el('div', { class: 'menu-chips-title' }, it.title || ''),
        el(
          'div',
          { class: 'menu-chips' },
          ...it.chips.map(([label, fn, on]) =>
            el('button', { class: 'menu-chip' + (on ? ' on' : ''), onmousedown: (e) => e.preventDefault(), onclick: () => ((m.hidden = true), fn()) }, label),
          ),
        ),
      )
      continue
    }
    m.append(
      el(
        'button',
        {
          class: 'menu-item' + (it[3] === false ? ' disabled' : ''),
          // keep the focus and selection where they are (Cut/Copy act on them)
          onmousedown: (e) => e.preventDefault(),
          onclick: () => {
            m.hidden = true
            it[1]()
          },
        },
        el('span', { class: 'lbl' }, it[0]),
        it[2] ? el('span', { class: 'kbd' }, it[2]) : null,
      ),
    )
  }
  m.hidden = false
  m.style.left = Math.min(x, innerWidth - m.offsetWidth - 8) + 'px'
  m.style.top = Math.min(y, innerHeight - m.offsetHeight - 8) + 'px'
}

// ── right-click everywhere else
// The webview's own menu (Share → tauri.localhost, Reload, Inspect…) makes no sense in an app.
// Where CaretFlow has no menu of its own, text gets Cut/Copy/Paste/Select All and the rest
// nothing. Android keeps its system text toolbar.
function editTargetOf(t) {
  const field = t.closest?.('input, textarea')
  if (field && (field.tagName === 'TEXTAREA' || /^(text|search|url|email|password|number|)$/.test(field.type))) return { kind: 'field', el: field }
  if (S.mode === 'source' && source?.view.dom.contains(t)) return { kind: 'cm', view: source.view }
  const pm = view()
  if (pm?.dom.contains(t)) return { kind: 'pm', view: pm }
  return null
}

// Three ways to paste:
//  rich      what Ctrl+V does: formatting from the HTML flavour, else the text read as Markdown
//  plain     the text exactly as it is: no links, bold, headings or lists, and no Markdown parsing
//  markdown  the rendered view reads the text as Markdown even when there is HTML (code copied from
//            an editor comes with colored HTML); source mode turns the HTML into Markdown instead,
//            so links and formatting copied from a web page survive
async function readClipboard(wantHtml) {
  let html = ''
  let text = ''
  try {
    if (!wantHtml) text = await navigator.clipboard.readText()
    else {
      for (const item of await navigator.clipboard.read()) {
        if (!html && item.types.includes('text/html')) html = await (await item.getType('text/html')).text()
        if (!text && item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text()
      }
    }
  } catch {
    text = await navigator.clipboard.readText().catch(() => null)
  }
  return { html, text }
}

/** The editor or field a paste from the Edit menu or a shortcut goes into. */
function currentEditTarget() {
  const a = document.activeElement
  if (a && a !== document.body && !view()?.dom.contains(a) && !source?.view.dom.contains(a)) {
    const t = editTargetOf(a)
    if (t) return t
  }
  if (inSource()) return { kind: 'cm', view: source.view }
  const pm = view()
  return pm ? { kind: 'pm', view: pm } : null
}

/** HTML → Markdown through the editor's own schema and serializer. */
function htmlToMarkdown(html) {
  let md = null
  crepe.editor.action((ctx) => {
    const v = ctx.get(editorViewCtx)
    const dom = new DOMParser().parseFromString(html, 'text/html').body
    const doc = PMDOMParser.fromSchema(v.state.schema).parse(dom)
    md = ctx.get(serializerCtx)(doc).replace(/\n+$/, '')
  })
  return md
}

/** Text as unformatted nodes: one paragraph per line, or plain lines inside a code block. */
function insertPlainText(pm, text) {
  const { state } = pm
  const { schema } = state
  text = text.replace(/\r\n?/g, '\n')
  let tr
  if (state.selection.$from.parent.type.spec.code) tr = state.tr.insertText(text)
  else {
    const lines = text.split('\n')
    const slice =
      lines.length === 1
        ? new Slice(Fragment.from(lines[0] ? schema.text(lines[0]) : []), 0, 0)
        : new Slice(Fragment.from(lines.map((l) => schema.nodes.paragraph.create(null, l ? schema.text(l) : null))), 1, 1)
    tr = state.tr.replaceSelection(slice)
  }
  pm.dispatch(tr.setStoredMarks([]).scrollIntoView().setMeta('uiEvent', 'paste'))
}

/** Markdown text parsed by the editor and put in like a paste (text-only clipboards, Paste as Markdown). */
function insertMarkdown(pm, text) {
  let doc = null
  try {
    doc = crepe.editor.action((ctx) => ctx.get(parserCtx)(text))
  } catch {}
  if (!doc || typeof doc === 'string' || pm.state.selection.$from.parent.type.spec.code) return insertPlainText(pm, text)
  const tr = pm.state.tr.replaceSelection(Slice.maxOpen(doc.content))
  pm.dispatch(tr.scrollIntoView().setMeta('uiEvent', 'paste'))
}

async function pasteInto(target, mode = 'rich') {
  if (!target || (S.readonly && target.kind !== 'field')) return
  const wantHtml = mode === 'rich' ? target.kind === 'pm' : mode === 'markdown' && target.kind === 'cm'
  let { html, text } = await readClipboard(wantHtml)
  if (text == null) return toast('Paste with Ctrl+V')
  if (target.kind === 'pm') {
    target.view.focus()
    if (mode === 'plain') insertPlainText(target.view, text)
    else if (mode === 'rich' && html) target.view.pasteHTML(html)
    else insertMarkdown(target.view, text)
  } else if (target.kind === 'cm') {
    if (html) {
      try {
        text = htmlToMarkdown(html) ?? text
      } catch {}
    }
    target.view.focus()
    target.view.dispatch(target.view.state.replaceSelection(text), { scrollIntoView: true, userEvent: 'input.paste' })
  } else {
    const f = target.el
    f.focus()
    f.setRangeText(text, f.selectionStart, f.selectionEnd, 'end')
    f.dispatchEvent(new Event('input', { bubbles: true }))
  }
}

/** The shortcut shown next to a right-click item: the command's current one (custom or default). */
const keysOf = (label) => ACTIONS.find((a) => a.menu === 'Edit' && a.label === label)?.keys || undefined

function selectAllIn(target) {
  if (target.kind === 'field') return target.el.select()
  target.view.focus()
  if (target.kind === 'cm') target.view.dispatch({ selection: { anchor: 0, head: target.view.state.doc.length } })
  else document.execCommand('selectAll')
}

function appContextMenu(e) {
  if (e.defaultPrevented) return
  // dev builds: Ctrl+right-click still opens the webview's menu, for Inspect
  if (import.meta.env.DEV && e.ctrlKey) return
  e.preventDefault()
  const target = editTargetOf(e.target)
  const hasSel = target?.kind === 'field' ? target.el.selectionStart !== target.el.selectionEnd : !!getSelection()?.toString()
  if (!target) {
    if (hasSel) showContextMenu(e.clientX, e.clientY, [['Copy', () => document.execCommand('copy'), 'Ctrl+C']])
    return
  }
  const writable = target.kind === 'field' ? !target.el.readOnly && !target.el.disabled : !S.readonly
  showContextMenu(e.clientX, e.clientY, [
    ...(writable ? [['Cut', () => document.execCommand('cut'), 'Ctrl+X', hasSel]] : []),
    ['Copy', () => document.execCommand('copy'), 'Ctrl+C', hasSel],
    ...(writable
      ? [
          ['Paste', () => pasteInto(target), 'Ctrl+V'],
          ['Paste as Plain Text', () => pasteInto(target, 'plain'), keysOf('Paste as Plain Text')],
          ...(target.kind === 'field' ? [] : [['Paste as Markdown', () => pasteInto(target, 'markdown'), keysOf('Paste as Markdown')]]),
        ]
      : []),
    '-',
    ['Select All', () => selectAllIn(target), 'Ctrl+A'],
  ])
}
if (!IS_ANDROID) document.addEventListener('contextmenu', appContextMenu)

// ── keyboard
const MOD_ORDER = ['Ctrl', 'Alt', 'Shift']
const canon = (s) => {
  const parts = s.split('+').filter(Boolean)
  const key = s.endsWith('++') ? '+' : parts.pop()
  return [...MOD_ORDER.filter((m) => parts.includes(m)), key.length === 1 ? key.toUpperCase() : key].join('+')
}
const CODE_KEYS = {
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backquote: '`', Slash: '/', Backslash: '\\', Comma: ',', Period: '.', Semicolon: ';', Quote: "'",
}
/**
 * Candidate shortcut strings for a key event, most specific first. Layout-aware:
 * letters & symbols match the character the key produces (so Ctrl+/ works on
 * German layouts where / is Shift+7), digits and US-symbol positions match the
 * physical key as a fallback.
 */
function eventCombos(e) {
  const ctrl = e.ctrlKey || e.metaKey
  // AltGr reports as Ctrl+Alt on Windows; treat it as plain character input
  const altGr = e.getModifierState?.('AltGraph')
  const mods = (shift, alt = e.altKey && !altGr, c = ctrl && !altGr) => [c && 'Ctrl', alt && 'Alt', shift && 'Shift'].filter(Boolean)
  const out = []
  const push = (m, k) => k && out.push([...m, k].join('+'))
  const ch = e.key.length === 1 ? e.key.toUpperCase() : null
  // Synthetic input (remote desktop, AutoHotkey, on-screen keyboards) may lack e.code: use keyCode
  if (!e.code && ((e.keyCode >= 48 && e.keyCode <= 57) || (e.keyCode >= 65 && e.keyCode <= 90))) {
    const kc = String.fromCharCode(e.keyCode)
    if (e.keyCode <= 57) push(mods(e.shiftKey), kc)
    else if (!ch || !/[A-Z]/.test(ch)) push(mods(e.shiftKey), kc)
  }
  const codeKey = /^Key[A-Z]$/.test(e.code)
    ? e.code.slice(3)
    : /^Digit\d$/.test(e.code)
      ? e.code.slice(5)
      : /^Numpad\d$/.test(e.code)
        ? e.code.slice(6)
        : CODE_KEYS[e.code]
  if (/^Digit\d$/.test(e.code)) push(mods(e.shiftKey), codeKey)
  if (ch) {
    push(mods(e.shiftKey), ch)
    if (e.shiftKey && !/[A-Z0-9]/.test(ch)) push(mods(false), ch) // symbol produced via Shift
  } else push(mods(e.shiftKey), e.key)
  if (codeKey) push(mods(e.shiftKey, e.altKey, ctrl), codeKey)
  return out
}
const KEYMAP = new Map()
const RELOAD_KEYS = ['F5', 'Ctrl+R', 'Ctrl+F5', 'Shift+F5']
const VIM_PASSTHROUGH = new Set(
  ['F', 'B', 'D', 'U', 'E', 'Y', 'O', 'I', 'V', 'R', 'A', 'X', 'W', 'H', 'T', '['].map((c) => 'Ctrl+' + c),
)
/** Apply the user's shortcuts (settings.keybindings) on top of the defaults and rebuild KEYMAP. */
function applyKeybindings() {
  const kb = settings.keybindings || {}
  if (migrateKeybindings(kb)) saveSettings()
  for (const a of ACTIONS) a.keys = a.id in kb ? kb[a.id] || null : a.defaultKeys
  KEYMAP.clear()
  // Undo/Redo are left to the editors unless the user gave them other keys
  // commands of extensions that aren't installed get no keys (their custom shortcuts are kept)
  for (const a of ACTIONS) if (extOn(a.ext) && a.keys && !(a.native && a.keys === a.defaultKeys)) KEYMAP.set(canon(a.keys), a.fn)
  // A default the user moved or removed does nothing, also where the editor has the same key
  // built in (Ctrl+B in Milkdown): otherwise removing a shortcut wouldn't remove it
  for (const a of ACTIONS) if (extOn(a.ext) && a.defaultKeys && a.keys !== a.defaultKeys && !KEYMAP.has(canon(a.defaultKeys))) KEYMAP.set(canon(a.defaultKeys), () => {})
  // Zoom on every layout: Shift+= gives '+' on US keyboards; German ones have their own + key
  // (Shift gives '*') and - key (Shift gives '_'), which never match Ctrl+Shift+= / Ctrl+Shift+-
  const unchanged = (id) => !(id in kb)
  if (unchanged('View/Zoom In')) for (const k of ['Ctrl+Shift++', 'Ctrl++', 'Ctrl+Shift+*']) KEYMAP.has(canon(k)) || KEYMAP.set(canon(k), () => zoom(1))
  if (unchanged('View/Zoom Out')) KEYMAP.has(canon('Ctrl+Shift+_')) || KEYMAP.set(canon('Ctrl+Shift+_'), () => zoom(-1))
}

/** The shortcut a key press stands for, for recording one; null for a lone modifier key. */
function recordCombo(e) {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified', 'Process'].includes(e.key)) return null
  const c = eventCombos(e)[0]
  return c ? canon(c) : null
}

function bindKeys() {
  applyKeybindings()

  window.addEventListener(
    'keydown',
    (e) => {
      document.body.classList.toggle('ctrl-down', e.ctrlKey)
      if (!$('#modal').hidden) return
      if (languagePickerKey(e)) return
      const combos = eventCombos(e)
      const combo = combos.find((c) => KEYMAP.has(c)) || combos[0]
      const inVim = settings.vim && inSource() && source.vimOn() && !!e.target.closest?.('.cm-editor')
      // Vim owns its Ctrl keys (scrolling, jumps, visual block, redo, …) inside the source editor.
      // Reload keys are still blocked by the bubble-phase guard below.
      if (inVim && VIM_PASSTHROUGH.has(combo)) return
      // Never let the webview reload / navigate away
      if (RELOAD_KEYS.includes(combo)) {
        e.preventDefault()
        return
      }
      // The typing test takes all keys (Esc closes it) except its own toggle and full screen
      if (typingTestOpen() && combo !== 'Ctrl+Alt+T' && combo !== 'F11') return
      // so does the Diagram Editor (Esc cancels, Ctrl+Enter is Done)
      if (diagramOpen() && combo !== 'F11') return
      if (e.key === 'Escape') {
        if (openMenu) return closeMenus()
        if (inVim) return // Vim needs Esc
        if (!$('#palette').hidden) return
        if (!$('#findbar').hidden) {
          e.preventDefault()
          return closeFind()
        }
        if (document.body.classList.contains('app-zen')) return toggleZen()
      }
      const inFind = e.target.closest?.('#findbar')
      if (inFind && e.key === 'Enter') {
        e.preventDefault()
        if (e.target.id === 'replace-input') return e.ctrlKey ? replaceAllMatches() : replaceOne()
        return findStep(e.shiftKey ? -1 : 1)
      }
      // Tables: Enter moves to the next row, adding one when in the last row
      if (
        combo === 'Enter' &&
        !e.isComposing &&
        S.mode === 'wysiwyg' &&
        !S.readonly &&
        e.target.closest?.('.ProseMirror') &&
        !e.target.closest('.milkdown-code-block') &&
        tableEnter()
      ) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      // Ctrl+Enter keeps its normal meaning inside code blocks (exit the block)
      if (combo === 'Ctrl+Enter' && e.target.closest?.('.milkdown-code-block')) return
      const fn = KEYMAP.get(combo)
      if (!fn) return
      const inInput = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.closest('.cm-editor')
      // In plain inputs, only allow global (non-formatting) shortcuts
      if (inInput && !/^(Ctrl\+(S|O|N|P|W|F|H|,|\/)|Ctrl\+Shift\+[PNOFL]|F\d+|Shift\+F3)$/.test(combo)) return
      e.preventDefault()
      e.stopPropagation()
      if (!$('#palette').hidden) closePalette()
      fn()
    },
    true,
  )
  // Bubble-phase safety net: whatever an editor did with the key, never reload the page.
  window.addEventListener('keydown', (e) => {
    if (eventCombos(e).some((c) => RELOAD_KEYS.includes(c))) e.preventDefault()
  })
  window.addEventListener('keyup', (e) => document.body.classList.toggle('ctrl-down', e.ctrlKey))
  window.addEventListener('blur', () => document.body.classList.remove('ctrl-down'))
}

// ── code-block language picker: keyboard navigation + keep it on screen
function languagePickerKey(e) {
  const picker = e.target.closest?.('.milkdown-code-block .language-picker')
  if (!picker || !['ArrowDown', 'ArrowUp', 'Enter', 'Escape', 'Home', 'End'].includes(e.key) || e.ctrlKey || e.altKey) return false
  const items = [...picker.querySelectorAll('.language-list-item:not(.no-result)')]
  const block = picker.closest('.milkdown-code-block')
  const stop = () => {
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  if (e.key === 'Escape') {
    block.querySelector('.language-button')?.click()
    return stop()
  }
  if (!items.length) return e.key === 'Enter' ? stop() : false
  const at = items.indexOf(document.activeElement)
  if (e.key === 'Enter') {
    ;(items[at] || items.find((i) => i.classList.contains('kb-active')) || items[0]).click()
    return stop()
  }
  let next
  if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = items.length - 1
  else if (at < 0) next = e.key === 'ArrowDown' ? 0 : items.length - 1
  else next = Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))
  items.forEach((i) => i.classList.remove('kb-active'))
  items[next].classList.add('kb-active')
  items[next].focus({ preventScroll: true })
  items[next].scrollIntoView({ block: 'nearest' })
  return stop()
}

/** When a picker opens, flip it upwards if it would run off the bottom of the editor. */
function wireLanguagePicker() {
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target.closest?.('.milkdown-code-block .language-button')
      if (!btn) return
      const fit = (tries = 0) => {
        const picker = btn.parentElement.querySelector('.language-picker')
        const wrap = picker?.querySelector('.list-wrapper')
        if (!wrap) return tries < 5 && requestAnimationFrame(() => fit(tries + 1))
        picker.classList.remove('open-up')
        const bounds = scroller.getBoundingClientRect()
        const r = wrap.getBoundingClientRect()
        const below = bounds.bottom - btn.getBoundingClientRect().bottom
        const above = btn.getBoundingClientRect().top - bounds.top
        if (r.bottom > bounds.bottom - 8 && above > below) picker.classList.add('open-up')
        // keep it fully visible
        const r2 = wrap.getBoundingClientRect()
        if (r2.bottom > bounds.bottom - 8 || r2.top < bounds.top + 8) wrap.scrollIntoView({ block: 'nearest' })
        // and inside the window sideways: the webview can't draw past its edges, so a list that
        // would reach over one is moved back in (narrow windows, blocks in indented lists)
        picker.style.translate = ''
        const r3 = wrap.getBoundingClientRect()
        const dx = r3.left < 8 ? 8 - r3.left : r3.right > innerWidth - 8 ? innerWidth - 8 - r3.right : 0
        if (dx) picker.style.translate = `${Math.round(dx)}px 0`
      }
      requestAnimationFrame(() => fit())
    },
    true,
  )
}

function showShortcuts() {
  const grid = el('div', { class: 'keys-grid' })
  for (const m of MENU) {
    const acts = ACTIONS.filter((a) => a.menu === m.label && a.keys && extOn(a.ext))
    if (!acts.length) continue
    grid.append(el('h4', {}, m.label))
    for (const a of acts) grid.append(el('span', {}, a.label), el('kbd', {}, a.keys))
  }
  grid.append(el('h4', {}, 'Editor'))
  for (const [l, kk] of [
    ['Block menu', '/'],
    ['Open link', 'Ctrl+Click'],
    ['Replace all (in replace box)', 'Ctrl+Enter'],
    ['Indent / outdent list', 'Tab / Shift+Tab'],
  ])
    grid.append(el('span', {}, l), el('kbd', {}, kk))
  dialog({ title: 'Keyboard Shortcuts', body: grid, wide: true, buttons: [{ label: 'Close', value: true, primary: true, cancel: true }] })
}

// ════════════════════════════════════════ palette (quick open + commands)
let quickCache = null
let palItems = []
let palSel = 0
let palMode = 'files'

function fuzzy(q, s) {
  if (!q) return { score: 0, idx: [] }
  const ql = q.toLowerCase()
  const sl = s.toLowerCase()
  const sub = sl.indexOf(ql)
  if (sub >= 0) return { score: 1000 - sub - s.length * 0.1, idx: [...Array(q.length)].map((_, i) => sub + i) }
  let j = 0
  const idx = []
  let score = 0
  let prev = -2
  for (let i = 0; i < sl.length && j < ql.length; i++) {
    if (sl[i] === ql[j]) {
      idx.push(i)
      score += prev === i - 1 ? 8 : 1
      if (i === 0 || /[\s\\/_\-.]/.test(sl[i - 1])) score += 6
      prev = i
      j++
    }
  }
  return j === ql.length ? { score: score - s.length * 0.05, idx } : null
}
const hl = (s, idx) => {
  const set = new Set(idx)
  return [...s].map((c, i) => (set.has(i) ? `<mark>${esc(c)}</mark>` : esc(c))).join('')
}

async function quickOpen() {
  palMode = 'files'
  const root = S.root || (S.path && P.dirname(S.path))
  openPalette('Search files by name…')
  if (root && !quickCache) {
    renderPalette()
    quickCache = await invoke('walk_md', { root })
  }
  renderPalette()
}

function commandPalette() {
  palMode = 'commands'
  openPalette('Type a command…')
  renderPalette()
}

function openPalette(ph) {
  closeMenus()
  const p = $('#palette')
  const i = $('#pal-input')
  i.value = ''
  i.placeholder = ph
  p.hidden = false
  palSel = 0
  i.focus()
}
function closePalette() {
  $('#palette').hidden = true
}

function renderPalette() {
  const q = $('#pal-input').value.trim()
  const list = $('#pal-list')
  let rows = []
  if (palMode === 'files') {
    const root = S.root || (S.path && P.dirname(S.path))
    const seen = new Set()
    const pool = []
    for (const r of recent) {
      seen.add(P.pathKey(r))
      pool.push({ path: r, recent: true })
    }
    for (const f of quickCache || []) if (!seen.has(P.pathKey(f))) pool.push({ path: f })
    for (const it of pool) {
      const name = P.basename(it.path)
      const rel = root ? P.relative(root, it.path) : it.path
      const m = fuzzy(q, name) || (q && fuzzy(q, rel || it.path))
      if (!m) continue
      const nameMatch = !!fuzzy(q, name)
      rows.push({
        score: m.score + (it.recent ? 50 : 0) + (nameMatch ? 100 : 0),
        html: nameMatch ? hl(name, m.idx) : esc(name),
        desc: (it.recent ? '★ ' : '') + (P.dirname(it.path) || ''),
        run: () => openFile(it.path),
      })
    }
    if (!q) rows.sort((a, b) => b.score - a.score)
  } else {
    for (const a of ACTIONS) {
      if (!extOn(a.ext)) continue
      const label = `${a.group}: ${a.label}`
      const m = fuzzy(q, label)
      if (!m) continue
      rows.push({ score: m.score, html: hl(label, m.idx), desc: a.keys || '', run: a.fn, ltr: true })
    }
  }
  if (q) rows.sort((a, b) => b.score - a.score)
  rows = rows.slice(0, 80)
  palItems = rows
  palSel = Math.min(palSel, Math.max(0, rows.length - 1))
  list.innerHTML = ''
  if (!rows.length) {
    list.append(
      el(
        'div',
        { class: 'pal-empty' },
        palMode === 'files' && !quickCache && !recent.length ? 'Open a folder to quickly jump between its files.' : 'No matches',
      ),
    )
    return
  }
  rows.forEach((r, i) => {
    const item = el('div', { class: 'pal-item' + (i === palSel ? ' sel' : '') })
    const t = el('span', { class: 't' })
    t.innerHTML = r.html
    item.append(t, el('span', { class: 'd', style: r.ltr ? 'direction:ltr' : '' }, r.desc))
    item.onmousemove = () => {
      if (palSel !== i) {
        palSel = i
        list.querySelectorAll('.pal-item').forEach((x, j) => x.classList.toggle('sel', j === i))
      }
    }
    item.onmousedown = (e) => {
      e.preventDefault()
      choosePalette(i)
    }
    list.append(item)
  })
  list.children[palSel]?.scrollIntoView({ block: 'nearest' })
}
function choosePalette(i) {
  const r = palItems[i]
  closePalette()
  if (r) r.run()
  else focusEditor()
}

$('#pal-input').addEventListener('input', () => {
  palSel = 0
  renderPalette()
})
$('#pal-input').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    palSel = (palSel + (e.key === 'ArrowDown' ? 1 : -1) + palItems.length) % Math.max(1, palItems.length)
    renderPalette()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    choosePalette(palSel)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    closePalette()
    focusEditor()
  }
})
$('#palette').addEventListener('mousedown', (e) => e.target.id === 'palette' && (closePalette(), focusEditor()))

// ════════════════════════════════════════ wiring
function wireUi() {
  wireLanguagePicker()
  wirePagePreview()
  wireTablePlus()
  // sidebar
  for (const b of document.querySelectorAll('.sb-tabs button')) b.onclick = () => setTab(b.dataset.tab)
  $('#sb-toggle').onclick = () => setSidebar()
  $('#tree').tabIndex = -1 // takes the keyboard for :Explore
  $('#tree').addEventListener('keydown', exploreKey)
  $('#btn-openfolder').onclick = openFolderDialog
  $('#btn-closefolder').onclick = closeFolder
  $('#btn-closefolder2').onclick = closeFolder
  $('#btn-newfile').onclick = () => createFileIn()
  $('#search-input').addEventListener('input', runFolderSearch)
  $('#st-mode').onclick = toggleSource
  $('#st-path').onclick = () => S.path && canReveal && revealItemInDir(S.path)

  // sidebar resize
  const rz = $('#resizer')
  rz.onmousedown = (e) => {
    e.preventDefault()
    rz.classList.add('drag')
    const move = (ev) => {
      settings.sidebarWidth = Math.max(160, Math.min(560, ev.clientX))
      html.style.setProperty('--sb-width', settings.sidebarWidth + 'px')
    }
    const up = () => {
      rz.classList.remove('drag')
      removeEventListener('mousemove', move)
      removeEventListener('mouseup', up)
      saveSettings()
    }
    addEventListener('mousemove', move)
    addEventListener('mouseup', up)
  }

  // find bar
  $('#find-input').addEventListener('input', () => runFind())
  $('#replace-input').addEventListener('input', () => S.mode === 'source' && runFind(false))
  $('#find-next').onclick = () => findStep(1)
  $('#find-prev').onclick = () => findStep(-1)
  $('#find-close').onclick = closeFind
  $('#find-toggle-replace').onclick = () => ($('#replace-row').hidden = !$('#replace-row').hidden)
  $('#replace-one').onclick = replaceOne
  $('#replace-all').onclick = replaceAllMatches
  for (const [id, key] of [
    ['#find-case', 'cs'],
    ['#find-word', 'word'],
    ['#find-regex', 'regex'],
  ]) {
    $(id).onclick = () => {
      find[key] = !find[key]
      $(id).classList.toggle('on', find[key])
      runFind()
    }
  }

  // Ctrl+click on links (and plain click in read-only mode)
  $('#wysiwyg').addEventListener(
    'click',
    (e) => {
      const a = e.target.closest('a[href]')
      if (!a) return
      if (e.ctrlKey || e.metaKey || S.readonly) {
        e.preventDefault()
        e.stopPropagation()
        openLink(a.getAttribute('href'))
      }
    },
    true,
  )
  // The popup over a link shows its address: a click on it opens the link (web pages and mail in
  // their apps, Markdown files in CaretFlow, headings by scrolling), like Ctrl+click in the text
  document.addEventListener(
    'click',
    (e) => {
      const a = e.target.closest('.milkdown-link-preview a.link-display')
      if (!a) return
      e.preventDefault()
      e.stopPropagation()
      openLink(a.getAttribute('href'))
    },
    true,
  )
  document.addEventListener('mouseover', (e) => {
    const a = e.target.closest?.('.milkdown-link-preview a.link-display')
    if (a && !a.title) a.title = 'Open link (or Ctrl+click it in the text)'
  })
  // Never let the webview navigate
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]')
    if (a && !e.defaultPrevented) e.preventDefault()
  })

  // Clicking blank space around/below the document focuses the editor (caret at end when below)
  scroller.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target.closest('.ProseMirror, .cm-content, .milkdown-code-block, button, input, a')) return
    e.preventDefault()
    if (inSource()) {
      const cmv = source.view
      const end = cmv.state.doc.length
      const pos = cmv.posAtCoords({ x: e.clientX, y: e.clientY }, false) ?? end
      cmv.dispatch({ selection: { anchor: pos } })
      return cmv.focus()
    }
    const v = view()
    if (!v) return
    const dom = v.dom.getBoundingClientRect()
    const below = e.clientY > dom.bottom - parseFloat(getComputedStyle(v.dom).paddingBottom)
    let pos = below ? null : v.posAtCoords({ left: Math.min(Math.max(e.clientX, dom.left + 70), dom.right - 70), top: e.clientY })?.pos
    pos ??= v.state.doc.content.size
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(pos), pos >= v.state.doc.content.size ? -1 : 1)))
    v.focus()
  })

  scroller.addEventListener('scroll', scheduleActiveHeading, { passive: true })
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => settings.theme === 'system' && setTheme('system'))

  // file watching
  setInterval(checkExternal, 1500)
  addEventListener('focus', checkExternal)

  // drag & drop from Explorer
  getCurrentWebview().onDragDropEvent(async (ev) => {
    if (ev.payload.type !== 'drop') return
    const paths = ev.payload.paths || []
    const md = paths.find((p) => isMdPath(p))
    const dir = !md && paths.length === 1 && (await invoke('is_dir', { path: paths[0] }))
    if (dir) return setRoot(paths[0], true)
    if (md) {
      await openFile(md)
      for (const extra of paths.filter((p) => p !== md && isMdPath(p))) invoke('new_window', { path: extra })
      return
    }
    const imgs = paths.filter(isImgPath)
    if (!imgs.length || S.readonly) return
    let pos
    if (S.mode === 'wysiwyg') {
      const dpr = devicePixelRatio || 1
      const v = view()
      pos = v?.posAtCoords({ left: ev.payload.position.x / dpr, top: ev.payload.position.y / dpr })?.pos
    }
    for (const p of imgs) {
      insertImage(await srcForDroppedImage(p), P.stem(p), pos)
      pos = undefined
    }
  })

  // unsaved-changes guard
  win.onCloseRequested(async (e) => {
    if (!syncDirty()) return
    e.preventDefault()
    try {
      if (await confirmDiscard()) {
        S.dirty = false
        await win.destroy()
      }
    } catch (err) {
      log('close failed:', err)
    }
  })
}

// ════════════════════════════════════════ boot
/**
 * Headless command-line export (window stays hidden):
 *   caretflow --export-pdf  input.md output.pdf
 *   caretflow --export-html input.md output.html
 *   caretflow --export-docx input.md output.docx   (also --export-odt, --export-epub, --export-tex, --export-txt)
 * Uses the PDF options saved in the app. Exit code 0 on success, 1 on failure.
 */
const CLI_EXPORTS = ['--export-pdf', '--export-html', ...Object.keys(FORMATS).map((f) => '--export-' + f)]
async function runCliExport(args) {
  S.cli = true // never write settings or recent files from a headless export
  settings.spellcheck = false // no need to load the checker for an export
  const i = args.findIndex((a) => CLI_EXPORTS.includes(a))
  const input = await invoke('initial_path')
  const output = args[i + 2]
  try {
    if (!input || !output) throw new Error('usage: caretflow --export-pdf <input.md> <output.pdf>')
    S.readonly = false
    settings.startInSource = false
    if (!(await openFile(input, { force: true }))) throw new Error('could not open ' + input)
    const out = P.isAbs(output) ? output : P.join(P.dirname(input), output)
    // optional overrides: --title --author --subject --keywords --header --footer
    //                     --page-numbers (none|n|n/N|page n of N) --paper (a4|letter|…) --landscape --theme
    const flag = (name) => {
      const j = args.indexOf('--' + name)
      return j >= 0 ? args[j + 1] : undefined
    }
    const o = {}
    for (const k2 of ['title', 'author', 'subject', 'keywords', 'header', 'footer', 'paper']) if (flag(k2) !== undefined) o[k2] = flag(k2)
    if (flag('page-numbers') !== undefined) o.pageNumbers = flag('page-numbers') === 'none' ? '' : flag('page-numbers')
    if (args.includes('--landscape')) o.landscape = true
    if (flag('theme')) settings.exportTheme = flag('theme')
    if (args[i] === '--export-pdf') await exportPdfTo(out, pdfOptionsFor(settings.pdf, o))
    else if (args[i] === '--export-html') await exportHtmlTo(out)
    else {
      settings.pdf = { ...settings.pdf, ...o } // paper, header, footer… apply to Word and OpenDocument too
      await exportFormatTo(args[i].slice('--export-'.length), out)
    }
    await invoke('exit_app', { code: 0 })
  } catch (e) {
    log('cli export failed:', e)
    await invoke('exit_app', { code: 1 })
  }
}

// ════════════════════════════════════════ Android (android.js: touch layout, files, back button)
let androidMod = null
async function bootAndroid() {
  androidMod = await import('./android.js')
  await androidMod.initAndroid({
    el,
    dialog,
    toast,
    log,
    settings,
    saveSettings,
    S,
    get menu() {
      return menuBar // a getter: Customize Menus can change it after start
    },
    menuItems,
    extOn,
    version: APP_VERSION,
    openUrl,
    showContextMenu,
    runAction: (id) => ACTIONS.find((a) => a.id === id)?.fn(),
    setSidebar,
    setRoot,
    renderTree,
    openFile,
    save,
    confirmDiscard,
    syncDirty,
    currentText,
    docTitle,
    /** Show `text` as unsaved changes (a restored draft, shared text), keeping `path` as the file */
    loadUnsaved: async (text, path) => {
      if (!path) {
        S.path = null
        S.mtime = 0
      }
      await loadText(text)
      S.baseline = null
      setDirty(true)
      updateTitle()
    },
  })
}

async function boot() {
  if (!IS_ANDROID)
    try {
      settings.nativeTitlebar = await invoke('native_titlebar')
    } catch {}
  if (IS_ANDROID) systemSeed = await invoke('android_system_color').catch(() => null)
  ripples()
  scaleImagesWithWidth($('#wysiwyg'))
  dropSlowCrepeRules()
  watchCodeTools($('#wysiwyg'))
  watchDiagramButtons($('#wysiwyg'))
  watchImageTools($('#wysiwyg'))
  applySettings()
  applyMenuLayout()
  listenMenus()
  initWriting({
    settings,
    saveSettings,
    el,
    toast,
    log,
    mode: () => S.mode,
    readonly: () => S.readonly,
    pmView: view,
    cmView: () => source?.view ?? null,
    openOptions: () => openPrefs('writing'),
    invoke,
    path: () => S.path,
    root: () => S.root,
    localLt: () => (ltLocalOn() ? (ltMod?.url() ?? (loadLtLocal(), null)) : null),
  })
  writingStatus($('#st-wc'))
  initCompanion({ settings, el, isTypingKey })
  bindKeys()
  wireUi()
  if (IS_ANDROID) {
    settings.nativeTitlebar = false
    document.body.classList.add('os-android')
    await bootAndroid()
  } else {
    wireTitlebar()
    applyTitlebar()
  }
  applyCloudUi()
  applyAi()
  applyMcp()
  applyDiscord()
  setTab(settings.sidebarTab)

  const args = await invoke('cli_args').catch(() => [])
  if (args.some((a) => CLI_EXPORTS.includes(a))) return runCliExport(args)

  let path = null
  try {
    path = await invoke('initial_path')
  } catch {}
  // forget recent files that no longer exist (moved, deleted, temp files)
  const alive = await Promise.all(recent.map((r) => invoke('exists', { path: r }).catch(() => false)))
  if (alive.includes(false)) {
    recent = recent.filter((_, i) => alive[i])
    try {
      localStorage.setItem('caretflow.recent', JSON.stringify(recent))
    } catch {}
  }
  if (!path && settings.reopenLast && recent[0]) path = recent[0]

  let opened = false
  if (path && (await invoke('exists', { path }).catch(() => false))) {
    if (await invoke('is_dir', { path })) setRoot(path, true)
    else opened = await openFile(path, { force: true })
  }
  if (!opened) {
    if (FIRST_RUN) await openBuiltin(welcomeMd, { ask: false })
    else await loadText('')
    if (settings.startInSource) await enterSource()
  }
  // Vim keys only work in source mode: if CaretFlow was closed there, start there again
  if (settings.vim && settings.lastMode === 'source' && S.mode !== 'source') await enterSource()
  renderTree()
  updateTitle()
  await win.show().catch(() => {}) // phones: the one window is always shown
  if (androidMod) await androidMod.afterBoot().catch((e) => log('android start:', e))
  else focusEditor() // not on Android: the keyboard would pop up on every start
  if (args.includes('--preview')) {
    PV.debug = true // logs one line once the first page is drawn (used by tests)
    openPagePreview() // `caretflow --preview file.md`
  }
  if (args.includes('--about')) showAbout()
  migrateExtensions()
  noteUpdated()
  setTimeout(startupUpdateCheck, 2500)
}

boot().catch((e) => {
  console.error(e)
  win.show().catch(() => {})
})

/** Preferences → Advanced Grammar (ltlocal.js draws it once loaded). */
function ltLocalPrefs(row, chk) {
  const box = el('div', {}, el('p', { class: 'about-note' }, 'Loading…'))
  loadLtLocal().then((m) => box.replaceChildren(m.prefsPage(row, chk)))
  return box
}
