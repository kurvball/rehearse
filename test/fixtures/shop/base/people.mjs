process.stdout.write(
  JSON.stringify({
    people: {
      owner: { token: 'local-owner-0001', role: 'owner' },
      member: { token: 'local-member-0002', role: 'member' },
    },
    variables: { shop: 'main-street' },
  }),
);
