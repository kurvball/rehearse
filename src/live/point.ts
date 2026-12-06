import type { CDPSession, Frame } from 'playwright-core';
import { isRole } from '../drive/index.ts';

export const POINTED = '__rehearsePointed';
export const POINTING = 'rehearse.pointing';

export interface PointedAt {
  x: number;
  y: number;
}

export interface Arming {
  binding: string;
  armed: string;
}

export function pointWhenAsked({ binding, armed }: Arming): void {
  const key = Symbol.for(armed);
  const state = window as unknown as Record<symbol, boolean | undefined>;
  let finishing = false;
  const send = (at: PointedAt): void => {
    const call = (window as unknown as Record<string, ((at: PointedAt) => Promise<void>) | undefined>)[
      binding
    ];
    void call?.(at);
  };
  const swallow = (event: Event): void => {
    if (!event.isTrusted || !(event instanceof MouseEvent)) return;
    if (event.type === 'pointerdown') finishing = false;
    if (state[key] !== true && !event.altKey && !finishing) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type !== 'pointerup' || finishing || event.button !== 0) return;
    state[key] = false;
    finishing = true;
    send({ x: event.clientX, y: event.clientY });
  };
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'auxclick', 'dblclick'])
    window.addEventListener(type, swallow, true);
}

export function setArmed({ armed, to }: { armed: string; to: boolean }): void {
  (window as unknown as Record<symbol, boolean>)[Symbol.for(armed)] = to;
}

export const pointedAtOf = (given: unknown): PointedAt | null => {
  const at = given && typeof given === 'object' ? (given as Record<string, unknown>) : null;
  return at && Number.isFinite(at.x) && Number.isFinite(at.y)
    ? { x: at.x as number, y: at.y as number }
    : null;
};

interface AXValue {
  value?: unknown;
}

interface AXNode {
  nodeId: string;
  ignored?: boolean;
  role?: AXValue;
  name?: AXValue;
  parentId?: string;
  childIds?: string[];
  backendDOMNodeId?: number;
}

export interface Pointed {
  role: string;
  name: string;
}

const PLAIN = new Set(['', 'generic', 'none', 'presentation', 'StaticText', 'InlineTextBox', 'LineBreak']);
const HOLDS_OTHERS = new Set([
  'RootWebArea',
  'WebArea',
  'document',
  'main',
  'navigation',
  'region',
  'banner',
  'contentinfo',
  'complementary',
  'form',
  'search',
  'dialog',
  'alertdialog',
  'article',
  'list',
  'table',
  'grid',
  'treegrid',
  'tree',
  'tablist',
  'menu',
  'menubar',
  'toolbar',
  'group',
  'paragraph',
]);
const MOST_TEXT = 120;
const HOLDS_A_VALUE = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider']);

const valueOf = (v: AXValue | undefined): string =>
  typeof v?.value === 'string' ? v.value.replace(/\s+/g, ' ').trim() : '';

function textUnder(node: AXNode, byId: ReadonlyMap<string, AXNode>, depth = 0): string {
  if (valueOf(node.role) === 'StaticText') return valueOf(node.name);
  if (depth > 3 || HOLDS_A_VALUE.has(valueOf(node.role))) return '';
  return (node.childIds ?? [])
    .map((id) => byId.get(id))
    .filter((n): n is AXNode => n !== undefined)
    .map((n) => textUnder(n, byId, depth + 1))
    .filter(Boolean)
    .join(' ');
}

const ariaRoleOf = (role: string): string => (role === 'image' ? 'img' : role);

export function pointedIn(nodes: readonly AXNode[], backendNodeId: number): Pointed {
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const hit = nodes.find((n) => n.backendDOMNodeId === backendNodeId);
  if (!hit) return { role: '', name: '' };
  let unnamed: Pointed | null = null;
  for (let at: AXNode | undefined = hit; at; at = at.parentId ? byId.get(at.parentId) : undefined) {
    const raw = valueOf(at.role);
    if (at !== hit && HOLDS_OTHERS.has(raw)) break;
    const role = ariaRoleOf(raw);
    if (at.ignored || PLAIN.has(raw) || !isRole(role)) continue;
    const name = valueOf(at.name).slice(0, MOST_TEXT);
    if (name || HOLDS_A_VALUE.has(role)) return { role, name };
    unnamed ??= { role, name: '' };
  }
  const text = textUnder(hit, byId).slice(0, MOST_TEXT);
  if (text) return { role: 'text', name: text };
  return unnamed ?? { role: '', name: '' };
}

async function readAt(cdp: CDPSession, at: PointedAt): Promise<Pointed> {
  const { backendNodeId } = await cdp.send('DOM.getNodeForLocation', {
    x: Math.round(at.x),
    y: Math.round(at.y),
    includeUserAgentShadowDOM: false,
    ignorePointerEventsNone: true,
  });
  const { nodes } = await cdp.send('Accessibility.getPartialAXTree', { backendNodeId, fetchRelatives: true });
  return pointedIn(nodes as AXNode[], backendNodeId);
}

async function inItsOwnProcess(frame: Frame): Promise<CDPSession | null> {
  if (!frame.parentFrame()) return null;
  try {
    const own = await frame.page().context().newCDPSession(frame);
    await own.send('DOM.getDocument', { depth: 0 });
    await own.send('Accessibility.enable');
    return own;
  } catch {
    return null;
  }
}

async function inTheTopFrame(frame: Frame, at: PointedAt): Promise<PointedAt> {
  let { x, y } = at;
  for (let inner = frame, outer = frame.parentFrame(); outer; inner = outer, outer = outer.parentFrame()) {
    const element = await inner.frameElement();
    const corner = await element.evaluate((e: Element) => {
      const box = e.getBoundingClientRect();
      const style = getComputedStyle(e);
      return {
        x: box.left + e.clientLeft + parseFloat(style.paddingLeft),
        y: box.top + e.clientTop + parseFloat(style.paddingTop),
      };
    });
    await element.dispose();
    x += corner.x;
    y += corner.y;
  }
  return { x, y };
}

export async function pointedOn(top: CDPSession, frame: Frame, at: PointedAt): Promise<Pointed> {
  const own = await inItsOwnProcess(frame);
  if (!own) return readAt(top, await inTheTopFrame(frame, at));
  try {
    return await readAt(own, at);
  } finally {
    await own.detach().catch(() => undefined);
  }
}

export const quoteOf = (p: Pointed): string =>
  p.name ? `${p.role || 'element'} "${p.name.replace(/"/g, '\\"')}"` : p.role || 'element';
