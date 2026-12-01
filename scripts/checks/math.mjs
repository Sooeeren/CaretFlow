// Checks for math (math.js): a line with just `$$…$$` is a display formula like in exports, typing one
// keeps its text, and formulas in pasted rich text become formulas instead of escaped dollar signs.
import { check, summary, stubBackend, wait } from './lib.mjs'

const TEX = String.raw`\text{Einsparung} = 9.600\text{ €} - 3.500\text{ €} = \mathbf{6.100\text{ € pro Jahr}}`
const ONE_LINE = '$$' + TEX + '$$'
const BLOCK = '$$\n' + TEX + '\n$$'

let saved = null
async function save(page) {
  saved = null
  await page.keyboard.press('Control+S')
  for (let i = 0; i < 30 && saved === null; i++) await wait(100)
  return saved ?? ''
}
const state = (page) =>
  page.$eval('#wysiwyg .ProseMirror', (pm) => ({
    inline: pm.querySelectorAll('[data-type="math_inline"]').length,
    blocks: pm.querySelectorAll('.milkdown-code-block .katex-display').length,
  }))
const shows = (s, inline, blocks) => s.inline === inline && s.blocks === blocks

function scene(doc, run) {
  return {
    open: 'Welcome.md',
    settings: { theme: 'paper', sidebar: false, spellcheck: false, vim: false, autocorrect: false },
    setup: (page) => stubBackend(page, { read_text: () => doc, write_text: ({ content }) => void (saved = content) }),
    run: async (page) => {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {})
      await wait(600)
      await run(page)
      summary()
    },
  }
}
/** An empty document with the cursor in it. */
async function fresh(page) {
  await page.click('#wysiwyg .ProseMirror')
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Control+Home')
  await wait(150)
}
async function paste(page, types, keys = 'Control+v') {
  await page.evaluate(
    (t) => navigator.clipboard.write([new ClipboardItem(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, new Blob([v], { type: k })])))]),
    types,
  )
  await page.keyboard.press(keys)
  await wait(500)
}

// a list of calculations, as AI chats write them
const ITEMS = [
  ['Schritt 1 (Information):', String.raw`$120 \times 10\text{ min} = 1.200\text{ min} = 20\text{ Stunden}$`],
  ['Schritt 2 (Vereinbarung):', String.raw`$120 \times 5\text{ min} = 600\text{ min} = 10\text{ Stunden}$`],
  ['Schritt 3 (Abwicklung):', String.raw`$120 \times 5\text{ min} = 600\text{ min} = 10\text{ Stunden}$`],
  ['Schritt 4 (After Sales):', String.raw`$12 \times 30\text{ min} = 360\text{ min} = 6\text{ Stunden}$`],
  ['Gesamtzeit neu:', String.raw`$20 + 10 + 10 + 6 = 46\text{ Stunden}$`],
  ['Personalkosten neu:', String.raw`$46\text{ h} \times 50\text{ €/h} = 2.300\text{ €}$`],
  ['Gesamtkosten inkl. Plattformgebühr:', String.raw`$2.300\text{ €} + 1.200\text{ €} = \mathbf{3.500\text{ €}}$`],
]
const LIST_MD = ITEMS.map(([b, f]) => `- **${b}** ${f}`).join('\n')
const LIST_HTML = (inP) => '<ul>' + ITEMS.map(([b, f]) => (inP ? `<li><p><strong>${b}</strong> ${f}</p></li>` : `<li><strong>${b}</strong> ${f}</li>`)).join('') + '</ul>'

export const scenes = {
  // a one-line formula in a file
  'math-display': scene(`# A\n\n${ONE_LINE}\n\ntext above\n${ONE_LINE}\ntext below\n\nIn a sentence $$a+b$$ it stays inline, like $c$.\n\n- $$d$$\n\n> $$e$$\n\nEnd\n`, async (page) => {
    const s = await state(page)
    check('a line of its own is display math, also inside a paragraph and a quote', s.blocks === 3, JSON.stringify(s))
    check('in a sentence and as a list item it stays inline', s.inline === 3, JSON.stringify(s))
    check('opening and saving keeps the one-line form', (await save(page)).includes(`# A\n\n${ONE_LINE}\n\ntext above\n${ONE_LINE}\ntext below`), saved)
    await page.click('#wysiwyg .ProseMirror > p:last-of-type')
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' edited')
    await wait(400)
    const md = await save(page)
    check('after an edit it is still display math', md.split(BLOCK).length === 3 && md.includes('edited'), JSON.stringify(md))
    check('the text around it is kept in order', /text above\n\n\$\$\n[^]*\n\$\$\n\ntext below/.test(md), JSON.stringify(md))
  }),

  // typing
  'math-type': scene('Start\n', async (page) => {
    await fresh(page)
    await page.keyboard.type(ONE_LINE)
    await wait(400)
    check('typed on its own line: display math', shows(await state(page), 0, 1), JSON.stringify(await state(page)))
    await page.keyboard.type('after')
    await wait(300)
    let md = await save(page)
    check('the formula is kept, typing goes on below', md.trim() === BLOCK + '\n\nafter', JSON.stringify(md))

    await fresh(page)
    await page.keyboard.type('Sum $$a+b$$ here')
    await wait(300)
    md = await save(page)
    check('typed in a sentence: inline math with its text', md.trim() === 'Sum $a+b$ here', JSON.stringify(md))

    await fresh(page)
    await page.keyboard.type('Then $c+d$ works')
    await wait(300)
    md = await save(page)
    check('$…$ still works', md.trim() === 'Then $c+d$ works', JSON.stringify(md))

    // a dollar sign before and after a formula must not swallow it
    await fresh(page)
    await page.keyboard.type('Pay $5 or $x+y$ or 10$ ok')
    await wait(300)
    md = await save(page)
    check('dollar signs around a formula keep it', md.includes('x+y') && !md.includes('￼'), JSON.stringify(md))

    await fresh(page)
    await page.keyboard.type('- $$a+b$$')
    await wait(300)
    md = await save(page)
    check('typed in a list item: kept', /^- \$a\+b\$$/.test(md.trim()), JSON.stringify(md))

    await fresh(page)
    await page.keyboard.type('$$a+b$$')
    await wait(300)
    await page.keyboard.press('Control+Z')
    await wait(300)
    const txt = await page.$eval('#wysiwyg .ProseMirror', (pm) => pm.textContent)
    check('undo gives the typed text back', txt.includes('$$a+b$'), txt)
  }),

  // pasting
  'math-paste': scene('Start\n', async (page) => {
    const both = (html, text) => ({ 'text/html': html, 'text/plain': text })
    const cases = [
      ['rich text, one paragraph', both(`<p>${ONE_LINE}</p>`, ONE_LINE), BLOCK],
      ['rich text without a paragraph', both(`<span>${ONE_LINE}</span>`, ONE_LINE), BLOCK],
      ['rich text with line breaks in the formula', both('<p>$$<br>a+b<br>$$</p>', '$$\na+b\n$$'), '$$\na+b\n$$'],
      ['rich text between paragraphs', both(`<p>one</p><p>${ONE_LINE}</p><p>two</p>`, 'x'), `one\n\n${BLOCK}\n\ntwo`],
      ['rich text in a sentence', both('<p>The <b>sum</b> $a_1+b$ and $$c$$ too</p>', 'x'), 'The **sum** $a_1+b$ and $c$ too'],
      ['plain text, one line', { 'text/plain': ONE_LINE }, BLOCK],
      ['plain text, several lines', { 'text/plain': BLOCK }, BLOCK],
    ]
    for (const [name, types, want] of cases) {
      await fresh(page)
      await paste(page, types)
      const md = await save(page)
      check(name, md.trim() === want, JSON.stringify(md))
    }
    // text that only looks a little like math
    for (const t of ['It costs $5 and $10 today', 'between $5-$10 each', 'set $HOME/bin:$PATH first', 'ends with $ sign and $ again']) {
      await fresh(page)
      await paste(page, both(`<p>${t}</p>`, t))
      check('stays text: ' + t, shows(await state(page), 0, 0), JSON.stringify(await state(page)))
    }
    await fresh(page)
    await paste(page, both('<p>Write <code>$a+b$</code> for math</p>', 'x'))
    check('code stays code', shows(await state(page), 0, 0), JSON.stringify(await state(page)))
    await fresh(page)
    await paste(page, both(`<p>${ONE_LINE}</p>`, ONE_LINE), 'Control+Shift+V')
    check('Paste as Plain Text leaves the text alone', shows(await state(page), 0, 0), JSON.stringify(await state(page)))
    // copied out of CaretFlow itself: text on purpose stays text
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Control+C')
    await wait(200)
    await page.keyboard.press('Control+End')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Control+v')
    await wait(400)
    check('copied inside CaretFlow: text stays text', shows(await state(page), 0, 0), JSON.stringify(await state(page)))
    // into the middle of a sentence
    await fresh(page)
    await page.keyboard.type('before  after')
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowLeft')
    await paste(page, both(`<p>${ONE_LINE}</p>`, ONE_LINE))
    const md = await save(page)
    check('pasted into a sentence: the sentence and the formula are kept', /before/.test(md) && /after/.test(md) && md.includes(TEX), JSON.stringify(md))
  }),

  // the list above: from a file, pasted in every form, and typed
  'math-list': scene(LIST_MD + '\n', async (page) => {
    check('in a file', shows(await state(page), 7, 0), JSON.stringify(await state(page)))
    for (const [name, types, keys] of [
      ['pasted rich text', { 'text/html': LIST_HTML(false), 'text/plain': LIST_MD }],
      ['pasted rich text, paragraphs in the items', { 'text/html': LIST_HTML(true), 'text/plain': LIST_MD }],
      ['pasted Markdown', { 'text/plain': LIST_MD }],
    ]) {
      await fresh(page)
      await paste(page, types, keys)
      const st = await state(page)
      const md = await save(page)
      check(name + ': all seven are formulas', shows(st, 7, 0), JSON.stringify(st))
      check(name + ': saved as written', md.replace(/\n\n/g, '\n').trim() === LIST_MD, JSON.stringify(md))
    }
    await fresh(page)
    await page.keyboard.type('- ' + ITEMS[0][1])
    await page.keyboard.press('Enter')
    await page.keyboard.type(ITEMS[6][1])
    await wait(400)
    check('typed', shows(await state(page), 2, 0), JSON.stringify(await state(page)))
  }),
}
