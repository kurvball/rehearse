export const CANVAS_PATH = '/canvas.html';
export const CANVAS_PREFIX = '/@rehearse-canvas/';
export const CANVAS_MODULE = '\0rehearse-canvas:';
export const ROOT_ID = 'storybook-root';
export const THREW = 'rehearse-piece-threw';

export interface CanvasPiece {
  viteUrl: string;
  exportName: string;
  title: string;
}

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const canvasPath = (file: string, exportName: string): string =>
  `${CANVAS_PATH}?file=${encodeURIComponent(file)}&export=${encodeURIComponent(exportName)}`;

export const canvasScript = (file: string, exportName: string): string =>
  `${CANVAS_PREFIX}${encodeURIComponent(JSON.stringify([file, exportName]))}.js`;

export function canvasKeyOf(source: string): [string, string] | null {
  if (!source.startsWith(CANVAS_PREFIX)) return null;
  const tail = source.slice(CANVAS_PREFIX.length).replace(/[?#].*$/, '');
  if (!tail.endsWith('.js')) return null;
  try {
    const key = JSON.parse(decodeURIComponent(tail.slice(0, -3))) as unknown;
    return Array.isArray(key) && key.length === 2 && key.every((x) => typeof x === 'string')
      ? (key as [string, string])
      : null;
  } catch {
    return null;
  }
}

export function canvasHtml(file: string, exportName: string, title: string): string {
  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '</head>',
    '<body>',
    `<div id="${ROOT_ID}"></div>`,
    `<script type="module" src="${escapeHtml(canvasScript(file, exportName))}"></script>`,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

export function missingHtml(said: string): string {
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>No such piece</title></head><body><p role="alert">${escapeHtml(said)}</p></body></html>\n`;
}

export function canvasModule(piece: CanvasPiece, styles: string | null, preview: string | null): string {
  return [
    `import * as React from 'react';`,
    `import { createRoot } from 'react-dom/client';`,
    ...(styles ? [`import ${JSON.stringify(styles)};`] : []),
    preview ? `import * as previewModule from ${JSON.stringify(preview)};` : `const previewModule = {};`,
    `import * as file from ${JSON.stringify(piece.viteUrl)};`,
    ``,
    `const list = (d) => (d == null ? [] : Array.isArray(d) ? d : [d]);`,
    `const preview = { ...previewModule, ...(previewModule.default ?? {}) };`,
    `const meta = file.default ?? {};`,
    `const raw = file[${JSON.stringify(piece.exportName)}];`,
    `const story = typeof raw === 'function' ? { render: raw } : (raw ?? {});`,
    `const initialArgs = { ...preview.args, ...meta.args, ...story.args };`,
    `const title = meta.title ?? ${JSON.stringify(piece.title)};`,
    `const name = story.name ?? story.storyName ?? ${JSON.stringify(piece.exportName.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))};`,
    `const sanitize = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');`,
    `const context = {`,
    `  id: meta.id ? sanitize(meta.id) + '--' + sanitize(name) : sanitize(title) + '--' + sanitize(name),`,
    `  title,`,
    `  name,`,
    `  kind: title,`,
    `  story: name,`,
    `  args: initialArgs,`,
    `  initialArgs,`,
    `  argTypes: { ...preview.argTypes, ...meta.argTypes, ...story.argTypes },`,
    `  parameters: { ...preview.parameters, ...meta.parameters, ...story.parameters },`,
    `  globals: { ...(preview.initialGlobals ?? preview.globals ?? {}) },`,
    `  loaded: {},`,
    `  viewMode: 'story',`,
    `  component: meta.component,`,
    `  canvasElement: document.getElementById(${JSON.stringify(ROOT_ID)}),`,
    `};`,
    `const render = story.render ?? meta.render ?? preview.render ?? ((a) => {`,
    `  if (!meta.component) throw new Error('This piece has no render, and its default export names no component.');`,
    `  return React.createElement(meta.component, a);`,
    `});`,
    `let Current = function Piece() { return render(context.args, context); };`,
    `for (const decorator of [...list(story.decorators), ...list(meta.decorators), ...list(preview.decorators)]) {`,
    `  const Inner = Current;`,
    `  Current = function Decorated() { return decorator(Inner, context); };`,
    `}`,
    `function Root() {`,
    `  const [args, setArgs] = React.useState(initialArgs);`,
    `  React.useEffect(() => { document.body.dataset.rehearseMounted = 'yes'; }, []);`,
    `  context.args = args;`,
    `  globalThis.__rehearseStory = {`,
    `    context,`,
    `    updateArgs: (update) => setArgs((a) => ({ ...a, ...update })),`,
    `    resetArgs: () => setArgs(initialArgs),`,
    `  };`,
    `  return React.createElement(Current);`,
    `}`,
    `class Caught extends React.Component {`,
    `  constructor(props) { super(props); this.state = { error: null }; }`,
    `  static getDerivedStateFromError(error) { return { error }; }`,
    `  componentDidCatch(error) {`,
    `    const said = String(error?.message ?? error).split('\\n')[0] || String(error?.name ?? 'Error');`,
    `    console.error(${JSON.stringify(THREW)} + ': ' + said);`,
    `  }`,
    `  render() {`,
    `    if (!this.state.error) return this.props.children;`,
    `    return React.createElement('pre', { role: 'alert', 'data-rehearse-piece': 'failed' }, String(this.state.error?.message ?? this.state.error));`,
    `  }`,
    `}`,
    `const loaders = [...list(preview.loaders), ...list(meta.loaders), ...list(story.loaders)];`,
    `Promise.all(loaders.map((l) => l(context))).then((results) => {`,
    `  for (const r of results) Object.assign(context.loaded, r ?? {});`,
    `  createRoot(document.getElementById(${JSON.stringify(ROOT_ID)})).render(`,
    `    React.createElement(Caught, null, React.createElement(Root)),`,
    `  );`,
    `}, (error) => {`,
    `  document.getElementById(${JSON.stringify(ROOT_ID)}).innerHTML = '<pre role="alert" data-rehearse-piece="failed"></pre>';`,
    `  document.querySelector('[data-rehearse-piece]').textContent = 'A loader failed: ' + String(error?.message ?? error);`,
    `});`,
    ``,
  ].join('\n');
}

export const SHIMS: Readonly<Record<string, string>> = {
  'preview-api': [
    `import * as React from 'react';`,
    `const story = () => globalThis.__rehearseStory ?? { context: { args: {}, globals: {}, parameters: {} }, updateArgs() {}, resetArgs() {} };`,
    `export function useArgs() { const s = story(); return [s.context.args, s.updateArgs, s.resetArgs]; }`,
    `export function useGlobals() { const s = story(); return [s.context.globals, () => {}]; }`,
    `export function useParameter(name, fallback) { return story().context.parameters?.[name] ?? fallback; }`,
    `export function useStoryContext() { return story().context; }`,
    `export function useChannel() { return () => {}; }`,
    `export const useState = React.useState, useEffect = React.useEffect, useMemo = React.useMemo, useCallback = React.useCallback, useRef = React.useRef, useReducer = React.useReducer;`,
    `const channel = { emit() {}, on() {}, off() {}, once() {} };`,
    `export const addons = { getChannel: () => channel, getConfig: () => ({}) };`,
    `export function makeDecorator({ wrapper }) { return (options) => (storyFn, context) => wrapper(storyFn, context, { options, parameters: {} }); }`,
    `export function definePreview(p) { return p; }`,
    `export function composeStory(s) { return s; }`,
    `export function setProjectAnnotations() {}`,
    ``,
  ].join('\n'),
  test: [
    `export function fn(impl = () => undefined) { const calls = []; const f = (...a) => { calls.push(a); return impl(...a); }; f.mock = { calls }; f.mockName = () => f; f.mockImplementation = (i) => { impl = i; return f; }; f.mockReturnValue = (v) => { impl = () => v; return f; }; f.mockResolvedValue = (v) => { impl = () => Promise.resolve(v); return f; }; f.getMockName = () => 'fn'; f._isMockFunction = true; return f; }`,
    `const later = () => Promise.resolve();`,
    `const any = new Proxy(function () {}, { get: (_t, k) => (k === 'then' ? undefined : any), apply: () => any });`,
    `export const expect = any, userEvent = any, screen = any, fireEvent = any;`,
    `export const within = () => any, waitFor = later, waitForElementToBeRemoved = later, spyOn = () => fn(), clearAllMocks = () => {}, resetAllMocks = () => {}, restoreAllMocks = () => {}, mocked = (x) => x, isMockFunction = (f) => !!f?._isMockFunction, onMockCall = () => () => {}, sb = any;`,
    ``,
  ].join('\n'),
  actions: [
    `export function action() { return () => {}; }`,
    `export function actions(...names) { return Object.fromEntries(names.flat().map((n) => [n, () => {}])); }`,
    ``,
  ].join('\n'),
};

export const SHIMMED: Readonly<Record<string, keyof typeof SHIMS>> = {
  'storybook/preview-api': 'preview-api',
  '@storybook/preview-api': 'preview-api',
  '@storybook/client-api': 'preview-api',
  '@storybook/addons': 'preview-api',
  '@storybook/manager-api': 'preview-api',
  'storybook/test': 'test',
  '@storybook/test': 'test',
  'storybook/actions': 'actions',
  '@storybook/addon-actions': 'actions',
};
