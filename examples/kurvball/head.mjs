// Makes the head prove.sh compares with the base: one change announced (announce.yaml), with one of its calls edited
// and one forgotten, one change left unsaid, and one new call. Each edit refuses to apply when the text it expects
// has moved, so the example says so instead of proving something else.
//   node head.mjs <kurvball checkout>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.argv[2];
const edit = (file, from, to) => {
  const at = path.join(root, file);
  const text = readFileSync(at, 'utf8');
  if (!text.includes(from)) throw new Error(`${file} no longer holds the text this example edits:\n${from}`);
  writeFileSync(at, text.replace(from, to));
};

// Announced: someone who isn't an administrator is told plainly they may not see the directory.
edit(
  'apps/api/src/routes/v1/organization-members.ts',
  `          if (
            actor.organizationId !== organizationId ||
            !(await options.reauthorize(request, 'organization.administrator'))
          ) {
            options.auditConcealment(request);
            return await sendSafeError(request, reply, 404, 'not_found');
          }`,
  `          if (actor.organizationId !== organizationId) {
            options.auditConcealment(request);
            return await sendSafeError(request, reply, 404, 'not_found');
          }
          if (!(await options.reauthorize(request, 'organization.administrator')))
            return await sendSafeError(request, reply, 403, 'forbidden');`,
);
// The creator's call is updated with it; the member's is forgotten.
edit(
  'apps/api/src/routes/v1/organization-members.hurl',
  `Authorization: Bearer {{creator}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 404
[Asserts]
jsonpath "$.error.code" == "not_found"`,
  `Authorization: Bearer {{creator}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
HTTP 403
[Asserts]
jsonpath "$.error.code" == "forbidden"`,
);
// New: the administrator's search.
edit(
  'apps/api/src/routes/v1/organization-members.hurl',
  `# A creator isn't told the directory exists`,
  `# The administrator's search narrows the directory
GET {{api}}/v1/organizations/{{organization}}/members
Authorization: Bearer {{administrator}}
x-kurvball-client-version: {{client}}
x-kurvball-organization-id: {{organization}}
[Query]
query: creator
HTTP 200
[Asserts]
jsonpath "$.items" count == 1
jsonpath "$.items[0].email" == "creator@kurvball.test"

# A creator isn't told the directory exists`,
);
// Unsaid: the directory now sends every member's capabilities as an empty list. No call asserts on them.
edit(
  'apps/api/src/routes/v1/organization-members.ts',
  `          return { schemaVersion: 1 as const, ...result.value };`,
  `          return {
            schemaVersion: 1 as const,
            ...result.value,
            items: result.value.items.map((item) => ({ ...item, activeCapabilityCodes: [] })),
          };`,
);
// Announced: a field's hint is read as a note.
edit(
  'apps/desktop/src/features/auth/auth-chrome.tsx',
  `<p className="kv-field__hint" id={hintId}>`,
  `<p className="kv-field__hint" id={hintId} role="note">`,
);
process.stdout.write(
  'The head is made: one change announced (two calls, the password pieces, its flow), one unsaid, one new call.\n',
);
