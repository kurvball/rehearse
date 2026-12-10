import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { manifestFrom, servicesNamedBy, upOrder, withWhatTheyName } from '../src/index.ts';
import { cli, gitIn, scratch } from './helpers.ts';

const SERVER = (answer: string) => `require('node:http')
  .createServer(async (req, res) => res.end(JSON.stringify(${answer})))
  .listen(Number(process.argv[2]), '127.0.0.1');
`;

const left: string[] = [];
afterEach(async () => {
  for (const dir of left.splice(0)) await cli(dir, 'down', '--all');
});

describe('services that name another', () => {
  it('come up after what they name, which comes up with them, as the SDK says', () => {
    const m = manifestFrom(
      `services:
  web: { up: 'node web.cjs {{port}}', port: auto, env: { BILLING: '{{ billing_url }}' } }
  mail: { up: 'node mail.cjs {{port}}', port: auto }
  billing: { up: 'node billing.cjs {{port}} {{ledger_port}}', port: auto }
  ledger: { up: 'node ledger.cjs {{port}}', port: auto }
standins:
  mailer:
    replaces: The mail provider
    services: [web]
    real: { env: { SMTP: 'smtp://127.0.0.1:{{mail_port}}' } }
`,
      path.join(scratch(), 'rehearse.yaml'),
    );
    expect(servicesNamedBy(m, m.services.web!)).toEqual(['mail', 'billing']);
    expect(servicesNamedBy(m, m.services.ledger!)).toEqual([]);
    expect(upOrder(m)).toEqual(['mail', 'ledger', 'billing', 'web']);
    expect(withWhatTheyName(m, ['web'])).toEqual(['mail', 'ledger', 'billing', 'web']);
    expect(withWhatTheyName(m, ['billing'])).toEqual(['ledger', 'billing']);
    expect(withWhatTheyName(m, ['ledger'])).toEqual(['ledger']);
    expect(withWhatTheyName(m, ['mail', 'ledger'])).toEqual(['mail', 'ledger']);
    expect(withWhatTheyName(m, ['ledger', 'mail'])).toEqual(['ledger', 'mail']);
  });

  it('refuse a manifest whose services name each other', () => {
    expect(() =>
      manifestFrom(
        `services:
  one: { up: 'node one.cjs' }
  web: { up: 'node web.cjs', env: { API: '{{api_url}}' } }
  api: { up: 'node api.cjs {{web_port}}' }
`,
        path.join(scratch(), 'rehearse.yaml'),
      ),
    ).toThrow(
      "rehearse.yaml:3: web names api's address, api names web's address, so none of them can come up first.",
    );
  });

  it('bring up what they name first, in a run and with up', async () => {
    const dir = scratch({
      'rehearse.yaml': `services:
  web:
    up: node web.cjs {{port}}
    port: auto
    env: { BILLING: '{{billing_url}}' }
  billing:
    up: node billing.cjs {{port}}
    port: auto
scenarios:
  calls: { paths: ['*.hurl'], service: web }
`,
      'web.cjs': SERVER('await (await fetch(process.env.BILLING)).json()'),
      'billing.cjs': SERVER('{ owed: 12 }'),
      'owed.hurl': '# What is owed\nGET {{api}}/\nHTTP 200\n',
      '.gitignore': '.rehearse/\n',
    });
    gitIn(dir, 'init', '-q', '-b', 'main');
    gitIn(dir, 'add', '-A');
    gitIn(dir, 'commit', '-qm', 'Two services');
    const ran = await cli(dir, 'run', 'owed.hurl#What is owed', '--json');
    expect(ran.code, ran.text).toBe(0);
    expect((ran.json as { observed: { body: unknown } }).observed.body).toEqual({ owed: 12 });
    left.push(dir);
    const up = await cli(dir, 'up', 'web', '--json');
    expect(up.code, up.text).toBe(0);
    expect((up.json as { services: { name: string }[] }).services.map((s) => s.name)).toEqual([
      'billing',
      'web',
    ]);
  });
});
