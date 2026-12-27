// Atualização pelo próprio programa: baixa do repositório, confere e troca o app.asar.
// Se a versão nova não abrir, a anterior volta sozinha.
const { app, ipcMain, net } = require('electron'), fs = require('original-fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib'), { spawn } = require('child_process');
const ORIGEM = 'https://raw.githubusercontent.com/mateushenriquecantuaria-web/gravador-de-tela/main/atualizacao/';
const versao = require('./package.json').version, pasta = () => path.join(app.getPath('userData'), 'atualizacao'), marca = n => path.join(pasta(), n);
const maior = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

async function procurar() {
  const r = await net.fetch(ORIGEM + 'versao.json?v=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error('resposta ' + r.status);
  const v = await r.json();
  if (!/^\d+\.\d+\.\d+$/.test(v.versao) || !/^app-[\d.]+\.asar\.gz$/.test(v.arquivo) || !/^[\da-f]{64}$/.test(v.sha256) || !(v.tamanho > 0 && v.tamanho < 9e7)) throw new Error('arquivo de versão estranho');
  if (!maior(v.versao, versao)) return null;
  return { versao: v.versao, arquivo: v.arquivo, sha256: v.sha256, tamanho: v.tamanho, novidades: (Array.isArray(v.novidades) ? v.novidades : []).slice(0, 8).map(t => String(t).slice(0, 200)), completo: v.motor !== process.versions.electron };
}
async function baixar(v, andamento) {
  const r = await net.fetch(ORIGEM + v.arquivo, { cache: 'no-store' }); if (!r.ok) throw new Error('resposta ' + r.status);
  const partes = []; let n = 0;
  for await (const p of r.body) { partes.push(Buffer.from(p)); n += p.length; if (n > v.tamanho) break; andamento(Math.min(99, Math.floor(n / v.tamanho * 100))); }
  const b = Buffer.concat(partes);
  if (crypto.createHash('sha256').update(b).digest('hex') !== v.sha256) throw new Error('o arquivo não chegou inteiro. Tente de novo em alguns minutos');
  const alvo = path.join(process.resourcesPath, 'app.novo'); fs.writeFileSync(alvo, zlib.gunzipSync(b, { maxOutputLength: 3e8 })); return alvo;
}

// Roda fora do programa, depois que ele fecha: o Windows não deixa trocar um arquivo em uso.
const TROCAR = `process.noAsar = true;
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), o = JSON.parse(process.argv[2]);
const espera = ms => new Promise(ok => setTimeout(ok, ms)), vivo = p => { try { process.kill(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const atual = path.join(o.recursos, 'app.asar'), novo = path.join(o.recursos, 'app.novo'), antigo = path.join(o.recursos, 'app-anterior.asar');
const tentar = async f => { for (let i = 0; ; i++) try { return f(); } catch (e) { if (i > 60) throw e; await espera(250); } };
const abrir = () => { const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE; const p = spawn(process.execPath, o.args, { detached: true, stdio: 'ignore', env, cwd: path.dirname(process.execPath) }); p.on('error', () => {}); p.unref(); return p; };
const contar = t => fs.writeFileSync(path.join(o.pasta, 'resultado'), t);
(async () => {
  for (let i = 0; vivo(o.pid) && i < 240; i++) await espera(250);
  if (vivo(o.pid)) return;
  try {
    await tentar(() => fs.rmSync(antigo, { force: true })); await tentar(() => fs.renameSync(atual, antigo));
    try { await tentar(() => fs.renameSync(novo, atual)); } catch (e) { await tentar(() => fs.renameSync(antigo, atual)); throw e; }
  } catch (e) { contar('erro:' + e.code); abrir(); return; }
  const sinal = path.join(o.pasta, 'esperando'); fs.writeFileSync(sinal, o.versao); contar('ok:' + o.versao);
  const p = abrir(); for (let i = 0; fs.existsSync(sinal) && i < 180; i++) await espera(250);
  if (!fs.existsSync(sinal)) return;
  try { process.kill(p.pid); } catch {} await espera(1500);
  await tentar(() => fs.rmSync(atual, { force: true })); await tentar(() => fs.renameSync(antigo, atual));
  fs.rmSync(sinal, { force: true }); contar('voltou:' + o.versao); abrir();
})().catch(() => {});
`;

exports.preparar = ({ janela, ocupado, fechar }) => {
  let achada = null, baixando = false;
  const enviar = m => { if (!janela.isDestroyed()) janela.webContents.send('atualizacao', m); };
  ipcMain.handle('atualizacao-procurar', async () => {
    if (!app.isPackaged) return { versao, nova: null };
    try { achada = await procurar(); return { versao, nova: achada }; } catch (e) { return { versao, erro: 'Não consegui procurar agora. Confira a internet. (' + e.message + ')' }; }
  });
  ipcMain.handle('atualizacao-instalar', async () => {
    if (baixando) return ''; if (!achada || achada.completo) return 'Procure a atualização de novo.';
    if (ocupado()) return 'Pare a gravação ou a live e espere os vídeos ficarem prontos.';
    baixando = true;
    try {
      await baixar(achada, pct => enviar({ pct }));
      if (ocupado()) { fs.rmSync(path.join(process.resourcesPath, 'app.novo'), { force: true }); return 'Você começou a gravar. Atualize depois.'; }
      fs.mkdirSync(pasta(), { recursive: true }); fs.writeFileSync(marca('trocar.js'), TROCAR);
      const o = { pid: process.pid, recursos: process.resourcesPath, pasta: pasta(), versao: achada.versao, args: process.argv.slice(1).filter(a => a.startsWith('--')) };
      const p = spawn(process.execPath, [marca('trocar.js'), JSON.stringify(o)], { detached: true, stdio: 'ignore', windowsHide: true, cwd: pasta(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
      await new Promise((ok, falha) => { p.once('spawn', ok); p.once('error', falha); }); p.unref();
      enviar({ pct: 100 }); setTimeout(fechar, 600); return '';
    } catch (e) { return 'Não consegui atualizar: ' + (['EACCES', 'EPERM', 'ENOSPC'].includes(e.code) ? { ENOSPC: 'falta espaço no disco' }[e.code] || 'o Windows não deixou gravar na pasta do programa' : e.message) + '.'; } finally { baixando = false; }
  });
};
// A tela abriu: a versão nova funciona. Devolve o que contar para a pessoa, uma vez só.
exports.abriu = () => {
  try {
    fs.rmSync(marca('esperando'), { force: true }); const t = fs.readFileSync(marca('resultado'), 'utf8'), [r, v] = t.split(':'); fs.rmSync(marca('resultado'), { force: true });
    return r === 'ok' ? { texto: `Programa atualizado para a versão ${v}`, cor: 'verde' } : r === 'voltou' ? { texto: `A versão ${v} não abriu neste PC. Voltei para a anterior.`, cor: 'amarelo' } : { texto: 'O Windows não deixou trocar o programa. Nada mudou.', cor: 'amarelo' };
  } catch { return null; }
};
