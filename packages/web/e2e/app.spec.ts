import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Keep tests offline and fast: satellite tiles are not needed.
test.beforeEach(async ({ page }) => {
  await page.route(/arcgisonline\.com|tile\.openstreetmap/, (route) => route.abort());
});

async function designReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as unknown as { cornpath?: { design: unknown } }).cornpath?.design,
    null,
    {
      timeout: 60_000,
    },
  );
}

async function downloadOf(page: Page, selector: string) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click(selector)]);
  const path = await download.path();
  return { name: download.suggestedFilename(), data: readFileSync(path) };
}

test('sample field designs a maze that passes every check and exports every format', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('#empty')).toBeVisible();
  await page.click('#empty-sample');
  await designReady(page);
  await expect(page.locator('.verdict')).toHaveText(/Ready to cut/);
  await expect(page.locator('.checks-list')).toContainText('Solvable at mower width');
  await expect(page.locator('.marker-station')).toHaveCount(6);
  await expect(page.locator('.marker-gate.entrance')).toHaveCount(1);
  await expect(page.locator('.marker-gate.exit')).toHaveCount(1);
  await expect(page.locator('#build-info')).toContainText(/Cornpath v\d+\.\d+\.\d+ · build \d+/);

  const geojson = await downloadOf(page, '[data-export="geojson"]');
  expect(geojson.name).toBe('prairie-sky-corn-maze.geojson');
  const fc = JSON.parse(geojson.data.toString());
  expect(fc.type).toBe('FeatureCollection');
  expect(
    fc.features.some((f: { properties: { layer: string } }) => f.properties.layer === 'paths'),
  ).toBe(true);

  const kml = await downloadOf(page, '[data-export="kml"]');
  expect(kml.data.toString()).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');

  const shp = await downloadOf(page, '[data-export="shp"]');
  expect(shp.name).toMatch(/shapefile\.zip$/);
  expect(shp.data.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

  const csv = await downloadOf(page, '[data-export="csv"]');
  expect(csv.data.toString().split('\n')[0]).toMatch(/^row,cut,/);

  const svg = await downloadOf(page, '[data-export="map-svg"]');
  expect(svg.data.toString()).toContain('Prairie Sky Corn Maze');

  const png = await downloadOf(page, '[data-export="map-png"]');
  expect(png.data.subarray(1, 4).toString()).toBe('PNG');

  const staff = await downloadOf(page, '[data-export="staff"]');
  expect(staff.data.toString()).toContain('ANSWER KEY');
});

test('tracing a boundary on the map creates a field and a maze', async ({ page }) => {
  await page.goto('/');
  await page.fill('#goto', '42.0088, -93.7026');
  await page.click('#goto-form button[type=submit]');
  await page.waitForTimeout(2500);
  await page.click('#trace');
  await expect(page.locator('#banner')).toBeVisible();
  const map = page.locator('#map');
  const box = (await map.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const pts = [
    [cx - 220, cy - 160],
    [cx + 220, cy - 160],
    [cx + 220, cy + 160],
    [cx - 220, cy + 160],
  ];
  for (const [x, y] of pts) await page.mouse.click(x!, y!);
  await page.mouse.click(pts[0]![0]!, pts[0]![1]!);
  await expect(page.locator('#banner')).toBeHidden();
  await expect(page.locator('#field-info')).toContainText(/acres/);
  await designReady(page);
  await expect(page.locator('.verdict')).toHaveText(/Ready to cut/);
});

test('art, units and project files', async ({ page }) => {
  await page.goto('/');
  await page.click('#sample');
  await designReady(page);
  await page.selectOption('#add-theme', 'tractor');
  await expect(page.locator('.layers li')).toHaveCount(3);
  await expect(page.locator('#layer-editor')).toBeVisible();
  await page.click('#add-text');
  await page.fill('#layer-editor textarea', 'HELLO');
  await expect(page.locator('.layers li.selected .name')).toContainText('HELLO');
  await page.click('[data-units="metric"]');
  await expect(page.locator('[data-unit="length"]').first()).toHaveText('m');
  await expect(page.locator('#row-spacing')).toHaveValue('76.2');
  await page.click('#difficulty button[data-value="hard"]');
  await page.waitForFunction(
    () =>
      (window as unknown as { cornpath: { design?: { options: { difficulty: string } } } }).cornpath
        .design?.options.difficulty === 'hard',
  );

  const saved = await downloadOf(page, '#save-project');
  expect(saved.name).toMatch(/\.cornpath\.json$/);
  const project = JSON.parse(saved.data.toString());
  expect(project.format).toBe('cornpath-project');
  expect(project.design.art).toHaveLength(4);

  page.once('dialog', (d) => d.accept());
  await page.click('#new-project');
  await expect(page.locator('#empty')).toBeVisible();
  await page.setInputFiles('#open-project', {
    name: 'maze.cornpath.json',
    mimeType: 'application/json',
    buffer: saved.data,
  });
  await expect(page.locator('.layers li')).toHaveCount(4);
  await designReady(page);
  await expect(page.locator('#difficulty button.active')).toHaveText('Hard');
});
