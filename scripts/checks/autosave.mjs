// Auto-save and automatic Cloud Sync run while people type, so their problems show in the bar above
// the text: a dialog took the keys, and Enter overwrote the other program's file or deleted files.
import { check, summary, stubBackend, wait } from './lib.mjs'

const STATE_KEY = 'caretflow.cloud'
const bar = (text) => `#notice:not([hidden]):has-text("${text}")`
const until = async (ok) => {
  for (let i = 0; i < 80 && !(await ok()); i++) await wait(100)
}
const dialogTitle = (page) => page.evaluate(() => document.querySelector('#modal:not([hidden]) h3')?.textContent || '')
const text = (page) => page.$eval('#wysiwyg .ProseMirror', (e) => e.textContent)
const start = async (page) => {
  await page.click('#wysiwyg .ProseMirror')
  await page.keyboard.press('Control+End')
}
/** After the bar came up: keys still go to the document and answer nothing. */
async function keysAreSafe(page, sel) {
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await page.keyboard.type('safe keys')
  check('no dialog', (await dialogTitle(page)) === '', await dialogTitle(page))
  check('keys go into the document', (await text(page)).includes('safe keys'))
  check('the bar is still there', (await page.locator(sel).count()) === 1)
}

let disk
let mtime
let fail
let writes
const backend = () => {
  disk = 'Start.\n'
  mtime = 1
  fail = false
  writes = 0
  return {
    read_text: () => disk,
    mtime: () => mtime,
    write_text: ({ content }) => {
      if (fail) throw new Error('disk full')
      writes++
      disk = content
      return ++mtime
    },
  }
}
const SETTINGS = { theme: 'paper', sidebar: false, spellcheck: false, autocorrect: false, updateCheck: false, autoSave: true }

const CLOUD = { extensions: ['cloud'], cloudEnabled: true, cloudProvider: 'webdav', cloudUrl: 'https://example.invalid/dav/Notes', cloudUser: '', cloudLocal: 'C:/Users/you/Documents/Notes', cloudFiles: 'notes', cloudAuto: true, cloudInterval: 0 }
const FILES = ['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md']
const EMPTY = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>/dav/Notes/</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>'

export const scenes = {
  'autosave-changed': {
    open: 'Welcome.md',
    settings: SETTINGS,
    async setup(page) {
      await stubBackend(page, backend())
      // the check every 1.5 s pauses in a hidden window, so auto-save is what finds the change
      await page.addInitScript(() => Object.defineProperty(document, 'hidden', { get: () => true }))
    },
    async run(page) {
      const sel = bar('changed by another program')
      await start(page)
      disk = 'Theirs.\n'
      mtime = 50
      await page.keyboard.type(' mine')
      await until(() => page.locator(sel).count())
      check('auto-save says it in the bar', (await page.locator(sel).count()) === 1)
      await keysAreSafe(page, sel)
      await wait(1600)
      check("the other program's text is untouched", disk === 'Theirs.\n' && writes === 0, disk)
      await page.click('#notice button:has-text("Keep mine")')
      await until(() => writes)
      check('Keep mine saves again', disk.includes('mine') && disk.includes('safe keys'), disk)
      summary()
    },
  },

  'autosave-failed': {
    open: 'Welcome.md',
    settings: SETTINGS,
    setup: (page) => stubBackend(page, backend()),
    async run(page) {
      const sel = bar('could not be saved')
      await start(page)
      fail = true
      await page.keyboard.type(' more')
      await until(() => page.locator(sel).count())
      check('a failed auto-save shows in the bar', (await page.locator(sel).count()) === 1)
      await keysAreSafe(page, sel)
      fail = false
      await page.keyboard.type('!')
      await until(() => writes)
      await wait(300)
      check('the next auto-save works and takes the bar away', disk.includes('safe keys!') && (await page.locator(sel).count()) === 0, disk)
      summary()
    },
  },

  'sync-deletes': {
    open: 'Welcome.md',
    settings: { ...SETTINGS, ...CLOUD, autoSave: false },
    async setup(page) {
      this.calls = []
      const log = (name, r) => (a) => (this.calls.push(name), r?.(a))
      await stubBackend(page, {
        read_text: () => 'Start.\n',
        secret_get: () => null,
        cloud_scan: log('scan', () => FILES.map((rel) => ({ rel, size: 5, mtime: 9 }))),
        cloud_http: ({ req }) => (this.calls.push(req.method), { status: 207, headers: [], body: Buffer.from(EMPTY).toString('base64') }),
        cloud_trash: log('trash'),
      })
      await page.addInitScript(
        ([key, c, files]) =>
          localStorage.setItem(key, JSON.stringify({ id: `webdav|${c.cloudUrl}|${c.cloudUser}|${c.cloudLocal}|${c.cloudFiles}`, files: Object.fromEntries(files.map((f) => [f, { lm: 9, ls: 5, rt: 'x' }])), remote: null, local: null, last: 1, error: null })),
        [STATE_KEY, CLOUD, FILES],
      )
    },
    async run(page) {
      const sel = bar('would delete 6 of 6 files')
      await start(page)
      await until(() => page.locator(sel).count())
      check('an automatic sync stops and says so in the bar', (await page.locator(sel).count()) === 1, (await page.textContent('#notice')) || this.calls.join())
      await keysAreSafe(page, sel)
      const scans = () => this.calls.filter((c) => c === 'scan').length
      const before = scans()
      await page.click('#notice button:has-text("Review")')
      await until(() => dialogTitle(page))
      check('Review… looks again, then asks', (await dialogTitle(page)) === 'Delete many files?' && scans() === before + 1, await dialogTitle(page))
      await page.click('#modal button:has-text("Cancel sync")')
      await wait(300)
      check('nothing was deleted', !this.calls.includes('trash') && !this.calls.includes('DELETE'), this.calls.join())
      summary()
    },
  },
}
