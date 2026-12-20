import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TEST_DIR, '..');
const PLACEHOLDER_ORIGIN = 'https://sg-rent-compass.pages.dev';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const NO_CACHE = 'public, max-age=0, must-revalidate';
const SHORT_CACHE = 'public, max-age=3600, must-revalidate';

const SEO_FILES = [
  'robots.txt',
  'sitemap.xml',
  'index.html',
  'guides/cbd.html',
  'guides/ntu.html',
  'guides/nus.html',
  'guides/smu.html',
];

const THIRD_PARTY_URLS = [
  'http://www.w3.org/2000/svg',
  'http://www.sitemaps.org/schemas/sitemap/0.9',
  'https://schema.org',
  'https://www.propertyguru.com.sg/property-for-rent',
  'https://www.99.co/singapore/rent',
  'https://www.carousell.sg/',
  'https://www.hdb.gov.sg/',
  'https://www.ura.gov.sg/property-market-information/pmiResidentialRentalByProject',
];

function readProjectFile(relativeFile) {
  return readFileSync(path.join(PROJECT_ROOT, ...relativeFile.split('/')), 'utf8');
}

function mapHeaders(entries) {
  const result = new Map();
  for (const header of entries) {
    result.set(header.key.toLowerCase(), header.value);
  }
  return result;
}

function vercelHeadersFor(config, source) {
  const matchingRule = config.headers.find((rule) => rule.source === source);
  assert.ok(matchingRule, `expected a Vercel header rule for ${source}`);
  return mapHeaders(matchingRule.headers);
}

function parseCloudflareHeaders(text) {
  const rules = new Map();
  let currentRule = null;

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const lineNumber = index + 1;
    if (!rawLine.trim() || rawLine.trimStart().startsWith('#')) {
      continue;
    }

    if (!/^\s/.test(rawLine)) {
      currentRule = rawLine.trim();
      assert.equal(rules.has(currentRule), false, `${currentRule} should only appear once`);
      rules.set(currentRule, new Map());
      continue;
    }

    assert.ok(currentRule, `header line ${lineNumber} must follow a path rule`);
    const colonIndex = rawLine.indexOf(':');
    assert.ok(colonIndex > 0, `header line ${lineNumber} must contain a colon`);
    const key = rawLine.slice(0, colonIndex).trim().toLowerCase();
    const value = rawLine.slice(colonIndex + 1).trim();
    assert.ok(key && value, `header line ${lineNumber} must have a key and value`);
    assert.equal(rules.get(currentRule).has(key), false, `${currentRule} duplicates ${key}`);
    rules.get(currentRule).set(key, value);
  }

  return rules;
}

function createDomainFixture(t) {
  const fixtureRoot = mkdtempSync(path.join(tmpdir(), 'sg-rent-compass-domain-'));
  t.after(() => rmSync(fixtureRoot, { recursive: true, force: true }));

  mkdirSync(path.join(fixtureRoot, 'scripts'), { recursive: true });
  for (const relativeFile of ['scripts/set-domain.mjs', 'robots.txt', 'sitemap.xml', 'index.html']) {
    copyFileSync(
      path.join(PROJECT_ROOT, ...relativeFile.split('/')),
      path.join(fixtureRoot, ...relativeFile.split('/')),
    );
  }
  cpSync(path.join(PROJECT_ROOT, 'guides'), path.join(fixtureRoot, 'guides'), { recursive: true });

  return fixtureRoot;
}

function snapshotFiles(root, relativeFiles) {
  return Object.fromEntries(
    relativeFiles.map((relativeFile) => [
      relativeFile,
      readFileSync(path.join(root, ...relativeFile.split('/')), 'utf8'),
    ]),
  );
}

function runSetDomain(root, args) {
  return spawnSync(
    process.execPath,
    [path.join(root, 'scripts', 'set-domain.mjs'), ...args],
    { cwd: root, encoding: 'utf8' },
  );
}

function baseOrigin(url) {
  return new URL(url).origin;
}

test('vercel.json enables zero-build static output, clean URL behavior, and matching headers', () => {
  const config = JSON.parse(readProjectFile('vercel.json'));

  assert.equal(config.framework, null);
  assert.equal(config.cleanUrls, false);
  assert.equal(config.outputDirectory, '.');

  const allHeaders = vercelHeadersFor(config, '/(.*)');
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(allHeaders.get(key), value);
  }

  assert.equal(vercelHeadersFor(config, '/').get('cache-control'), NO_CACHE);
  assert.equal(vercelHeadersFor(config, '/(.*)\\.html').get('cache-control'), NO_CACHE);
  assert.equal(vercelHeadersFor(config, '/guides/(.*)\\.html').get('cache-control'), NO_CACHE);
  assert.equal(vercelHeadersFor(config, '/styles.css').get('cache-control'), SHORT_CACHE);
  assert.equal(vercelHeadersFor(config, '/src/(.*)').get('cache-control'), SHORT_CACHE);
  assert.equal(allHeaders.has('content-security-policy'), false);
});

test('_headers applies security headers and cache rules for Cloudflare Pages', () => {
  const rules = parseCloudflareHeaders(readProjectFile('_headers'));

  const allHeaders = rules.get('/*');
  assert.ok(allHeaders, 'expected the /* security rule');
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    assert.equal(allHeaders.get(key), value);
  }
  assert.equal(allHeaders.has('content-security-policy'), false);

  assert.equal(rules.get('/').get('cache-control'), NO_CACHE);
  assert.equal(rules.get('/*.html').get('cache-control'), NO_CACHE);
  assert.equal(rules.get('/guides/*.html').get('cache-control'), NO_CACHE);
  assert.equal(rules.get('/styles.css').get('cache-control'), SHORT_CACHE);
  assert.equal(rules.get('/src/*').get('cache-control'), SHORT_CACHE);
});

test('set-domain.mjs rejects invalid origins without mutating SEO files', (t) => {
  const fixtureRoot = createDomainFixture(t);
  const before = snapshotFiles(fixtureRoot, SEO_FILES);
  const invalidOrigins = [
    'http://sg-rent-compass.pages.dev',
    'https://sg-rent-compass.pages.dev/guides/nus.html',
    'https://sg-rent-compass.pages.dev/?preview=1',
    'https://sg-rent-compass.pages.dev/?',
    'https://sg-rent-compass.pages.dev/#top',
    'https://user:pass@sg-rent-compass.pages.dev',
    'https://user@sg-rent-compass.pages.dev',
    'https://sg-rent-compass.pages.dev//',
    'not-a-url',
  ];

  for (const invalidOrigin of invalidOrigins) {
    const result = runSetDomain(fixtureRoot, [invalidOrigin]);
    assert.notEqual(result.status, 0, `${invalidOrigin} should be rejected`);
    assert.match(result.stderr, /^Error:/m);
    assert.equal(result.stdout, '');
  }

  assert.deepEqual(snapshotFiles(fixtureRoot, SEO_FILES), before);
});

test('set-domain.mjs --dry-run reports every planned file without mutating the copy', (t) => {
  const fixtureRoot = createDomainFixture(t);
  const before = snapshotFiles(fixtureRoot, SEO_FILES);
  const result = runSetDomain(fixtureRoot, ['https://rent.example.com/', '--dry-run']);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Dry run: no files written/);
  assert.match(result.stdout, /Planned changes:/);
  for (const relativeFile of SEO_FILES) {
    assert.ok(
      result.stdout.includes(`- ${relativeFile}`),
      `dry-run output should list ${relativeFile}`,
    );
  }
  assert.deepEqual(snapshotFiles(fixtureRoot, SEO_FILES), before);
});

test('set-domain.mjs updates site-origin URLs only and preserves third-party links', (t) => {
  const fixtureRoot = createDomainFixture(t);
  const nextOrigin = 'https://rent.example.com';
  const originalJsonLd = JSON.parse(
    readProjectFile('index.html').match(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
    )[1],
  );
  assert.equal(originalJsonLd.url, `${PLACEHOLDER_ORIGIN}/`);

  const beforeAll = SEO_FILES.map((relativeFile) => readProjectFile(relativeFile)).join('\n');
  for (const thirdPartyUrl of THIRD_PARTY_URLS) {
    assert.ok(beforeAll.includes(thirdPartyUrl), `fixture should contain ${thirdPartyUrl}`);
  }

  const result = runSetDomain(fixtureRoot, [`${nextOrigin}/`]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Changed files:/);
  for (const relativeFile of SEO_FILES) {
    assert.ok(result.stdout.includes(`- ${relativeFile}`), `output should list ${relativeFile}`);
  }

  const after = snapshotFiles(fixtureRoot, SEO_FILES);
  const afterAll = Object.values(after).join('\n');
  for (const relativeFile of SEO_FILES) {
    assert.equal(
      after[relativeFile].includes(PLACEHOLDER_ORIGIN),
      false,
      `${relativeFile} should not retain the old site origin`,
    );
    assert.ok(
      after[relativeFile].includes(nextOrigin),
      `${relativeFile} should contain the new site origin`,
    );
  }
  for (const thirdPartyUrl of THIRD_PARTY_URLS) {
    assert.ok(afterAll.includes(thirdPartyUrl), `third-party URL changed: ${thirdPartyUrl}`);
  }

  assert.equal(after['robots.txt'].trim(), `User-agent: *\nAllow: /\n\nSitemap: ${nextOrigin}/sitemap.xml`);
  for (const loc of after['sitemap.xml'].matchAll(/<loc>([^<]+)<\/loc>/g)) {
    assert.equal(baseOrigin(loc[1]), nextOrigin);
  }
  assert.match(after['index.html'], new RegExp(`rel="canonical" href="${nextOrigin}/"`));
  assert.match(after['index.html'], new RegExp(`property="og:url" content="${nextOrigin}/"`));

  const updatedJsonLd = JSON.parse(
    after['index.html'].match(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
    )[1],
  );
  assert.equal(updatedJsonLd.url, `${nextOrigin}/`);

  for (const guideName of ['cbd.html', 'ntu.html', 'nus.html', 'smu.html']) {
    const relativeFile = `guides/${guideName}`;
    const expectedUrl = `${nextOrigin}/${relativeFile}`;
    assert.match(after[relativeFile], new RegExp(`rel="canonical" href="${expectedUrl}"`));
    assert.match(after[relativeFile], new RegExp(`property="og:url" content="${expectedUrl}"`));
    const jsonLd = JSON.parse(
      after[relativeFile].match(
        /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
      )[1],
    );
    assert.equal(jsonLd.url, expectedUrl);
    assert.equal(jsonLd.isPartOf.url, `${nextOrigin}/`);
  }
});

test('set-domain.mjs fails clearly and writes nothing when a file has no matching origin', (t) => {
  const fixtureRoot = createDomainFixture(t);
  const robotsPath = path.join(fixtureRoot, 'robots.txt');
  writeFileSync(robotsPath, 'User-agent: *\nAllow: /\n', 'utf8');
  const before = snapshotFiles(fixtureRoot, SEO_FILES);

  const result = runSetDomain(fixtureRoot, ['https://rent.example.com']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /No matching site origin found in robots\.txt/);
  assert.doesNotMatch(result.stderr, /\n\s+at\s/);
  assert.deepEqual(snapshotFiles(fixtureRoot, SEO_FILES), before);
});

test('existing sitemap, robots, index, and guide metadata share one HTTPS placeholder origin', () => {
  const origins = new Set();

  const robotsMatch = readProjectFile('robots.txt').match(/^Sitemap:\s*(\S+)\s*$/m);
  assert.ok(robotsMatch, 'robots.txt must declare a Sitemap URL');
  origins.add(baseOrigin(robotsMatch[1]));

  const sitemapLocations = [...readProjectFile('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)];
  assert.ok(sitemapLocations.length >= 5);
  for (const location of sitemapLocations) {
    origins.add(baseOrigin(location[1]));
  }

  for (const relativeFile of ['index.html', ...readdirSync(path.join(PROJECT_ROOT, 'guides'))
    .filter((name) => name.endsWith('.html'))
    .sort()
    .map((name) => `guides/${name}`)]) {
    const html = readProjectFile(relativeFile);
    const canonical = html.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
    const openGraph = html.match(/<meta\b[^>]*property=["']og:url["'][^>]*content=["']([^"']+)["']/i);
    assert.ok(canonical, `${relativeFile} should have a canonical URL`);
    assert.ok(openGraph, `${relativeFile} should have an og:url`);
    origins.add(baseOrigin(canonical[1]));
    origins.add(baseOrigin(openGraph[1]));

    const jsonLdText = html.match(
      /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i,
    );
    assert.ok(jsonLdText, `${relativeFile} should contain JSON-LD`);
    const jsonLd = JSON.parse(jsonLdText[1]);
    origins.add(baseOrigin(jsonLd.url));
    if (jsonLd.isPartOf) {
      origins.add(baseOrigin(jsonLd.isPartOf.url));
    }
  }

  assert.deepEqual([...origins], [PLACEHOLDER_ORIGIN]);
});

test('.gitignore excludes task artifacts and other local-only files', () => {
  const ignored = new Set(
    readProjectFile('.gitignore')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );

  for (const entry of [
    '.codex-tasks/',
    'node_modules/',
    '.env*',
    '.DS_Store',
    'Thumbs.db',
    '*.log',
    '*.zip',
  ]) {
    assert.ok(ignored.has(entry), `.gitignore should include ${entry}`);
  }
});
