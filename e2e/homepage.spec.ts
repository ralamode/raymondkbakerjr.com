import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/**
 * The homepage's accessibility and layout claims, as assertions.
 *
 * This site advertises accessibility and performance expertise, so a violation here is a
 * credibility failure rather than a cosmetic bug. These checks were run by hand while the page
 * was built; this is what makes them survive the next change.
 *
 * Deliberately narrow. AGENTS.md asks for a handful of critical checks rather than a broad suite,
 * and what matters is that the page is reachable, legible and does not overflow, not that every
 * pixel is pinned.
 */

const SCHEMES = ['light', 'dark'] as const;

for (const colorScheme of SCHEMES) {
  test.describe(`${colorScheme} scheme`, () => {
    test.use({ colorScheme });

    test('has no WCAG 2.1 AA violations', async ({ page }) => {
      await page.goto('/');
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      // Name the rule and the element, so a failure is actionable without opening a trace.
      expect(
        violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
      ).toEqual([]);
    });
  });
}

test('exposes the structure a screen reader needs', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('banner')).toContainText('Ray Baker');
  await expect(page.getByRole('contentinfo')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toHaveCount(1);

  // Real anchors with real destinations, and not forced into a new tab.
  const nav = page.getByRole('navigation', { name: 'Primary' });
  for (const [name, href] of [
    ['GitHub', 'https://github.com/ralamode'],
    ['LinkedIn', 'https://www.linkedin.com/in/raymondbaker'],
  ]) {
    await expect(nav.getByRole('link', { name })).toHaveAttribute('href', href);
  }
  await expect(page.getByRole('link', { name: 'Message me on LinkedIn' })).toHaveAttribute(
    'href',
    'https://www.linkedin.com/in/raymondbaker',
  );
  await expect(page.locator('a[target]')).toHaveCount(0);

  const levels = await page
    .locator('h1, h2, h3, h4, h5, h6')
    .evaluateAll((nodes) => nodes.map((n) => Number(n.tagName[1])));
  expect(levels[0]).toBe(1);
  for (let i = 1; i < levels.length; i++) {
    expect(levels[i] - levels[i - 1], `heading ${i} skips a level`).toBeLessThanOrEqual(1);
  }
});

test('puts every stop on the line and keeps the labels clear of each other', async ({ page }) => {
  // The stops are HTML and the line is SVG, and they only agree by arithmetic. Adding a chapter
  // without extending the line is the likely way to break it.
  for (const width of [1088, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const off = await page.evaluate(() => {
      const line = document.querySelector<SVGPathElement>('.filament')!;
      const toScreen = line.getScreenCTM()!;
      const length = line.getTotalLength();
      const points = Array.from({ length: 1201 }, (_, i) =>
        line.getPointAtLength((length * i) / 1200).matrixTransform(toScreen),
      );
      return [...document.querySelectorAll('.stop')].map((stop) => {
        const box = stop.getBoundingClientRect();
        const x = box.left + box.width / 2;
        const y = box.top + box.height / 2;
        return Math.min(...points.map((p) => Math.hypot(p.x - x, p.y - y)));
      });
    });
    expect(off).toHaveLength(6);
    off.forEach((d, i) => expect(d, `stop ${i} at ${width}px`).toBeLessThan(2));

    // The headings and titles share a grid with overlapping areas, so check they do not collide.
    const edges = await page.evaluate(() => {
      const boxes = (selector: string) =>
        [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
      return {
        eraBottom: Math.max(...boxes('.era > h3').map((b) => b.bottom)),
        nameTop: Math.min(...boxes('.chapter .name').map((b) => b.top)),
        nameBottom: Math.max(...boxes('.chapter .name').map((b) => b.bottom)),
        panelTop: Math.min(...boxes('.panel').map((b) => b.top)),
      };
    });
    expect(edges.nameTop).toBeGreaterThanOrEqual(edges.eraBottom);
    expect(edges.panelTop).toBeGreaterThanOrEqual(edges.nameBottom);
  }
});

test.describe('career path', () => {
  const panel = (page: Page, text: string) => page.locator('.panel', { hasText: text });

  test('previews a chapter on hover and keeps the chosen one', async ({ page }) => {
    await page.goto('/');
    const chosen = panel(page, 'opt-in CI cache');
    const other = panel(page, 'workout planner');
    await expect(chosen).toBeVisible();
    await expect(other).toBeHidden();

    // The stop itself is the target, not only the words under it.
    await page.locator('.stop').last().hover();
    await expect(other).toBeVisible();
    await expect(chosen).toBeHidden();

    // WCAG 1.4.13: what hover reveals must survive the pointer moving onto it.
    await other.getByRole('link').hover();
    await expect(other).toBeVisible();

    await page.getByRole('heading', { level: 1 }).hover();
    await expect(chosen).toBeVisible();

    await page.locator('.target').last().click();
    await page.getByRole('heading', { level: 1 }).hover();
    await expect(other).toBeVisible();
    await expect(chosen).toBeHidden();
  });

  test('works from the keyboard, with visible focus', async ({ page }) => {
    await page.goto('/');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    const current = page.getByRole('radio', { name: /Developer experience/ });
    await expect(current).toBeFocused();
    await expect(page.locator('.name', { hasText: 'Developer experience' })).toHaveCSS(
      'outline-style',
      'solid',
    );

    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('radio', { name: /UX and accessibility/ })).toBeChecked();
    await expect(panel(page, 'design system migration')).toBeVisible();
    await expect(panel(page, 'opt-in CI cache')).toBeHidden();
  });

  test('shows every chapter on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/');
    const panels = page.locator('.panel');
    await expect(panels).toHaveCount(6);
    for (const each of await panels.all()) await expect(each).toBeVisible();
    await expect(page.getByRole('radio')).toHaveCount(0);
  });
});

test('publishes no contact details', async ({ page }) => {
  await page.goto('/');
  // docs/content-policy.md. audit-dist covers the built file; this covers what a reader sees.
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(/\(?\b\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/);
  expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
});

test('shows the GitHub activity graph', async ({ page }) => {
  await page.goto('/');
  // The build leaves the graph out when GitHub's page cannot be read, so that a deploy never
  // depends on it. This is where a change to that page is noticed.
  await expect(page.locator('figcaption')).toHaveText(
    /^\s*[\d,]+ GitHub contributions since [A-Z][a-z]+ \d{4}\s*$/,
  );
  await expect(page.locator('figure svg path').first()).toBeVisible();
});

test('is operable by keyboard, with a visible focus indicator', async ({ page }) => {
  await page.goto('/');

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'LinkedIn', exact: true })).toBeFocused();

  // `:focus-visible` must actually draw something. An outline removed without a replacement is
  // the most common way a keyboard user gets stranded.
  const outline = await page.evaluate(() => {
    const s = getComputedStyle(document.activeElement as Element);
    return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) };
  });
  expect(outline.style).not.toBe('none');
  expect(outline.width).toBeGreaterThanOrEqual(2);
});

test('gives each link a 44px touch target', async ({ page }) => {
  // Narrow, where every chapter and so every link is on the page at once.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/');
  for (const name of ['GitHub', 'LinkedIn', 'See the mat-plan code', 'Message me on LinkedIn']) {
    const box = await page.getByRole('link', { name, exact: true }).boundingBox();
    expect(box, `${name} should be laid out`).not.toBeNull();
    expect(box!.height, `${name} touch target`).toBeGreaterThanOrEqual(44);
  }
});

// 320px is where layouts break. 640px is the CSS viewport a 1280px window gives at 200% browser
// zoom, which is a WCAG requirement and not merely a narrow phone.
for (const width of [320, 375, 640, 768, 1024, 1088, 1440]) {
  test(`does not overflow horizontally at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
  });
}

test('respects a reader who has raised their default font size', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/');

  const size = () =>
    page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('h1')!).fontSize));
  const before = await size();

  // The browser's default-font-size setting, which `px` type silently ignores. Page zoom is a
  // separate control; this is the one the rem type scale exists for.
  await page.addStyleTag({ content: 'html { font-size: 32px }' });
  expect(await size()).toBeGreaterThan(before);

  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
});
