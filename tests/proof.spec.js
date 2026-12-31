import { test, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { readTrace } from '../src/files.js'
import axe from 'axe-core'

const report = new URL('../dist/index.html', import.meta.url)

test.beforeEach(async ({ page }) => {
  await page.goto(report.href)
})

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
  expect((await page.requests()).filter(r => /^https?:/.test(r.url()))).toEqual([])
})

test('pinpoint opens a partial response fork and its winning paths survive offline export', async ({ page }, info) => {
  await page.getByText('Find blocker').click()
  await page.getByRole('button', { name: 'Pinpoint fields' }).click()
  await expect(page.locator('#modal-title')).toHaveText('Smallest sufficient field edits')
  await expect(page.locator('dialog')).toContainText('3 of 7 field edits')
  await expect(page.locator('.field-result .change-path')).toHaveCount(3)
  await expect(page.locator('.field-result')).toContainText('2.7.4')
  await expect(page.locator('.field-result')).toContainText('2.8.0')
  await page.getByRole('button', { name: 'Open field fork' }).click()
  await expect(page.locator('.state')).toContainText('READY')
  await page.locator('#export').click()
  const download = page.waitForEvent('download')
  await page.getByText('Full report', { exact: true }).click()
  const path = info.outputPath('fields.spool.html')
  await (await download).saveAs(path)
  const trace = readTrace(path)
  expect(trace.fieldEvidence.trials).toBe(52)
  expect(trace.calls.at(-1).result.content[0].text).toContain('2.7.4')

  await page.goto(pathToFileURL(path).href)
  await page.setViewportSize({ width: 320, height: 640 })
  await page.getByRole('button', { name: 'View field edits' }).click()
  await expect(page.locator('.field-result .change-path')).toHaveText([
    'remove /result/isError', 'replace /result/structuredContent/pinned', 'add /result/structuredContent/valid',
  ])
  expect(await page.locator('dialog').evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Inspect #10' }).click()
  await expect(page.locator('.event').nth(9)).toBeFocused()
})

test('the full minimal fork reopens offline with inspectable decision trials', async ({ page }, info) => {
  await page.getByText('Find blocker').click()
  await page.getByText('Open minimal fork').click()
  await page.locator('#export').click()
  const pending = page.waitForEvent('download')
  await page.getByText('Full report', { exact: true }).click()
  const path = info.outputPath('proof.spool.html')
  await (await pending).saveAs(path)
  expect(readTrace(path).decisionEvidence).toEqual({
    version: 1,
    changed: [1, 2, 3, 5, 9],
    trials: [
      { indices: [1], calls: 10, outcome: 'baseline' },
      { indices: [2], calls: 10, outcome: 'baseline' },
      { indices: [3], calls: 9, outcome: 'baseline' },
      { indices: [5], calls: 10, outcome: 'baseline' },
      { indices: [9], calls: 10, outcome: 'target' },
    ],
  })

  await page.goto(pathToFileURL(path).href)
  await page.locator('.event').first().click()
  await page.getByRole('button', { name: 'View trials' }).click()
  await expect(page.locator('#modal-title')).toHaveText('Saved decision trials')
  await expect(page.locator('.evidence tbody tr')).toHaveCount(5)
  await expect(page.locator('.evidence .winner')).toContainText('validate_target')
  await expect(page.locator('.evidence-winners button')).toHaveCount(1)
  await page.evaluate(axe.source)
  expect(await page.evaluate(async () => (await window.axe.run()).violations.map(v => v.id))).toEqual([])
  await page.getByRole('button', { name: 'Inspect #10', exact: true }).click()
  await expect(page.locator('dialog')).toBeHidden()
  const call = page.locator('.event').nth(9)
  await expect(call).toHaveAttribute('aria-current', 'true')
  await expect(call).toBeFocused()
})

test('imported trials fit a phone, stay private and expire on edit', async ({ page }) => {
  const trace = readTrace(new URL('../examples/release.spool.json', import.meta.url))
  trace.client.name = 'PRIVATE_CLIENT'
  const [first, second] = trace.calls
  first.id = 'PRIVATE_A<svg onload="window.injected=1">'
  second.id = 'PRIVATE_B'
  first.args.repo = 'PRIVATE_REPO'
  second.result.content[0].text = 'PRIVATE_RESULT'
  first.edited = true
  second.edited = true
  trace.decisionEvidence = {
    version: 1,
    changed: [0, 1],
    trials: [
      { indices: [0], calls: 1, outcome: 'baseline' },
      { indices: [1], calls: 2, outcome: 'other' },
      { indices: [0, 1], calls: 2, outcome: 'target' },
    ],
  }
  await page.setViewportSize({ width: 320, height: 640 })
  await page.locator('#file').setInputFiles({
    name: 'PRIVATE_PROOF.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(trace)),
  })
  await expect(page.locator('#client')).toHaveText(trace.client.name)
  const view = page.getByRole('button', { name: 'View trials' })
  await view.click()
  await expect(page.locator('.evidence tbody tr')).toHaveCount(3)
  await expect(page.locator('.evidence-winners button')).toHaveCount(2)
  const winner = page.locator('.evidence .winner')
  await expect(winner).toContainText(first.id)
  await expect(winner).toContainText(second.id)
  expect(await page.locator('dialog').evaluate(d => d.scrollWidth <= d.clientWidth)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(await page.evaluate(() => window.injected)).toBeUndefined()
  await page.keyboard.press('Escape')

  await page.locator('#connect').click()
  const draft = new URL(await page.locator('a[href^="grokbot:"]').getAttribute('href'))
  expect(draft.searchParams.get('text')).toContain('spool_evidence')
  expect(draft.searchParams.get('text')).not.toMatch(/PRIVATE_|--demo|validate_target|build_check/)
  await page.keyboard.press('Escape')

  await page.locator('[data-view=fork]').click()
  await page.getByLabel('Replacement outcome').fill(JSON.stringify({ error: { code: -32000, message: 'New outcome' } }))
  await page.getByText('Apply fork').click()
  await expect(page.locator('#detail')).toContainText('New outcome')
  await expect(view).toHaveCount(0)
})
