// Gravação direta: a tela é capturada e comprimida dentro da placa de vídeo, sem passar pelo processador.
// A câmera e o som ficam em um arquivo à parte e são juntados quando o jogo fecha.
const { app, screen, BrowserWindow } = require('electron'), { spawn } = require('child_process'), path = require('path'), fs = require('fs'), os = require('os');
const exe = () => app.isPackaged ? path.join(process.resourcesPath, 'ffmpeg.exe') : process.env.FFMPEG_TESTE || 'ffmpeg';
const TESTE = !app.isPackaged && process.env.DIRETO_TESTE; // no Linux, usa a captura do X11
const espera = ms => new Promise(ok => setTimeout(ok, ms));
const par = n => Math.round(n / 2) * 2;

const CODIFICAR = {
  amd: (t, f) => ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', 'balanced', '-rc', 'vbr_peak', '-b:v', t, '-maxrate', t * 1.5, '-bufsize', t * 2, '-g', f * 2],
  nvidia: (t, f) => ['-c:v', 'h264_nvenc', '-preset', 'p3', '-rc', 'vbr', '-b:v', t, '-maxrate', t * 1.5, '-bufsize', t * 2, '-bf', '0', '-g', f * 2],
  intel: (t, f) => ['-c:v', 'h264_qsv', '-preset', 'faster', '-b:v', t, '-maxrate', Math.round(t * 1.5), '-bufsize', t * 2, '-bf', '0', '-g', f * 2],
  teste: (t, f) => ['-c:v', 'libopenh264', '-b:v', t, '-g', f * 2]
};
// Formas de diminuir a imagem dentro da placa. Fica a primeira que funcionar no PC.
const ESCALAS = {
  amd: { d3d11: (l, a) => `scale_d3d11=width=${l}:height=${a}:format=nv12`, amf: (l, a) => `vpp_amf=w=${l}:h=${a}:format=nv12` },
  nvidia: { d3d11: (l, a) => `scale_d3d11=width=${l}:height=${a}:format=nv12` },
  intel: { qsv: (l, a) => `hwmap=derive_device=qsv,format=qsv,vpp_qsv=w=${l}:h=${a}:format=nv12` },
  teste: { cpu: (l, a) => `scale=${l}:${a},format=yuv420p` }
};
const SEM_ESCALA = { amd: '', nvidia: '', intel: 'hwmap=derive_device=qsv,format=qsv,vpp_qsv=format=nv12', teste: 'format=yuv420p' };

function telaFisica(d) { const r = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds; return { x: r.x, y: r.y, l: r.width, a: r.height }; }
// alvo: { tela: display } ou { janela: número }
function comando(m, { alvo, monitor, fps, altura, taxa, segundos, saida }) {
  const t = alvo.tela && telaFisica(alvo.tela), menor = t && altura && altura < t.a && m.escala, e = [];
  let origem;
  if (TESTE) e.push('-f', 'x11grab', '-framerate', fps, '-video_size', `${t.l}x${t.a}`, '-i', process.env.DISPLAY + `+${t.x},${t.y}`);
  else if (alvo.janela) origem = `gfxcapture=hwnd=${alvo.janela}:max_framerate=${fps}:width=-2:height=-2:resize_mode=scale_aspect`;
  else if (monitor) origem = `gfxcapture=hmonitor=${monitor}:max_framerate=${fps}`;
  else origem = `ddagrab=output_idx=0:framerate=${fps}:draw_mouse=1:dup_frames=0`;
  const filtros = [menor ? ESCALAS[m.marca][m.escala](par(t.l * altura / t.a), par(altura)) : SEM_ESCALA[m.marca],
    // Anota a hora exata do primeiro quadro, para acertar a voz e a câmera depois.
    `setpts='PTS-STARTPTS+0*if(eq(N,0),print(RTCTIME,16),0)'`].filter(Boolean).join(',');
  return ['-hide_banner', '-loglevel', 'error', '-nostats', '-stats_period', '1', '-progress', 'pipe:1',
    ...(TESTE ? [] : ['-init_hw_device', `d3d11va=placa:${m.adaptador}`, '-filter_hw_device', 'placa']), ...e,
    '-filter_complex', TESTE ? `[0:v]${filtros}[v]` : `${origem},${filtros}[v]`, '-map', '[v]', ...(segundos ? ['-t', segundos] : []),
    '-fps_mode', 'cfr', '-r', fps, ...CODIFICAR[m.marca](taxa, fps), ...(saida ? ['-f', 'matroska', '-cluster_time_limit', '1000', '-flush_packets', '1', '-y', saida] : ['-f', 'null', '-'])].map(String);
}
// Um FFmpeg em execução, com as medidas dele.
class Processo {
  constructor(args, prioridade) {
    this.erro = ''; this.inicio = 0; this.m = { quadros: 0, repetidos: 0, tempo: 0 }; this.recentes = [];
    const p = this.p = spawn(exe(), args, { windowsHide: true });
    if (prioridade) try { os.setPriority(p.pid, prioridade); } catch {}
    p.stdin.on('error', () => {});
    p.stderr.on('data', d => { this.erro = (this.erro + d).slice(-3000); const h = !this.inicio && /\]\s(\d{15,17}\.\d+)/.exec(this.erro); if (h) this.inicio = +h[1] / 1000; });
    let resto = '';
    p.stdout.on('data', d => {
      const l = (resto + d).split('\n'); resto = l.pop();
      for (const x of l) {
        const [k, v] = x.trim().split('=');
        if (k === 'frame') this.m.quadros = +v; else if (k === 'dup_frames') this.m.repetidos = +v; else if (k === 'out_time_us' && +v > 0) this.m.tempo = +v / 1e6;
        else if (k === 'progress') { this.recentes.push({ hora: Date.now(), novos: this.m.quadros - this.m.repetidos }); if (this.recentes.length > 5) this.recentes.shift(); this.aoMedir?.(this.m); }
      }
    });
    this.fim = new Promise(ok => { p.on('error', e => { this.erro += e.message; ok(-1); }); p.on('close', c => { this.saiu = true; ok(c); }); });
  }
  // Quanto do ritmo pedido chegou nos últimos segundos, de 0 a 1.
  entregue(fps) { const r = this.recentes; if (r.length < 3) return null; const a = r[0], b = r.at(-1); return Math.min(1, (b.novos - a.novos) * 1000 / (b.hora - a.hora) / fps); }
  async parar() { try { this.p.stdin.write('q'); } catch {} const c = await Promise.race([this.fim, espera(8000).then(() => 'preso')]); if (c === 'preso') { this.p.kill('SIGKILL'); await this.fim; } }
  matar() { this.p.kill('SIGKILL'); return this.fim; }
}
const rodar = async (args, limite = 15000) => { const p = new Processo(args), h = setTimeout(() => p.p.kill('SIGKILL'), limite); const c = await p.fim; clearTimeout(h); return { ok: c === 0, erro: p.erro, m: p.m }; };

/* ---------- descobrir o que funciona neste PC ---------- */
// Mostra três quadradinhos de cor conhecida e grava: confere se a imagem saiu e com quais cores.
async function comAlvo(f) {
  const d = screen.getPrimaryDisplay();
  const j = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: 144, height: 48, show: false, frame: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, backgroundColor: '#000000' });
  try {
    j.setAlwaysOnTop(true, 'screen-saver'); j.setIgnoreMouseEvents(true);
    await j.loadURL('data:text/html,' + encodeURIComponent('<body style="margin:0;background:linear-gradient(90deg,#f0f 33.3%,#fff 33.3% 66.6%,#000 66.6%)">'));
    j.setBounds({ x: d.bounds.x, y: d.bounds.y, width: 144, height: 48 }); j.showInactive(); await espera(400);
    // A imagem precisa mudar para a captura receber quadros.
    const h = setInterval(() => { if (!j.isDestroyed()) j.webContents.executeJavaScript('document.body.style.paddingTop=(window.n=!window.n)?"1px":"0"').catch(() => {}); }, 30);
    try { return await f(d); } finally { clearInterval(h); }
  } finally { if (!j.isDestroyed()) j.destroy(); }
}
function lerCores(b, l, a, escala) {
  const y = x => b[Math.floor(24 * escala) * l + Math.floor(x * escala)], m = y(24), br = y(72), pr = y(120);
  if (br - pr < 180) return null; // não é a nossa imagem: captura preta ou de outra tela
  const k = (m - pr) / (br - pr);
  return { faixa: pr < 8 ? 'pc' : 'tv', matriz: k > .35 ? 'bt470bg' : 'bt709' };
}
async function descobrir(placas) {
  const marcas = TESTE ? ['teste'] : [...new Set([...placas].sort((a, b) => b.integrada - a.integrada).map(p => p.marca))];
  const pasta = fs.mkdtempSync(path.join(app.getPath('temp'), 'gravador-')), erros = [];
  try {
    return await comAlvo(async d => {
      const t = telaFisica(d), alvo = { tela: d };
      const provar = async (m, altura) => {
        if (altura >= t.a) return null; // tela menor que 720: não há o que diminuir
        const arq = path.join(pasta, 'p.mkv'), cru = path.join(pasta, 'p.yuv');
        const r = await rodar(comando(m, { alvo, altura, fps: 30, taxa: 8e6, segundos: 1.2, saida: arq }));
        if (!r.ok || r.m.quadros < 10) { erros.push(`${m.marca}/${m.escala || 'sem'}/${m.adaptador}: ${r.erro.replace(/\s+/g, ' ').slice(-220)}`); return null; }
        const l = altura ? par(t.l * altura / t.a) : t.l & ~1, a = altura || t.a & ~1;
        const q = await rodar(['-v', 'error', '-ss', '0.6', '-i', arq, '-frames:v', '1', '-pix_fmt', 'yuv420p', '-f', 'rawvideo', '-y', cru]);
        const b = q.ok ? fs.readFileSync(cru) : Buffer.alloc(0), k = t.l / d.bounds.width * l / t.l;
        const cor = b.length >= l * a ? lerCores(b, l, a, k) : null; if (!cor) erros.push(`${m.marca}: imagem não confere`);
        return cor;
      };
      for (const marca of marcas) for (let adaptador = 0; adaptador < Math.max(1, Math.min(3, placas.length)); adaptador++) {
        const m = { marca, adaptador, escala: '' }, cor = await provar(m, 0); if (!cor) continue;
        m.cor = cor;
        for (const e of Object.keys(ESCALAS[marca])) { const c = await provar({ ...m, escala: e }, 720); if (c) { m.escala = e; m.corMenor = c; break; } }
        return { motor: m, erros };
      }
      return { motor: null, erros };
    });
  } catch (e) { return { motor: null, erros: [...erros, e.message] }; } finally { fs.rmSync(pasta, { recursive: true, force: true }); }
}

/* ---------- juntar tela, voz e câmera ---------- */
const MATRIZ = { bt709: 1, bt470bg: 6 };
// Cada trecho em que a câmera ficou igual (mesmo canto e tamanho) vira uma camada.
function trechosDaCamera(eventos, inicio, fim) {
  const r = []; let atual = null;
  for (const e of [...eventos].sort((a, b) => a.hora - b.hora)) {
    const t = Math.max(0, (e.hora - inicio) / 1000);
    if (atual) { atual.b = t; if (atual.b - atual.a > .05) r.push(atual); atual = null; }
    if (e.ligada) atual = { a: t, b: Infinity, canto: e.canto, tamanho: e.tamanho, redonda: e.redonda };
  }
  if (atual) r.push(atual);
  return r.map(x => ({ ...x, b: Math.min(x.b, fim || 1e7) })).filter(x => x.b > x.a);
}
function filtroCamera(trechos, L, A, fps, cor) {
  const n = trechos.length, g = [`[0:v]setparams=range=${cor.faixa}:colorspace=${cor.matriz}[t0]`, `[1:v]fps=${fps},setsar=1,split=${n}${trechos.map((_, i) => `[c${i}]`).join('')}`];
  trechos.forEach((e, i) => {
    const w = par(L * e.tamanho * (e.redonda ? 9 / 16 * 1.4 : 1)), h = e.redonda ? w : par(w * 9 / 16), R = e.redonda ? w / 2 : L * .008;
    const x = par(e.canto[1] === 'd' ? L * .98 - w : L * .02), y = par(e.canto[0] === 'b' ? A * .97 - h : A * .03);
    const lado = (v, t) => `max(abs(${v}-${t / 2 - .5})-${t / 2 - R},0)`;
    g.push(`color=black:s=${w}x${h}:r=1:d=1,format=gray,geq=lum='255*clip(${R}+0.5-hypot(${lado('X', w)},${lado('Y', h)}),0,1)'[m${i}]`,
      `[c${i}]scale=${w}:${h}:force_original_aspect_ratio=increase:out_color_matrix=${cor.matriz === 'bt709' ? 'bt709' : 'bt601'}:out_range=${cor.faixa},crop=${w}:${h},format=yuv420p[r${i}]`,
      `[r${i}][m${i}]alphamerge[a${i}]`,
      `[t${i}][a${i}]overlay=${x}:${y}:eof_action=pass:enable='between(t,${e.a.toFixed(3)},${e.b.toFixed(3)})'[t${i + 1}]`);
  });
  g.push(`[t${n}]format=yuv420p[v]`);
  return g.join(';');
}
async function medirArquivo(arq) { // tamanho e duração, lidos da saída do FFmpeg
  const p = spawn(exe(), ['-hide_banner', '-i', arq], { windowsHide: true }); let t = ''; p.stderr.on('data', d => { t += d; });
  await new Promise(ok => { p.on('close', ok); p.on('error', ok); });
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(t), s = /Video:.*?, (\d{2,5})x(\d{2,5})/.exec(t);
  return { faixas: (t.match(/Stream #.*Audio:/g) || []).length, duracao: d ? d[1] * 3600 + d[2] * 60 + +d[3] : 0, l: s ? +s[1] : 0, a: s ? +s[2] : 0 };
}
function argsJuntar(seg, camera, motor, saida, info, codificador) {
  const desvio = (seg.inicioSom - seg.inicio) / 1000, dur = info.duracao, cor = seg.cor || { faixa: 'tv', matriz: 'bt709' };
  const marca = `h264_metadata=video_full_range_flag=${cor.faixa === 'pc' ? 1 : 0}:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=${MATRIZ[cor.matriz]}`;
  const a = ['-hide_banner', '-loglevel', 'error', '-nostats', '-stats_period', '1', '-progress', 'pipe:1', '-i', seg.video, '-itsoffset', desvio.toFixed(4), '-i', seg.som];
  const som = '[1:a]aresample=48000:async=1000:first_pts=0[s]', trechos = camera ? trechosDaCamera(seg.eventos, seg.inicio, dur) : [];
  if (trechos.length) a.push('-filter_complex', filtroCamera(trechos, info.l, info.a, seg.fps, cor) + ';' + som, '-map', '[v]', '-map', '[s]', ...codificador);
  else a.push('-filter_complex', som, '-map', '0:v', '-map', '[s]', '-c:v', 'copy');
  a.push('-bsf:v', marca, '-c:a', 'aac', '-b:a', '160k', '-t', dur.toFixed(3), '-video_track_timescale', '90000', '-f', 'mp4', '-y', saida);
  return a.map(String);
}
function codificadores(motor, taxa, fps) {
  const seguro = TESTE ? CODIFICAR.teste(taxa, fps) : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-g', fps * 2];
  return motor && CODIFICAR[motor.marca] && !TESTE ? [CODIFICAR[motor.marca](taxa, fps), seguro] : [seguro];
}

// Cópia ampliada para 1440p. O YouTube costuma guardar mais qualidade nos vídeos enviados nesse tamanho.
function argsYoutube(origem, saida, { l, a }) {
  const k = 1440 / Math.min(l, a);
  return ['-hide_banner', '-loglevel', 'error', '-nostats', '-stats_period', '1', '-progress', 'pipe:1', '-i', origem, '-map', '0:v:0', '-map', '0:a:0?',
    '-vf', `scale=${par(l * k)}:${par(a * k)}:flags=lanczos:out_range=tv,format=yuv420p`, '-fps_mode', 'passthrough',
    ...(TESTE ? CODIFICAR.teste(24e6, 30) : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-g', '60']), '-c:a', 'copy', '-movflags', '+faststart', '-f', 'mp4', '-y', saida].map(String);
}

/* ---------- fila de montagem ---------- */
class Fila {
  constructor(avisar) { this.avisar = avisar; this.lista = []; this.atual = null; this.livre = () => true; this.motor = () => null; }
  estado() { return this.lista.map(t => ({ nome: path.basename(t.final), youtube: !!t.youtube, estado: t === this.atual?.t ? 'montando' : t.falhou ? 'falhou' : 'esperando', pct: t.pct || 0 })); }
  carregar(raiz, gravando) { // retoma o que ficou pela metade, inclusive se o PC desligou no meio
    if (!fs.existsSync(raiz)) return;
    for (const n of fs.readdirSync(raiz)) try {
      const pasta = path.join(raiz, n); if (pasta === gravando || this.lista.some(x => x.pasta === pasta)) continue;
      const t = JSON.parse(fs.readFileSync(path.join(pasta, 'trabalho.json'), 'utf8'));
      if (t.youtube) {
        if (fs.existsSync(path.join(path.dirname(raiz), path.basename(t.youtube)))) this.lista.push({ pasta, final: path.join(path.dirname(raiz), path.basename(t.final)), youtube: path.basename(t.youtube), segs: [] });
        continue;
      }
      const segs = t.segs.map(s => ({ ...s, video: path.join(pasta, path.basename(s.video)), som: path.join(pasta, path.basename(s.som)) })).filter(s => s.inicio && s.inicioSom && fs.existsSync(s.video) && fs.statSync(s.video).size && fs.existsSync(s.som));
      if (segs.length) this.lista.push({ pasta, final: path.join(path.dirname(raiz), path.basename(t.final)), segs, falhou: t.falhou });
    } catch {}
  }
  por(t) { this.lista.push(t); return new Promise(ok => { t.pronto = ok; this.andar(); }); }
  temCamera(t) { return !!t.youtube || t.segs.some(s => s.eventos.some(e => e.ligada)); }
  async andar(forcar) {
    if (this.atual) return;
    // Sem câmera é só copiar, leva segundos. Com câmera, espera o jogo fechar.
    const t = this.lista.find(t => (!t.falhou || forcar) && (forcar || t.agora || !this.temCamera(t) || this.livre()));
    if (!t) return;
    this.atual = { t }; t.falhou = false; t.agora ||= !!forcar; t.pct = 0; this.avisar();
    let erro = '';
    try { await this.montar(t); } catch (e) { erro = e.message; }
    this.atual = null;
    if (erro === 'PAROU') { t.pct = 0; this.avisar(); return; }
    if (erro && t.youtube) { this.lista = this.lista.filter(x => x !== t); fs.rmSync(t.pasta, { recursive: true, force: true }); t.pronto?.({ erro }); } // o original não foi tocado
    else if (erro) { t.falhou = true; this.gravarEstado(t); t.pronto?.({ erro }); }
    else { this.lista = this.lista.filter(x => x !== t); t.pronto?.({ caminho: t.final }); }
    this.avisar({ [erro ? 'falhou' : 'pronto']: path.basename(t.final), youtube: !!t.youtube });
    setTimeout(() => this.andar(), 200);
  }
  gravarEstado(t) { try { fs.writeFileSync(path.join(t.pasta, 'trabalho.json'), JSON.stringify({ final: path.basename(t.final), youtube: t.youtube, segs: t.segs, falhou: t.falhou })); } catch {} }
  parar() { if (this.atual && this.temCamera(this.atual.t)) { this.atual.parou = true; this.atual.p?.p.kill('SIGKILL'); } }
  async montar(t) {
    const partes = [], infos = [], eu = this.atual; let total = 0, feito = 0;
    for (const s of t.segs) { const i = await medirArquivo(s.video); if (!i.duracao) { const c = path.join(t.pasta, 'conserto.mkv'); await rodar(['-v', 'error', '-i', s.video, '-c', 'copy', '-y', c], 6e5); if (fs.existsSync(c)) { fs.renameSync(c, s.video); Object.assign(i, await medirArquivo(s.video)); } } infos.push(i); total += i.duracao; }
    const passo = async args => {
      if (eu.parou) throw new Error('PAROU');
      const p = eu.p = new Processo(args, os.constants.priority.PRIORITY_BELOW_NORMAL);
      p.aoMedir = m => { const v = Math.min(99, Math.round((feito + m.tempo) / Math.max(1, total) * 100)); if (v !== t.pct) { t.pct = v; this.avisar(); } };
      const c = await p.fim; if (eu.parou) throw new Error('PAROU'); return c === 0 ? '' : p.erro.trim().split('\n').at(-1) || 'erro ' + c;
    };
    if (t.youtube) {
      const origem = path.join(path.dirname(t.final), t.youtube), i = await medirArquivo(origem), pronta = path.join(t.pasta, 'pronto.mp4'); total = i.duracao;
      const erro = await passo(argsYoutube(origem, pronta, i)); if (erro) throw new Error(erro);
      return this.entregar(t, pronta);
    }
    for (let i = 0; i < t.segs.length; i++) {
      if (!infos[i].duracao) continue;
      const parte = path.join(t.pasta, `parte${i}.mp4`), s = t.segs[i]; let erro = 'x';
      for (const cod of codificadores(this.motor(), s.taxa, s.fps)) if (erro) erro = await passo(argsJuntar(s, true, null, parte, infos[i], this.temCamera(t) ? cod : []));
      if (erro) throw new Error(erro);
      partes.push(parte); feito += infos[i].duracao;
    }
    if (!partes.length) throw new Error('a gravação ficou vazia.');
    let pronta = partes[0];
    if (partes.length > 1) {
      const lista = path.join(t.pasta, 'lista.txt'); pronta = path.join(t.pasta, 'tudo.mp4');
      fs.writeFileSync(lista, partes.map(p => `file '${path.basename(p)}'`).join('\n'));
      const erro = await passo(['-hide_banner', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-y', pronta]); if (erro) throw new Error(erro);
    }
    this.entregar(t, pronta);
  }
  entregar(t, pronta) {
    if (fs.existsSync(t.final)) t.final = t.final.replace(/\.mp4$/, `_${Date.now() % 10000}.mp4`);
    fs.renameSync(pronta, t.final);
    fs.rmSync(t.pasta, { recursive: true, force: true }); // só as partes que nós criamos, já dentro do vídeo pronto
    try { fs.rmdirSync(path.dirname(t.pasta)); } catch {}
  }
}
module.exports = { comando, argsJuntar, argsYoutube, Processo, descobrir, Fila, trechosDaCamera, filtroCamera, medirArquivo, exe, telaFisica, TESTE };
