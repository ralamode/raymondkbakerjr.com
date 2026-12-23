import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';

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

/** Where an element is drawn. Fails if it is not drawn at all. */
async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`${locator.toString()} is not laid out`);
  return box;
}

/** The career path's underline sits under one column at a time: which, counting from 0. */
const underlinedColumn = (page: Page) =>
  page
    .locator('.eras')
    .evaluate((el) => parseFloat(getComputedStyle(el, '::after').translate) / 100);

/** From the top of the page, past the two links in the header. */
async function tabToCareerPath(page: Page) {
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
}

async function expectNoHorizontalOverflow(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

for (const colorScheme of SCHEMES) {
  test.describe(`${colorScheme} scheme`, () => {
    test.use({ colorScheme });

    test('has no WCAG 2.1 AA violations', async ({ page }) => {
      await page.goto('/');
      const audit = () =>
        new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const { violations } = await audit();

      // The career path's hover areas lie over its labels, and axe skips the contrast of covered
      // text without failing. Measure it again with them out of the way, and allow no skips.
      await page.addStyleTag({ content: '.target { visibility: hidden }' });
      const uncovered = await audit();
      violations.push(
        ...uncovered.violations,
        ...uncovered.incomplete.filter((v) => v.id === 'color-contrast'),
      );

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
    off.forEach((d, i) => {
      expect(d, `stop ${i} at ${width}px`).toBeLessThan(2);
    });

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
    await page.setViewportSize({ width: 1440, height: 1200 });
    await page.goto('/');
    const latest = panel(page, 'workout planner');
    const first = panel(page, 'Four companies');
    await expect(latest).toBeVisible();
    await expect(first).toBeHidden();

    // The stop itself is the target, not only the words under it.
    await page.locator('.stop').first().hover();
    await expect(first).toBeVisible();
    await expect(latest).toBeHidden();

    // WCAG 1.4.13: what hover reveals must survive the pointer moving onto it.
    await first.getByRole('listitem').first().hover();
    await expect(first).toBeVisible();

    // Leaving by any side comes back to the latest chapter, until another is chosen.
    const drawing = await boxOf(page.locator('.drawing'));
    const beside = drawing.y + drawing.height / 2;
    for (const [x, y] of [
      [10, beside],
      [1430, beside],
      [700, 5],
    ]) {
      await page.locator('.stop').first().hover();
      await expect(first).toBeVisible();
      await page.mouse.move(x, y);
      await expect(latest).toBeVisible();
      await expect(first).toBeHidden();
    }

    await page.locator('.target').first().click();
    await page.mouse.move(700, 5);
    await expect(first).toBeVisible();
    await expect(latest).toBeHidden();
  });

  test('keeps the nozzle, underline and shade on the current chapter', async ({ page }) => {
    // The stops' positions along the line are written out in CSS, so a changed line breaks them.
    // Reduced motion also has to skip the animation, or these positions would be read mid-flight.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // Tall enough that hovering never scrolls, which would move every position.
    await page.setViewportSize({ width: 1280, height: 1600 });
    await page.goto('/');
    const tip = async () => {
      const box = await boxOf(page.locator('.nozzle'));
      return { x: box.x + box.width / 2, y: box.y + box.height };
    };

    const checkAt = async (i: number) => {
      await expect.poll(() => underlinedColumn(page), `underline under ${i}`).toBe(i);
      const stop = await boxOf(page.locator('.stop').nth(i));
      const { x, y } = await tip();
      expect(Math.abs(x - (stop.x + stop.width / 2)), `stop ${i} across`).toBeLessThan(1.5);
      expect(y, `stop ${i} clear of the dot`).toBeLessThan(stop.y);
      expect(stop.y - y, `stop ${i} close to the dot`).toBeLessThan(12);

      const printedTo = await page.locator('.printed').evaluate((el: SVGPathElement) => {
        const printed = 1 - parseFloat(getComputedStyle(el).strokeDashoffset) / 100;
        const end = el.getPointAtLength(el.getTotalLength() * printed);
        return end.matrixTransform(el.getScreenCTM() ?? undefined).x;
      });
      expect(Math.abs(printedTo - x), `line printed to ${i}`).toBeLessThan(1.5);

      // Hit testing respects the clip, so this is where the shade is, not what its style says.
      const drawing = await boxOf(page.locator('.drawing'));
      const shaded = await page.evaluate(
        ([across, down]) =>
          [-4, 4].map((dx) =>
            document.elementsFromPoint(across + dx, down).some((el) => el.matches('.shade')),
          ),
        [stop.x + stop.width / 2, drawing.y + drawing.height - 12],
      );
      expect(shaded, `shade ends at ${i}`).toEqual([i > 0, false]);
    };

    await checkAt(5);
    for (let i = 0; i < 6; i++) {
      await page.locator('.target').nth(i).hover();
      await checkAt(i);
    }

    // Everything returns to the chosen chapter together, and stays with a newly chosen one.
    await page.mouse.move(0, 0);
    await checkAt(5);
    await page.locator('.target').nth(1).click();
    await page.locator('.target').nth(3).hover();
    await checkAt(3);
    await page.mouse.move(0, 0);
    await checkAt(1);
  });

  test('waits before following the pointer, and skips the travel on request', async ({ page }) => {
    // Without the wait, chapters crossed on the way down to the text would replace that text.
    const eras = page.locator('.eras');
    await page.goto('/');
    await expect(eras).toHaveCSS('transition-delay', '0s, 0s');
    await page.locator('.target').first().hover();
    await expect(eras).toHaveCSS('transition-delay', '0.1s, 0.1s');
    await expect(eras).toHaveCSS('transition-duration', '0.45s, 0.45s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(eras).toHaveCSS('transition-duration', '0s, 0s');
  });

  // Browsers leave backgrounds out of print by default, so what is behind it is paper.
  for (const [name, media, paper] of [
    ['a light high-contrast theme', { forcedColors: 'active', colorScheme: 'light' }, null],
    ['a dark high-contrast theme', { forcedColors: 'active', colorScheme: 'dark' }, null],
    ['print', { media: 'print', colorScheme: 'light' }, 'rgb(255, 255, 255)'],
  ] as const) {
    test(`stays visible in ${name}`, async ({ page }) => {
      await page.emulateMedia(media);
      await page.goto('/');
      const { behind, ...parts } = await page.locator('.eras').evaluate((el) => {
        const style = (selector: string) => getComputedStyle(el.querySelector(selector)!);
        const underline = getComputedStyle(el, '::after');
        return {
          behind: getComputedStyle(el.closest('section')!).backgroundColor,
          line: style('.printed').stroke,
          nozzle: style('.nozzle').fill,
          label: style('.name').color,
          underline: underline.backgroundColor,
        };
      });
      const ground = paper ?? behind;
      for (const [part, colour] of Object.entries(parts)) {
        expect(colour, `${part} against ${ground}`).not.toBe(ground);
      }

      // The narrow line is a background, which only shows if it opts out of being replaced.
      await page.setViewportSize({ width: 390, height: 900 });
      const narrow = await page.locator('.eras').evaluate((el) => {
        const line = getComputedStyle(el, '::before');
        return { colour: line.backgroundColor, printed: line.printColorAdjust };
      });
      expect(narrow.colour, `narrow line against ${ground}`).not.toBe(ground);
      expect(narrow.printed).toBe('exact');
    });
  }

  test('is settled as soon as the window becomes wide enough for the line', async ({ page }) => {
    // Animated or delayed styles would otherwise start here, with every chapter's text overlapping.
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/');
    await page.setViewportSize({ width: 1280, height: 900 });
    const state = await page.evaluate(() => ({
      panels: [...document.querySelectorAll('.panel')].filter(
        (el) => getComputedStyle(el).visibility === 'visible',
      ).length,
      moving: document.getAnimations().length,
    }));
    expect(state).toEqual({ panels: 1, moving: 0 });
  });

  test('shows only the current chapter and its era at full strength', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const lit = () =>
      page.locator('.eras').evaluate((el) => {
        const full = getComputedStyle(el.querySelector('.panel')!).getPropertyValue('--foreground');
        const probe = el.appendChild(document.createElement('li'));
        probe.style.color = full;
        const white = getComputedStyle(probe).color;
        probe.remove();
        return [...el.querySelectorAll('h3, .dates, .name, .highlight')]
          .filter((each) => getComputedStyle(each).color === white)
          .map((each) => each.textContent.trim().split(/\s+/)[0]);
      });

    await expect.poll(lit).toEqual(['mat-plan', '2026–present', 'Side', '1K+']);
    await page.locator('.target').nth(4).hover();
    await expect.poll(lit).toEqual(['LinkedIn', '2013–2026', 'Developer', '~26,000']);
    await page.mouse.move(0, 0);
    await expect.poll(lit).toEqual(['mat-plan', '2026–present', 'Side', '1K+']);
  });

  test('works from the keyboard, with visible focus', async ({ page }) => {
    await page.goto('/');
    await tabToCareerPath(page);
    const current = page.getByRole('radio', { name: /Side project/ });
    await expect(current).toBeFocused();
    await expect(page.locator('.name', { hasText: 'Side project' })).toHaveCSS(
      'outline-style',
      'solid',
    );

    await page.keyboard.press('ArrowLeft');
    await expect(page.getByRole('radio', { name: /Developer experience/ })).toBeChecked();
    await expect(panel(page, 'opt-in CI cache')).toBeVisible();
    await expect(panel(page, 'workout planner')).toBeHidden();
  });

  test('follows the arrow keys through every chapter, wherever the pointer rests', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1280, height: 1200 });
    await page.goto('/');
    await page.locator('.target').nth(1).hover();
    await tabToCareerPath(page);

    const state = () =>
      page.locator('.eras').evaluate((el) => {
        const chapters = [...el.querySelectorAll('.chapter')];
        const names = chapters.map((each) => each.querySelector('.name')!);
        const focused = chapters.findIndex((each) => each.contains(document.activeElement));
        const style = getComputedStyle(names[focused]);
        const ring = parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth);
        const next = names[focused + 1]?.getBoundingClientRect().left ?? Infinity;
        return {
          focused,
          open: chapters.flatMap((each, i) =>
            getComputedStyle(each.querySelector('.panel')!).visibility === 'visible' ? [i] : [],
          ),
          underlined: parseFloat(getComputedStyle(el, '::after').translate) / 100,
          ringClearsNextLabel: names[focused].getBoundingClientRect().right + ring < next,
        };
      });
    // The latest chapter's link stays reachable too, though focus has left the radio button.
    await page.keyboard.press('Tab');
    await expect(page.locator('.eras')).toHaveCSS('transition-delay', '0s, 0s');
    await expect(page.getByRole('link', { name: 'See the mat-plan code' })).toBeFocused();
    await expect(panel(page, 'workout planner')).toBeVisible();
    await expect(page.locator('.era h3', { hasText: 'mat-plan' })).toHaveCSS(
      'color',
      'rgb(255, 255, 255)',
    );
    await page.keyboard.press('Shift+Tab');

    for (let i = 5; i >= 0; i--) {
      await expect
        .poll(state)
        .toEqual({ focused: i, open: [i], underlined: i, ringClearsNextLabel: true });
      await page.keyboard.press('ArrowLeft');
    }

    // A click hands control back to the pointer.
    await page.locator('.target').nth(2).click();
    await page.locator('.target').nth(4).hover();
    await expect(panel(page, 'opt-in CI cache')).toBeVisible();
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
    const s = getComputedStyle(document.activeElement!);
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
    const { height } = await boxOf(page.getByRole('link', { name, exact: true }));
    expect(height, `${name} touch target`).toBeGreaterThanOrEqual(44);
  }
});

// 320px is where layouts break. 640px is the CSS viewport a 1280px window gives at 200% browser
// zoom, which is a WCAG requirement and not merely a narrow phone.
for (const width of [320, 375, 640, 768, 1024, 1088, 1440]) {
  test(`does not overflow horizontally at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expectNoHorizontalOverflow(page);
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

  await expectNoHorizontalOverflow(page);
});
