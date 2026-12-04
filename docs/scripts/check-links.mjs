// Checks every internal link of the built site: each href and src in dist/**/*.html that is root-relative (/x/) or
// relative (../x/, #y) must name a file the build made, and its #anchor an id on that page. Run it after astro build:
// it exits 1 with a list of what is broken, so the docs build fails on a broken link.
//
//   node scripts/check-links.mjs [dist]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.resolve(process.argv[2] ?? path.join(docs, 'dist'));

if (!existsSync(dist)) {
  console.error(`There is no ${path.relative(process.cwd(), dist) || dist}: build the site first.`);
  process.exit(1);
}

/** Every file under a folder, as paths relative to it with forward slashes. */
function filesUnder(dir, at = '') {
  return readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => {
    const rel = at ? `${at}/${e.name}` : e.name;
    return e.isDirectory() ? filesUnder(dir, rel) : [rel];
  });
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, e) => {
    if (e[0] === '#')
      return String.fromCodePoint(
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)),
      );
    return ENTITIES[e.toLowerCase()] ?? whole;
  });

/** The opening tags of a page, outside comments, scripts' and styles' text: [name, attributes] pairs. */
function tagsOf(html) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(<script\b[^>]*>)[\s\S]*?<\/script>/gi, '$1</script>')
    .replace(/(<style\b[^>]*>)[\s\S]*?<\/style>/gi, '$1</style>');
  const tags = [];
  for (const m of text.matchAll(
    /<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/g,
  )) {
    const attrs = new Map();
    for (const a of m[2].matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g))
      attrs.set(a[1].toLowerCase(), decode(a[2] ?? a[3] ?? a[4] ?? ''));
    tags.push([m[1].toLowerCase(), attrs]);
  }
  return tags;
}

/** The address a built file is served at: dist/a/b/index.html is /a/b/, dist/404.html is /404.html. */
const urlOf = (rel) =>
  rel === 'index.html' ? '/' : rel.endsWith('/index.html') ? `/${rel.slice(0, -10)}` : `/${rel}`;

const files = filesUnder(dist);
const fileSet = new Set(files);
const pages = files.filter((f) => f.endsWith('.html'));
const parsed = new Map(pages.map((p) => [p, tagsOf(readFileSync(path.join(dist, p), 'utf8'))]));

/** The ids a page holds, for its anchors: every id, and each <a name>. */
const idsCache = new Map();
function idsOf(page) {
  if (!idsCache.has(page)) {
    const ids = new Set();
    for (const [name, attrs] of parsed.get(page)) {
      if (attrs.has('id')) ids.add(attrs.get('id'));
      if (name === 'a' && attrs.has('name')) ids.add(attrs.get('name'));
    }
    idsCache.set(page, ids);
  }
  return idsCache.get(page);
}

/** The built file an address names: the file itself, or the folder's index.html. */
function fileFor(pathname) {
  const rel = pathname.replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) return fileSet.has(`${rel}index.html`) ? `${rel}index.html` : null;
  if (fileSet.has(rel)) return rel;
  if (fileSet.has(`${rel}/index.html`)) return `${rel}/index.html`;
  if (fileSet.has(`${rel}.html`)) return `${rel}.html`;
  return null;
}

const internal = (value) => value !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(value) && !value.startsWith('//');

// A site served under a path (DOCS_BASE, such as /rehearse) holds its pages there: every link must stay under it.
const siteBase = (process.env.DOCS_BASE ?? '').replace(/\/+$/, '');
const withinBase = (pathname) =>
  !siteBase
    ? pathname
    : pathname === siteBase || pathname.startsWith(`${siteBase}/`)
      ? pathname.slice(siteBase.length) || '/'
      : null;

const broken = [];
let checked = 0;
for (const page of pages) {
  const base = new URL(`${siteBase}${urlOf(page)}`, 'http://site.invalid');
  for (const [name, attrs] of parsed.get(page)) {
    const values = [];
    for (const key of ['href', 'src']) if (attrs.has(key)) values.push(attrs.get(key).trim());
    if (attrs.has('srcset'))
      for (const part of attrs.get('srcset').split(',')) values.push(part.trim().split(/\s+/)[0] ?? '');
    for (const value of values.filter(internal)) {
      checked += 1;
      const url = new URL(value, base);
      let target;
      try {
        const inSite = withinBase(decodeURIComponent(url.pathname));
        target = inSite === null ? null : fileFor(inSite);
      } catch {
        target = null;
      }
      const say = (why) => broken.push({ page: urlOf(page), tag: name, link: value, why });
      if (!target) {
        say('no such page or file');
        continue;
      }
      const anchor = url.hash.slice(1);
      if (!anchor) continue;
      if (!target.endsWith('.html')) {
        say(`${urlOf(target)} isn't a page, so it has no anchors`);
        continue;
      }
      let id;
      try {
        id = decodeURIComponent(anchor);
      } catch {
        id = anchor;
      }
      if (!idsOf(target).has(id)) say(`${urlOf(target)} has no id “${id}”`);
    }
  }
}

if (broken.length) {
  console.error(
    `${broken.length} broken internal link${broken.length === 1 ? '' : 's'}, of ${checked} on ${pages.length} pages:`,
  );
  for (const b of broken) console.error(`  ${b.page}: <${b.tag}> ${b.link} — ${b.why}`);
  process.exit(1);
}
console.log(`Checked ${checked} internal links on ${pages.length} pages: every page and anchor is there.`);
