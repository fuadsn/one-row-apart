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
  await page.getByText('Find blocker').click()
  await page.locator('.winner').waitFor()
  await page.locator('#modal').screenshot({ path: 'docs/explain.png' })
  await page.locator('#close').click()
  await page.locator('.simulate').click()
  await page.locator('.verdict.ready').waitFor()
  await page.getByText('View diff').click()
  await page.locator('#modal').screenshot({ path: 'docs/diff.png' })

  // Use the live evidence table and wordmark for the public link preview.
  await page.setViewportSize({ width: 1200, height: 630 })
  await page.goto('about:blank')
  await page.goto(new URL('../dist/index.html#explain', import.meta.url).href)
  await page.locator('.winner').waitFor()
  await page.evaluate(() => {
    const title = document.createElement('h2')
    title.textContent = 'Which tool response changed the decision?'
    const caption = document.createElement('p')
    caption.textContent = 'Record and replay MCP tool calls offline.'
    document.querySelector('.navbar').append(title, caption)
  })
  await page.addStyleTag({ content: `
    body { background: radial-gradient(ellipse at 85% 50%, #31284a, #121217 70%); height: 630px }
    .actions, main, footer, .brand-detail { display: none }
    header { position: absolute; left: 54px; top: 105px; width: 400px; border: none; background: none }
    .navbar { display: block; width: 100%; height: auto }
    h1 { font-size: 35px; letter-spacing: -1.4px }
    .mark { width: 44px; height: 44px }
    header h2 { margin: 48px 0 28px; font-size: 62px; letter-spacing: -3.2px; line-height: 1.07 }
    .navbar p { color: var(--violet); font-size: 23px; max-width: 330px; line-height: 1.3 }
    dialog::backdrop { background: transparent; backdrop-filter: none }
    dialog.explanation { inset: 0 42px 0 auto; margin: auto 0; box-shadow: 0 20px 60px #08080c73 }
    .explanation .buttons, #close { display: none }
    .finding { margin-bottom: 0 }
  ` })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'docs/card.png' })
} finally {
  await browser.close()
}
