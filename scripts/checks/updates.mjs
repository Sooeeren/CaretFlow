// What CaretFlow says about updates on its own (the first-start question, a new version it found)
// must not react to keys typed into the document.
// Needs the production build (--built): the dev server never asks.
import { check, summary, stubBackend, wait } from './lib.mjs'

const asked = '#notice:not([hidden]):has-text("Look on GitHub")'
const setting = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('caretflow.settings') || '{}').updateCheck ?? null)
let saved = null
let checks = 0
let installs = 0
const NEW = { rid: 7, currentVersion: '0.0.1', version: '99.0.0', body: 'Better.', rawJson: {} }
const found = '#notice:not([hidden]):has-text("99.0.0 is available")'
const scene = (settings, run, update = null) => ({
  open: 'Welcome.md',
  settings: { theme: 'paper', sidebar: false, spellcheck: false, autocorrect: false, ...settings },
  async setup(page) {
    saved = null
    checks = 0
    installs = 0
    await stubBackend(page, {
      read_text: () => 'Start.\n',
      write_text: ({ content }) => {
        saved = content
        return 1
      },
      'plugin:updater|check': () => {
        checks++
        return update
      },
      install_kind: () => 'nsis',
      'plugin:updater|download_and_install': () => void installs++,
      'plugin:updater|download': () => void installs++,
    })
  },
  run,
})

/** Type words, Escape and Enter from before `bar` shows until well after; the text it should give. */
async function typeThrough(page, bar) {
  await page.click('#wysiwyg .ProseMirror')
  await page.keyboard.press('Control+End')
  let text = 'Start.'
  let after = 0
  for (let i = 0; i < 200 && after < 12; i++) {
    await page.keyboard.type(` word${i}`)
    text += ` word${i}`
    if (i % 5 === 4) {
      await page.keyboard.press('Escape')
      await page.keyboard.press('Enter')
    }
    if (await page.locator(bar).count()) after++
    await wait(60)
  }
  check('it came up while typing', after > 0)
  const flat = (s) => (s || '').replace(/&#x20;/g, ' ').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 60 && flat(saved) !== flat(text); i++) await wait(100)
  check('every key went into the document', flat(saved) === flat(text), flat(saved).slice(-80))
  check('it is still there after auto-save', (await page.locator(bar).count()) === 1)
}
const dialogTitle = (page) => page.evaluate(() => document.querySelector('#modal:not([hidden]) h3')?.textContent || '')
const until = async (ok) => {
  for (let i = 0; i < 50 && !(await ok()); i++) await wait(100)
}

export const scenes = {
  'update-question': scene({ autoSave: true }, async (page) => {
    await typeThrough(page, asked)
    check('no key answered it', (await setting(page)) === null, String(await setting(page)))
    check('no update check before the answer', checks === 0)

    await page.click('#notice button:has-text("No Thanks")')
    await wait(300)
    check('No Thanks is kept', (await setting(page)) === false, String(await setting(page)))
    check('the bar is gone', (await page.locator(asked).count()) === 0)
    await page.keyboard.type('X')
    check('typing goes on in the document', (await page.textContent('#wysiwyg .ProseMirror')).includes('X'))
    check('no update check after No Thanks', checks === 0)
    summary()
  }),

  'update-question-yes': scene({ theme: 'ink' }, async (page) => {
    await page.setViewportSize({ width: 480, height: 640 })
    await page.waitForSelector(asked, { timeout: 15000 })
    const fits = await page.evaluate(() => {
      const n = document.querySelector('#notice')
      return n.scrollWidth <= n.clientWidth && [...n.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= innerWidth)
    })
    check('the bar fits a narrow window', fits)
    await page.click('#notice button:has-text("Check Automatically")')
    for (let i = 0; i < 50 && !checks; i++) await wait(100)
    check('Check Automatically is kept', (await setting(page)) === true, String(await setting(page)))
    check('and looks for an update', checks === 1, String(checks))
    summary()
  }),

  'update-found': scene(
    { updateCheck: true, autoSave: true },
    async (page) => {
      await typeThrough(page, found)
      check('no dialog and no install from typing', (await dialogTitle(page)) === '' && installs === 0, await dialogTitle(page))

      await page.click('#notice button:has-text("Show Update")')
      await until(() => dialogTitle(page))
      check('Show Update opens the dialog', (await dialogTitle(page)) === 'Update available', await dialogTitle(page))
      check('the bar is gone', (await page.locator(found).count()) === 0)
      await page.click('#modal button:has-text("Skip This Version")')
      await wait(300)
      check('Skip This Version is kept', (await page.evaluate(() => JSON.parse(localStorage.getItem('caretflow.settings')).updateSkip)) === '99.0.0')
      check('still nothing installed', installs === 0)
      summary()
    },
    NEW,
  ),

  // the bar may wait for hours: the menu command has to work meanwhile
  'update-found-manual': scene(
    { updateCheck: true },
    async (page) => {
      await page.waitForSelector(found, { timeout: 15000 })
      const manual = async () => {
        await page.keyboard.press('Control+Shift+P')
        await page.keyboard.type('Check for Updates…')
        await wait(250)
        await page.keyboard.press('Enter')
        await until(() => dialogTitle(page))
      }
      await manual()
      check('Help → Check for Updates opens the dialog', (await dialogTitle(page)) === 'Update available', await dialogTitle(page))
      check('and takes the bar away', (await page.locator(found).count()) === 0)
      await page.click('#modal button:has-text("Later")')
      await wait(300)
      await manual()
      check('and works again after that', (await dialogTitle(page)) === 'Update available' && checks === 3, `${checks} checks`)
      await page.click('#modal button:has-text("Update & Restart")')
      await until(() => installs)
      check('Update & Restart installs', installs === 1, String(installs))
      summary()
    },
    NEW,
  ),
}
