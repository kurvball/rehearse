import { createServer } from 'node:http';

const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
const people = { 'web-owner-token-1': 'the owner' };
const label = process.env.ADD_LABEL ?? 'Add to basket';

createServer((req, res) => {
  const cookie = /(?:^|; )who=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
  const who =
    people[(req.headers.authorization ?? '').replace(/^Bearer /, '')] ??
    (cookie ? decodeURIComponent(cookie) : 'nobody');
  if (req.url === '/login') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Sign in</title></head><body><main>
<h1>Sign in</h1>
<label>Name <input name="name" id="name"></label>
<button type="button" onclick="document.cookie = 'who=' + encodeURIComponent(document.getElementById('name').value) + '; path=/'; location.href = '/';">Sign in</button>
</main></body></html>`);
    return;
  }
  if (req.url === '/account') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Account</title></head><body><main>
<h1>Account</h1>
<form id="account">
<label>Email <input type="email" name="email"></label>
<label>Password <input type="password" name="password"></label>
<label>Plan <select name="plan"><option>Free</option><option>Team</option></select></label>
<button>Save</button>
</form>
<p role="status" aria-label="Account">Not saved</p>
<ul aria-label="Addresses">
<li>Home <button type="button" class="remove">Remove</button></li>
<li>Work <button type="button" class="remove">Remove</button></li>
</ul>
</main>
<script>
const form = document.getElementById('account');
form.addEventListener('submit', (event) => {
  event.preventDefault();
  const saved = form.password.value ? 'with a password' : 'with no password';
  document.querySelector('[role=status]').textContent = 'Saved ' + form.email.value + ' on the ' + form.plan.value + ' plan, ' + saved;
});
for (const remove of document.querySelectorAll('.remove')) remove.addEventListener('click', () => remove.parentElement.remove());
</script>
</body></html>`);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="en"><head><title>Shop</title></head><body>
<main>
<h1>Shop</h1>
<p>Signed in as ${who}</p>
<a href="/login">Sign in</a>
<label>Search <input type="search" name="q"></label>
<p role="status" aria-label="Basket">0 in the basket</p>
<button type="button" id="add">${label}</button>
</main>
<script>
let n = 0;
document.getElementById('add').addEventListener('click', () => {
  n += 1;
  document.querySelector('[role=status]').textContent = n + ' in the basket';
});
</script>
</body></html>`);
}).listen(port, '127.0.0.1');
