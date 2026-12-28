// O navegador escreve o começo do MP4 assim que o vídeo fica pronto. Com o PC ocupado, o primeiro som pode chegar
// depois disso, e o arquivo sai sem avisar que tem som: ele está lá, mas nenhum programa toca. Aqui a faixa é declarada.
const fs = require('fs'), path = require('path');
const FAIXA = { // faixa de som vazia, 48 kHz em estéreo
  aac: '000001cf7472616b00000068746b68640100000300000000000000000000000000000000000000020000000000000000000000000000000000000000000000000100000000000000000000' +
    '000000000000000000000000000000000000000000000000000000000000000000000000000000015f6d6469610000002c6d64686401000000000000000000000000000000000000000000' +
    'bb80000000000000000055c400000000002d68646c720000000000000000736f756e000000000000000000000000536f756e6448616e646c657200000000fe6d696e6600000010736d6864' +
    '00000000000000000000002564696e660000001d6472656600000000000000010000000d75726c200000000100000000c17374626c00000010737473630000000000000000000000107374' +
    '74730000000000000000000000147374737a000000000000000000000000000000107374636f000000000000000000000075737473640000000000000001000000656d7034610000000000' +
    '00000100000000000000000002001000000000bb80000000000014627472740000000000000000000000000000002d6573647300000000038080801c000000048080801440150000000000' +
    '00000000000005808080021190',
  opus: '000001b57472616b00000068746b68640100000300000000000000000000000000000000000000010000000000000000000000000000000000000000000000000100000000000000000000' +
    '00000000000000000000000000000000000000000000000000000000000000000000000000000001456d6469610000002c6d64686401000000000000000000000000000000000000000000' +
    'bb80000000000000000055c400000000002d68646c720000000000000000736f756e000000000000000000000000536f756e6448616e646c657200000000e46d696e6600000010736d6864' +
    '00000000000000000000002564696e660000001d6472656600000000000000010000000d75726c200000000100000000a77374626c00000010737473630000000000000000000000107374' +
    '74730000000000000000000000147374737a000000000000000000000000000000107374636f00000000000000000000005b7374736400000000000000010000004b4f7075730000000000' +
    '00000100000000000000000002001000000000bb800000000000146274727400000000000000000000000000000013644f707300020f000000bb80000000'
};
const caixa = (tipo, ...partes) => { const c = Buffer.concat(partes), t = Buffer.alloc(8); t.writeUInt32BE(c.length + 8); t.write(tipo, 4, 'latin1'); return Buffer.concat([t, c]); };
function* caixas(b, a = 8) { while (a + 8 <= b.length) { const n = b.readUInt32BE(a); if (n < 8 || a + n > b.length) throw new Error('mp4'); yield [b.toString('latin1', a + 4, a + 8), b.subarray(a, a + n)]; a += n; } }
const dentroDe = (b, nome) => [...caixas(b)].filter(c => c[0] === nome).map(c => c[1]);
const numero = trak => { const t = dentroDe(trak, 'tkhd')[0]; return t.readUInt32BE(t[8] ? 28 : 20); };

// Devolve o começo com a faixa de som, ou o mesmo se ela já existe.
function completar(moov, som) {
  const faixas = dentroDe(moov, 'trak'); if (faixas.length !== 1 || !FAIXA[som] || !faixas[0].includes('vide')) return moov;
  const id = numero(faixas[0]) === 1 ? 2 : 1, nova = Buffer.from(FAIXA[som], 'hex'), regra = Buffer.alloc(24);
  nova.writeUInt32BE(id, nova.indexOf('tkhd') + 24); regra.writeUInt32BE(id, 4); regra.writeUInt32BE(1, 8);
  return caixa('moov', ...[...caixas(moov)].map(([t, b]) => t === 'trak' ? Buffer.concat([b, nova]) : t === 'mvex' ? caixa('mvex', b.subarray(8), caixa('trex', regra)) : b));
}
// Passa os dados adiante, mexendo só no começo.
class Inicio {
  constructor(som) { this.som = som; this.sobra = som ? Buffer.alloc(0) : null; }
  processar(b) {
    if (!this.sobra) return b;
    b = this.sobra = Buffer.concat([this.sobra, b]); let a = 0;
    try {
      while (a + 8 <= b.length) {
        const n = b.readUInt32BE(a), tipo = b.toString('latin1', a + 4, a + 8); if (n < 8 || !['ftyp', 'moov', 'free'].includes(tipo)) break;
        if (a + n > b.length) return Buffer.alloc(0);
        if (tipo === 'moov') { this.sobra = null; return Buffer.concat([b.subarray(0, a), completar(b.subarray(a, a + n), this.som), b.subarray(a + n)]); }
        a += n;
      }
      if (a + 8 > b.length) return Buffer.alloc(0);
    } catch {}
    this.sobra = null; return b;
  }
}
// Conserta um vídeo já gravado. Devolve true se havia som escondido. O original só é trocado depois da cópia pronta.
async function consertar(arq, som = process.platform === 'win32' ? 'aac' : 'opus') {
  const d = await fs.promises.open(arq, 'r'), ler = async (n, a) => { const b = Buffer.alloc(n), r = await d.read(b, 0, n, a); return b.subarray(0, r.bytesRead); };
  let antes = [], moov = null, fim = 0, escondido = false;
  try {
    const { size } = await d.stat();
    for (let a = 0, blocos = 0; a + 16 <= size && blocos < 12;) {
      const c = await ler(16, a); let n = c.readUInt32BE(0); const tipo = c.toString('latin1', 4, 8); if (n === 1) n = Number(c.readBigUInt64BE(8)); if (n < 8) break;
      if (!moov) { if (n > 1e6 || !['ftyp', 'moov', 'free'].includes(tipo)) break; const b = await ler(n, a); if (tipo === 'moov') { moov = b; fim = a + n; if (dentroDe(b, 'trak').length !== 1) break; } else antes.push(b); }
      else if (tipo === 'moof') { blocos++; const id = numero(dentroDe(moov, 'trak')[0]); if (dentroDe(await ler(n, a), 'traf').some(t => dentroDe(t, 'tfhd')[0].readUInt32BE(12) !== id)) { escondido = true; break; } }
      a += n;
    }
  } finally { await d.close(); }
  if (!escondido) return false;
  const novo = completar(moov, som), tmp = arq + '.consertando', datas = await fs.promises.stat(arq); if (novo === moov) return false;
  try {
    await fs.promises.writeFile(tmp, Buffer.concat([...antes, novo]));
    await require('stream/promises').pipeline(fs.createReadStream(arq, { start: fim }), fs.createWriteStream(tmp, { flags: 'a' }));
    await fs.promises.utimes(tmp, datas.atime, datas.mtime); await fs.promises.rename(tmp, arq); return true;
  } catch (e) { await fs.promises.rm(tmp, { force: true }); throw e; }
}
// Confere no arquivo pronto se a faixa de som foi declarada e tem dados. Devolve null se não der para saber.
async function temSom(arq) {
  const d = await fs.promises.open(arq, 'r');
  try {
    const { size } = await d.stat(); let id = 0, vistos = 0;
    for (let a = 0; a + 16 <= size;) {
      const c = Buffer.alloc(16); await d.read(c, 0, 16, a); let n = c.readUInt32BE(0); const tipo = c.toString('latin1', 4, 8); if (n === 1) n = Number(c.readBigUInt64BE(8)); if (n < 8) return null;
      if (tipo === 'moov' || tipo === 'moof') {
        const b = Buffer.alloc(n); await d.read(b, 0, n, a);
        if (tipo === 'moov') { const t = dentroDe(b, 'trak').find(x => x.includes('soun')); if (!t) return false; id = numero(t); }
        else { vistos++; if (dentroDe(b, 'traf').some(t => dentroDe(t, 'tfhd')[0].readUInt32BE(12) === id)) return true; }
      }
      a += n;
    }
    return vistos ? false : null;
  } finally { await d.close(); }
}
// Fecha os buracos entre os pacotes de som de um vídeo já gravado. Só troca números de lugar fixo: nada é recomprimido.
async function fecharBuracos(arq) {
  const Ritmo = require('./ritmo.js'), r = new Ritmo(30), datas = await fs.promises.stat(arq), d = await fs.promises.open(arq, 'r'), trocas = [];
  try {
    let vistos = 0, maior = 0;
    for (let a = 0; a + 16 <= datas.size;) {
      const c = Buffer.alloc(16); await d.read(c, 0, 16, a); let n = c.readUInt32BE(0); const tipo = c.toString('latin1', 4, 8); if (n === 1) n = Number(c.readBigUInt64BE(8)); if (n < 8 || a + n > datas.size) break;
      if (tipo === 'moov' || tipo === 'moof') {
        const b = Buffer.alloc(n); await d.read(b, 0, n, a);
        if (tipo === 'moov') { r.lerInicio(b); if (!r.som) return false; }
        else { maior = Math.max(maior, r.acertarSom(b)); trocas.push([a, b]); if (++vistos === 5 && maior < 40) return false; } // este já está certo
      }
      a += n;
    }
    if (maior < 40) return false;
  } finally { await d.close(); }
  const w = await fs.promises.open(arq, 'r+');
  try { for (const [a, b] of trocas) await w.write(b, 0, b.length, a); } finally { await w.close(); }
  await fs.promises.utimes(arq, datas.atime, datas.mtime); return true;
}
// Com o PC ocupado, o som pode ficar segundos atrás da imagem dentro do arquivo. O tempo está certo, mas quem toca
// lê aos poucos: chega na imagem, o som ainda não foi lido, e ele corta. Aqui o vídeo é regravado com os dois lado a lado.
// Nada é recomprimido. O original só é trocado depois da cópia pronta.
const RASCUNHO = '.arrumando', espera = ms => new Promise(ok => setTimeout(ok, ms));
const comando = () => { const { app } = require('electron'); return app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg.exe') : process.env.FFMPEG_TESTE || 'ffmpeg'; };
const rodar = args => new Promise(ok => { const p = require('child_process').spawn(comando(), ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, stdio: 'ignore' }); p.on('error', () => ok(false)); p.on('close', c => ok(c === 0)); });
const NOMES = ['Tudo junto', 'Jogo', 'Voz'];
// Som separado que ficou sem juntar (PC desligou, disco cheio) vira um arquivo comum ao lado do vídeo.
function salvarParte(c) { const m = /^(.*)\.(jogo|voz)\.parte$/.exec(c); try { if (fs.statSync(c).size) fs.renameSync(c, `${m[1]}_${m[2]}.m4a`); else fs.rmSync(c); } catch {} }
async function separar(arq) { // um arquivo para o jogo e outro para a voz, sem recomprimir
  const base = arq.replace(/\.\w+$/, ''), feitos = [];
  for (const [i, q] of [[1, 'jogo'], [2, 'voz']]) { const s = `${base}_${q}.m4a`, t = s + RASCUNHO; if (!await rodar(['-i', arq, '-map', '0:a:' + i, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', t])) { fs.rmSync(t, { force: true }); throw new Error('não consegui separar os sons desse vídeo.'); } fs.renameSync(t, s); feitos.push(s); }
  return feitos;
}
async function organizar(arq, sons = []) {
  const antes = await fs.promises.stat(arq), disco = await fs.promises.statfs(path.dirname(arq)).catch(() => null), tmp = arq + RASCUNHO;
  if (disco && disco.bavail * disco.bsize < antes.size * 1.1 + 5e8) return false; // sem espaço para a cópia
  try {
    const certo = await rodar(['-i', arq, ...sons.flatMap(s => ['-i', s]), '-map', '0:v', '-map', '0:a?', ...sons.flatMap((_, i) => ['-map', `${i + 1}:a`]), '-c', 'copy',
      ...(sons.length ? NOMES.flatMap((n, i) => [`-metadata:s:a:${i}`, 'title=' + n, `-metadata:s:a:${i}`, 'handler_name=' + n, `-disposition:a:${i}`, i ? '0' : 'default']) : []),
      ...(antes.size < 2e9 ? ['-movflags', '+faststart'] : []), '-f', 'mp4', tmp]);
    if (!certo || (await fs.promises.stat(tmp)).size < antes.size * .97) throw new Error('cópia incompleta');
    await fs.promises.utimes(tmp, antes.atime, antes.mtime);
    for (let i = 0; ; i++) try { await fs.promises.rename(tmp, arq); return true; } catch (e) { if (i === 4) throw e; await espera(400); } // antivírus ou player segurando o arquivo
  } catch { await fs.promises.rm(tmp, { force: true }).catch(() => {}); return false; }
}
// Olha os primeiros blocos: quanto de imagem e de som já foi entregue em cada um.
async function somAtrasado(arq) {
  const Ritmo = require('./ritmo.js'), d = await fs.promises.open(arq, 'r'), fim = {}, escala = {};
  try {
    const { size } = await d.stat(); let vistos = 0;
    for (let a = 0; a + 16 <= size && vistos < 4;) {
      const c = Buffer.alloc(16); await d.read(c, 0, 16, a); let n = c.readUInt32BE(0); const tipo = c.toString('latin1', 4, 8); if (n === 1) n = Number(c.readBigUInt64BE(8)); if (n < 8) break;
      if (tipo === 'moov' || tipo === 'moof') {
        if (n > 5e6) return false; const b = Buffer.alloc(n); await d.read(b, 0, n, a);
        if (tipo === 'moov') { if (!b.includes('mvex')) return false; for (const t of dentroDe(b, 'trak')) { const h = Ritmo.achar(t, 'mdia', 'mdhd'); escala[numero(t)] = [t.includes('soun') ? 'som' : 'imagem', h.readUInt32BE(h[8] ? 28 : 20)]; } }
        else {
          vistos++;
          for (const t of dentroDe(b, 'traf')) {
            const [nome, e] = escala[dentroDe(t, 'tfhd')[0].readUInt32BE(12)] || [], h = dentroDe(t, 'tfdt')[0], r = dentroDe(t, 'trun')[0]; if (!nome || !h || !r) continue;
            const op = r.readUInt32BE(8), q = r.readUInt32BE(12), p0 = 16 + (op & 1 ? 4 : 0) + (op & 4 ? 4 : 0), salto = 4 * [0x100, 0x200, 0x400, 0x800].filter(f => op & f).length;
            let s = h[8] ? Number(h.readBigUInt64BE(12)) : h.readUInt32BE(12); if (op & 0x100) for (let i = 0; i < q; i++) s += r.readUInt32BE(p0 + i * salto); fim[nome] = s / e;
          }
        }
      }
      a += n;
    }
  } finally { await d.close(); }
  return fim.imagem !== undefined && Object.values(escala).some(e => e[0] === 'som') && fim.imagem - (fim.som || 0) > .7;
}
async function consertarPasta(pasta, parar = () => false) {
  let n = 0;
  try {
    for (const x of await fs.promises.readdir(pasta)) if (/^gravacao_.*\.mp4\.arrumando$/.test(x)) await fs.promises.rm(path.join(pasta, x), { force: true }).catch(() => {});
    for (const x of await fs.promises.readdir(pasta)) if (/^gravacao_.*\.(jogo|voz)\.parte$/.test(x) && !parar()) salvarParte(path.join(pasta, x));
    const l = (await fs.promises.readdir(pasta)).filter(x => /^gravacao_.*\.mp4$/.test(x)).sort().slice(-60);
    for (const x of l) {
      const arq = path.join(pasta, x); if (parar()) break;
      let mexeu = await consertar(arq).catch(() => false); await fecharBuracos(arq).catch(() => {});
      if (await somAtrasado(arq).catch(() => false) && await organizar(arq)) mexeu = true;
      if (mexeu) n++;
    }
  } catch {}
  return n;
}
module.exports = { Inicio, organizar, separar, salvarParte, somAtrasado, fecharBuracos, consertar, consertarPasta, temSom };
