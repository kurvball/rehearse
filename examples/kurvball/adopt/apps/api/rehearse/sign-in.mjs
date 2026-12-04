// Kurvball's people step for Rehearse: signs a token for each of the seed's people with the stand-in's own key,
// as Kurvball's integration tests sign theirs, and prints them in the shape Rehearse reads.
//   node sign-in.mjs <people.json the stand-in wrote>
import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const given = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { signing } = given;
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const key = createPrivateKey({ key: signing.privateJwk, format: 'jwk' });

const people = {};
for (const [name, who] of Object.entries(given.people)) {
  const input = `${b64({ alg: 'ES256', typ: 'JWT', kid: signing.privateJwk.kid })}.${b64({
    aud: signing.audience,
    iss: signing.issuer,
    sub: who.sub,
    session_id: who.session_id,
    role: 'authenticated',
    aal: 'aal2',
    iat: now,
    exp: now + 3600,
  })}`;
  const token = `${input}.${sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  people[name] = { token, membershipId: who.membershipId };
}
process.stdout.write(JSON.stringify({ people, variables: given.variables }));
