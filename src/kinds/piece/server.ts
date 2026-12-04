import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { init, parse } from 'es-module-lexer';
import { RehearseError, errorText } from '../../errors.ts';
import { freePort } from '../../services/index.ts';
import {
  CANVAS_MODULE,
  CANVAS_PATH,
  canvasHtml,
  canvasKeyOf,
  canvasModule,
  canvasScript,
  missingHtml,
  SHIMMED,
  SHIMS,
} from './canvas.ts';
import { cacheDirOf, findConfig, findStyles, type Found } from './conventions.ts';
import { titleFromPath } from './csf.ts';

export const HOST = '127.0.0.1';
const SETTLE_LIMIT_MS = 60_000;
const SETTLE_PAUSE_MS = 150;
const SETTLE_CALM = 3;
const CRAWL_LIMIT = 5_000;
const SHIM_MODULE = '\0rehearse-shim:';

type Vite = typeof import('vite');
type ViteDevServer = import('vite').ViteDevServer;
type Plugin = import('vite').Plugin;
type InlineConfig = import('vite').InlineConfig;

function entryOf(exports: unknown): string | null {
  if (typeof exports === 'string') return exports;
  if (exports && typeof exports === 'object' && !Array.isArray(exports)) {
    const e = exports as Record<string, unknown>;
    if ('.' in e) return entryOf(e['.']);
    return entryOf(e.import ?? e.node ?? e.default);
  }
  return null;
}

async function importFrom<T>(dir: string, name: string): Promise<T | null> {
  const requireThere = createRequire(path.join(dir, 'package.json'));
  let manifest: string;
  try {
    manifest = requireThere.resolve(`${name}/package.json`);
  } catch {
    return null;
  }
  const pkg = JSON.parse(readFileSync(manifest, 'utf8')) as {
    exports?: unknown;
    module?: string;
    main?: string;
  };
  const entry = entryOf(pkg.exports) ?? pkg.module ?? pkg.main ?? 'index.js';
  return (await import(pathToFileURL(path.join(path.dirname(manifest), entry)).href)) as T;
}

export const resolvable = (dir: string, request: string): boolean => {
  try {
    createRequire(path.join(dir, 'package.json')).resolve(request);
    return true;
  } catch {
    return false;
  }
};

const urlOf = (root: string, file: string): string => {
  const relative = path.relative(root, file);
  if (!relative.startsWith('..') && !path.isAbsolute(relative))
    return `/${relative.split(path.sep).join('/')}`;
  return `/@fs${file
    .split(path.sep)
    .join('/')
    .replace(/^(?!\/)/, '/')}`;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface Optimizer {
  scanProcessing?: Promise<void>;
  metadata?: { browserHash?: string; discovered?: Record<string, { processing?: Promise<unknown> }> };
}

const optimizerOf = (vite: ViteDevServer): Optimizer | undefined =>
  (vite.environments?.client as { depsOptimizer?: Optimizer } | undefined)?.depsOptimizer;

const optimizerHash = (vite: ViteDevServer): string => {
  const metadata = optimizerOf(vite)?.metadata;
  return `${metadata?.browserHash ?? ''}:${Object.keys(metadata?.discovered ?? {}).length}`;
};

async function optimizerSettled(vite: ViteDevServer): Promise<void> {
  const begun = Date.now();
  let last = '';
  let calm = 0;
  while (Date.now() - begun < SETTLE_LIMIT_MS) {
    const optimizer = optimizerOf(vite);
    if (!optimizer?.metadata) return;
    await optimizer.scanProcessing;
    const discovered = Object.values(optimizer.metadata.discovered ?? {});
    await Promise.all(discovered.map((d) => d.processing?.catch(() => undefined)));
    const now = optimizerHash(vite);
    calm = now === last && discovered.length === 0 ? calm + 1 : 0;
    last = now;
    if (calm >= SETTLE_CALM) return;
    await pause(SETTLE_PAUSE_MS);
  }
}

const crawled = (url: string): boolean =>
  url.startsWith('/') &&
  !url.startsWith('/@vite/') &&
  !url.startsWith('/@react-refresh') &&
  !url.startsWith('/@id/') &&
  !url.includes('/node_modules/');

async function warm(vite: ViteDevServer, urls: readonly string[]): Promise<void> {
  const seen = new Set<string>();
  const visit = async (url: string): Promise<void> => {
    if (seen.has(url) || seen.size >= CRAWL_LIMIT) return;
    seen.add(url);
    let code: string;
    try {
      const result = await vite.transformRequest(url);
      if (!result) return;
      code = result.code;
    } catch {
      return;
    }
    let imports: readonly { n?: string | undefined }[];
    try {
      [imports] = parse(code);
    } catch {
      return;
    }
    await Promise.all(
      imports
        .map((i) => i.n)
        .filter((n): n is string => typeof n === 'string' && crawled(n))
        .map(visit),
    );
  };
  await Promise.all(urls.map(visit));
}

export interface PieceServerOptions {
  dir: string;
  state: string;
  config?: string | null;
  styles?: string | null;
  preview?: string | null;
  pieces: readonly { file: string; exportName: string }[];
  progress?: (line: string) => void;
}

export interface PieceServer {
  dir: string;
  url: string;
  config: Found | null;
  styles: Found | null;
  canvas(file: string, exportName: string): string;
  close(): Promise<void>;
}

export async function startPieceServer(o: PieceServerOptions): Promise<PieceServer> {
  const { dir } = o;
  const vitePackage = await importFrom<Vite>(dir, 'vite');
  if (!vitePackage)
    throw new RehearseError(
      'piece',
      `${dir} has no Vite in its node_modules, so Rehearse can't render its pieces.`,
    );
  if (!resolvable(dir, 'react') || !resolvable(dir, 'react-dom/client'))
    throw new RehearseError(
      'piece',
      `${dir} has no React in its node_modules, so Rehearse can't render its pieces.`,
    );
  await init;
  const config = findConfig(dir, o.config ?? null);
  const styles = findStyles(dir, o.styles ?? null);
  const preview = o.preview ? path.resolve(dir, o.preview) : null;
  const port = await freePort();
  const reactDeps = ['react', 'react/jsx-runtime', 'react/jsx-dev-runtime', 'react-dom', 'react-dom/client'];
  if (resolvable(dir, 'react/compiler-runtime')) reactDeps.push('react/compiler-runtime');
  const http = createHttpServer();
  let vite: ViteDevServer;
  const plugin: Plugin = {
    name: 'rehearse-pieces',
    enforce: 'pre',
    resolveId(source) {
      const shim = SHIMMED[source];
      if (shim) return `${SHIM_MODULE}${shim}`;
      const key = canvasKeyOf(source);
      return key === null ? null : `${CANVAS_MODULE}${JSON.stringify(key)}`;
    },
    load(id) {
      if (id.startsWith(SHIM_MODULE)) return SHIMS[id.slice(SHIM_MODULE.length)] ?? null;
      if (!id.startsWith(CANVAS_MODULE)) return null;
      const [file, exportName] = JSON.parse(id.slice(CANVAS_MODULE.length)) as [string, string];
      return canvasModule(
        { viteUrl: urlOf(vite.config.root, path.join(dir, file)), exportName, title: titleFromPath(file) },
        styles ? urlOf(vite.config.root, styles.file) : null,
        preview ? urlOf(vite.config.root, preview) : null,
      );
    },
  };
  const inline: InlineConfig = {
    configFile: config?.file ?? false,
    root: dir,
    cacheDir: cacheDirOf(dir, o.state),
    base: '/',
    mode: 'development',
    clearScreen: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: { server: http }, host: HOST, port, watch: null },
    optimizeDeps: { include: reactDeps, exclude: Object.keys(SHIMMED) },
    plugins: [plugin],
  };
  const make = vitePackage.createServer as (
    c: InlineConfig & { configLoader?: string },
  ) => Promise<ViteDevServer>;
  vite = await make({ ...inline, configLoader: 'runner' }).catch(() =>
    make({ ...inline, configLoader: 'bundle' }),
  );
  const send = (res: ServerResponse, status: number, type: string, body: string) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(body);
  };
  const answer = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', `http://${HOST}`);
    if (url.pathname === CANVAS_PATH) {
      const file = url.searchParams.get('file');
      const exportName = url.searchParams.get('export');
      if (!file || !exportName)
        return send(
          res,
          404,
          'text/html; charset=utf-8',
          missingHtml('The address names no piece: add ?file=…&export=…'),
        );
      const html = await vite.transformIndexHtml(
        url.pathname + url.search,
        canvasHtml(file, exportName, `${file} · ${exportName}`),
      );
      return send(res, 200, 'text/html; charset=utf-8', html);
    }
    if (url.pathname === '/') return send(res, 200, 'text/plain; charset=utf-8', "Rehearse's pieces\n");
    vite.middlewares(req, res, () => send(res, 404, 'text/plain; charset=utf-8', 'Not found\n'));
  };
  http.on('request', (req: IncomingMessage, res: ServerResponse) => {
    answer(req, res).catch((error: unknown) => {
      if (!res.headersSent) send(res, 500, 'text/plain; charset=utf-8', `${errorText(error)}\n`);
      else res.end();
    });
  });
  const begun = Date.now();
  const urls = [
    ...o.pieces.map((p) => urlOf(vite.config.root, path.join(dir, p.file))),
    ...(styles ? [urlOf(vite.config.root, styles.file)] : []),
    ...(preview ? [urlOf(vite.config.root, preview)] : []),
    ...[...new Map(o.pieces.map((p) => [p.file, p])).values()].map((p) => canvasScript(p.file, p.exportName)),
  ];
  for (let round = 0; round < 3; round += 1) {
    const before = optimizerHash(vite);
    await warm(vite, urls);
    await optimizerSettled(vite);
    if (optimizerHash(vite) === before) break;
  }
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, HOST, () => resolve());
  });
  o.progress?.(`Pieces in ${dir} are served at http://${HOST}:${port} (ready in ${Date.now() - begun} ms).`);
  return {
    dir,
    url: `http://${HOST}:${port}`,
    config,
    styles,
    canvas: (file, exportName) =>
      `http://${HOST}:${port}${CANVAS_PATH}?file=${encodeURIComponent(file)}&export=${encodeURIComponent(exportName)}`,
    close: async () => {
      http.closeAllConnections?.();
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await vite.close();
    },
  };
}
