// Run against a local HTTP server. See README.md for the optional Playwright setup.
const assert = require('node:assert/strict');
const { chromium, firefox } = require('playwright');

async function checkLookupScrolling(page) {
  const input = page.locator('#system-query');
  await input.fill('Lake');
  // The open lookup stays between the map and history, even across the desktop breakpoint.
  for (const width of [1280, 851, 850, 600, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const geometry = await page.evaluate(() => {
      const rect = (id) => document.getElementById(id).getBoundingClientRect();
      const lookup = rect('find');
      const history = rect('history');
      const mapBottom = rect('explore').bottom;
      window.scrollBy(0, Math.round(lookup.top + lookup.height / 2));
      const searchTop = rect('find').top + scrollY;
      window.scrollBy(0, 250);
      return {
        ordered: lookup.top >= mapBottom && lookup.bottom <= history.top,
        drift: Math.abs(rect('find').top + scrollY - searchTop),
      };
    });
    assert.ok(geometry.ordered, 'The search row must fit between the map and the history');
    assert.ok(geometry.drift < 2, 'Search must move out of view with the document');
  }
  await input.scrollIntoViewIfNeeded();
  const list = page.locator('.search-results');
  assert.ok((await list.locator('button').count()) > 5);
  assert.ok(await list.evaluate((node) => node.scrollHeight <= node.clientHeight + 1));

  // This system spans multiple 25-record pages in the published EPA snapshot.
  await input.fill('055294305');
  await input.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.records-table tbody tr').length === 25);
  assert.ok(
    await input.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    }),
    'Choosing a utility should leave its search controls in view',
  );
  await page.getByRole('link', { name: 'View system history' }).click();
  const history = page.locator('#system-records');
  assert.ok(await history.evaluate((node) => node.scrollHeight <= node.clientHeight + 1));
  const timeline = history.locator('.timeline');
  await timeline.scrollIntoViewIfNeeded();
  const box = await timeline.boundingBox();
  await page.mouse.move(box.x + box.width / 2, Math.min(700, box.y + box.height / 2));
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 180);
  await page.waitForFunction((y) => scrollY > y + 60, before);
  await page.getByRole('button', { name: 'Next 25' }).click();
  assert.match(await history.locator('[role=status]').innerText(), /Showing 26–50/);
  assert.equal(await page.locator('caption:focus').count(), 1);
  await page.locator('#map-reset').click();
}

async function checkCountyDirectory(page) {
  // The EPA lists this utility in two counties. The directory must include the secondary one.
  const arkansas = page.locator('.state[aria-label^="Arkansas:"]');
  await arkansas.focus();
  assert.match(await page.locator('.map-tooltip').innerText(), /Arkansas/);
  await arkansas.press('Enter');
  await page.locator('.counties path[data-fips="05089"]').press('Enter');
  await page.locator('#county-directory summary').click();
  const shared = page.locator('.county-systems button').filter({ hasText: 'AR0000065' });
  assert.equal(await shared.count(), 1);
  assert.match(await shared.textContent(), /Also serves Boone County/);
  assert.match(await page.locator('#coverage-detail').textContent(), /57 systems appear/);
  await shared.click();
  await page.locator('#system-map-link').click();
  assert.equal(await page.locator('.crumb-county').innerText(), 'Marion County');
  assert.match(await page.locator('#size-scope').textContent(), /Arkansas statewide/);
  await page.locator('#map-reset').click();
}

async function checkServiceGeography(page) {
  const input = page.locator('#system-query');
  // The contact address in these inventory records is outside the verified service state.
  for (const [id, state, county] of [
    ['PA4410169', 'PA', 'Lycoming County'],
    ['MN1030010', 'MN', 'Becker County'],
    ['VT0005625', 'VT', 'Orleans County'],
    ['MI0040333', 'MI', 'Mason County'],
  ]) {
    await input.fill(id);
    await input.press('Enter');
    assert.equal(await page.locator('#state-picker').inputValue(), state);
    assert.equal(await page.locator('.crumb-county').innerText(), county);
    if (id === 'VT0005625' || id === 'MI0040333') {
      assert.match(await page.locator('#system-records').innerText(), /No violations beginning/);
    }
  }
  await page.selectOption('#state-picker', 'NY');
  assert.equal(await input.inputValue(), '');
  assert.doesNotMatch(await page.locator('#search-message').innerText(), /Selected/);
  await page.locator('.counties path[data-fips="36081"]').press('Enter');
  await page.locator('#county-directory summary').click();
  const directory = page.locator('.county-systems button');
  assert.equal(await directory.count(), 1);
  assert.match(await directory.first().innerText(), /NY7003493/);
  await page.locator('#map-reset').click();
}

async function checkMunicipalRoutes(page) {
  const query = page.locator('#system-query');
  for (const [name, county] of [
    ['Houston, Texas', 'Harris County'],
    ['Dallas, Texas', 'Dallas County'],
    ['Austin, Texas', 'Travis County'],
    ['Waltham, Massachusetts', 'Middlesex County'],
    ['West New York', 'Hudson County'],
    ['Hull, MA', 'Plymouth County'],
    ['Brook Park, Minnesota', 'Pine County'],
  ]) {
    const reset = page.locator('#map-reset');
    if (await reset.isEnabled()) await reset.click();
    await query.fill(name);
    await query.press('Enter');
    await page.locator('.muni-sidebar.visible').waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.crumb-county').innerText(), county, name);
  }
  await page.selectOption('#place-picker', { label: 'Arlone township' });
  assert.equal(await query.inputValue(), '');
  assert.doesNotMatch(await page.locator('#search-message').innerText(), /Brook Park/);
  await page.setViewportSize({ width: 320, height: 780 });
  for (const select of await page.locator('.location-bar select').all()) {
    assert.ok((await select.boundingBox()).width > 200);
  }
  await page.setViewportSize({ width: 1280, height: 850 });
  await page.locator('#brook-park-example').click();
  await page.locator('.records-table tbody tr').first().waitFor();
  await page.locator('.muni-system-item[aria-pressed="true"]').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Remove MN1580017' }).click();
  assert.equal(await page.locator('.muni-system-item[aria-pressed="true"]').count(), 0);
  await page.locator('.muni-system-item').first().click();
  await page.locator('#county-directory summary').click();
  await page.locator('.county-systems button').filter({ hasText: 'MN1580004' }).click();
  await page.locator('#county-directory summary').click();
  assert.match(await page.locator('#system-records').innerText(), /MN1580004/);
  assert.doesNotMatch(
    await page
      .locator('.muni-sidebar.visible')
      .allInnerTexts()
      .then((texts) => texts.join(' ')),
    /MN1580017/,
  );
  await page.locator('#brook-park-example').click();
  await page.locator('.muni-system-item[aria-pressed="true"]').waitFor({ timeout: 5000 });
  await page.selectOption('#place-picker', { label: 'Arlone township' });
  assert.equal(await page.locator('.records-table tbody tr').count(), 0);
  for (const [state, id, expected] of [
    ['LA', '22071', 'Orleans Parish'],
    ['NV', '32510', 'Carson City'],
  ]) {
    await page.selectOption('#state-picker', state);
    await page.selectOption('#county-picker', id);
    assert.equal(await page.locator('.crumb-county').innerText(), expected);
    assert.equal(await page.locator('.counties path[tabindex="0"]').count(), 0);
  }
  await page.locator('#map-reset').click();
}

async function checkUnmappedSystem(page) {
  // Systems with no verified state are part of the inventory, but have no map destination.
  const input = page.locator('#system-query');
  await input.fill('020000001');
  await input.press('Enter');
  assert.ok(await page.locator('#unmapped-system').isVisible());
  assert.ok(await page.locator('#system-map-link').isHidden());
  assert.match(await page.locator('#size-scope').textContent(), /unverified state/);
  assert.match(await page.locator('#coverage-summary').textContent(), /0 of 410/);
  assert.match(await page.locator('#system-records h3').textContent(), /020000001/);
  await page.locator('#map-reset').click();
}

async function checkGuidedComparison(page, summary) {
  const picker = page.locator('#state-picker');
  assert.equal(await picker.locator('option').count(), 52);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.locator('#mobile-key').isVisible());
  await picker.selectOption('MN');
  assert.equal(await page.locator('.crumb-state').innerText(), 'Minnesota');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // A guided national comparison must clear the previous geography, even on a phone.
  await page.locator('#show-example').click();
  assert.equal(await picker.inputValue(), '');
  assert.match(await summary.innerText(), /6,738/);
  assert.equal(await page.locator('#size-scope').textContent(), 'National · 2021–2025');
  assert.equal(await page.locator('#type-scope').textContent(), 'National · 2021-Q1 to 2021-Q4');
  await page.locator('#clear-charts').click();
  assert.match(await summary.innerText(), /348,448/);
  assert.match(await page.locator('#size-finding').innerText(), /5,928 of 26,269 .*73 of 487/);
  assert.match(await page.locator('#type-finding').innerText(), /of 348,448/);
  assert.equal(await page.locator('.demo-chapters button').count(), 4);
  assert.equal(await page.locator('.transcript h3').count(), 4);
  await page.setViewportSize({ width: 1280, height: 850 });
}

async function checkChapters(page) {
  // Some open-source browser builds omit the H.264 decoder.
  const playable = await page
    .locator('video')
    .evaluate((video) => video.canPlayType('video/mp4; codecs="avc1.42E01E"'));
  if (!playable) return;
  const chapters = page.locator('.demo-chapters button');
  // Jump in both directions, including on servers without byte-range support.
  for (const index of [0, 3, 1, 2]) {
    const chapter = chapters.nth(index);
    const start = Number(await chapter.getAttribute('data-start'));
    await chapter.click();
    await page.waitForFunction((time) => {
      const video = document.querySelector('video');
      const current = document.querySelector('.demo-chapters [aria-current="true"]');
      return (
        current &&
        Number(current.dataset.start) === time &&
        !video.paused &&
        !video.seeking &&
        video.currentTime >= time &&
        video.currentTime < time + 5
      );
    }, start);
  }
  await page.locator('video').evaluate((video) => video.pause());
}

async function checkLinkedCharts(page, summary) {
  // Every type should have the same color in the legend, time series and category bars.
  const palette = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.category rect'), (bar) => {
      const selector = '[data-category="' + bar.dataset.category + '"]';
      const swatch = document.querySelector('.quarter-legend ' + selector);
      const stack = document.querySelector('.quarter-layer' + selector + ' rect');
      return [
        getComputedStyle(bar).fill,
        getComputedStyle(swatch).backgroundColor,
        getComputedStyle(stack).fill,
      ];
    }),
  );
  assert.equal(new Set(palette.map(([color]) => color)).size, 3);
  for (const [bar, legend, stack] of palette) {
    assert.equal(bar, legend);
    assert.equal(bar, stack);
  }
  // The time chart masks categories. Its cached totals must remain intact for the other views.
  const health = page.getByRole('button', { name: /^Health-based,/ });
  const monitoring = page.getByRole('button', { name: /^Monitoring & reporting,/ });
  const allMonitoring = await monitoring.getAttribute('aria-label');
  await health.press('Enter');
  assert.equal(await monitoring.getAttribute('aria-label'), allMonitoring);
  await monitoring.press('Shift+Enter');
  assert.equal(await health.getAttribute('aria-pressed'), 'true');
  assert.equal(await monitoring.getAttribute('aria-pressed'), 'true');
  await monitoring.press('Shift+Enter');
  assert.equal(await monitoring.getAttribute('aria-pressed'), 'false');
  await page.getByLabel('Through', { exact: true }).selectOption('2021-Q4');
  assert.match(await summary.innerText(), /6,738/);
  for (const width of [390, 320, 768, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    // Wait for the resize observer before inspecting actual rendered dimensions.
    await page.waitForFunction(() =>
      ['#size-chart', '#type-chart', '#quarter-chart'].every((id) => {
        const host = document.querySelector(id);
        const svg = host.querySelector('svg');
        return (
          host.scrollWidth <= host.clientWidth + 1 && svg.viewBox.baseVal.width <= host.clientWidth + 1
        );
      }),
    );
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
}

async function checkSystemHistory(page, summary) {
  const search = page.locator('#system-query');
  await search.fill('Brook Park');
  await search.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  assert.equal(await search.evaluate((node) => node === document.activeElement), true);
  assert.equal(await page.locator('.search-results button').count(), 0);
  await search.fill('MN1580017');
  await search.press('Enter');
  await page.waitForFunction(
    () =>
      document.querySelector('.muni-sidebar.visible .muni-name')?.textContent === 'Brook Park city' &&
      document.querySelectorAll('.records-table tbody tr').length === 7,
  );
  assert.equal(await page.locator('.counties path:not([data-fips^="27"])').count(), 0);
  assert.equal(await page.locator('.crumb-muni').innerText(), 'Brook Park city');
  assert.equal(await page.locator('.muni-system-item').count(), 1);
  for (const label of await page.locator('.chart-scope').allTextContents()) {
    assert.match(label, /Minnesota statewide/);
  }
  await page.locator('.service-question summary').click();
  assert.match(await page.locator('.service-question blockquote').innerText(), /Brook Park .*MN1580017/);
  await page.locator('.val-zoom-state').click();
  assert.equal(await page.locator('.muni-sidebar.visible').count(), 0);
  await page.locator('#system-map-link').click();
  await page.locator('.muni-sidebar.visible').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.crumb-muni').innerText(), 'Brook Park city');
  await page.getByRole('button', { name: /^Health-based,/ }).press('Enter');
  await page.getByRole('button', { name: 'Remove Health-based', exact: true }).click();
  await page.waitForFunction(() => document.querySelectorAll('.records-table tbody tr').length === 7);
  const record = page.locator('.record-id').first();
  await record.click();
  assert.equal(
    await page.locator('.interval[aria-pressed="true"] text').textContent(),
    await record.textContent(),
  );
  await page.locator('.interval[aria-pressed="true"]').press('Enter');
  assert.equal(await page.locator('.record-active').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const timeline = document.querySelector('.timeline');
    return (
      timeline.scrollWidth <= timeline.clientWidth + 1 &&
      document.documentElement.scrollWidth <= innerWidth
    );
  });
  assert.equal(await page.locator('.interval').count(), 7);
  await page.locator('#map-reset').click();
  assert.match(await summary.innerText(), /348,448/);
}

async function check() {
  const name = process.argv[2] || 'chromium';
  const engine = { chromium, firefox }[name];
  if (!engine) throw new Error('Use chromium or firefox');
  const browser = await engine.launch({ executablePath: process.env.BROWSER_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 850 },
      reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (entry) => {
      if (entry.type() === 'error') errors.push(entry.text());
    });
    await page.goto(process.env.DASHBOARD_URL || 'http://127.0.0.1:8000/');
    const summary = page.locator('#quarter-summary');
    // Wait for real chart output so the release needs no global test API.
    await summary.locator('strong').waitFor();
    assert.equal(await page.evaluate(() => 'behindTheTap' in window), false);
    assert.match(await summary.innerText(), /348,448/);
    assert.equal(await page.locator('.counties path').count(), 0);

    assert.match(await page.locator('#coverage-summary').textContent(), /47,981 of 49,342/);
    assert.match(
      await page.locator('#coverage-detail').textContent(),
      /146 systems appear.*1,361 systems/,
    );
    await checkCountyDirectory(page);
    await checkServiceGeography(page);
    await checkMunicipalRoutes(page);
    await checkUnmappedSystem(page);
    await checkGuidedComparison(page, summary);
    await checkLinkedCharts(page, summary);
    await checkSystemHistory(page, summary);
    await checkLookupScrolling(page);
    await checkChapters(page);
    assert.deepEqual(errors, []);
    process.stdout.write(
      name +
        ' passed chart resize, quarter brush, keyboard search, city drilldown, system history, scrolling, pagination and reset.\n',
    );
  } finally {
    await browser.close();
  }
}

check().catch((error) => {
  process.stderr.write(String(error.stack || error) + '\n');
  process.exitCode = 1;
});
