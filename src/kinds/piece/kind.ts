import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  jsonDifferences,
  noCounts,
  setAsideText,
  textDifferences,
  type AsideCounts as Counts,
  type Difference,
  type Rules,
} from '../../compare/index.ts';
import { calm, contextFor, errorsOf, FIXED_TIME, launch, secretsHidden } from '../../drive/index.ts';
import { errorText } from '../../errors.ts';
import { hashOf, type Manifest } from '../../manifest/index.ts';
import { registerReader, toPosix, type Scenario } from '../../scenarios/index.ts';
import { stateDir } from '../../services/index.ts';
import { broken, registerRunner, type Ran, type RunContext } from '../kind.ts';
import { ROOT_ID, THREW } from './canvas.ts';
import {
  metaTitle,
  propertyString,
  statementAt,
  storyExportsOf,
  storyNameFromExport,
  titleFromPath,
  toId,
} from './csf.ts';
import { resolvable, startPieceServer } from './server.ts';

const LOAD_MS = 20_000;
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export interface PieceSpec {
  exportName: string;
  title: string | null;
  storyId: string | null;
  packageDir: string | null;
  inPackage: string;
}

const escaped = (name: string) => name.replace(/\$/g, '\\$');

function exportText(code: string, name: string): string {
  const at = new RegExp(
    `\\bexport\\s+(?:const|let|var|function\\*?|async\\s+function\\*?|class)\\s+${escaped(name)}\\b`,
  ).exec(code);
  if (at) return statementAt(code, at.index);
  const declaredApart = new RegExp(`\\b(?:const|let|var|function\\*?|class)\\s+${escaped(name)}\\b`).exec(
    code,
  );
  if (declaredApart) return statementAt(code, declaredApart.index);
  const declaredAfterAComma = new RegExp(`[,]\\s*${escaped(name)}\\s*(?::[^=]+)?=`).exec(code);
  return declaredAfterAComma ? statementAt(code, declaredAfterAComma.index + 1) : '';
}

function metaText(code: string): string {
  const direct = /\bexport\s+default\s+([A-Za-z_$][\w$]*)?/.exec(code);
  const renamed = /\bexport\s*\{[^}]*?\b([A-Za-z_$][\w$]*)\s+as\s+default\b/.exec(code);
  const name = direct?.[1] ?? renamed?.[1];
  const declared = name ? new RegExp(`\\b(?:const|let|var)\\s+${escaped(name)}\\b`).exec(code) : null;
  return [
    declared ? statementAt(code, declared.index) : '',
    direct ? statementAt(code, direct.index) : '',
  ].join('\n');
}

const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim();

function displayName(code: string, exportName: string): string {
  const at = new RegExp(`\\bexport\\s+const\\s+${exportName.replace(/\$/g, '\\$')}\\b[^=]*=\\s*`).exec(code);
  if (at) {
    const brace = code.indexOf('{', at.index + at[0].length - 1);
    if (brace === at.index + at[0].length) {
      const named = propertyString(code, brace, 'name');
      if (named) return named;
    }
  }
  const legacy = new RegExp(
    `\\b${exportName.replace(/\$/g, '\\$')}\\.storyName\\s*=\\s*['"\`]([^'"\`]+)['"\`]`,
  ).exec(code);
  return legacy?.[1] ?? storyNameFromExport(exportName);
}

const hasPackageJson = (dir: string): boolean => {
  try {
    readFileSync(path.join(dir, 'package.json'));
    return true;
  } catch {
    return false;
  }
};

export function packageOf(checkout: string, abs: string): string | null {
  for (let at = path.dirname(abs); ; at = path.dirname(at)) {
    if (hasPackageJson(at) && resolvable(at, 'vite') && resolvable(at, 'react')) return at;
    if (path.resolve(at) === path.resolve(checkout) || path.dirname(at) === at) return null;
  }
}

registerReader({
  kind: 'piece',
  read(f, text, ctx) {
    const exports = storyExportsOf(text);
    const title = metaTitle(text);
    const meta = squeeze(metaText(text));
    const pkg = packageOf(ctx.checkout, f.abs);
    const fileTitle = title ?? titleFromPath(f.file);
    const short = fileTitle.split('/').at(-1) ?? fileTitle;
    return exports.map((exportName): Scenario => {
      const name = displayName(text, exportName);
      let storyId: string | null = null;
      try {
        storyId = title ? toId(title, name) : null;
      } catch {
        storyId = null;
      }
      return {
        id: `${f.file}#${exportName}`,
        kind: 'piece',
        name: `${short} · ${name}`,
        file: f.file,
        abs: f.abs,
        line: null,
        from: f.from,
        area: ctx.area,
        definition: hashOf({ story: squeeze(exportText(text, exportName)), meta }),
        world: null,
        person: null,
        service: null,
        covers: f.covers,
        spec: {
          exportName,
          title,
          storyId,
          packageDir: pkg,
          inPackage: pkg ? toPosix(path.relative(pkg, f.abs)) : f.file,
        } satisfies PieceSpec,
      };
    });
  },
});

let axeSource: string | null = null;
function axe(): string {
  axeSource ??= readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  return axeSource;
}

interface SchemeSeen {
  tree: string | null;
  threw: string | null;
  errors: string[];
  violations: { id: string; help: string; nodes: number }[];
  screenshot: string | null;
  pixels: string | null;
}

const withoutScreenshotPath = ({ screenshot: _whereOnThisMachine, ...seen }: SchemeSeen) => seen;

async function observe(page: Page, url: string, shot: string, errors: string[]): Promise<SchemeSeen> {
  errors.length = 0;
  await page.goto(url, { waitUntil: 'load', timeout: LOAD_MS });
  await page
    .waitForFunction(
      () =>
        document.body.dataset.rehearseMounted === 'yes' || !!document.querySelector('[data-rehearse-piece]'),
      undefined,
      { timeout: LOAD_MS },
    )
    .catch(() => undefined);
  await calm(page);
  const failed = await page.$('[data-rehearse-piece="failed"]');
  const mounted = await page.evaluate(() => document.body.dataset.rehearseMounted === 'yes');
  const threw = failed
    ? ((await failed.textContent()) ?? 'it threw')
    : mounted
      ? null
      : `It never rendered${errors.length ? `: ${errors[0]}` : ' within 20 seconds'}`;
  const root = page.locator(`#${ROOT_ID}`);
  const seen = threw ? null : await root.ariaSnapshot({ timeout: 5_000 }).catch(() => null);
  const tree = seen === null ? null : await secretsHidden(root, seen);
  let violations: SchemeSeen['violations'] = [];
  if (!threw) {
    await page.addScriptTag({ content: axe() });
    violations = await page.evaluate(
      async ({ id, tags }) => {
        const w = window as unknown as {
          axe: {
            run: (
              el: Element,
              o: unknown,
            ) => Promise<{ violations: { id: string; help: string; nodes: unknown[] }[] }>;
          };
        };
        const r = await w.axe.run(document.getElementById(id)!, {
          runOnly: { type: 'tag', values: tags },
          resultTypes: ['violations'],
        });
        return r.violations.map((v) => ({ id: v.id, help: v.help, nodes: v.nodes.length }));
      },
      { id: ROOT_ID, tags: WCAG },
    );
  }
  const png = await page.screenshot({ path: shot, fullPage: true });
  return {
    tree,
    threw,
    errors: errors.filter(
      (e) => !e.startsWith(THREW) && !/^\[vite\]|WebSocket connection to 'ws:\/\//.test(e),
    ),
    violations,
    screenshot: shot,
    pixels: createHash('sha256').update(png).digest('hex').slice(0, 16),
  };
}

const idOf = (id: string) => createHash('sha256').update(id).digest('hex').slice(0, 12);

export async function runPieces(
  scenarios: readonly Scenario[],
  ctx: RunContext,
  browser?: Browser,
): Promise<Map<string, Ran>> {
  const out = new Map<string, Ran>();
  const m = ctx.manifest;
  const settings = m.scenarios.pieces;
  const schemes = settings.schemes ?? ['light'];
  const byPackage = new Map<string, Scenario[]>();
  for (const s of scenarios) {
    const spec = s.spec as PieceSpec;
    if (!spec.packageDir) {
      out.set(
        s.id,
        broken('runner', `No package with Vite and React holds ${s.file}, so Rehearse can't render it.`),
      );
      continue;
    }
    byPackage.set(spec.packageDir, [...(byPackage.get(spec.packageDir) ?? []), s]);
  }
  if (byPackage.size === 0) return out;
  const own = !browser;
  const b = browser ?? (await launch());
  try {
    for (const [dir, group] of byPackage) {
      let server: Awaited<ReturnType<typeof startPieceServer>>;
      try {
        server = await startPieceServer({
          dir,
          state: stateDir(m.dir),
          config: settings.config ?? null,
          styles: settings.styles ?? null,
          preview: settings.preview ?? null,
          pieces: group.map((s) => ({
            file: (s.spec as PieceSpec).inPackage,
            exportName: (s.spec as PieceSpec).exportName,
          })),
          progress: ctx.progress,
        });
      } catch (error) {
        for (const s of group) out.set(s.id, broken('runner', errorText(error)));
        continue;
      }
      try {
        const seen = new Map<string, Record<string, SchemeSeen>>();
        for (const scheme of schemes) {
          const context = await contextFor(
            b,
            null,
            null,
            scheme,
            settings.viewport ?? { width: 1024, height: 768 },
          );
          const page = await context.newPage();
          await page.clock.setFixedTime(FIXED_TIME);
          const errors = errorsOf(page);
          for (const s of group) {
            const spec = s.spec as PieceSpec;
            const shot = path.join(ctx.keep, `piece-${idOf(s.id)}-${scheme}.png`);
            try {
              const one = await observe(page, server.canvas(spec.inPackage, spec.exportName), shot, errors);
              seen.set(s.id, { ...seen.get(s.id), [scheme]: one });
            } catch (error) {
              seen.set(s.id, {
                ...seen.get(s.id),
                [scheme]: {
                  tree: null,
                  threw: `It didn't render: ${errorText(error)}`,
                  errors: [],
                  violations: [],
                  screenshot: null,
                  pixels: null,
                },
              });
            }
          }
          await context.close();
        }
        for (const s of group) {
          const spec = s.spec as PieceSpec;
          const schemesSeen = seen.get(s.id) ?? {};
          const threw = Object.entries(schemesSeen).find(([, x]) => x.threw);
          out.set(s.id, {
            ok: !threw,
            failures: threw
              ? [{ text: `render in ${threw[0]}`, expected: 'it renders', got: threw[1].threw }]
              : [],
            observed: {
              kind: 'piece',
              storyId: spec.storyId,
              schemes: Object.fromEntries(
                Object.entries(schemesSeen).map(([k, x]) => [k, withoutScreenshotPath(x)]),
              ),
            },
            artifacts: Object.entries(schemesSeen)
              .filter(([, x]) => x.screenshot)
              .map(([scheme, x]) => ({ kind: 'screenshot', path: x.screenshot!, label: scheme })),
            broke: null,
          });
        }
      } finally {
        await server.close();
      }
    }
  } finally {
    if (own) await b.close();
  }
  return out;
}

registerRunner({
  kind: 'piece',
  version: 'piece/3',
  services: () => [],
  run: (scenarios, ctx) => runPieces(scenarios, ctx),
  compare(base, head, rules: Rules, counts: Counts, _s, m: Manifest) {
    const compared = new Set(m.scenarios.pieces.compare ?? ['tree', 'errors', 'violations']);
    const a = (base.schemes ?? {}) as Record<string, SchemeSeen>;
    const b = (head.schemes ?? {}) as Record<string, SchemeSeen>;
    const diffs: Difference[] = [];
    for (const scheme of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = a[scheme];
      const y = b[scheme];
      if (!x || !y) {
        diffs.push({
          path: scheme,
          base: x ? 'rendered' : '(absent)',
          head: y ? 'rendered' : '(absent)',
          count: 1,
        });
        continue;
      }
      if ((x.threw === null) !== (y.threw === null))
        diffs.push({
          path: `${scheme} render`,
          base: x.threw ?? 'it renders',
          head: y.threw ?? 'it renders',
          count: 1,
        });
      if (compared.has('tree'))
        diffs.push(
          ...textDifferences(
            setAsideText(x.tree ?? '', rules, noCounts()),
            setAsideText(y.tree ?? '', rules, counts),
            `${scheme} tree`,
          ),
        );
      if (compared.has('errors'))
        diffs.push(
          ...jsonDifferences(
            x.errors.map((e) => setAsideText(e, rules, noCounts())),
            y.errors.map((e) => setAsideText(e, rules, counts)),
            `${scheme} errors`,
          ),
        );
      if (compared.has('violations'))
        diffs.push(
          ...jsonDifferences(
            x.violations.map((v) => v.id).sort(),
            y.violations.map((v) => v.id).sort(),
            `${scheme} violations`,
          ),
        );
      if (compared.has('screenshot') && x.pixels !== y.pixels)
        diffs.push({ path: `${scheme} screenshot`, base: x.pixels ?? '', head: y.pixels ?? '', count: 1 });
    }
    return diffs;
  },
});
