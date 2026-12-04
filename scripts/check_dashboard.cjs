// Run against a local HTTP server. See README.md for the optional Playwright setup.
const assert = require('node:assert/strict');
const { chromium, firefox } = require('playwright');

async function check() {
  const name = process.argv[2] || 'chromium';
  const engine = { chromium, firefox }[name];
  if (!engine) throw new Error('Use chromium or firefox');
  const browser = await engine.launch({ executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
    await page.goto(process.env.DASHBOARD_URL || 'http://127.0.0.1:8000/');
    const summary = page.locator('#quarter-summary');
    await page.waitForFunction(() => window.behindTheTap);
    assert.match(await summary.innerText(), /348,448/);
    assert.equal(await page.locator('.counties path').count(), 0);

    await page.getByRole('button', { name: /^Health-based,/ }).press('Enter');
    await page.getByLabel('Through', { exact: true }).selectOption('2021-Q4');
    assert.match(await summary.innerText(), /6,738/);
    for (const width of [390, 320, 768, 1280]) {
      await page.setViewportSize({ width, height: 850 });
      // Wait for the resize observer before inspecting actual rendered dimensions.
      await page.waitForFunction(() => ['#size-chart', '#type-chart', '#quarter-chart'].every(id => {
        const host = document.querySelector(id);
        const svg = host.querySelector('svg');
        return host.scrollWidth <= host.clientWidth + 1 && svg.viewBox.baseVal.width <= host.clientWidth + 1;
      }));
      assert.equal(await page.getByLabel('Through', { exact: true }).inputValue(), '2021-Q4');
      assert.match(await page.locator('.quarter-peak text').textContent(), /2021-Q[1-4]/);
      assert.match(await summary.innerText(), /6,738/);
    }

    const brush = page.locator('.quarter-brush .overlay');
    await brush.scrollIntoViewIfNeeded();
    const box = await brush.boundingBox();
    await page.mouse.move(box.x + box.width * 0.55, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    assert.notEqual(await page.getByLabel('From', { exact: true }).inputValue(), '2021-Q1');

    await page.locator('#map-reset').click();
    const search = page.locator('#system-query');
    await search.fill('Brook Park');
    await search.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    assert.equal(await search.evaluate(node => node === document.activeElement), true);
    assert.equal(await page.locator('.search-results button').count(), 0);
    await search.fill('MN1580017');
    await search.press('Enter');
    await page.waitForFunction(() => document.querySelector('.muni-sidebar.visible .muni-name')?.textContent === 'Brook Park city'
      && document.querySelectorAll('.records-table tbody tr').length === 7);
    assert.equal(await page.locator('.counties path:not([data-fips^="27"])').count(), 0);
    const record = page.locator('.record-id').first();
    await record.click();
    assert.equal(await page.locator('.interval[aria-pressed="true"] text').textContent(), await record.textContent());
    await page.locator('.interval[aria-pressed="true"]').press('Enter');
    assert.equal(await page.locator('.record-active').count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => {
      const timeline = document.querySelector('.timeline');
      return timeline.scrollWidth <= timeline.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth;
    });
    assert.equal(await page.locator('.interval').count(), 7);
    await page.locator('#map-reset').click();
    assert.match(await summary.innerText(), /348,448/);
    assert.deepEqual(errors, []);
    console.log(name + ' passed chart resize, quarter brush, keyboard search, city drilldown, system history and reset.');
  } finally {
    await browser.close();
  }
}

check().catch(error => { console.error(error); process.exitCode = 1; });
