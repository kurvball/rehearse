const api = process.argv[2];
for (const item of [
  { name: 'Pen', price: 3.5 },
  { name: 'Notebook', price: 12 },
  { name: 'Ink', price: 7.25 },
]) {
  const r = await fetch(`${api}/items`, {
    method: 'POST',
    headers: { authorization: 'Bearer local-owner-0001', 'content-type': 'application/json' },
    body: JSON.stringify(item),
  });
  if (r.status !== 201) throw new Error(`seeding ${item.name}: ${r.status}`);
}
