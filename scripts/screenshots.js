import { chromium } from '@playwright/test'
import { mkdir } from 'node:fs/promises'

// Capture the real offline viewer against the bundled synthetic fixture.
await mkdir('docs', { recursive: true })
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1070 },
    timezoneId: 'UTC', offline: true, reducedMotion: 'reduce',
  })
  await page.goto(new URL('../dist/index.html', import.meta.url).href)
  await page.evaluate(() => document.fonts.ready)
  await page.locator('.verdict.hold').waitFor()
  await page.screenshot({ path: 'docs/spool.png' })
  await page.locator('.simulate').click()
  await page.locator('.verdict.ready').waitFor()
  await page.getByText('View diff').click()
  await page.locator('#modal').screenshot({ path: 'docs/diff.png' })
} finally {
  await browser.close()
}
