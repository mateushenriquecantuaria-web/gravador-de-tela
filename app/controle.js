// Controle pelo celular: uma página pequena, servida só para a rede de casa. Cada pedido precisa da chave que está no QR code.
const http = require('http'), os = require('os'), fs = require('fs'), path = require('path'), crypto = require('crypto'), dgram = require('dgram'), { ipcMain } = require('electron');
const PORTA = 47820, PASTA = path.join(__dirname, 'celular');
const ARQUIVOS = { '/': ['index.html', 'text/html; charset=utf-8'], '/pagina.js': ['pagina.js', 'text/javascript; charset=utf-8'], '/estilo.css': ['estilo.css', 'text/css; charset=utf-8'], '/icone.png': ['../icone.png', 'image/png'],
  '/400.woff2': ['../letra/barlow-400.woff2', 'font/woff2'], '/600.woff2': ['../letra/barlow-600.woff2', 'font/woff2'] };
const deCasa = ip => { ip = String(ip).replace(/^::ffff:/, ''); const [a, b] = ip.split('.').map(Number); return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32) || (a === 169 && b === 254); };

// O endereço que o PC usa para sair para a internet vem primeiro. Nada é enviado: só pergunta ao Windows.
const principal = () => new Promise(ok => { const s = dgram.createSocket('udp4'), fim = v => { try { s.close(); } catch {} ok(v); }; s.on('error', () => fim('')); s.connect(9, '192.0.2.1', () => fim(s.address().address)); setTimeout(ok, 1000, ''); });
async function enderecos() {
  const p = await principal(), l = [];
  for (const [nome, ips] of Object.entries(os.networkInterfaces())) for (const i of ips) if (i.family === 'IPv4' && !i.internal && deCasa(i.address))
    l.push({ nome, ip: i.address, peso: (i.address === p ? 0 : 2) + (/virtual|vmware|vethernet|wsl|hamachi|radmin|vpn|tap|docker/i.test(nome) ? 4 : 0) + (i.address.startsWith('169.') ? 8 : 0) });
  return l.sort((a, b) => a.peso - b.peso).map(({ nome, ip }) => ({ nome, ip }));
}

exports.preparar = ({ janela, config, salvar }) => {
  let servidor = null, porta = 0, estado = '{}', celulares = new Set(), erro = '';
  const mandar = (canal, m) => { if (!janela.isDestroyed()) janela.webContents.send(canal, m); };
  const contar = () => mandar('celular', { aparelhos: celulares.size });
  const novaChave = () => { config.celular = { ...config.celular, chave: crypto.randomBytes(16).toString('base64url') }; salvar(); };
  const certa = c => { const a = Buffer.from(String(c || '')), b = Buffer.from(config.celular?.chave || ''); return b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b); };
  const soltar = () => { for (const r of celulares) r.destroy(); celulares.clear(); contar(); };

  // Uma imagem por vez, só quando um celular pede. Dois celulares recebem a mesma.
  let pedindo = null, resolver = null, ultima = { hora: 0, f: null };
  function previa() {
    if (Date.now() - ultima.hora < 350) return Promise.resolve(ultima.f);
    return pedindo ||= new Promise(ok => { resolver = ok; setTimeout(ok, 3500, null); mandar('celular-previa'); }).then(f => { ultima = { hora: f ? Date.now() : 0, f }; pedindo = resolver = null; return f; });
  }
  ipcMain.on('celular-foto', (_, f) => resolver?.(f));

  function atender(req, res) {
    const fim = (n, t = '') => { res.writeHead(n, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(t); };
    if (!deCasa(req.socket.remoteAddress)) return req.socket.destroy();
    const rota = req.url.split('?')[0];
    if (req.method === 'GET' && Object.hasOwn(ARQUIVOS, rota)) {
      const [nome, tipo] = ARQUIVOS[rota];
      return fs.readFile(path.join(PASTA, nome), (e, b) => { if (e) return fim(404); res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'" }); res.end(b); });
    }
    if (!['/estado', '/pedido', '/previa'].includes(rota)) return fim(404);
    // A chave vai em um cabeçalho próprio: outro site aberto no celular não consegue mandar pedidos.
    if (!certa(req.headers['x-chave'])) return fim(401, 'chave');
    if (rota === '/estado' && req.method === 'GET') {
      if (celulares.size >= 8) return fim(503, 'cheio');
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' }); res.write(estado + '\n');
      celulares.add(res); contar(); res.on('error', () => {}); return void res.on('close', () => { if (celulares.delete(res)) contar(); });
    }
    if (rota === '/previa' && req.method === 'GET') return void previa().then(f => {
      if (!f?.foto) return fim(503, f?.motivo || 'Esperando a imagem...');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(Buffer.from(f.foto));
    });
    if (rota === '/pedido' && req.method === 'POST') {
      let t = ''; req.on('data', d => { t += d; if (t.length > 2000) req.destroy(); });
      return void req.on('end', () => {
        let p; try { p = JSON.parse(t); } catch { return fim(400); }
        if (typeof p?.acao !== 'string' || !['string', 'number', 'boolean', 'undefined'].includes(typeof p.valor)) return fim(400);
        mandar('celular-pedido', { acao: p.acao, valor: p.valor }); fim(204);
      });
    }
    fim(405);
  }
  async function ligar() {
    if (servidor) return; erro = ''; if (!config.celular?.chave) novaChave();
    for (let i = 0; i < 10 && !servidor; i++) await new Promise(ok => {
      const s = http.createServer(atender); s.requestTimeout = 10000;
      s.once('error', e => { erro = e.code; ok(); }); s.listen(PORTA + i, '0.0.0.0', () => { servidor = s; porta = PORTA + i; erro = ''; s.on('error', () => {}); ok(); });
    });
    config.celular.ligado = !!servidor; salvar();
  }
  function desligar(guardar = true) { soltar(); servidor?.close(); servidor?.closeAllConnections(); servidor = null; if (guardar && config.celular) { config.celular.ligado = false; salvar(); } }

  const situacao = async () => ({ ligado: !!servidor, erro, porta, chave: servidor ? config.celular.chave : '', enderecos: servidor ? await enderecos() : [], aparelhos: celulares.size });
  ipcMain.handle('celular', async (_, op) => {
    if (op === 'ligar') await ligar(); else if (op === 'desligar') desligar(); else if (op === 'trocar') { novaChave(); soltar(); }
    return situacao();
  });
  ipcMain.on('celular-estado', (_, e) => { const t = JSON.stringify(e); if (t === estado) return; estado = t; for (const r of celulares) if (r.writableLength < 1e5) r.write(t + '\n'); });
  setInterval(() => { for (const r of celulares) r.write('\n'); }, 5000).unref(); // mostra ao celular que a ligação continua
  if (config.celular?.ligado) ligar();
};
