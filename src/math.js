// Math beyond what Crepe does with it. A line with just `$$…$$` is a display formula (Crepe only knows
// the form with `$$` on lines of their own; exports always read both), typing one keeps its text, and
// formulas in pasted rich text become formulas: web pages and AI chats often put them on the
// clipboard as plain `$$…$$` characters, which would be saved as `\$\$…`.
import { $remark, $inputRule, $prose } from '@milkdown/kit/utils'
import { inputRulesCtx } from '@milkdown/kit/core'
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import { InputRule } from '@milkdown/kit/prose/inputrules'
import { closeHistory } from '@milkdown/kit/prose/history'
import { Fragment, Slice } from '@milkdown/kit/prose/model'

const LANGUAGE = 'LaTeX' // the language of Crepe's math blocks, which are code blocks

// ───────────────────────────── Markdown: one-line $$…$$
// remark reads `$$…$$` on one line as inline math
const lineEnds = (n) => !n || n.type === 'break' || (n.type === 'text' && /\n[^\S\n]*$/.test(n.value))
const lineStarts = (n) => !n || n.type === 'break' || (n.type === 'text' && /^[^\S\n]*\n/.test(n.value))

/** A paragraph as blocks, its one-line formulas taken out as math blocks; null if it has none. */
function splitParagraph(p, source) {
  const isDisplay = (n, i) =>
    n.type === 'inlineMath' && source.startsWith('$$', n.position?.start.offset ?? source.length) && lineEnds(p.children[i - 1]) && lineStarts(p.children[i + 1])
  if (!p.children.some(isDisplay)) return null
  const out = []
  let inline = []
  const flush = () => {
    // the line breaks around a formula are now the gap between blocks
    while (inline.length && (inline[0].type === 'break' || (inline[0].type === 'text' && !inline[0].value.trim()))) inline.shift()
    while (inline.length && (inline.at(-1).type === 'break' || (inline.at(-1).type === 'text' && !inline.at(-1).value.trim()))) inline.pop()
    if (inline[0]?.type === 'text') inline[0] = { ...inline[0], value: inline[0].value.trimStart() }
    if (inline.at(-1)?.type === 'text') inline[inline.length - 1] = { ...inline.at(-1), value: inline.at(-1).value.trimEnd() }
    if (inline.length) out.push({ type: 'paragraph', children: inline })
    inline = []
  }
  p.children.forEach((n, i) => {
    if (!isDisplay(n, i)) return inline.push(n)
    flush()
    out.push({ type: 'code', lang: LANGUAGE, value: n.value.trim() })
  })
  flush()
  return out
}

function convertDisplay(node, source) {
  if (!Array.isArray(node.children)) return
  node.children = node.children.flatMap((c, i) => {
    if (c.type !== 'paragraph') {
      convertDisplay(c, source)
      return [c]
    }
    const blocks = splitParagraph(c, source)
    // a list item has to start with a paragraph
    return !blocks || (node.type === 'listItem' && i === 0 && blocks[0].type !== 'paragraph') ? [c] : blocks
  })
}

const displayRemark = $remark('cfMathDisplay', () => () => (tree, file) => {
  const source = String(file?.value ?? '')
  if (source.includes('$$')) convertDisplay(tree, source)
})

// ───────────────────────────── typing
// ￼ stands for a node in the text (a formula, an image): Crepe's own rule took a formula
// between two dollar signs for text and replaced it
const TYPED = /(^|[^$])(\${1,2})([^$￼]+)\2$/
// that rule is found by what it does, not by its pattern: Crepe 7.26 changed the pattern, and both ran
const isCrepeRule = (r) => r.match instanceof RegExp && r.match.test('$x$')

const typedRule = $inputRule((ctx) => {
  ctx.update(inputRulesCtx, (rules) => rules.filter((r) => !isCrepeRule(r)))
  return new InputRule(TYPED, (state, match, start, end) => {
    const [, before, dollars, tex] = match
    const { code_block, paragraph, math_inline } = state.schema.nodes
    const value = tex.trim()
    // "$5 and $" stays text
    if (!value || (dollars === '$' && value !== tex)) return null
    const from = start + before.length
    const code = state.schema.marks.inlineCode
    if (code && state.doc.rangeHasMark(from, end, code)) return null
    const tr = closeHistory(state.tr)
    const $from = state.doc.resolve(from)
    const alone = dollars === '$$' && $from.parent.type === paragraph && $from.parentOffset === 0 && end === $from.end()
    if (alone && $from.depth > 0 && $from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), code_block)) {
      const at = $from.before()
      const block = code_block.create({ language: LANGUAGE }, state.schema.text(value))
      const next = $from.node(-1).maybeChild($from.indexAfter(-1))
      const nextIsEmpty = next?.type === paragraph && !next.content.size
      tr.replaceWith(at, $from.after(), nextIsEmpty ? block : [block, paragraph.create()])
      return tr.setSelection(TextSelection.create(tr.doc, at + block.nodeSize + 1)).scrollIntoView()
    }
    return tr.replaceRangeWith(from, end, math_inline.create({ value }))
  })
})

// ───────────────────────────── pasted rich text
// Dollar signs in ordinary text are more often money or shell variables than math, so a single one
// only counts next to a formula's first or last character, and not against a word or number outside
const PASTED = /\$\$([^$￼]+)\$\$|(?<before>^|[^\w$\\])\$([^\s$￼\n](?:[^$￼\n]*[^\s$￼\n\\])?)\$(?![\w$])/g

/** The text of a textblock, one character per position; code and nodes are ￼, line breaks \n. */
function flatText(content) {
  let text = ''
  content.forEach((n) => {
    const brk = n.type.name === 'hardbreak'
    if (n.isText && !n.marks.some((m) => m.type.spec.code || m.type.name === 'inlineCode')) text += n.text
    else text += (brk ? '\n' : '￼').repeat(n.nodeSize)
  })
  return text
}

/** A textblock's formulas as nodes: an array of blocks, or null when there are none. */
function convertTextblock(block, allowBlocks) {
  const { code_block, math_inline } = block.type.schema.nodes
  const text = flatText(block.content)
  if (!text.includes('$')) return null
  const out = []
  let inline = Fragment.empty
  let last = 0
  let found = false
  const flush = () => {
    if (inline.size) out.push(block.copy(inline))
    inline = Fragment.empty
  }
  for (const m of text.matchAll(PASTED)) {
    const display = m[1] !== undefined
    const value = (display ? m[1] : m[3]).trim()
    if (!value) continue
    found = true
    const from = m.index + (display ? 0 : m.groups.before.length)
    const to = m.index + m[0].length
    const lineStart = /(^|\n)[^\S\n]*$/.exec(text.slice(0, from))
    const lineEnd = /^[^\S\n]*(\n|$)/.exec(text.slice(to))
    if (display && allowBlocks && lineStart && lineEnd) {
      const stop = Math.max(last, from - lineStart[0].length)
      inline = inline.append(block.content.cut(last, stop))
      flush()
      out.push(code_block.create({ language: LANGUAGE }, block.type.schema.text(value)))
      last = to + lineEnd[0].length
    } else {
      inline = inline.append(block.content.cut(last, from)).append(Fragment.from(math_inline.create({ value })))
      last = to
    }
  }
  if (!found) return null
  inline = inline.append(block.content.cut(last))
  flush()
  return out
}

function convertFragment(content, parent) {
  const nodes = []
  content.forEach((n) => {
    if (n.type.spec.code) nodes.push(n)
    else if (n.isTextblock) {
      const blocks = n.type.name === 'paragraph' && (!parent || parent.type.name === 'blockquote')
      nodes.push(...(convertTextblock(n, blocks) || [n]))
    } else if (n.isLeaf) nodes.push(n)
    else nodes.push(n.copy(convertFragment(n.content, n)))
  })
  return Fragment.from(nodes)
}

/** How deep a slice may stay open on one side: never into a math block, whose text would come out. */
function openDepth(content, depth, side) {
  let d = 0
  for (let n = content[side]; d < depth && n && !n.isLeaf && !n.type.spec.code; n = n.content[side]) d++
  return d
}

export function convertPastedMath(slice, schema) {
  let { content, openStart, openEnd } = slice
  if (content.firstChild?.isInline) {
    content = Fragment.from(schema.nodes.paragraph.create(null, content))
    openStart = openEnd = 1
  }
  const out = convertFragment(content, null)
  if (out.eq(content)) return slice
  return new Slice(out, openDepth(out, openStart, 'firstChild'), openDepth(out, openEnd, 'lastChild'))
}

const pasteProse = $prose(() => {
  let own = false // copied inside CaretFlow: its formulas are nodes already, the rest is meant as text
  return new Plugin({
    key: new PluginKey('cf-math-paste'),
    props: {
      transformPastedHTML(html) {
        own = /\sdata-pm-slice=/.test(html)
        return html
      },
      transformPasted(slice, view, plain) {
        if (plain || own || view.dragging) return slice
        return convertPastedMath(slice, view.state.schema)
      },
    },
  })
})

export const mathPlugins = [displayRemark, typedRule, pasteProse].flat()
