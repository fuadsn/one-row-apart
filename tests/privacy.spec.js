import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const report = new URL('../dist/index.html', import.meta.url)
const fixture = JSON.parse(readFileSync(new URL('../examples/release.spool.json', import.meta.url), 'utf8'))
const clone = () => structuredClone(fixture)

async function dropFile(page, name, contents) {
  await page.evaluate(({ name, contents }) => {
    const transfer = new DataTransfer()
    transfer.items.add(new File([contents], name, { type: 'text/html' }))
    window.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }))
  }, { name, contents })
}

test('multiple offline imports export only the current trace and ignore imported scripts', async ({ page }, info) => {
  const first = clone()
  const privateSentinel = 'PRIVATE_ALPHA_91d3'
  first.client.name = privateSentinel
  first.calls[0].result.content[0].text = `<b>${privateSentinel}</b>`

  const second = clone()
  const currentSentinel = 'PUBLIC_BETA_77ac'
  second.client.name = currentSentinel
  second.calls[0].result.content[0].text = `<img src=x onerror="window.importedMarkupRan=1">${currentSentinel}`

  await page.goto(report.href)
  await page.locator('#file').setInputFiles({
    name: 'private.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(first)),
  })
  await expect(page.locator('#client')).toHaveText(privateSentinel)

  const inputHtml = `<!doctype html><script type="application/json" id="spool-trace">${JSON.stringify(second)}</script><script>window.importedScriptRan=1</script>`
  await dropFile(page, 'second.html', inputHtml)
  await expect(page.locator('#client')).toHaveText(currentSentinel)
  expect(await page.evaluate(() => [window.importedScriptRan, window.importedMarkupRan])).toEqual([undefined, undefined])

  await page.locator('#export').click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByText('Full report', { exact: true }).click()
  const path = info.outputPath('current-only.html')
  await (await downloadPromise).saveAs(path)
  const exported = readFileSync(path, 'utf8')
  expect(exported).toContain(currentSentinel)
  expect(exported).not.toContain(privateSentinel)
  expect(exported).not.toContain(`<b>${privateSentinel}</b>`)
  expect(exported).not.toContain('importedScriptRan')

  await page.goto(pathToFileURL(path).href)
  await expect(page.locator('#client')).toHaveText(currentSentinel)
  await expect(page.locator('.event')).toHaveCount(second.calls.length)
  expect(await page.evaluate(() => [window.importedScriptRan, window.importedMarkupRan])).toEqual([undefined, undefined])
  expect((await page.requests()).filter(request => /^https?:/.test(request.url()))).toEqual([])
})

test('opening an empty trace clears prior UI handles', async ({ page }) => {
  await page.goto(report.href)
  await expect(page.locator('.event')).toHaveCount(fixture.calls.length)
  await page.locator('.event').first().click()
  await expect(page.locator('.call-header')).toBeVisible()

  const empty = clone()
  empty.calls = []
  await page.locator('#file').setInputFiles({
    name: 'empty.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(empty)),
  })

  await expect(page.locator('.event')).toHaveCount(0)
  await expect(page.locator('#detail')).toContainText('Select a tool call to see its details.')
  await expect(page.locator('#play')).toBeDisabled()
  await expect(page.locator('#begin')).toBeDisabled()
  await expect(page.locator('#next')).toBeDisabled()
  await expect(page.locator('#prev')).toBeDisabled()
  await expect(page.locator('#markers i')).toHaveCount(0)
})
