import { describe, expect, it } from 'vitest';
import { scrub, scrubDeep, signedInFrom } from '../src/people/index.ts';

describe('what a sign-in prints', () => {
  it('reads the sign-in shape: tokens, fields as variables, and variables', () => {
    const read = signedInFrom(
      JSON.stringify({
        people: { owner: { token: 'tok-owner-123', membershipId: 'm1' }, member: 'tok-member-456' },
        variables: { organization: 'org-1' },
      }),
    );
    expect(read).toEqual({
      tokens: { owner: 'tok-owner-123', member: 'tok-member-456' },
      fields: { owner: { membershipId: 'm1' }, member: {} },
      variables: { owner_membershipId: 'm1', organization: 'org-1' },
    });
  });

  it('drops the reserved names, and people without a token', () => {
    const read = signedInFrom(
      JSON.stringify({ people: { you: 't1', nobody: 't2', api: 't3', 'not a name': 't4', ghost: {} } }),
    );
    expect(read!.tokens).toEqual({});
  });

  it('is null for what isn’t its shape', () => {
    expect(signedInFrom('nope')).toBeNull();
    expect(signedInFrom('{"persons":{}}')).toBeNull();
  });
});

describe('scrubbing tokens', () => {
  it('replaces each token with its person, everywhere in a value', () => {
    const tokens = { owner: 'secret-owner-token' };
    expect(scrub('Bearer secret-owner-token', tokens)).toBe('Bearer {{owner}}');
    expect(scrubDeep({ a: ['x secret-owner-token'], b: 1 }, tokens)).toEqual({ a: ['x {{owner}}'], b: 1 });
  });
});
