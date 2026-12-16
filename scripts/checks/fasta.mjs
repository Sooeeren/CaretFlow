// FASTA code blocks (src/fasta.js): headers and DNA bases colored the same way in the rendered
// editor, source mode and HTML export; protein sequences stay plain.
//   node scripts/screenshots.mjs fasta --extra scripts/checks/fasta.mjs --out <tmp dir>
import { check, summary, stubBackend, wait, run } from './lib.mjs'

const DOC = `# Sequences

\`\`\`fasta
>seq1 Homo sapiens test gene
AAAACCCCGGGGTTTT
>prot1 some protein
MKVLAAGIEQ
\`\`\`
`

// The color of each token in the block's lines, with the --tok-* values to compare against
const colors = (page, root) =>
  run(
    page,
    async (root) => {
      const doc = root === 'export' ? window.__fastaFrame.contentDocument : document
      const scope = root === 'export' ? doc.querySelector('pre') : document.querySelector(root)
      if (!scope) return { error: 'no block in ' + root }
      scope.scrollIntoView?.()
      await new Promise((r) => setTimeout(r, 300))
      const of = (text) => {
        const s = [...scope.querySelectorAll('span')].find((e) => e.textContent === text && !e.children.length)
        return s ? getComputedStyle(s).color : null
      }
      const tok = (v) => {
        const probe = doc.createElement('span')
        probe.style.color = `var(${v})`
        doc.body.append(probe)
        const c = getComputedStyle(probe).color
        probe.remove()
        return c
      }
      const plain = getComputedStyle(scope).color
      return {
        id: of('seq1'), desc: of('Homo sapiens test gene'), a: of('AAAA'), c: of('CCCC'), g: of('GGGG'), t: of('TTTT'),
        protein: of('MKVLAAGIEQ'), plain,
        fn: tok('--tok-function'), str: tok('--tok-string'), num: tok('--tok-number'), meta: tok('--tok-meta'), prop: tok('--tok-property'),
      }
    },
    root,
  )

function expectColors(where, c) {
  if (c.error) return check(`${where}: measured`, false, c.error)
  check(`${where}: header ID in the function color`, c.id === c.fn, `${c.id} vs ${c.fn}`)
  check(`${where}: description colored`, !!c.desc && c.desc !== c.plain, String(c.desc))
  check(`${where}: A/C/G/T each in their own color`, c.a === c.str && c.c === c.num && c.g === c.meta && c.t === c.prop && new Set([c.a, c.c, c.g, c.t]).size === 4, JSON.stringify([c.a, c.c, c.g, c.t]))
  check(`${where}: protein not colored by base`, c.protein == null, String(c.protein))
}

const scene = (theme) => ({
  open: 'Welcome.md',
  settings: { theme, sidebar: false, spellcheck: false },
  setup: (page) => stubBackend(page, { read_text: () => DOC }),
  run: checkAll,
})

async function checkAll(page) {
  await wait(1500)
  expectColors('rendered', await colors(page, '#wysiwyg .milkdown-code-block .cm-content'))

  await page.keyboard.press('Control+/')
  await wait(900)
  expectColors('source', await colors(page, '#source .cm-content'))
  await page.keyboard.press('Control+/')
  await wait(700)

  const loaded = await run(page, async () => {
    const { toHtml } = await import('/src/export.js')
    const { TOKEN_VARS } = await import('/src/codestyle.js')
    const cs = getComputedStyle(document.body)
    const themeVars = TOKEN_VARS.map((v) => `${v}:${cs.getPropertyValue(v)}`).join(';')
    const html = await toHtml(await window.__TAURI_INTERNALS__.invoke('read_text', {}), { themeVars })
    const f = document.createElement('iframe')
    f.style.cssText = 'position:fixed;left:0;top:0;width:700px;height:800px;border:0'
    document.body.append(f)
    await new Promise((r) => {
      f.onload = r
      f.srcdoc = html
    })
    window.__fastaFrame = f
    return true
  })
  if (loaded?.error) check('export loaded', false, loaded.error)
  else expectColors('export', await colors(page, 'export'))
  await run(page, () => window.__fastaFrame?.remove()) // leave the editor for the screenshot
  summary()
}

export const scenes = { fasta: scene('paper'), 'fasta-ink': scene('ink') }
