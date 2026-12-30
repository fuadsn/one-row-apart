import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'
import { readTrace } from '../src/files.js'
import { renderReport } from '../src/trace.js'
import axe from 'axe-core'

const report = new URL('../dist/index.html', import.meta.url)
const sample = readTrace(report)

test.beforeEach(async ({ page }) => {
  await page.goto(report.href)
  await expect(page.locator('.event')).toHaveCount(10)
})

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors()).toEqual([])
  const remote = (await page.requests()).filter(r => /^https?:/.test(r.url()))
  expect(remote).toEqual([])
})

test('filter, follow a recovered failure and replay the identical inputs offline', async ({ page }) => {
  const detail = page.locator('#detail')
  await expect(detail).toContainText('TARGET_VERSION_MISMATCH')
  await page.locator('#errors').click()
  await expect(page.locator('.event')).toHaveCount(2)
  await page.locator('.event').first().click()
  await expect(detail).toContainText('DEPENDENCY_MIRROR_TIMEOUT')
  await detail.getByText('#5').click()
  await expect(detail).toContainText('available')
  await page.keyboard.press('/')
  await page.keyboard.type('check_dependency')
  await expect(page.locator('.event')).toHaveCount(2)
  await page.locator('.event').first().click()
  await page.getByText('Replay', { exact: true }).click()
  const run = page.getByText('Run locally')
  const result = page.locator('.probe-result')
  await run.click()
  await expect(result).toContainText('DEPENDENCY_MIRROR_TIMEOUT')
  await run.click()
  await expect(result).toContainText('available')
  await run.click()
  await expect(result).toContainText('No match')
  await page.getByText('Reset', { exact: true }).click()
  await page.locator('.probe-input').fill('not json')
  await run.click()
  await expect(result).toContainText('valid JSON')
  await page.locator('.probe-input').fill('{"version":"changed"}')
  await run.click()
  await expect(result).toContainText('No match')
  await page.locator('.probe-input').fill(JSON.stringify(sample.calls[3].args))
  await run.click()
  await expect(result).toContainText('DEPENDENCY_MIRROR_TIMEOUT')
})

test('the timeline player, keyboard navigation and raw payloads stay in sync', async ({ page }) => {
  await page.locator('#begin').click()
  await expect(page.locator('.call-header h3')).toHaveText('get_repo')
  await page.keyboard.press('j')
  await expect(page.locator('.call-header h3')).toHaveText('build_check')
  await page.keyboard.press('k')
  await page.locator('#speed').click()
  await page.locator('#play').click()
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Pause timeline')
  await expect(page.locator('.call-header h3')).toHaveText('validate_target')
  await expect(page.locator('#play')).toHaveAttribute('aria-label', 'Play timeline')
  await page.locator('#prev').click()
  await page.getByText('Raw JSON', { exact: true }).click()
  await expect(page.locator('#detail')).toContainText('[REDACTED]')
  await page.locator('#filter').fill('nothing')
  await expect(page.locator('#rows')).toContainText('No matching calls')
  await expect(page.locator('#play')).toBeDisabled()
})

test('browser call-only export opens independently and passes the CLI verifier', async ({ page }, info) => {
  await page.locator('.event').nth(3).click()
  await page.locator('#export').click()
  const download = page.waitForEvent('download')
  await page.getByText('Selected call only').click()
  const path = info.outputPath('isolated.html')
  await (await download).saveAs(path)
  const saved = readTrace(path)
  expect(saved.calls).toHaveLength(1)
  expect(saved.tools.map(t => t.name)).toEqual(['check_dependency'])
  const text = readFileSync(path, 'utf8')
  expect(text).not.toContain('validate_target')
  expect(text).not.toContain('rel-2.8.0-rc3')
  expect(text).toContain('SIL OPEN FONT LICENSE')
  expect(execFileSync(process.execPath, ['bin/spool.js', 'verify', path], { encoding: 'utf8' })).toContain('Verified 1 call')
  await page.goto(pathToFileURL(path).href)
  await expect(page.locator('.event')).toHaveCount(1)
  await expect(page.locator('#detail')).toContainText('DEPENDENCY_MIRROR_TIMEOUT')
})

test('opening a report reads only the trace, and never executes embedded markup', async ({ page }) => {
  const data = structuredClone(sample)
  const probe = '</script><img src="https://example.invalid/pixel" onerror="window.injected=1">'
  data.client.name = probe
  data.calls.at(-1).result.content[0].text = probe
  const html = renderReport(readFileSync(report, 'utf8'), data) + '<script>window.injected=2</script>'
  const input = page.locator('#file')
  await input.setInputFiles({ name: 'custom.html', mimeType: 'text/html', buffer: Buffer.from(html) })
  await expect(page.locator('#client')).toHaveText(probe)
  await expect(page.locator('#detail')).toContainText(probe)
  expect(await page.evaluate(() => window.injected)).toBeUndefined()
  await input.setInputFiles({ name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('not JSON') })
  await expect(page.locator('#notice')).toContainText('Could not read trace JSON')
  await expect(page.locator('.event')).toHaveCount(10)
})

test('the bot draft contains instructions only, and narrow layouts fit', async ({ page }) => {
  for (const width of [320, 390, 680, 845, 1024, 1366, 1920]) {
    await page.setViewportSize({ width, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#connect').click()
  const draft = page.locator('a[href^="grokbot:"]')
  const url = new URL(await draft.getAttribute('href'))
  expect(url.searchParams.get('text')).toContain('Spool MCP')
  expect(url.searchParams.get('text')).toContain('ask my permission')
  expect(url.searchParams.get('text')).toContain('--package=https://github.com/fuadsn/spool-mcp/releases/download/')
  expect(url.searchParams.get('text')).toContain('spool_simulate')
  expect(url.searchParams.get('text')).not.toContain('release-bot')
  expect(url.searchParams.get('text').length).toBeLessThanOrEqual(1000)
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).not.toBeVisible()
  await page.locator('.event').first().click()
  await expect(page.locator('.call-header h3')).toBeInViewport()
})

test('a one-response fork changes the release decision, supports a field diff, resets and reopens', async ({ page }, info) => {
  const panel = page.locator('#experiment')
  await expect(panel.locator('.verdict')).toHaveText('HOLD')
  await panel.getByText('Simulate').click()
  await expect(panel.locator('.verdict')).toHaveText(['HOLD', 'READY'])
  await expect(panel).toContainText('10/10 calls used')
  await expect(page.locator('#detail')).toContainText('Edited')
  await panel.getByText('View diff').click()
  await expect(page.locator('.diff-summary')).toContainText('1 difference')
  await expect(page.locator('.diff-list .fixed')).toHaveCount(1)
  const pin = page.locator('.change').filter({ hasText: '/result/structuredContent/pinned' })
  await expect(pin.locator('.removed')).toContainText('2.7.4')
  await expect(pin.locator('.added')).toContainText('2.8.0')
  await page.getByText('Show all').click()
  await expect(page.locator('.diff-row')).toHaveCount(10)
  await page.locator('#close').click()
  await page.locator('#export').click()
  const pending = page.waitForEvent('download')
  await page.getByText('Full report').click()
  const path = info.outputPath('forked.spool.html')
  await (await pending).saveAs(path)
  expect(readTrace(path).calls.filter(c => c.edited).map(c => c.id)).toEqual(['10'])
  await panel.getByText('Reset').click()
  await expect(panel.locator('.verdict')).toHaveText('HOLD')
  await expect(page.locator('#detail')).toContainText('TARGET_VERSION_MISMATCH')
  await page.locator('#other').setInputFiles(path)
  await expect(page.locator('.diff-list .fixed')).toHaveCount(1)
  await page.goto(pathToFileURL(path).href)
  await expect(panel.locator('.verdict')).toHaveText('READY')
  await expect(page.locator('#kind')).toHaveText('Edited trace')
})

test('negative scenarios stop the release policy early', async ({ page }) => {
  const panel = page.locator('#experiment')
  for (const [label, count] of [['Fail the build', 2], ['Repeat timeout', 5]]) {
    await panel.getByLabel('Simulation scenario').selectOption({ label })
    await panel.getByText('Simulate').click()
    await expect(panel.locator('.verdict')).toHaveText(['HOLD', 'HOLD'])
    await expect(panel).toContainText(`${count}/10 calls used`)
    await expect(page.locator('#detail')).toContainText('Edited')
    await panel.getByText('Reset').click()
  }
})

test('fork editor rejects invalid data and masks changed fields before replay', async ({ page }) => {
  await page.locator('.event').first().click()
  await page.locator('[data-view=fork]').click()
  const entry = page.getByLabel('Replacement outcome')
  const apply = page.getByText('Apply fork')
  await entry.fill('{}')
  await apply.click()
  await expect(page.getByRole('alert')).toContainText('exactly one')
  await entry.fill(JSON.stringify({ error: { code: -32000, message: 'Offline test', data: { password: 'secret-test' } } }))
  await apply.click()
  await expect(page.locator('#detail')).toContainText('Offline test')
  await expect(page.locator('#detail')).not.toContainText('secret-test')
  await page.locator('[data-view=test]').click()
  await page.getByText('Run locally').click()
  await expect(page.locator('.probe-result')).toContainText('[REDACTED]')
  await expect(page.locator('.probe-result')).not.toContainText('secret-test')
})

test('automated accessibility checks on the dashboard, editor, connector and comparison', async ({ page }) => {
  await page.evaluate(axe.source)
  const audit = async () => {
    const violations = await page.evaluate(async () => (await window.axe.run()).violations.map(v => ({
      rule: v.id, elements: v.nodes.slice(0, 3).map(n => n.target),
    })))
    expect(violations).toEqual([])
  }
  await audit()
  await page.locator('[data-view=fork]').click()
  await audit()
  await page.locator('#connect').click()
  await audit()
  await page.keyboard.press('Escape')
  await page.locator('.simulate').click()
  await page.getByText('View diff').click()
  await audit()
})
