// Servidor estático mínimo para pré-visualizar a interface no navegador.
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', process.argv[3] || 'renderer');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(root)) return res.writeHead(403).end();
  fs.readFile(p, (e, d) => e ? res.writeHead(404).end() : res.writeHead(200, { 'Content-Type': (types[path.extname(p)] || 'text/plain') + '; charset=utf-8' }).end(d));
}).listen(Number(process.argv[2] || 5577), '127.0.0.1', () => console.log('preview pronto'));
