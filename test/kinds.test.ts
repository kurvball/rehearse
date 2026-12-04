import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { noCounts, noRules } from '../src/compare/index.ts';
import { parseHurl, readZip, runnerOf, sendFile, type Fetcher } from '../src/kinds/index.ts';
import type { Manifest } from '../src/manifest/index.ts';
import type { Scenario } from '../src/scenarios/index.ts';

const DEFLATED = 8;
const BZIP2 = 12;

function zipWith(method: number, files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const plain = Buffer.from(text);
    const data = method === DEFLATED ? deflateRawSync(plain) : plain;
    const n = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(plain.length, 22);
    local.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(method, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(plain.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    central.push(c, n);
    offset += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

describe('a zip archive', () => {
  it('reads deflated entries as well as stored ones, and refuses any other compression by its method', () => {
    const text = 'sku,price\nP-1,3.5\nP-1,3.5\nP-1,3.5\n';
    expect(readZip(zipWith(DEFLATED, { 'rows.csv': text })).map((e) => [e.name, e.data.toString()])).toEqual([
      ['rows.csv', text],
    ]);
    expect(() => readZip(zipWith(BZIP2, { 'rows.csv': text }))).toThrow(
      "its entry rows.csv uses compression method 12, which Rehearse can't read",
    );
  });
});

describe('a call with a variable that has no value', () => {
  it('is unreached, is never sent, and is not tried again', async () => {
    const asked: string[] = [];
    const fetcher: Fetcher = async (url) => {
      asked.push(String(url));
      return new Response('{}', { status: 200 });
    };
    const { calls } = parseHurl(
      '# Missing\nGET {{api}}/items/{{item_id}}\n[Options]\nretry: 3\nretry-interval: 10ms\nHTTP 200\n',
      'x.hurl',
    );
    const { sent } = await sendFile(
      calls,
      { variables: { api: 'http://127.0.0.1:9' }, people: {} },
      null,
      fetcher,
    );
    expect(asked).toEqual([]);
    expect(sent[0]).toMatchObject({
      unreached: true,
      tries: [],
      failures: [{ got: '{{item_id}} has no value' }],
    });
  });
});

describe('what a call’s comparison set aside', () => {
  it('is counted on the head’s side only, one count per value a reader sees', async () => {
    const runner = await runnerOf('call');
    const answer = (id: string) => ({
      status: 200,
      contentType: 'application/json',
      body: { id, name: 'Pen' },
    });
    const counts = noCounts();
    const differences = runner.compare(
      answer('0b6f3a52-6c1e-4f0e-9a51-1f1d2c3b4a59'),
      answer('7d3c1e40-2b8a-4c6d-8e9f-0a1b2c3d4e5f'),
      noRules(),
      counts,
      {} as Scenario,
      {} as Manifest,
    );
    expect(differences).toEqual([]);
    expect(counts).toEqual({ ...noCounts(), ids: 1 });
  });
});
