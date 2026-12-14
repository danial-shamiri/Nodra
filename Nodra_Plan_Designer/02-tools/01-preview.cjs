const http = require('node:http');
const { readFile } = require('node:fs/promises');
const { extname, join } = require('node:path');

const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const instance = createHash('sha256').update(__dirname).digest('hex');
const launch = process.argv.includes('--open');
const port = Number(process.env.EITC_PREVIEW_PORT || 8786);
const webRoot = join(__dirname, '..', 'dist');
// Keep older local asset URLs usable after the directory reorganization.
const legacyAssets = new Map([
  ['style.css', '01-styles/01-editor.css'],
  ['icons.js', '02-scripts/01-library.js'],
  ['plan.js', '02-scripts/02-plan.js'],
  ['app.js', '02-scripts/03-editor.js'],
  ['logo.png', '03-images/01-logo.png'],
  ['vazir.ttf', '04-fonts/01-vazir.ttf'],
]);
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ttf': 'font/ttf',
};

const server = http.createServer(async (request, response) => {
  response.setHeader('X-Content-Type-Options','nosniff');
  response.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
  if(request.url.startsWith('/api/'))return require('../server/api.cjs')(request,response);
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const pathname = request.url.split('?', 1)[0];
  const requested = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = legacyAssets.get(requested) ?? requested;
  const type = contentTypes[extname(file)];
  if (!pathname.startsWith('/') || !/^(?:[\w-]+\/)*[\w-]+\.[a-z]+$/.test(file) || !type) {
    response.writeHead(404).end();
    return;
  }

  try {
    const content = await readFile(join(webRoot, file));
    response.writeHead(200, {
      'Content-Type': type,
      'Content-Length': content.length,
      'Cache-Control': 'no-store',
      'X-Plan-Designer': instance,
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    const missing = error.code === 'ENOENT';
    if (!missing) console.error(error);
    response.writeHead(missing ? 404 : 500).end();
  }
});

const host = process.env.EITC_PREVIEW_HOST || '127.0.0.1';
const url = 'http://' + host + ':' + port + '/';
function openBrowser() {
  const windows = process.platform === 'win32';
  const command = windows ? 'rundll32.exe' : 'xdg-open';
  const args = windows ? ['url.dll,FileProtocolHandler', url] : [url];
  const child = spawn(command, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => console.log('Open ' + url + ' in your browser.'));
  child.unref();
}
server.on('error', async error => {
  if (launch && error.code === 'EADDRINUSE') {
    try {
      const result = await fetch(url, {method: 'HEAD', signal: AbortSignal.timeout(2000)});
      if (result.headers.get('x-plan-designer') === instance) { openBrowser(); return; }
    } catch { /* Report the bind error below. */ }
  }
  console.error(error.message);
  process.exitCode = 1;
});
server.listen(port, host, () => {
  console.log('Plan Designer: ' + url + '  (Ctrl+C to stop)');
  if (launch) openBrowser();
});
