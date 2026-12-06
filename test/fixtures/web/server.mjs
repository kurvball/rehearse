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
  if (req.url === '/auto') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Auto</title></head><body><main>
<h1>Auto</h1>
<label>Password <input type="password" name="password" oninput="if (this.value.length === 10) location.href = '/card'"></label>
</main></body></html>`);
    return;
  }
  if (req.url === '/card') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Card</title></head><body><main>
<h1>Card</h1>
<label>Expiry <select name="expiry" autocomplete="cc-exp"><option>Jan-2031</option><option>Mar-2031</option><option>Mar-2031</option></select></label>
<label>Month <select name="month" autocomplete="cc-exp-month"><option>May-2032</option><option>Jun-2032</option></select></label>
<input aria-label="Month typed" autocomplete="cc-exp-month">
<label>Later <select name="later" id="later"><option>Ant-2033</option><option>Bee-2033</option></select></label>
<label>Password <input type="password" name="password"></label>
<button type="button" aria-label="Copy hunter2xyz">Copy</button>
<input aria-label="Note for hunter2xyz">
<input aria-label="API token" oninput="this.value = this.value.toUpperCase()">
<button type="button" aria-label="Copy TOKEN9XYZ">Copy token</button>
<button type="button">Run tests</button>
<label>Long key <input type="password" name="long"></label>
<button type="button" aria-label="Send ${'Q7'.repeat(70)}">Send</button>
</main></body></html>`);
    return;
  }
  if (req.url === '/masks') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Masks</title>
<style>.hide input { -webkit-text-security: disc; }</style></head><body><main>
<h1>Masks</h1>
<form id="words"><label>Word <input name="word"></label></form>
<button type="button" id="hide">Hide</button>
<label><span id="nickname-says">Nickname</span> <input name="nickname"></label>
<button type="button" id="rename">Rename</button>
<input aria-label="Motto" class="later">
<button type="button" id="mask">Mask</button>
<input aria-label="TOTP">
<input aria-label="Recovery code">
<input aria-label="IBAN">
<input aria-label="Card number">
<input aria-label="Expiry" autocomplete="cc-exp">
<input aria-label="Shade" style="font-family: text-security-disc">
<input aria-label="Access" name="apikey">
<input aria-label="Note">
</main>
<script>
document.getElementById('hide').addEventListener('click', () => {
  document.getElementById('words').className = 'hide';
});
document.getElementById('rename').addEventListener('click', () => {
  document.getElementById('nickname-says').textContent = 'PIN';
});
document.getElementById('mask').addEventListener('click', () => {
  const sheet = document.createElement('style');
  sheet.textContent = '.later { -webkit-text-security: disc; }';
  document.head.append(sheet);
});
</script>
</body></html>`);
    return;
  }
  if (req.url === '/inner') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Inner</title></head><body><main>
<h1>Inner</h1>
<iframe title="Inner" srcdoc="<style>.hide input { -webkit-text-security: disc; }</style><form id='f'><label>Inner word <input></label></form><button type='button' onclick='document.getElementById(&quot;f&quot;).className = &quot;hide&quot;'>Hide inner</button>"></iframe>
</main></body></html>`);
    return;
  }
  if (req.url === '/vault') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Vault</title></head><body><main>
<h1>Vault</h1>
<div role="textbox" tabindex="0" aria-label="Memo" id="memo" style="min-height: 2em"></div>
<secure-box role="textbox" aria-label="Secure"></secure-box>
<label>Answer <input name="answer" id="answer"></label>
<span id="vault-field"><input type="password" name="vault" aria-label="Vault"></span>
<button type="button" id="show-vault">Show vault</button>
<span id="api-label">API key</span> <input aria-labelledby="api-label">
<input aria-label="Card" placeholder="Security code">
<input aria-label="Extra" title="Verification code">
<input aria-label="Masked" style="-webkit-text-security: disc">
<input aria-label="Number" autocomplete="cc-number">
<label><span role="textbox" aria-label="Nick name">Nick</span> <input type="password" name="nick"></label>
<input aria-label="First digit" maxlength="1" id="first"> <input type="password" aria-label="Second digit" id="second">
<input aria-label="Note">
<button type="button">Done</button>
</main>
<script>
document.getElementById('memo').addEventListener('keydown', (event) => {
  if (event.key.length === 1) event.currentTarget.textContent += event.key;
});
customElements.define('secure-box', class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'closed' }).innerHTML = '<input type="password">';
  }
});
document.getElementById('answer').addEventListener('blur', (event) => {
  event.currentTarget.type = 'password';
});
document.getElementById('show-vault').addEventListener('click', () => {
  document.getElementById('vault-field').innerHTML = '<input type="text" name="vault" aria-label="Vault">';
});
document.getElementById('first').addEventListener('input', () => document.getElementById('second').focus());
</script>
</body></html>`);
    return;
  }
  if (req.url === '/profile') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(`<!doctype html><html lang="en"><head><title>Profile</title></head><body><main>
<h1>Profile</h1>
<label>Password <input type="password" id="password" name="password"></label>
<button type="button" id="show">Show password</button>
<label>Code <input type="text" name="code" autocomplete="one-time-code"></label>
<label>Sign-in <input type="text" name="login" autocomplete="current-password"></label>
<label>Account pin <input type="text" name="account"></label>
<vault-key></vault-key>
<key-pad></key-pad>
<iframe title="Card" srcdoc="<label>Card code <input type='password'></label>"></iframe>
<ul aria-label="Addresses">
<li>Home <input aria-label="Nickname"></li>
<li>Work <input aria-label="Nickname"></li>
</ul>
<input name="unlabeled">
<table aria-label="Orders"><tr><th>Order</th></tr><tr><td>A-1</td></tr></table>
<label>Notes <textarea name="notes"></textarea></label>
<label>Size <select name="size"><option>Large</option><option>Large</option><option>Small</option></select></label>
<label>Extras <select name="extras" multiple><option>Gift wrap</option><option>Card</option></select></label>
<a href="/">Back to the shop</a> <a href="/">Back to the shop</a>
</main>
<script>
document.getElementById('show').addEventListener('click', () => {
  const field = document.getElementById('password');
  field.type = field.type === 'password' ? 'text' : 'password';
});
customElements.define('vault-key', class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'closed' }).innerHTML = '<input type="password" aria-label="Vault key">';
  }
});
customElements.define('key-pad', class extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = '<label>Door code <input type="password"></label>';
  }
});
</script>
</body></html>`);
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
