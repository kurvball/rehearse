import { describe, expect, it } from 'vitest';
import { manifestFrom, fill } from '../src/manifest/index.ts';
import { RehearseError } from '../src/errors.ts';

const refused = (text: string): RehearseError => {
  try {
    manifestFrom(text, '/repo/rehearse.yaml');
  } catch (error) {
    if (error instanceof RehearseError) return error;
    throw error;
  }
  throw new Error('it was read');
};

describe('the manifest', () => {
  it('reads an empty file: every block is optional', () => {
    const m = manifestFrom('', '/repo/rehearse.yaml');
    expect(m.base).toBe('main');
    expect(m.services).toEqual({});
    expect(m.scenarios.calls.paths).toEqual([]);
  });

  it('names a typo with its line', () => {
    const e = refused('base: dev\nservices:\n  api:\n    up: node serve.js\n    readdy: http://x\n');
    expect(e.code).toBe('manifest');
    expect(e.line).toBe(5);
    expect(e.says).toBe('rehearse.yaml:5: services.api has no field “readdy”.');
  });

  it('names a missing field with the line of its block', () => {
    const e = refused('services:\n  api:\n    port: 3000\n');
    expect(e.line).toBe(3);
    expect(e.says).toContain('services.api needs “up”');
  });

  it('refuses YAML that isn’t, with its line', () => {
    expect(refused('services:\n  api: [\n').says).toMatch(/^rehearse\.yaml:\d+:/);
  });

  it('refuses a world that extends one that isn’t there, and a circle', () => {
    expect(refused('worlds:\n  a: { extends: b }\n').says).toContain("The world “b” isn't declared");
    expect(refused('worlds:\n  a: { extends: b }\n  b: { extends: a }\n').says).toContain('in a circle');
  });

  it('refuses two defaults', () => {
    expect(refused('people:\n  a: { default: true }\n  b: { default: true }\n').says).toContain(
      'only one person',
    );
  });

  it('refuses a stand-in on a service that isn’t there', () => {
    expect(refused('standins:\n  ai: { replaces: x, services: [api] }\n').says).toContain(
      'The service “api”',
    );
  });

  it('fills defaults: the api service, the default world and person', () => {
    const m = manifestFrom(
      'services:\n  web: { up: a, port: 3000 }\n  api: { up: b, port: auto }\npeople:\n  o: { default: true }\nworlds:\n  w: { default: true }\n',
      '/repo/rehearse.yaml',
    );
    expect(m.defaults).toEqual({ service: 'api', world: 'w', person: 'o' });
    expect(m.services.api!.url).toBe('http://127.0.0.1:{{port}}');
    expect(m.services.web!.timeoutMs).toBe(60_000);
  });

  it('reads ./ paths beside the manifest and others from the checkout', () => {
    const m = manifestFrom(
      "scenarios:\n  calls: ['apps/**/*.hurl', { path: ./calls/*.hurl, covers: [apps/api/**] }]\n",
      '/repo/x/rehearse.yaml',
    );
    expect(m.scenarios.calls.paths).toEqual([
      { glob: 'apps/**/*.hurl', from: 'checkout', covers: [] },
      { glob: './calls/*.hurl', from: 'manifest', covers: ['apps/api/**'] },
    ]);
  });

  it('reads a ready that is a URL or a command', () => {
    const m = manifestFrom(
      'services:\n  a: { up: x, ready: "http://127.0.0.1:1/" }\n  b: { up: x, ready: "curl -f x" }\n',
      '/r/rehearse.yaml',
    );
    expect(m.services.a!.ready).toEqual({ http: 'http://127.0.0.1:1/' });
    expect(m.services.b!.ready).toEqual({ command: 'curl -f x' });
  });
});

describe('placeholders', () => {
  it('fill what has a value and leave the rest as written, for the command to see', () => {
    expect(fill('serve --port {{port}} --at {{ checkout }} {{unknown}}', { port: 3, checkout: '/c' })).toBe(
      'serve --port 3 --at /c {{unknown}}',
    );
  });
});
