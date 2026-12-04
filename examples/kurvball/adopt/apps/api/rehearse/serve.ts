/**
 * A STAND-IN for Kurvball's stack, for Rehearse's example. Taken from an earlier spike on Kurvball's calls and kept
 * as it was, but for where it writes and the field Kurvball's directory rows gained since.
 *
 * Kurvball's local stack (Postgres, GoTrue, MinIO, Mailpit) needs Docker and a MinIO image that can no longer be
 * pulled, so it can't come up here. This serves Kurvball's REAL Fastify
 * app (`createApiRuntime`: real routes, schemas, validation, serialization,
 * concealment, release gate) and its REAL JWT verifier (ES256 against a JWKS),
 * on a port, so calls can be sent over HTTP.
 *
 * What is NOT real, and is written here:
 * - the identity provider: a key generated at start, served as a JWKS through
 *   the verifier's own fetch seam (GoTrue's place);
 * - the identity unit of work: subject + session → person → capabilities,
 *   modelled on `infra/local/seed-organization.ts`'s four people, with the three
 *   members as if activated (the seed leaves them at `activation_pending`);
 * - the member directory and profile store: in memory, four rows from the seed's
 *   names (Postgres's place);
 * - jobs: Kurvball's own in-memory runtime unit of work and projection store
 *   from its route-test fixtures; no worker runs.
 */
import { randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { exportJWK, generateKeyPair } from 'jose';

import type {
  AuthenticatedActor,
  CapabilityAuthorizer,
  IdentityRepositories,
  IdentityUnitOfWork,
  LoginResolutionError,
  Result,
  SessionAuthenticationError,
} from '@kurvball/identity';
import type { OrganizationDirectoryMember } from '@kurvball/organization';

import { createSupabaseJwtVerifier } from '../src/auth/jwt-verifier.js';
import { createApiRuntime } from '../src/composition/runtime.js';
import type { V1RouteOptions } from '../src/routes/v1/route-options.js';
import {
  InMemoryJobProjectionStore,
  InMemoryRuntimeUnitOfWork,
  MutableSynthesisAccessAuthorizer,
  currentDesktopRelease,
  previousDesktopRelease,
  testJobUpdateCursorCodec,
} from '../test/fixtures/v1-runtime.js';

const started = performance.now();
const port = Number(process.env.STANDIN_PORT ?? '13000');
const stateDir = resolve(process.env.STANDIN_STATE ?? 'rehearse/state');
mkdirSync(stateDir, { recursive: true });

const ADMINISTRATOR = [
  'identity.account_state.manage',
  'identity.credential.reset',
  'identity.member.provision',
  'identity.session.revoke',
  'organization.administrator',
  'organization.capability.manage',
  'organization.deletion.manage',
  'organization.integration.manage',
  'organization.membership.manage',
  'organization.policy.manage',
];

// Fixed ids so main and head share one "seed"; a live seed makes fresh ones.
const organizationId = '01990fdc-0000-7000-8000-00000000a001';
interface Person {
  name: string;
  displayName: string;
  email: string;
  accountId: string;
  membershipId: string;
  subject: string;
  providerSessionId: string;
  canonicalSessionId: string;
  accessProfiles: ('administrator' | 'creator' | 'member')[];
  capabilities: string[];
}
const person = (
  n: number,
  name: string,
  displayName: string,
  email: string,
  accessProfiles: Person['accessProfiles'],
  capabilities: string[],
): Person => ({
  name,
  displayName,
  email,
  accountId: `01990fdc-0000-7000-8000-0000000b000${n}`,
  membershipId: `01990fdc-0000-7000-8000-0000000c000${n}`,
  subject: `local-${name}-${organizationId}`,
  providerSessionId: `local-seed-session-${name}`,
  canonicalSessionId: `01990fdc-0000-7000-8000-0000000d000${n}`,
  accessProfiles,
  capabilities,
});
const people: Person[] = [
  person(
    1,
    'owner',
    'Dogfood Owner',
    'owner@kurvball.test',
    ['administrator', 'creator'],
    [
      // Exactly what the seed grants the owner. `runtime.search_projection.schedule` and
      // `runtime.job.read` are granted by no migration and no seed, so no one holds them.
      ...ADMINISTRATOR,
      'synthesis.create',
    ],
  ),
  person(
    2,
    'administrator',
    'Dogfood Administrator',
    'administrator@kurvball.test',
    ['administrator'],
    ADMINISTRATOR,
  ),
  person(3, 'creator', 'Dogfood Creator', 'creator@kurvball.test', ['creator'], ['synthesis.create']),
  person(4, 'member', 'Dogfood Member', 'member@kurvball.test', ['member'], []),
];

class SeededIdentity implements IdentityUnitOfWork {
  async executeAuthenticated<Value>(
    request: Parameters<IdentityUnitOfWork['executeAuthenticated']>[0],
    work: (
      actor: AuthenticatedActor,
      repositories: IdentityRepositories,
      capabilities: CapabilityAuthorizer,
    ) => Promise<Value>,
  ): Promise<Result<Value, SessionAuthenticationError>> {
    if (request.organizationId !== organizationId) {
      // What Postgres says when the principal doesn't serve that tenant.
      throw Object.assign(new Error('tenant context refused'), { code: '42501' });
    }
    const p = people.find((x) => x.subject === request.jwt.subject);
    if (!p || p.providerSessionId !== request.jwt.sessionId) return { ok: false, error: 'invalid_session' };
    const value = await work(
      { actorId: p.accountId, organizationId, sessionId: p.canonicalSessionId, sessionVersion: 1 },
      {} as IdentityRepositories,
      { hasCapability: (_a, c) => Promise.resolve(p.capabilities.includes(c)) },
    );
    return { ok: true, value };
  }
  executeLogin<Value>(): Promise<Result<Value, LoginResolutionError>> {
    throw new Error('The stand-in has no sign-in.');
  }
}

const profiles = new Map<string, { title: string | null; department: string | null; version: number | null }>(
  people.map((p) => [p.membershipId, { title: null, department: null, version: null }]),
);

function row(p: Person): OrganizationDirectoryMember {
  const profile = profiles.get(p.membershipId)!;
  return {
    accountId: p.accountId,
    membershipId: p.membershipId,
    displayName: p.displayName,
    email: p.email,
    accountState: 'active',
    membershipState: 'active',
    accountVersion: 1,
    membershipVersion: 1,
    capabilitySetRevision: `sha256:${createHash('sha256')
      .update([...p.capabilities].sort().join(','))
      .digest('hex')}`,
    provisionedAt: new Date(Date.now() - 60_000).toISOString(),
    mfa: 'enrolled',
    firstSignInStarted: false,
    title: profile.title,
    department: profile.department,
    profileVersion: profile.version,
    lastAccess: { state: 'unavailable', at: null },
    accessProfiles: p.accessProfiles,
    activeCapabilityCodes: [...p.capabilities].sort(),
    actions: {
      canResetCredential: p.name !== 'owner',
      canRevokeSessions: true,
      canSuspend: p.name !== 'owner',
      canReactivate: false,
      canDeactivate: p.name !== 'owner',
      canEditAccess: p.name !== 'owner',
      canEditProfile: true,
      // Kurvball's directory rows gained this after the spike.
      canChangeOwnIdeaManager: false,
      canRemovePendingAccount: false,
    },
  } as OrganizationDirectoryMember;
}

const organizationMembers: NonNullable<V1RouteOptions['organizationMembers']> = {
  read(_actor, query) {
    if (query.organizationId !== organizationId) return Promise.resolve({ status: 'concealed_not_found' });
    let rows = [...people].sort((a, b) => a.displayName.localeCompare(b.displayName));
    if (query.query) {
      const q = query.query.toLowerCase();
      rows = rows.filter((p) => p.displayName.toLowerCase().includes(q) || p.email.includes(q));
    }
    if (query.beforeName !== undefined)
      rows = rows.filter((p) => p.displayName.localeCompare(query.beforeName!) > 0);
    const limit = query.limit ?? 50;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return Promise.resolve({
      status: 'read',
      value: {
        observedAt: new Date().toISOString(),
        items: page.map(row),
        nextCursor:
          rows.length > limit && last
            ? { beforeName: last.displayName, beforeMembershipId: last.membershipId }
            : null,
      },
    } as Awaited<ReturnType<NonNullable<V1RouteOptions['organizationMembers']>['read']>>);
  },
};

const organizationMemberProfiles: NonNullable<V1RouteOptions['organizationMemberProfiles']> = {
  change(_authority, input) {
    const profile = profiles.get(input.membershipId);
    if (!profile) return Promise.resolve({ ok: false, error: 'not_found' });
    // A proof is accepted only after a human TOTP re-authentication; none exists here.
    return Promise.resolve({ ok: false, error: 'sensitive_action_proof_invalid' });
  },
} as NonNullable<V1RouteOptions['organizationMemberProfiles']>;

// GoTrue's place: one ES256 key, served as a JWKS through the verifier's fetch seam.
const { privateKey, publicKey } = await generateKeyPair('ES256', { extractable: true });
const kid = `standin-${randomUUID().slice(0, 8)}`;
const publicJwk = { ...(await exportJWK(publicKey)), alg: 'ES256', kid, use: 'sig' };
const privateJwk = { ...(await exportJWK(privateKey)), alg: 'ES256', kid };
const issuer = `http://127.0.0.1:${port}/auth/v1`;
const jwtVerifier = createSupabaseJwtVerifier(
  {
    algorithms: ['ES256'],
    allowLoopbackHttp: true,
    audience: 'authenticated',
    cacheMaxAgeMs: 600_000,
    cooldownDurationMs: 30_000,
    emergencyRefreshCooldownMs: 30_000,
    issuer,
    jwksUrl: new URL(`${issuer}/.well-known/jwks.json`),
    maxTokenAgeSeconds: 3_600,
    timeoutDurationMs: 2_000,
  },
  {
    fetch: () =>
      Promise.resolve(
        new Response(JSON.stringify({ keys: [publicJwk] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
  },
);

const runtimeUnitOfWork = new InMemoryRuntimeUnitOfWork();
const runtime = createApiRuntime({
  authorization: { identityUnitOfWork: new SeededIdentity(), jwtVerifier },
  readiness: { dependencies: [], timeoutMs: 25 },
  release: {
    apiVersions: ['v1'],
    currentDesktopRelease,
    previousDesktopRelease,
    releaseId: 'standin-rehearse',
  },
  v1: {
    jobUpdateCursorCodec: testJobUpdateCursorCodec,
    jobs: {
      projectionStore: new InMemoryJobProjectionStore(testJobUpdateCursorCodec),
      unitOfWork: runtimeUnitOfWork,
    },
    organizationMembers,
    organizationMemberProfiles,
    sse: { connectionDurationMs: 5_000, pollIntervalMs: 250 },
    synthesisAccess: new MutableSynthesisAccessAuthorizer(),
  },
});

await runtime.app.listen({ host: '127.0.0.1', port });

// What Rehearse's sign-in reads (sign-in.mjs beside the manifest): who can be sent as, and how to sign for them.
writeFileSync(
  resolve(stateDir, 'people.json'),
  JSON.stringify(
    {
      signing: { privateJwk, issuer, audience: 'authenticated' },
      variables: { organization: organizationId, client: currentDesktopRelease, oldClient: '1.0.0' },
      people: Object.fromEntries(
        people.map((p) => [
          p.name,
          { sub: p.subject, session_id: p.providerSessionId, membershipId: p.membershipId },
        ]),
      ),
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
process.stdout.write(
  `stand-in listening on http://127.0.0.1:${port} in ${Math.round(performance.now() - started)} ms\n`,
);
