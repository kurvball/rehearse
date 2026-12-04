import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it, onTestFinished } from 'vitest';
import { parseHurl, Refusal, sendFile, callDefinition } from '../src/kinds/index.ts';
import { scrubDeep } from '../src/people/index.ts';

const OWNER = 'eyJhbGciOiJFUzI1NiJ9.owner-token.sig';
const CREATOR = 'eyJhbGciOiJFUzI1NiJ9.creator-token.sig';

const MEMBERS = `# Calls for organization-members.ts: the administrator's member directory.
# Needs the seed: one organization, its owner, and a creator.

# The owner sees every member, and the directory is never cached
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{owner}}
HTTP 200
[Captures]
first: jsonpath "$.items[0].id"
[Asserts]
header "cache-control" == "no-store"
jsonpath "$.items" count == 2
jsonpath "$.items[*].email" includes "creator@example.test"

# A creator isn't told the directory exists
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{creator}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"

# The first member opens
GET {{api}}/v1/organizations/{{organization}}/members/{{first}}
Authorization: Bearer {{owner}}
HTTP 200

# Nobody is refused
GET {{api}}/v1/organizations/{{organization}}/members
HTTP 401
`;

interface Heard {
  url: string;
  headers: IncomingHttpHeaders;
}

async function directory() {
  const heard: Heard[] = [];
  const server = createServer((request, response) => {
    heard.push({ url: request.url ?? '', headers: request.headers });
    const auth = request.headers.authorization ?? '';
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      response.writeHead(status, { 'content-type': 'application/json', ...headers });
      response.end(JSON.stringify(body));
    };
    if (!auth) return json(401, { error: { code: 'unauthorized' } });
    if (auth !== `Bearer ${OWNER}`) return json(403, { error: { code: 'forbidden' }, you: auth });
    if (request.url?.endsWith('/members'))
      return json(
        200,
        {
          items: [
            { id: 'm-1', email: 'owner@example.test' },
            { id: 'm-2', email: 'creator@example.test' },
          ],
        },
        { 'cache-control': 'no-store' },
      );
    return json(200, { id: request.url?.split('/').pop() });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { api: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, heard };
}

const PEOPLE = { owner: OWNER, creator: CREATOR };

describe('Hurl’s plain part, as Rehearse reads it', () => {
  it('names each call by the comment above it, with its line', () => {
    const { calls } = parseHurl(MEMBERS, 'x.hurl');
    expect(calls.map((c) => [c.name, c.line, c.first])).toEqual([
      ['The owner sees every member, and the directory is never cached', 5, 4],
      ["A creator isn't told the directory exists", 16, 15],
      ['The first member opens', 23, 22],
      ['Nobody is refused', 28, 27],
    ]);
  });

  it.each([
    [
      'GET {{api}}/x\n[Cookies]\nsession: a\n',
      2,
      '[Cookies] isn’t read by Rehearse: it reads Hurl’s plain part',
    ],
    [
      'GET {{api}}/x\n[FormParams]\na: b\n',
      2,
      '[FormParams] isn’t read by Rehearse: it reads Hurl’s plain part',
    ],
    ['GET {{api}}/x\n[Options]\nlocation: true\n', 3, 'the option location isn’t read by Rehearse'],
    [
      'GET {{api}}/x\nHTTP 200\n[Asserts]\nxpath "//a" exists\n',
      4,
      'the query “xpath "//a" exists” isn’t read by Rehearse',
    ],
    [
      'GET {{api}}/x\nHTTP 200\n[Asserts]\njsonpath "$.a" nth 0 == 1\n',
      4,
      'the filter nth isn’t read by Rehearse',
    ],
    ['POST {{api}}/x\nfile,body.json;\n', 2, 'a file body isn’t read by Rehearse'],
    [
      '# Same\nGET {{api}}/a\n\n# Same\nGET {{api}}/b\n',
      5,
      'two calls are named “Same” (the first at line 2)',
    ],
  ])('refuses a file that uses more than the plain part, by name: %#', (text, line, says) => {
    let refused: Refusal | null = null;
    try {
      parseHurl(text, 'x.hurl');
    } catch (error) {
      refused = error as Refusal;
    }
    expect(refused).toBeInstanceOf(Refusal);
    expect({ line: refused!.line, says: refused!.says }).toEqual({ line, says });
  });
});

describe('sending calls', () => {
  it('sends every call with its person’s token, carries a capture on, and names each failure with what came back', async () => {
    const { api, heard } = await directory();
    const { calls } = parseHurl(MEMBERS, 'x.hurl');
    const { sent } = await sendFile(calls, { variables: { api, organization: 'org-1' }, people: PEOPLE });
    expect(sent.map((c) => [c.call.name, c.who, c.status, c.failures.length])).toEqual([
      ['The owner sees every member, and the directory is never cached', 'owner', 200, 0],
      ["A creator isn't told the directory exists", 'creator', 403, 2],
      ['The first member opens', 'owner', 200, 0],
      ['Nobody is refused', 'nobody', 401, 0],
    ]);
    expect(heard.map((h) => [h.url, h.headers.authorization])).toEqual([
      ['/v1/organizations/org-1/members', `Bearer ${OWNER}`],
      ['/v1/organizations/org-1/members', `Bearer ${CREATOR}`],
      ['/v1/organizations/org-1/members/m-1', `Bearer ${OWNER}`],
      ['/v1/organizations/org-1/members', undefined],
    ]);
    expect(sent[1]).toMatchObject({
      request: 'GET /v1/organizations/{{organization}}/members',
      failures: [
        { line: 18, text: 'HTTP 404', expected: '404', got: '403' },
        {
          line: 20,
          text: 'jsonpath "$.error.code" == "not_found"',
          expected: '"not_found"',
          got: '"forbidden"',
        },
      ],
    });
    expect(JSON.stringify(scrubDeep(sent[1]!.body, PEOPLE))).toContain('Bearer {{creator}}');
  });

  it('sends one call as someone else, runs the earlier calls it needs, and says when no one is there to send as', async () => {
    const { api } = await directory();
    const { calls } = parseHurl(MEMBERS, 'x.hurl');
    const { sent, before } = await sendFile(
      calls,
      { variables: { api, organization: 'org-1' }, people: PEOPLE },
      new Set(['The first member opens']),
    );
    expect(sent.map((c) => [c.call.name, c.status])).toEqual([['The first member opens', 200]]);
    expect(before.get('The first member opens')).toBe(2);
    const alone = await sendFile(
      calls,
      { variables: { api, organization: 'org-1' }, people: { owner: OWNER } },
      new Set(["A creator isn't told the directory exists"]),
    );
    expect(alone.sent[0]!.failures[0]!.got).toBe('No one to send as creator: the sign-in named owner.');
  });

  it('says a call didn’t answer when nothing listens', async () => {
    const { calls } = parseHurl('# Up\nGET {{api}}/health\nHTTP 200\n', 'x.hurl');
    const { sent } = await sendFile(calls, { variables: { api: 'http://127.0.0.1:9' }, people: {} });
    expect(sent[0]!.unreached).toBe(true);
    expect(sent[0]!.failures[0]!.got).toMatch(/^It didn’t answer/);
  });
});

describe('a call’s definition', () => {
  it('changes when the call or a capture it uses changes, and not when another call does', () => {
    const { calls } = parseHurl(MEMBERS, 'x.hurl');
    const opens = callDefinition(calls, 2);
    const edited = parseHurl(
      MEMBERS.replace('jsonpath "$.items" count == 2', 'jsonpath "$.items" count == 3'),
      'x.hurl',
    ).calls;
    const otherEdited = parseHurl(MEMBERS.replace('HTTP 401', 'HTTP 403'), 'x.hurl').calls;
    const reformatted = parseHurl(MEMBERS.replace('# Needs the seed', '# It needs the seed'), 'x.hurl').calls;
    expect(callDefinition(edited, 2)).not.toBe(opens);
    expect(callDefinition(otherEdited, 2)).toBe(opens);
    expect(callDefinition(reformatted, 2)).toBe(opens);
    expect(callDefinition(otherEdited, 1)).toBe(callDefinition(calls, 1));
  });
});
