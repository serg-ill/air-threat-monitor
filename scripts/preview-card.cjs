const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');

async function startPreview(port = 8792) {
  const root = path.resolve(__dirname, '..');
  const assets = path.join(root, 'custom_components/air_threat_monitor/assets');
  const prefix = '/air_threat_monitor/assets/';
  const baseline = cp.execFileSync('git', [
    'show', 'v0.5.1:custom_components/air_threat_monitor/assets/air-threat-radar-card.js',
  ], {cwd: root});
  const server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname;
    res.setHeader('Cache-Control', 'no-store');
    if (name === '/baseline.js') {
      res.setHeader('Content-Type', 'application/javascript');
      return res.end(baseline);
    }
    const file = name === '/' ? path.join(root, 'tests/frontend/preview.html')
      : name.startsWith(prefix) ? path.resolve(assets, name.slice(prefix.length)) : null;
    if (!file || (name !== '/' && !file.startsWith(assets + path.sep))
      || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8'
      : file.endsWith('.png') ? 'image/png' : 'application/javascript');
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}

module.exports = {startPreview};
if (require.main === module) {
  startPreview(Number(process.env.PORT || 8792))
    .then(server => console.log('Preview: http://127.0.0.1:' + server.address().port))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
