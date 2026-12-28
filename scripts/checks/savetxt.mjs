// Save As with the .txt ending: the same Markdown as in a .md file, and a .txt document keeps
// its type in the dialog.
import { check, summary, stubBackend, wait } from './lib.mjs'

const DOC = '# Title\n\nSome **bold** text and a [link](https://example.com).\n\n- one\n- two\n'
const written = {}

export const scenes = {
  'save-txt': {
    open: 'Welcome.md',
    settings: { theme: 'paper', spellcheck: false, updateCheck: false },
    async setup(page) {
      await stubBackend(page, {
        read_text: () => DOC,
        write_text: ({ path, content }) => {
          written[path] = content
          return 1
        },
      })
      await page.addInitScript(() => {
        window.__stubExtra['plugin:dialog|save'] = (a) => {
          window.__dialog = a.options
          return 'C:\\out\\Notes.txt'
        }
      })
    },
    async run(page) {
      const path = 'C:\\out\\Notes.txt'
      // wait for the result itself, not a fixed time: a busy computer is slower
      const until = async (ok) => {
        for (let i = 0; i < 100 && !(await ok()); i++) await wait(100)
      }
      const saveAs = async () => {
        await page.evaluate(() => (window.__dialog = null))
        await page.keyboard.press('Control+Shift+S')
        await until(() => page.evaluate(() => !!window.__dialog))
        return page.evaluate(() => window.__dialog?.filters.map((f) => f.extensions[0]).join())
      }
      await wait(500)
      const first = await saveAs()
      check('Save As offers Markdown, then Text', first === 'md,txt', first)
      await until(async () => written[path] && (await page.textContent('#tb-title')).startsWith('Notes.txt'))
      check('the .txt file has the same Markdown', written[path] === DOC, JSON.stringify(written))
      const title = await page.textContent('#tb-title')
      check('the document is now the .txt file', title.startsWith('Notes.txt'), title)

      await page.click('#wysiwyg .ProseMirror h1')
      await page.keyboard.press('End')
      await page.keyboard.type(' two')
      await page.keyboard.press('Control+S')
      await until(() => written[path] !== DOC)
      check('Save goes on writing Markdown to it', written[path] === DOC.replace('# Title', '# Title two'), JSON.stringify(written))

      const second = await saveAs()
      check('a .txt document starts with the Text type', second === 'txt,md', second)
      summary()
    },
  },
}
