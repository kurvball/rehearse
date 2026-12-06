import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { keyNameOf, looksSecret } from '../src/detect/index.ts';
import { committed, detectIn, json } from './detecting.ts';
import { cli, meets, scratch } from './helpers.ts';

const SHOP = {
  'package.json': json({ name: 'shop', private: true }),
  'pnpm-workspace.yaml': "packages:\n  - 'apps/*'\n",
  'pnpm-lock.yaml': "lockfileVersion: '9.0'\n",
  '.gitignore': 'node_modules\n.rehearse\n.env\n',
  '.env': 'REAL_ONLY_HERE_TOKEN=never-read\n',
  'apps/api/package.json': json({
    name: '@shop/api',
    private: true,
    type: 'module',
    scripts: { dev: 'tsx watch src/server.ts' },
  }),
  'apps/api/src/server.ts':
    "import { charge } from './pay.js';\nconst port = Number(process.env.PORT ?? 3000);\nexport const routes = ['/healthz', charge, port];\n",
  'apps/api/src/pay.ts':
    "export const charge = () => process.env.PAYMENTS_SECRET_KEY;\nconst { CARRIER_TOKEN, LOG_LEVEL } = process.env;\nexport const ship = [CARRIER_TOKEN, LOG_LEVEL, process.env['CACHE_KEY_PREFIX']];\n",
  'apps/api/src/pay.test.ts': 'export const t = process.env.TEST_ONLY_TOKEN;\n',
  'apps/api/src/optional.ts': [
    "export const session = process.env.SESSION_FALLBACK_SECRET ?? 'dev';",
    '// process.env.OLD_API_KEY was removed',
    '/* process.env.BLOCK_COMMENT_TOKEN */',
    "process.env.SET_HERE_TOKEN = 'x';",
    'export const sorted = [process.env.DYNAMO_SORT_KEY, process.env.MAYBE_TOKEN ? 1 : 0];',
    "const { DEFAULTED_TOKEN = 'x', ...REST_SECRET } = process.env;",
    "export const url = 'https://example.com//not-a-comment' + process.env.AFTER_URL_TOKEN;",
    'export const both = [DEFAULTED_TOKEN, REST_SECRET];',
  ].join('\n'),
  'apps/api/config/auth.config.ts':
    "const files = ['routes/*.js'];\nexport const auth = process.env.AUTH_SECRET?.trim();\n/** doc */\nexport const all = files;\n",
  'apps/api/scripts/release.ts': 'export const npm = process.env.NPM_TOKEN;\n',
  'apps/api/vitest.config.ts': 'export default { token: process.env.CI_TOKEN };\n',
  'apps/api/docs/.env.example': 'DOCS_ONLY_TOKEN=\n',
  'apps/web/package.json': json({
    name: '@shop/web',
    private: true,
    scripts: { dev: 'vite' },
    devDependencies: { vite: '^8.0.0' },
  }),
  'apps/web/index.html': '<!doctype html><div id="root"></div>\n',
  'apps/web/src/main.ts': 'export const maps = import.meta.env.VITE_PUBLIC_MAPS_KEY;\n',
  'apps/web/.env.example':
    '# Ask the team for these.\nSESSION_SECRET=\nexport CARRIER_TOKEN=put-one-here\nVITE_PUBLIC_MAPS_KEY=\nLOG_LEVEL=info\n',
};

describe('rehearse init --detect, finding keys', () => {
  it('names the keys each service reads or its example env file names, never a value', async () => {
    const dir = committed(scratch(SHOP));
    const { out, manifest, text } = await detectIn(dir);
    expect(manifest.keys).toEqual({
      'after-url-token': null,
      'auth-secret': null,
      'carrier-token': null,
      'payments-secret-key': null,
      'session-secret': null,
    });
    expect((manifest.services as Record<string, { keys?: unknown }>).api?.keys).toEqual({
      AFTER_URL_TOKEN: 'after-url-token',
      AUTH_SECRET: 'auth-secret',
      CARRIER_TOKEN: 'carrier-token',
      PAYMENTS_SECRET_KEY: 'payments-secret-key',
    });
    expect((manifest.services as Record<string, { keys?: unknown }>).web?.keys).toEqual({
      CARRIER_TOKEN: 'carrier-token',
      SESSION_SECRET: 'session-secret',
    });
    expect(text).toContain('  # Read in apps/api/src/pay.ts.\n  carrier-token:\n');
    expect(text).toContain('  # Named in apps/web/.env.example.\n  session-secret:\n');
    expect(text).not.toMatch(
      /never-read|put-one-here|TEST_ONLY|REAL_ONLY|MAPS|CACHE_KEY|FALLBACK|OLD_API|BLOCK_COMMENT|SET_HERE|SORT_KEY|MAYBE|DEFAULTED|REST|NPM_TOKEN|CI_TOKEN|DOCS_ONLY/,
    );
    expect(out.detected.findings.filter((f) => f.kind === 'key')).toEqual([
      expect.objectContaining({ name: 'after-url-token', from: 'apps/api/src/optional.ts' }),
      expect.objectContaining({ name: 'auth-secret', from: 'apps/api/config/auth.config.ts' }),
      {
        kind: 'key',
        name: 'carrier-token',
        from: 'apps/api/src/pay.ts',
        written: true,
        why: 'CARRIER_TOKEN, which api and web read',
        next: 'Keep it on this computer with rehearse keys add carrier-token, or say where it is with from: op://…',
      },
      expect.objectContaining({ name: 'payments-secret-key', why: 'PAYMENTS_SECRET_KEY, which api reads' }),
      expect.objectContaining({
        name: 'session-secret',
        from: 'apps/web/.env.example',
        why: 'SESSION_SECRET, which apps/web/.env.example names for web',
      }),
    ]);
    const keys = await cli(dir, 'keys', '--json');
    expect(keys.code, keys.text).toBe(0);
    meets('keys', keys.json);
    expect(keys.json).toMatchObject({
      keys: [
        { name: 'after-url-token' },
        { name: 'auth-secret' },
        {
          name: 'carrier-token',
          from: null,
          services: [
            { service: 'api', env: 'CARRIER_TOKEN' },
            { service: 'web', env: 'CARRIER_TOKEN' },
          ],
        },
        { name: 'payments-secret-key' },
        { name: 'session-secret' },
      ],
    });
    expect(readFileSync(path.join(dir, '.env'), 'utf8')).toBe('REAL_ONLY_HERE_TOKEN=never-read\n');
  });

  it('writes no keys block when no service reads one', async () => {
    const dir = committed(
      scratch({
        ...SHOP,
        'apps/api/src/pay.ts': 'export const charge = () => 1;\n',
        'apps/web/.env.example': '',
        'apps/api/src/optional.ts': '',
        'apps/api/config/auth.config.ts': '',
      }),
    );
    const { manifest, text } = await detectIn(dir);
    expect(manifest.keys).toBeUndefined();
    expect(text).not.toMatch(/^keys:/m);
  });

  it('takes a name for a secret by its last word, and leaves out what is meant to be seen', () => {
    expect(
      [
        'STRIPE_SECRET_KEY',
        'GITHUB_TOKEN',
        'DB_PASSWORD',
        'DB_PASS',
        'JWT_SECRET',
        'GOOGLE_CREDENTIALS',
        'NEXT_PUBLIC_MAPS_KEY',
        'STRIPE_PUBLISHABLE_KEY',
        'CACHE_KEY_PREFIX',
        'BYPASS',
        'PWD',
        'PORT',
        'DYNAMO_SORT_KEY',
        'IDEMPOTENCY_KEY',
      ].filter(looksSecret),
    ).toEqual([
      'STRIPE_SECRET_KEY',
      'GITHUB_TOKEN',
      'DB_PASSWORD',
      'DB_PASS',
      'JWT_SECRET',
      'GOOGLE_CREDENTIALS',
    ]);
    expect(keyNameOf('STRIPE_SECRET_KEY')).toBe('stripe-secret-key');
    expect(keyNameOf('_API__TOKEN_')).toBe('api-token');
  });
});
