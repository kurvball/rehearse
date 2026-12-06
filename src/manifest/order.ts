import { placeholdersIn } from './fill.ts';
import type { Manifest, Service } from './types.ts';

const ANOTHERS_ADDRESS = /^([A-Za-z_][A-Za-z0-9_-]*)_(?:url|port)$/;

const serviceNamed = (m: Manifest, name: string): Service | undefined =>
  Object.hasOwn(m.services, name) ? m.services[name] : undefined;

function textsOf(m: Manifest, s: Service): string[] {
  const standins = Object.values(m.standins).filter(
    (x) => x.services === null || x.services.includes(s.name),
  );
  return [
    s.up,
    s.url,
    s.down,
    ...(s.ready === null ? [] : Object.values(s.ready)),
    ...Object.values(s.env),
    ...standins.flatMap((x) => [...Object.values(x.env), ...Object.values(x.real?.env ?? {})]),
  ].filter((t): t is string => typeof t === 'string');
}

export function servicesNamedBy(m: Manifest, s: Service): string[] {
  const named = new Set<string>();
  for (const text of textsOf(m, s))
    for (const placeholder of placeholdersIn(text)) {
      const name = ANOTHERS_ADDRESS.exec(placeholder)?.[1];
      if (name !== undefined && name !== s.name && serviceNamed(m, name)) named.add(name);
    }
  return Object.keys(m.services).filter((name) => named.has(name));
}

export class NamedInACircle extends Error {
  readonly circle: readonly string[];

  constructor(circle: readonly string[]) {
    super(
      `${circle
        .slice(0, -1)
        .map((name, i) => `${name} names ${circle[i + 1]}'s address`)
        .join(', ')}, so none of them can come up first.`,
    );
    this.circle = circle;
  }
}

function dependenciesFirst(m: Manifest, names: Iterable<string>): string[] {
  const order: string[] = [];
  const visit = (name: string, path: readonly string[]): void => {
    if (order.includes(name)) return;
    if (path.includes(name)) throw new NamedInACircle([...path.slice(path.indexOf(name)), name]);
    const s = serviceNamed(m, name);
    if (s) for (const named of servicesNamedBy(m, s)) visit(named, [...path, name]);
    order.push(name);
  };
  for (const name of names) visit(name, []);
  return order;
}

export const upOrder = (m: Manifest): string[] => dependenciesFirst(m, Object.keys(m.services));

export const withWhatTheyName = (m: Manifest, names: Iterable<string>): string[] =>
  dependenciesFirst(m, names);
