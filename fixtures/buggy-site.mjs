// A small site with one of each bug qa-anything should find, plus clean pages that must stay clean.
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// createBuggySite({ fixed: true }) serves the same site with every bug fixed (used to prove the generated tests pass after a fix).
let FIXED = false;

const layout = (title, body, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
${title ? `<title>${title}</title>` : ''}<meta name="description" content="demo">${extra}</head><body>
<nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a> <a href="/search?q=hello">Search</a> <a href="/gallery">Gallery</a> <a href="/pricing">Pricing</a> <a href="/clean">Clean</a></nav>
<main>${body}</main></body></html>`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const PAGES = {
  '/': () => layout('Home', `<h1>Home</h1><p>Welcome.</p>${FIXED ? '<script>window.cart = { add() {} }</script>' : ''}
    <button id="buy" type="button" onclick="window.cart.add(1)">Add to cart</button>
    <button type="button" onclick="document.getElementById('msg').textContent='ok'">Say ok</button><p id="msg"></p>`),
  '/about': () => layout('About', `<h1>About</h1><p>We sell coffee.</p><a href="${FIXED ? '/clean' : '/team'}">Our team</a>
    ${FIXED ? '' : "<script>console.error('Failed to load team widget: TypeError: undefined is not an object')</script>"}`),
  '/contact': () => layout('Contact', `<h1>Contact</h1>
    <form method="post" action="/contact"><label for="name">Name</label><input id="name" name="name">
    ${FIXED ? '<label for="em">Email</label><input id="em"' : '<input'} name="email" type="email" placeholder="email"><textarea name="message" aria-label="Message"></textarea><button type="submit">Send</button></form>`),
  '/search': (u) => layout('Search', `<h1>Search</h1><form action="/search"><input name="q" aria-label="Search" value="${esc(u.searchParams.get('q') || '')}"><button>Go</button></form>
    <p>Results for ${FIXED ? esc(u.searchParams.get('q') || '') : u.searchParams.get('q') || ''}</p>`),
  '/gallery': () => layout('Gallery', `<h1>Gallery</h1><img src="/img/ok.svg" alt="ok"><img src="/img/${FIXED ? 'ok.svg' : 'missing.png'}" alt="missing photo"><img src="/img/ok.svg"${FIXED ? ' alt="ok"' : ''}>`),
  '/pricing': () => FIXED ? layout('Pricing', `<h1>Pricing</h1><h2>Plans</h2><div style="max-width:100%;background:#eee">Pricing table</div>`) : layout('', `<h1>Pricing</h1><h1>Plans</h1><div style="width:1400px;background:#eee">Wide pricing table</div>
    <script>fetch('/api/prices').then(r => r.json())</script>`),
  '/clean': () => layout('Clean page', `<h1>Clean</h1><p>Nothing wrong here.</p><img src="/img/ok.svg" alt="logo"><a href="/">Back home</a>`),
};

export function createBuggySite({ fixed = false } = {}) {
  return http.createServer(async (req, res) => {
    FIXED = fixed;
    const u = new URL(req.url, 'http://x');
    let body = '';
    for await (const c of req) body += c;
    if (u.pathname === '/img/ok.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'); }
    if (u.pathname === '/api/prices' && FIXED) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"basic":10}'); }
    if (u.pathname === '/api/prices') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end('{"error":"db down"}'); }
    if (u.pathname === '/contact' && req.method === 'POST') {
      const f = new URLSearchParams(body);
      const bad = (f.get('message') || '').length > 500 || (f.get('name') || '').includes("'");
      if (bad && FIXED) { res.writeHead(400, { 'content-type': 'text/html' }); return res.end(layout('Check your input', '<h1>Please check your input</h1><p>Message is too long or contains invalid characters.</p>')); }
      if (bad) { res.writeHead(500, { 'content-type': 'text/html' }); return res.end('<h1>Internal Server Error</h1><pre>SQLSTATE[42000]: Syntax error</pre>'); }
      res.writeHead(200, { 'content-type': 'text/html' }); return res.end(layout('Thanks', '<h1>Thanks!</h1>'));
    }
    const page = PAGES[u.pathname];
    if (!page) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(layout('Not found', '<h1>404</h1>')); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(u));
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.argv[2] || 4400);
  createBuggySite({ fixed: process.argv.includes('--fixed') }).listen(port, () => console.log(`buggy site on http://localhost:${port}`));
}
