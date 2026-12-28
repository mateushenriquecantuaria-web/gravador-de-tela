// Envio ao vivo: um FFmpeg por plataforma, todos usando o mesmo vídeo já comprimido.
const { ipcMain, safeStorage, shell, app } = require('electron');
const { spawn } = require('child_process'), path = require('path'), fs = require('fs'), { Inicio } = require('./faixasom.js');

const PADRAO = {
  youtube: 'rtmps://a.rtmps.youtube.com:443/live2', twitch: 'rtmp://ingest.global-contribute.live-video.net/app',
  facebook: 'rtmps://live-api-s.facebook.com:443/rtmp', instagram: '', outra: ''
};
const PAGINAS = {
  youtube: 'https://studio.youtube.com/channel/UC/livestreaming', twitch: 'https://dashboard.twitch.tv/settings/stream',
  facebook: 'https://www.facebook.com/live/producer', instagram: 'https://www.instagram.com/'
};
const exe = () => app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg.exe') : process.env.FFMPEG_TESTE || 'ffmpeg';
const arq = () => path.join(app.getPath('userData'), 'plataformas.json');
let dados = null, avisar = () => {};
const ler = () => { if (!dados) try { dados = JSON.parse(fs.readFileSync(arq(), 'utf8')) || {}; } catch { dados = {}; } return dados; };
// A chave fica cifrada pelo Windows e nunca volta para a janela.
const chaveDe = id => { try { const c = ler()[id]?.chave; return c ? safeStorage.decryptString(Buffer.from(c, 'base64')) : ''; } catch { return ''; } };
// Chave copiada de uma página pode vir com espaço, aspas ou caractere invisível, que a plataforma recusa.
const limpar = t => t.replace(/[^\x21-\x7e]|["'`<>]/g, '');
const urlDe = id => ler()[id]?.url || PADRAO[id] || '';
// Plataformas criadas pela pessoa: mais_1, mais_2... Cada uma guarda nome, servidor e chave.
const criada = id => /^mais_\d+$/.test(id) && Object.hasOwn(ler(), id);
const gravar = () => fs.writeFileSync(arq(), JSON.stringify(ler()));

let destinos = [], inicio = null, coletando = [], sobra = Buffer.alloc(0), comeco = null;

class Destino {
  constructor(id) { this.id = id; this.falhas = 0; this.jaFoi = false; this.fim = false; this.ligar(); }
  estado(e, texto) { avisar({ id: this.id, estado: e, texto }); }
  ligar() {
    if (this.fim) return;
    const chave = chaveDe(this.id), destino = urlDe(this.id).trim().replace(/\/+$/, '') + (chave ? '/' + chave : '');
    this.enviouInicio = false; this.enviando = false; let erro = '';
    if (!this.falhas) this.estado('conectando', 'Conectando...');
    const p = this.proc = spawn(exe(), ['-hide_banner', '-loglevel', 'error', '-nostats', '-progress', 'pipe:1', '-f', 'mp4', '-i', 'pipe:0',
      '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
      '-f', 'flv', '-flvflags', 'no_duration_filesize', destino], { windowsHide: true });
    p.stdin.on('error', () => {});
    p.stderr.on('data', d => { erro = (erro + d).slice(-600); });
    p.stdout.on('data', d => {
      const m = /out_time_us=(\d+)/.exec(d);
      if (m && +m[1] > 0 && !this.enviando) { this.enviando = this.jaFoi = true; this.desde = Date.now(); this.estado('enviando', 'Enviando'); }
    });
    p.on('error', e => { erro = e.code === 'ENOENT' ? 'SEM_FFMPEG' : e.message; });
    p.on('close', () => {
      if (this.proc !== p) return; this.proc = null;
      if (this.fim) return this.pronto && this.pronto();
      if (this.enviando && Date.now() - this.desde > 20000) this.falhas = 0;
      this.falhas++;
      if (erro === 'SEM_FFMPEG') return this.desistir('Falta um componente. Instale o programa de novo.');
      if (this.falhas > (this.jaFoi ? 10 : 3)) return this.desistir(this.jaFoi ? 'A conexão caiu e não voltou.' : 'Não conectou. Confira o servidor, a chave e a internet.');
      this.estado('caiu', this.lento ? 'Internet lenta, reconectando...' : 'Reconectando...'); this.lento = false;
      this.espera = setTimeout(() => this.ligar(), Math.min(10000, 1500 * this.falhas));
    });
  }
  desistir(t) { this.fim = true; this.morto = true; this.estado('falhou', t); }
  // Recebe um trecho inteiro, que sempre começa em um quadro completo.
  enviar(trecho) {
    if (!this.proc || this.fim) return;
    if (this.proc.stdin.writableLength > 12e6) { this.lento = true; this.proc.kill(); return; }
    if (!this.enviouInicio) { this.proc.stdin.write(inicio); this.enviouInicio = true; }
    this.proc.stdin.write(trecho);
  }
  parar() {
    this.fim = true; clearTimeout(this.espera);
    if (!this.proc) return Promise.resolve();
    const p = this.proc;
    return new Promise(ok => { this.pronto = ok; p.stdin.end(); setTimeout(() => { p.kill(); ok(); }, 5000); });
  }
}
// Separa o MP4 em blocos: [ftyp+moov] é o início; cada [moof+mdat] é um trecho.
function receber(b) {
  sobra = Buffer.concat([sobra, b]);
  while (sobra.length >= 16) {
    let n = sobra.readUInt32BE(0); if (n === 1) n = Number(sobra.readBigUInt64BE(8));
    if (n < 8 || sobra.length < n) return;
    const tipo = sobra.toString('latin1', 4, 8), bloco = Buffer.from(sobra.subarray(0, n)); sobra = sobra.subarray(n);
    if (tipo === 'ftyp' || tipo === 'moov') { coletando.push(bloco); if (tipo === 'moov') { inicio = Buffer.concat(coletando); coletando = []; } }
    else if (tipo === 'moof') coletando = [bloco];
    else if (tipo === 'mdat' && inicio) { const t = Buffer.concat([...coletando, bloco]); coletando = []; destinos.forEach(d => d.enviar(t)); }
  }
}
async function pararTudo() { const d = destinos; destinos = []; await Promise.all(d.map(x => x.parar())); }

exports.pararTudo = pararTudo;
exports.preparar = enviarParaJanela => {
  avisar = enviarParaJanela;
  const valido = id => Object.hasOwn(PADRAO, id) || criada(id);
  ipcMain.handle('plataformas', () => Object.fromEntries([...Object.keys(PADRAO), ...Object.keys(ler()).filter(criada)].map(id => [id, { url: urlDe(id), temChave: !!chaveDe(id), nome: ler()[id]?.nome }])));
  ipcMain.handle('criar-plataforma', (_, tipo) => {
    const d = ler(); let n = 1; while (d['mais_' + n]) n++;
    d['mais_' + n] = { nome: '', url: Object.hasOwn(PADRAO, tipo) ? urlDe(tipo) : '' }; gravar(); return 'mais_' + n;
  });
  ipcMain.handle('remover-plataforma', (_, id) => { if (criada(id) && !destinos.some(x => x.id === id)) { delete ler()[id]; gravar(); return true; } });
  ipcMain.handle('salvar-plataforma', (_, id, { url, chave, nome }) => {
    if (!valido(id)) return;
    if (typeof chave === 'string') chave = limpar(chave);
    const d = ler(); d[id] ??= {};
    if (typeof nome === 'string' && criada(id)) d[id].nome = nome.trim().slice(0, 40);
    if (typeof url === 'string') d[id].url = limpar(url);
    if (typeof chave === 'string') d[id].chave = chave ? safeStorage.encryptString(chave).toString('base64') : '';
    gravar();
    return !!chaveDe(id);
  });
  ipcMain.handle('pagina-da-chave', (_, id) => { if (Object.hasOwn(PAGINAS, id)) shell.openExternal(PAGINAS[id]); });
  ipcMain.handle('vivo-comecar', async (_, ids, som) => {
    await pararTudo(); inicio = null; coletando = []; sobra = Buffer.alloc(0); comeco = new Inicio(som);
    for (const id of ids) {
      if (!valido(id) || !/^rtmps?:\/\/[^\s]+$/i.test(urlDe(id))) throw new Error('SERVIDOR:' + id);
      if (id !== 'outra' && !criada(id) && !chaveDe(id)) throw new Error('CHAVE:' + id);
    }
    destinos = ids.map(id => new Destino(id));
  });
  ipcMain.handle('vivo-dados', (_, d) => { receber(comeco.processar(Buffer.from(d))); return destinos.length > 0 && destinos.every(x => x.morto); });
  ipcMain.handle('vivo-parar', pararTudo);
};
