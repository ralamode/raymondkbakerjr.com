/** The metadata guard must reject broken build output. Mutate copies of the real build rather than
 * maintaining a second, hand-written HTML fixture that could drift away from Astro's output. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

const dist = resolve('dist');
const audit = resolve('scripts/audit-dist.mjs');

function rejects(name, mutate, message) {
  test(name, async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'metadata-audit-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const fixture = join(dir, 'dist');
    await cp(dist, fixture, { recursive: true });
    await mutate(fixture);

    const result = spawnSync(process.execPath, [audit], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 1, result.stderr);
    assert.ok(result.stderr.includes(message), result.stderr);
  });
}

function replace(file, pattern, replacement = '') {
  return async (fixture) => {
    const path = join(fixture, file);
    const original = await readFile(path, 'utf8');
    const changed = original.replace(pattern, replacement);
    assert.notEqual(changed, original, `mutation did not match ${file}`);
    await writeFile(path, changed);
  };
}

for (const key of [
  'og:type',
  'og:site_name',
  'og:title',
  'og:description',
  'og:url',
  'og:image',
  'og:image:type',
  'og:image:width',
  'og:image:height',
  'og:image:alt',
  'twitter:card',
  'twitter:title',
  'twitter:description',
  'twitter:image',
  'twitter:image:alt',
]) {
  rejects(
    `missing ${key}`,
    replace('index.html', new RegExp(`<meta (?:property|name)="${key}"[^>]*>`)),
    `incorrect or missing ${key}`,
  );
}

for (const [path, label] of [
  ['favicon.svg', 'SVG favicon'],
  ['favicon.ico', 'ICO favicon'],
  ['apple-touch-icon.png', 'touch icon'],
]) {
  rejects(
    `missing ${label} link`,
    replace('index.html', new RegExp(`<link[^>]*href="/${path.replace('.', '\\.')}"[^>]*>`)),
    `is missing ${label}`,
  );
}

for (const scheme of ['dark', 'light']) {
  rejects(
    `missing ${scheme} theme color`,
    replace('index.html', new RegExp(`<meta[^>]*name="theme-color"[^>]*${scheme}[^>]*>`)),
    `missing the ${scheme} theme color`,
  );
}

for (const image of ['og-image.png', 'apple-touch-icon.png']) {
  rejects(`missing ${image}`, (fixture) => unlink(join(fixture, image)), `${image} is missing`);
  rejects(
    `wrong dimensions for ${image}`,
    async (fixture) => {
      const path = join(fixture, image);
      const png = await readFile(path);
      png.writeUInt32BE(1, 16);
      await writeFile(path, png);
    },
    `${image} is missing or is not`,
  );
}

rejects(
  'canonical uses the wrong host',
  replace('index.html', 'href="https://raybaker.dev/"', 'href="https://raybaker.dev.example/"'),
  'which is not on https://raybaker.dev',
);
rejects(
  'social URL disagrees with canonical',
  replace(
    'index.html',
    'property="og:url" content="https://raybaker.dev/"',
    'property="og:url" content="https://raybaker.dev/about"',
  ),
  'incorrect or missing og:url',
);
rejects('robots omits sitemap', replace('robots.txt', /^Sitemap:.*$/m), 'robots.txt does not name');
rejects(
  'robots blocks the homepage',
  replace('robots.txt', 'Allow: /', 'Disallow: /'),
  'does not allow crawling the homepage',
);
rejects(
  'sitemap omits the homepage',
  replace('sitemap.xml', /<url>\s*<loc>[^<]+<\/loc>\s*<\/url>/),
  'sitemap.xml does not list',
);
rejects(
  'sitemap lists a redirect',
  replace(
    'sitemap.xml',
    '<loc>https://raybaker.dev/</loc>',
    '<loc>https://raybaker.dev/about</loc>',
  ),
  'sitemap.xml does not list',
);
rejects(
  'missing structured data',
  replace('index.html', /<script type="application\/ld\+json">[\s\S]*?<\/script>/),
  'missing the canonical Schema.org Person',
);
rejects(
  'invalid structured data',
  replace('index.html', /(<script type="application\/ld\+json">)[\s\S]*?(<\/script>)/, '$1{$2'),
  'invalid Person JSON-LD',
);
rejects(
  'structured data replaced by an executable script',
  replace('index.html', 'type="application/ld+json"', 'type="text/javascript"'),
  'the budget is zero',
);
