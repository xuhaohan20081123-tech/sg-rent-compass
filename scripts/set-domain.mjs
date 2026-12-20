import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..');
const USAGE = 'Usage: node scripts/set-domain.mjs https://your-domain.example [--dry-run]';

function fail(message) {
  throw new Error(message);
}

function parseArguments(argv) {
  let rawOrigin = null;
  let dryRun = false;

  for (const argument of argv) {
    if (argument === '--dry-run') {
      if (dryRun) {
        fail(`--dry-run was provided more than once.\n${USAGE}`);
      }
      dryRun = true;
      continue;
    }

    if (argument.startsWith('-')) {
      fail(`Unknown option "${argument}".\n${USAGE}`);
    }

    if (rawOrigin !== null) {
      fail(`Expected exactly one HTTPS origin, but received multiple arguments.\n${USAGE}`);
    }
    rawOrigin = argument;
  }

  if (rawOrigin === null) {
    fail(`Missing HTTPS origin.\n${USAGE}`);
  }

  return { dryRun, origin: validateOrigin(rawOrigin) };
}

function validateOrigin(rawOrigin) {
  if (rawOrigin.length === 0) {
    fail(`Invalid origin "": an HTTPS origin is required.\n${USAGE}`);
  }

  if (rawOrigin !== rawOrigin.trim()) {
    fail(`Invalid origin "${rawOrigin}": leading or trailing whitespace is not allowed.`);
  }

  let parsed;
  try {
    parsed = new URL(rawOrigin);
  } catch {
    fail(`Invalid origin "${rawOrigin}": use an absolute https:// origin.\n${USAGE}`);
  }

  if (parsed.protocol !== 'https:') {
    fail(`Invalid origin "${rawOrigin}": protocol must be https:.`);
  }

  if (parsed.username || parsed.password) {
    fail(`Invalid origin "${rawOrigin}": username and password are not allowed.`);
  }

  if (parsed.search || rawOrigin.includes('?')) {
    fail(`Invalid origin "${rawOrigin}": query strings are not allowed.`);
  }

  if (parsed.hash || rawOrigin.includes('#')) {
    fail(`Invalid origin "${rawOrigin}": hash fragments are not allowed.`);
  }

  if (parsed.pathname !== '/') {
    fail(
      `Invalid origin "${rawOrigin}": include only the origin; an optional single trailing slash is allowed.`,
    );
  }

  return parsed.origin;
}

function readAttribute(tag, name) {
  const pattern = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    'i',
  );
  const match = tag.match(pattern);
  return match ? (match[1] ?? match[2]) : null;
}

function toOrigin(value, relativeFile, label) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    fail(`${relativeFile}: invalid ${label} URL "${value}".`);
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    fail(`${relativeFile}: unsupported ${label} URL "${value}".`);
  }

  return parsed.origin;
}

function collectJsonLdUrls(value, urls) {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectJsonLdUrls(item, urls);
    }
    return;
  }

  if (!value || typeof value !== 'object') {
    return;
  }

  for (const [key, entry] of Object.entries(value)) {
    if (key === 'url' && typeof entry === 'string') {
      urls.push(entry);
    } else {
      collectJsonLdUrls(entry, urls);
    }
  }
}

function collectHtmlOrigins(relativeFile, text) {
  const canonicalUrls = [];
  const openGraphUrls = [];
  const jsonLdUrls = [];

  for (const match of text.matchAll(/<link\b[^>]*>/gi)) {
    const tag = match[0];
    const rel = readAttribute(tag, 'rel');
    const relTokens = rel ? rel.toLowerCase().split(/\s+/) : [];
    if (relTokens.includes('canonical')) {
      const href = readAttribute(tag, 'href');
      if (!href) {
        fail(`${relativeFile}: canonical link is missing its href.`);
      }
      canonicalUrls.push(href);
    }
  }

  for (const match of text.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const property = readAttribute(tag, 'property');
    if (property && property.toLowerCase() === 'og:url') {
      const content = readAttribute(tag, 'content');
      if (!content) {
        fail(`${relativeFile}: og:url meta tag is missing its content.`);
      }
      openGraphUrls.push(content);
    }
  }

  for (const match of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const type = readAttribute(match[1], 'type');
    if (!type || type.split(';')[0].trim().toLowerCase() !== 'application/ld+json') {
      continue;
    }

    let parsed;
    try {
      parsed = JSON.parse(match[2]);
    } catch (error) {
      fail(`${relativeFile}: invalid JSON-LD (${error.message}).`);
    }
    collectJsonLdUrls(parsed, jsonLdUrls);
  }

  if (canonicalUrls.length === 0) {
    fail(`${relativeFile}: no matching site origin found (canonical link is missing).`);
  }
  if (openGraphUrls.length === 0) {
    fail(`${relativeFile}: no matching site origin found (og:url is missing).`);
  }
  if (jsonLdUrls.length === 0) {
    fail(`${relativeFile}: no matching site origin found (JSON-LD url is missing).`);
  }

  return [
    ...canonicalUrls.map((value) => toOrigin(value, relativeFile, 'canonical')),
    ...openGraphUrls.map((value) => toOrigin(value, relativeFile, 'og:url')),
    ...jsonLdUrls.map((value) => toOrigin(value, relativeFile, 'JSON-LD')),
  ];
}

function collectRobotsOrigins(relativeFile, text) {
  const origins = [];
  for (const match of text.matchAll(/^[ \t]*Sitemap[ \t]*:[ \t]*(\S+)[ \t]*$/gim)) {
    origins.push(toOrigin(match[1], relativeFile, 'robots sitemap'));
  }
  return origins;
}

function collectSitemapOrigins(relativeFile, text) {
  const origins = [];
  for (const match of text.matchAll(/<loc\b[^>]*>([\s\S]*?)<\/loc\s*>/gi)) {
    origins.push(toOrigin(match[1].trim(), relativeFile, 'sitemap loc'));
  }
  return origins;
}

function targetFiles(root) {
  const guidesDirectory = path.join(root, 'guides');
  if (!existsSync(guidesDirectory) || !statSync(guidesDirectory).isDirectory()) {
    fail('Missing required guides/ directory.');
  }

  const guides = readdirSync(guidesDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.html'))
    .map((entry) => `guides/${entry.name}`)
    .sort();

  if (guides.length === 0) {
    fail('No matching site origin found: guides/ contains no HTML files.');
  }

  return ['robots.txt', 'sitemap.xml', 'index.html', ...guides];
}

function collectFileOrigins(relativeFile, text) {
  if (relativeFile === 'robots.txt') {
    return collectRobotsOrigins(relativeFile, text);
  }
  if (relativeFile === 'sitemap.xml') {
    return collectSitemapOrigins(relativeFile, text);
  }
  return collectHtmlOrigins(relativeFile, text);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function updateDomain(root, nextOrigin, dryRun) {
  const files = targetFiles(root);
  const snapshots = [];
  const originsByFile = new Map();

  for (const relativeFile of files) {
    const absoluteFile = path.join(root, ...relativeFile.split('/'));
    if (!existsSync(absoluteFile)) {
      fail(`Missing required file: ${relativeFile}`);
    }

    let text;
    try {
      text = readFileSync(absoluteFile, 'utf8');
    } catch (error) {
      fail(`Could not read ${relativeFile}: ${error.message}`);
    }

    const foundOrigins = [...new Set(collectFileOrigins(relativeFile, text))];
    if (foundOrigins.length === 0) {
      fail(`No matching site origin found in ${relativeFile}.`);
    }
    if (foundOrigins.length > 1) {
      fail(`${relativeFile}: conflicting site origins found (${foundOrigins.join(', ')}).`);
    }

    originsByFile.set(relativeFile, foundOrigins[0]);
    snapshots.push({ absoluteFile, relativeFile, text });
  }

  const allOrigins = [...new Set(originsByFile.values())];
  if (allOrigins.length !== 1) {
    const details = [...originsByFile.entries()]
      .map(([file, origin]) => `${file} (${origin})`)
      .join(', ');
    fail(`Conflicting site origins found across SEO files: ${details}.`);
  }

  const currentOrigin = allOrigins[0];
  const originPattern = new RegExp(
    `${escapeRegExp(currentOrigin)}(?![A-Za-z0-9._:-])`,
    'g',
  );

  const updates = snapshots.map((snapshot) => {
    const nextText = snapshot.text.replace(originPattern, nextOrigin);
    return {
      ...snapshot,
      changed: nextText !== snapshot.text,
      nextText,
    };
  });

  const changedFiles = updates.filter((update) => update.changed);
  if (!dryRun) {
    for (const update of changedFiles) {
      try {
        writeFileSync(update.absoluteFile, update.nextText, 'utf8');
      } catch (error) {
        fail(`Could not write ${update.relativeFile}: ${error.message}`);
      }
    }
  }

  if (changedFiles.length === 0) {
    console.log(
      dryRun
        ? `Dry run: no files written. Site origin is already ${nextOrigin}.`
        : `No changes needed. All SEO files already use ${nextOrigin}.`,
    );
    console.log('Checked files:');
  } else {
    console.log(
      dryRun
        ? `Dry run: no files written. Origin ${currentOrigin} -> ${nextOrigin}`
        : `Updated site origin ${currentOrigin} -> ${nextOrigin}`,
    );
    console.log(dryRun ? 'Planned changes:' : 'Changed files:');
  }

  const listedFiles = changedFiles.length === 0 ? updates : changedFiles;
  for (const update of listedFiles) {
    console.log(`- ${update.relativeFile}`);
  }
}

try {
  const { dryRun, origin } = parseArguments(process.argv.slice(2));
  updateDomain(PROJECT_ROOT, origin, dryRun);
} catch (error) {
  console.error(`Error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
