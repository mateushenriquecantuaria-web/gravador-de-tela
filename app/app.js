const $ = id => document.getElementById(id);
let mic = null, camReal = null, ctx = null, fonteMic = null, ganhoMic, ganhoPc, analisador, analisadorPc;
let modo = 'desligada', pegando = false, trocando = Promise.resolve();
let gravador = null, iniciando = false, juntador = null, limpar = [], inicio = 0, acumulado = 0, fecharDepois = false, vivo = false, espera = false, mudo = null, picoMic = 0, semMicOk = false, pausaManual = false, fpsAtual = 30, foraDoAr = false, gravouAlgo = true, micMudo = false, ficouMudo = false;

const aviso = t => $('aviso').textContent = t;
const parar = s => s && s.getTracks().forEach(t => t.stop());
const explicar = e => ({
  NotAllowedError: 'O Windows bloqueou o acesso. Veja Configurações > Privacidade > Câmera e Microfone, e libere para aplicativos da área de trabalho.',
  NotFoundError: 'Aparelho não encontrado. Confira se está conectado.',
  NotReadableError: 'O aparelho está sendo usado por outro programa.',
  OverconstrainedError: 'Esse aparelho não está mais conectado. Escolha outro.'
}[e.name] || (/ENOSPC/.test(e.message) ? 'O disco está cheio.' : 'Erro: ' + e.message));

/* ---------- ajustes que ficam salvos ---------- */
const SALVOS = ['automatico', 'direto', 'economia', 'usaTela', 'usaMic', 'altura', 'fps', 'qualidade', 'usaSom', 'minimizar', 'ruido', 'canto', 'tamanho', 'redonda', 'espelhar', 'recorte', 'fundo', 'desfoque', 'corFundo', 'corPano', 'tolerancia', 'suavidade', 'volPc', 'volMic', 'comoOuco', 'abaixarJogo', 'separarSons', 'formato', 'cortar', 'vivoGravar', 'linkChat', 'ladoChat', 'fundoChat', 'estiloChat', 'chatNoVideo', 'usaControle', 'avisosTela', 'ouvirPlaca'];
const valor = el => el.type === 'checkbox' ? el.checked : el.value;
try {
  const s = JSON.parse(localStorage.ajustes || '{}');
  for (const k of SALVOS) if (k in s) $(k).type === 'checkbox' ? $(k).checked = s[k] : $(k).value = s[k];
} catch {}
const salvarAjustes = () => { localStorage.ajustes = JSON.stringify(Object.fromEntries(SALVOS.map(k => [k, valor($(k))]))); };
addEventListener('change', salvarAjustes);

/* ---------- câmera e fundo ---------- */
// Vídeo integrado divide a memória e a força com o jogo: na primeira vez, liga o modo leve sozinho.
function videoIntegrado() {
  try {
    const g = new OffscreenCanvas(1, 1).getContext('webgl'), nome = g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
    g.getExtension('WEBGL_lose_context').loseContext();
    return integrada(nome);
  } catch { return false; }
}
const integrada = nome => /Radeon(\(TM\))?( (RX )?Vega \d+)?( \d{3}M?)? Graphics|Intel.*(HD|UHD|Iris)/i.test(nome);
if (!('economia' in JSON.parse(localStorage.ajustes || '{}')) && videoIntegrado()) { $('economia').checked = true; $('fps').value = '30'; }
// A câmera só pode ser menor quando aparece pequena, no canto da tela.
const camPequena = () => ($('economia').checked || $('direto').checked) && $('usaTela').checked && $('formato').value !== 'pe';
let camAberta = null;
async function conferirCamera() {
  if (camReal && camAberta !== camPequena()) await abrirCamera(localStorage.camera);
}
const camSaida = new MediaStreamTrackGenerator({ kind: 'video' });
const motor = new Worker('camera.js', { type: 'module' });
motor.postMessage({ saida: camSaida.writable, cfg: ajustes() }, [camSaida.writable]);
motor.onerror = e => { aviso('Erro na câmera: ' + e.message); };
motor.onmessage = ({ data: d }) => {
  if (d.fps) ultimoQuadro = performance.now();
  if (d.fps) $('fpsCam').textContent = modo === 'desligada' ? '' : d.fps + ' fps';
  if (d.erro) mudarModo('desligada').then(() => aviso('A câmera foi desligada. Erro: ' + d.erro));
};
const previa = new MediaStream([camSaida]); let janelaAberta = true;
// Janela minimizada, ou atrás do jogo durante a gravação ou a live, não desenha a prévia: sobra placa de vídeo para o jogo.
function acertarPrevia() { const s = janelaAberta && (!gravador || document.hasFocus()) ? previa : null; if ($('cam').srcObject !== s) $('cam').srcObject = s; }
acertarPrevia(); pc.aoMudarPrevia(v => { janelaAberta = v; acertarPrevia(); mostrarExtras(); });
for (const e of ['focus', 'blur']) addEventListener(e, () => acertarPrevia());
function ajustes() {
  return { recorte: $('recorte').value, fundo: $('fundo').value, desfoque: +$('desfoque').value, corFundo: $('corFundo').value, corPano: $('corPano').value, tolerancia: +$('tolerancia').value, suavidade: +$('suavidade').value };
}
async function listar(tipo, select, stream) {
  const atual = stream.getTracks()[0].getSettings().deviceId;
  const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === tipo);
  select.replaceChildren(...l.map((d, i) => new Option(d.label || 'Aparelho ' + (i + 1), d.deviceId, false, d.deviceId === atual)));
}
// Aparelho com defeito ou sem espaço no USB pode nunca responder. Sem prazo, os botões da câmera ficariam presos.
const comPrazo = p => Promise.race([p, new Promise((_, falha) => setTimeout(falha, 10000, new Error('o aparelho não respondeu. Desconecte, conecte em outra entrada USB e tente de novo.')))]).catch(e => { p.then(parar, () => {}); throw e; });
async function abrirCamera(id) {
  parar(camReal); camReal = null;
  const leve = camAberta = camPequena(); motor.postMessage({ leve });
  const pedir = id => comPrazo(navigator.mediaDevices.getUserMedia({ video: { deviceId: id ? { exact: id } : undefined, width: { ideal: leve ? 640 : 1280 }, height: { ideal: leve ? 360 : 720 }, frameRate: { ideal: 30, max: 30 } } }));
  const imagem = $('fonte').value, outra = async () => { // nunca pega o aparelho que já é a imagem
    const l = (await aparelhos()).filter(d => 'aparelho:' + d.deviceId !== imagem), d = l.find(d => !ePlaca(d)) || l[0];
    if (!d && eAparelho(imagem)) throw new Error('não achei a webcam. O único aparelho encontrado já está sendo usado como imagem.'); return d?.deviceId;
  };
  if (!id || 'aparelho:' + id === imagem) { // sem câmera escolhida, não pega a placa de captura no lugar dela
    id = await outra();
  }
  let aliviou = false;
  for (;;) try { camReal = await pedir(id).catch(async e => { if (id && e.name === 'OverconstrainedError') return pedir(await outra()); throw e; }); break; } catch (e) { if (!aliviarPlaca()) { if (aliviou) abrirPlaca().catch(() => {}); throw e; } aliviou = true; }
  ultimoQuadro = performance.now();
  const f = camReal.getVideoTracks()[0];
  f.addEventListener('ended', () => { mudarModo('desligada').then(() => aviso('A câmera foi desconectada.')); });
  const camera = new MediaStreamTrackProcessor({ track: f, maxBufferSize: 1 }).readable;
  motor.postMessage({ camera }, [camera]);
  await listar('videoinput', $('listaCam'), camReal);
  localStorage.camera = $('listaCam').value; if (aliviou) abrirPlaca().catch(e => aviso(explicar(e)));
}
// Webcam que para de mandar imagem não avisa. Se ela congelar, religa; se for por causa da placa de captura, a placa pede menos do USB.
let ultimoQuadro = 0, religadas = 0, religando = false;
setInterval(() => {
  const parada = performance.now() - ultimoQuadro; if (!camReal || modo === 'desligada' || religando || iniciando) return;
  if (parada < 2500) { if (religadas && performance.now() - religando0 > 30000) religadas = 0; return; } if (parada < 5000 || religadas > 3) return;
  religando = true; const n = ++religadas; religando0 = performance.now(); $('fpsCam').textContent = 'parada';
  if (n > 3) { religando = false; const t = 'A webcam continua travando. ' + (placa ? 'Ligue a webcam e a placa de captura em entradas USB separadas, uma na frente e outra atrás do PC.' : 'Ligue ela em outra entrada USB, sem adaptador.'); aviso(t); toast('A webcam travou. Troque a entrada USB.', 'vermelho'); return; }
  toast('A webcam travou. Religando...', 'amarelo');
  trocando = trocando.then(async () => { if (modo === 'desligada') return; const leve = aliviarPlaca(); try { await abrirCamera(localStorage.camera); } finally { if (leve) await abrirPlaca(); } if (leve) aviso('A webcam travou porque a placa de captura ocupou o USB. Deixei a placa em ' + (nivelPlaca > 1 ? '720p' : '30 quadros por segundo') + ' e religuei a webcam.'); })
    .catch(e => { if (!camReal) return mudarModoAgora('desligada').then(() => aviso('A webcam travou e não voltou. ' + explicar(e))); aviso(explicar(e)); }).finally(() => { religando = false; });
}, 1000);
let religando0 = 0; const mudarModoAgora = m => aplicarModo(m);
// Um pedido por vez: apertar o atalho várias vezes não embola a câmera.
const mudarModo = m => trocando = trocando.then(() => aplicarModo(m));
async function aplicarModo(m) {
  if (gravador && !vivo && $('usaTela').checked && !juntador?.temCam && m !== 'desligada') return aviso('Para a câmera aparecer no vídeo, ligue ela antes de começar a gravar.');
  aviso(''); cancelarPegar();
  try {
    if (m === 'efeito') await carregarFundo();
    modo = m; motor.postMessage({ modo: m, cfg: ajustes() });
    if (m === 'desligada') { parar(camReal); camReal = null; $('fpsCam').textContent = ''; }
    else if (!camReal) { religadas = 0; await abrirCamera(localStorage.camera); }
  } catch (e) { modo = 'desligada'; motor.postMessage({ modo }); parar(camReal); camReal = null; aviso(explicar(e)); }
  if (juntador) juntador.postMessage({ mostrarCam: modo !== 'desligada' });
  mostrar();
}
function mostrar() {
  if (typeof mostrarExtras === 'function') mostrarExtras();
  for (const b of $('modos').children) b.setAttribute('aria-pressed', b.dataset.modo === modo);
  const ligada = modo !== 'desligada';
  $('cam').hidden = !ligada; $('opCam').hidden = !ligada; $('opFundo').hidden = modo !== 'efeito';
  const ativos = [$('fundo').value, $('recorte').value];
  document.querySelectorAll('[data-se]').forEach(e => e.hidden = !e.dataset.se.split(' ').some(x => ativos.includes(x)));
  $('arquivo').textContent = arquivos[$('fundo').value] || 'Escolher arquivo';
  $('cam').classList.toggle('espelho', $('espelhar').checked); $('cam').classList.toggle('pegar', pegando);
  const c = $('canto').value, s = $('cam').style, redonda = $('redonda').checked;
  s.inset = 'auto';
  if (pegando || !$('usaTela').checked) { s.inset = 0; s.width = s.height = '100%'; s.borderRadius = 0; s.aspectRatio = 'auto'; return; }
  s.height = 'auto'; s.width = $('tamanho').value * 100 * (redonda ? 9 / 16 * 1.4 : 1) + '%';
  s.aspectRatio = redonda ? 1 : 16 / 9; s.borderRadius = redonda ? '50%' : '4px';
  s[c[0] === 'b' ? 'bottom' : 'top'] = '3%'; s[c[1] === 'd' ? 'right' : 'left'] = '2%';
}

const arquivos = { imagem: '', video: '' };
let carregado = '', videoFundo = null;
function soltarVideo() {
  if (!videoFundo) return;
  videoFundo.pause(); parar(videoFundo.faixas); URL.revokeObjectURL(videoFundo.src); videoFundo.removeAttribute('src'); videoFundo.load(); videoFundo = null;
  motor.postMessage({ semVideo: true });
}
async function carregarFundo(forcar) {
  const t = $('fundo').value;
  if (!forcar && carregado === t) return;
  soltarVideo(); carregado = t;
  if (t !== 'imagem' && t !== 'video') return;
  if (!arquivos[t]) return aviso('Clique em "Escolher arquivo" para colocar o fundo. Até lá fica o desfoque.');
  try {
    const r = await fetch('/fundo/' + t); if (!r.ok) throw new Error();
    const b = await r.blob();
    if (t === 'imagem') { const imagem = await createImageBitmap(b); motor.postMessage({ imagem }, [imagem]); return; }
    const v = document.createElement('video'); v.muted = v.loop = true; v.src = URL.createObjectURL(b); videoFundo = v;
    await v.play();
    v.faixas = v.captureStream();
    const s = new MediaStreamTrackProcessor({ track: v.faixas.getVideoTracks()[0], maxBufferSize: 1 }).readable;
    motor.postMessage({ videoFundo: s }, [s]);
  } catch { soltarVideo(); arquivos[t] = ''; carregado = ''; aviso('Não consegui abrir esse arquivo de fundo. Escolha outro.'); }
}
$('arquivo').onclick = async () => {
  const t = $('fundo').value, nome = await pc.escolherFundo(t);
  if (nome) { arquivos[t] = nome; aviso(''); await carregarFundo(true); mostrar(); }
};
for (const id of ['desfoque', 'corFundo', 'corPano', 'tolerancia', 'suavidade']) $(id).oninput = () => motor.postMessage({ cfg: ajustes() });
$('recorte').onchange = $('fundo').onchange = async () => { aviso(''); await carregarFundo(); motor.postMessage({ cfg: ajustes() }); mostrar(); };
for (const id of ['canto', 'tamanho', 'redonda', 'espelhar', 'usaTela']) $(id).onchange = mostrar;
$('modos').onclick = e => { const b = e.target.closest('button'); if (b) mudarModo(b.dataset.modo); };
$('listaCam').onchange = () => { localStorage.camera = $('listaCam').value; trocando = trocando.then(() => abrirCamera($('listaCam').value)).catch(e => mudarModo('desligada').then(() => aviso(explicar(e)))); };

// Conta-gotas: mostra a imagem original grande e pega a cor onde clicar.
function cancelarPegar() { if (pegando) { pegando = false; motor.postMessage({ modo }); mostrar(); } }
$('pegarCor').onclick = () => {
  if (pegando) return cancelarPegar();
  pegando = true; motor.postMessage({ modo: 'normal' }); mostrar(); aviso('Clique no pano, na imagem.');
};
$('cam').onclick = e => {
  if (!pegando) return;
  const v = $('cam'), q = v.getBoundingClientRect();
  let x = (e.clientX - q.left) / q.width; if ($('espelhar').checked) x = 1 - x;
  const c = new OffscreenCanvas(1, 1), g = c.getContext('2d');
  g.drawImage(v, x * v.videoWidth - 5, (e.clientY - q.top) / q.height * v.videoHeight - 5, 11, 11, 0, 0, 1, 1);
  $('corPano').value = '#' + [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map(n => n.toString(16).padStart(2, '0')).join('');
  $('corPano').dispatchEvent(new Event('change', { bubbles: true }));
  motor.postMessage({ cfg: ajustes() }); cancelarPegar(); aviso('');
};

const SOM_PC = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 };

/* ---------- microfone ---------- */
function audio() {
  if (!ctx) {
    ctx = new AudioContext({ sampleRate: 48000, latencyHint: .05 }); ganhoMic = ctx.createGain(); ganhoPc = ctx.createGain();
    analisador = ctx.createAnalyser(); ganhoMic.connect(analisador); analisadorPc = ctx.createAnalyser(); ganhoPc.connect(analisadorPc);
    ganhoMic.gain.value = +$('volMic').value; ganhoPc.gain.value = +$('volPc').value;
  }
  return ctx.resume();
}
async function abrirMic(id) {
  parar(mic); mic = null; if (fonteMic) fonteMic.disconnect();
  if ($('usaMic').checked) {
    $('opcoes').disabled = $('gravar').disabled = true;
    try {
      const r = $('ruido').checked;
      mic = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { ideal: id } : undefined, noiseSuppression: r, echoCancellation: r, autoGainControl: r } });
      await audio(); fonteMic = ctx.createMediaStreamSource(mic); fonteMic.connect(ganhoMic); usouMic = true;
      await listar('audioinput', $('listaMic'), mic); localStorage.microfone = $('listaMic').value; aviso('');
    } catch (e) { $('usaMic').checked = false; aviso(explicar(e)); }
    $('opcoes').disabled = !!gravador; $('gravar').disabled = false;
  }
  $('opMic').hidden = !$('usaMic').checked;
  silenciarMic(false);
}
$('usaMic').onchange = () => abrirMic();
$('ruido').onchange = $('listaMic').onchange = () => abrirMic($('listaMic').value);
let pcMudo = false;
function silenciarPc(sim) { pcMudo = sim; if (ctx) ganhoPc.gain.value = sim ? 0 : +$('volPc').value; }
function silenciarMic(sim) { micMudo = sim; if (sim) ficouMudo = true; if (ctx) ganhoMic.gain.value = sim ? 0 : +$('volMic').value; mostrarMic(); }
function mostrarMic() {
  $('micEstado').textContent = !mic ? 'Desligado: sua voz não vai sair' : micMudo ? 'Mudo: sua voz não vai sair' : mic.getAudioTracks()[0].label;
  $('micEstado').classList.toggle('desligado', !mic || micMudo);
}
$('volMic').oninput = e => { if (ctx && !micMudo) ganhoMic.gain.value = +e.target.value; };
$('volPc').oninput = e => { if (ctx && !pcMudo) ganhoPc.gain.value = +e.target.value; };

/* ---------- testes de som ---------- */
const esperar = ms => new Promise(ok => setTimeout(ok, ms));
const dizer = t => { $('teste').hidden = !t; $('teste').textContent = t; };
let testando = false;
async function testar(f) {
  if (testando || gravador || iniciando) return;
  testando = iniciando = true;
  for (const id of ['testarMic', 'testarSom', 'gravar', 'vivo']) $(id).disabled = true;
  $('opcoes').disabled = true;
  try { await f(); } catch (e) { dizer('O teste não funcionou. ' + explicar(e)); }
  testando = iniciando = false; $('opcoes').disabled = false;
  for (const id of ['testarMic', 'testarSom', 'gravar', 'vivo']) $(id).disabled = false;
}
// Grava 5 segundos do microfone, pelo mesmo caminho do vídeo, e toca de volta.
$('testarMic').onclick = () => testar(async () => {
  if (!mic) {
    $('usaMic').checked = true; await abrirMic(localStorage.microfone); $('opcoes').disabled = $('gravar').disabled = true;
    if (!mic) return dizer('Não consegui ligar o microfone. Veja se ele está conectado e liberado no Windows.');
    salvarAjustes();
  }
  await audio(); silenciarMic(false);
  const destino = ctx.createMediaStreamDestination(); ganhoMic.connect(destino);
  const r = new MediaRecorder(destino.stream), partes = []; r.ondataavailable = e => partes.push(e.data);
  const fim = new Promise(ok => { r.onstop = ok; }); picoMic = 0; r.start();
  const medidor = setInterval(() => { analisador.getFloatTimeDomainData(amostras); for (const v of amostras) picoMic = Math.max(picoMic, Math.abs(v)); }, 20);
  for (let s = 5; s; s--) { dizer(`Fale agora. Gravando por ${s} segundo${s > 1 ? 's' : ''}...`); await esperar(1000); }
  clearInterval(medidor); r.stop(); await fim; ganhoMic.disconnect(destino);
  const pico = picoMic, nome = mic.getAudioTracks()[0].label;
  if (pico < .003) return dizer(`"${nome}" não captou nenhum som. Escolha outro aparelho em Microfone ou veja se ele está no mudo.`);
  dizer('Tocando o que você falou...');
  const url = URL.createObjectURL(new Blob(partes, { type: r.mimeType })), a = new Audio(url);
  await new Promise((ok, falha) => { a.onended = ok; a.onerror = () => falha(new Error('não consegui tocar a gravação.')); a.play().catch(falha); });
  URL.revokeObjectURL(url);
  dizer(pico < .05 ? 'O microfone funciona, mas o som está baixo. Aumente o "Volume do microfone" ou chegue mais perto.' : pico > .98 ? 'O microfone funciona, mas o som está estourando. Diminua o "Volume do microfone".' : 'O microfone funciona. Se você se ouviu bem, pode gravar.');
});
// Toca um apito de cada lado, capta o som do PC e compara os dois lados.
$('testarSom').onclick = () => testar(async () => {
  await audio(); dizer('Tocando um apito na esquerda e outro na direita...');
  await pc.usarFonte(idCaptura(), true);
  const t = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 5 } }, audio: SOM_PC });
  try {
    const faixa = t.getAudioTracks()[0];
    if (!faixa) return dizer('Não consegui captar o som do PC. Veja se há uma caixa de som ou fone ligado.');
    const fonte = ctx.createMediaStreamSource(new MediaStream([faixa])), div = ctx.createChannelSplitter(2); fonte.connect(div);
    const an = [0, 1].map(i => { const n = ctx.createAnalyser(); n.fftSize = 8192; div.connect(n, i); return n; });
    // Mede só a força do apito, para outros sons do PC não atrapalharem.
    const apito = async (lado, hz) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner(); o.frequency.value = hz; g.gain.value = .15; p.pan.value = lado ? 1 : -1;
      o.connect(g).connect(p).connect(ctx.destination); o.start(); await esperar(900);
      const f = an.map(n => { const d = new Float32Array(n.frequencyBinCount); n.getFloatFrequencyData(d); const c = Math.round(hz * n.fftSize / ctx.sampleRate); return Math.max(...d.subarray(c - 2, c + 3)); });
      o.stop(); await esperar(300); return f;
    };
    await esperar(400);
    const e = await apito(0, 660), d = await apito(1, 880), canais = faixa.getSettings().channelCount;
    fonte.disconnect();
    if (Math.max(...e) < -75 || Math.max(...d) < -75) return dizer('O apito não chegou à gravação. Aumente o volume do Windows e veja se o som está saindo pelo aparelho certo.');
    const separa = Math.min(e[0] - e[1], d[1] - d[0]), info = ` (canais: ${canais ?? '?'}, saída: ${ctx.destination.maxChannelCount}, separação: ${Number.isFinite(separa) ? Math.round(separa) + ' dB' : 'total'})`;
    if (separa > 12) return dizer('O som do PC está em estéreo. Se o jogo sair igual dos dois lados, é o som do próprio jogo.' + info);
    if (separa < -12) return dizer('O som está em estéreo, mas com os lados trocados. Confira os cabos ou o fone.' + info);
    dizer((ctx.destination.maxChannelCount < 2 ? 'O aparelho de som está em mono. Isso é comum em fone Bluetooth com o microfone dele ligado: use outro microfone.'
      : 'O som do PC está chegando em mono. Desligue Configurações > Acessibilidade > Áudio > Áudio mono e teste de novo. Se já estava desligado, anote os números a seguir.') + info);
  } finally { parar(t); }
});

/* ---------- escolha da tela e da pasta ---------- */
$('pasta').onclick = async () => { $('nomePasta').textContent = await pc.escolherPasta(); mostrarEspaco(); };
$('abrirPasta').onclick = () => pc.abrirPasta();

/* ---------- gravação ---------- */
function juntar(faixaTela, faixaCam, extra = {}) {
  const w = new Worker('juntar.js'), saida = new MediaStreamTrackGenerator({ kind: 'video' });
  const ler = f => new MediaStreamTrackProcessor({ track: f, maxBufferSize: 1 }).readable;
  const tela = faixaTela ? ler(faixaTela) : null, cam = faixaCam ? ler(faixaCam) : null;
  w.postMessage({ tela, cam, comCamera: modo !== 'desligada', cortar: $('cortar').checked, saida: saida.writable, fps: +$('fps').value, canto: $('canto').value, tamanho: +$('tamanho').value, redonda: $('redonda').checked, ...extra }, [saida.writable, ...(tela ? [tela] : []), ...(cam ? [cam] : [])]);
  w.temCam = !!cam; juntador = w; w.addEventListener('message', e => { if (e.data.aberta) voltouAoAr(); });
  limpar.push(() => { w.terminate(); saida.stop(); juntador = null; }); ligarExtras(w);
  return saida;
}
// Faixas separadas: o jogo e a voz são gravados também sozinhos, sem o ajuste automático de volume, e entram no mesmo vídeo no fim.
let atrasosSeparados = [], usouMic = false;
const SEPARADO = .005; // a mistura olha 5 ms à frente
function gravarSeparados(som, atraso) {
  return [['jogo', ganhoPc], ['voz', ganhoMic]].map(([qual, de]) => {
    const a = ctx.createDelay(1), destino = ctx.createMediaStreamDestination(); destino.channelCount = 2; a.delayTime.value = atraso + SEPARADO; de.connect(a).connect(destino); atrasosSeparados.push(a);
    const nada = ctx.createConstantSource(); nada.offset.value = 0; nada.connect(destino); nada.start();
    const r = new MediaRecorder(destino.stream, { mimeType: `audio/mp4;codecs=${som === 'aac' ? 'mp4a.40.2' : 'opus'}`, audioBitsPerSecond: 160000 }); let fila = Promise.resolve();
    r.ondataavailable = e => { if (e.data.size) fila = fila.then(async () => pc.escreverSom(qual, await e.data.arrayBuffer())).catch(() => {}); }; // falha aqui não derruba o vídeo
    const fim = new Promise(ok => { r.onstop = r.onerror = ok; });
    limpar.push(() => { if (r.state !== 'inactive') r.stop(); de.disconnect(a); nada.stop(); atrasosSeparados = atrasosSeparados.filter(x => x !== a); });
    return { comecar: () => r.start(1000), pausar: v => { if (r.state !== 'inactive') v ? r.pause() : r.resume(); }, parar: async () => { if (r.state !== 'inactive') { r.stop(); await fim; } await fila; } };
  });
}
function formato(comAudio) {
  const a = (v, som) => v + (comAudio ? ',' + som : '');
  return ['video/mp4;codecs=' + a('avc1.640034', 'mp4a.40.2'), 'video/mp4;codecs=' + a('avc1.640034', 'opus'), 'video/webm;codecs=' + a('vp8', 'opus'), 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
}
const encerrar = () => limpar.splice(0).forEach(f => f());

// Mede quantos quadros novos da tela chegaram de verdade.
const medir = () => !juntador ? null : Promise.race([new Promise(ok => {
  juntador.onmessage = e => { if (e.data.relatorio) ok(e.data.relatorio); }; juntador.postMessage({ relatorio: true });
}), new Promise(ok => setTimeout(ok, 500, null))]);

// Dados por segundo da gravação. A live tem a própria taxa, por causa da internet.
const taxaVivo = (altura, fps) => Math.round(altura / 720 * 3e6 * (fps === 60 ? 4 / 3 : 1));
const taxa = () => ({ 720: 5e6, 900: 7e6, 1080: 9e6, 1440: 16e6 })[$('altura').value] * { normal: 1, alta: 2, maxima: 3.5 }[$('qualidade').value] * ($('fps').value === '60' ? 1.5 : 1);
async function mostrarEspaco() {
  const hora = (taxa() + 160000) / 8 * 3600, livre = await pc.espacoLivre().catch(() => null), h = livre / hora;
  $('espaco').textContent = `Até cerca de ${Math.round(hora / 1e9)} GB por hora.` + (livre === null ? '' : ` Livres no disco: ${Math.round(livre / 1e9)} GB, ou ${h < 1 ? Math.floor(h * 60) + ' min' : Math.floor(h) + ' h'} de gravação.`);
}
for (const id of ['altura', 'fps', 'qualidade', 'economia']) $(id).addEventListener('change', () => setTimeout(mostrarEspaco));

async function gravar(aoVivo = false, peloAtalho = false) {
  if (iniciando || gravador) return;
  if (!mic && !semMicOk && !peloAtalho) { // avisa uma vez; no segundo clique grava sem voz
    semMicOk = true; return aviso('O microfone está desligado e sua voz não vai sair. Ligue o microfone, ou clique de novo para continuar sem ele.');
  }
  iniciando = true; $('gravar').disabled = $('vivo').disabled = true; let criou = false;
  try {
    await trocando; await conferirCamera();
    const usaTela = $('usaTela').checked, comCam = modo !== 'desligada';
    if (!usaTela && !comCam) throw { name: '', message: 'ligue a tela ou a câmera para gravar.' };
    cancelarPegar(); $('opcoes').disabled = true; aviso('');
    const ids = aoVivo ? marcadas() : [], emPe = $('formato').value === 'pe';
    if (aoVivo && !ids.length) throw { name: '', message: 'marque pelo menos uma plataforma em Ajustes, Ao vivo.' };
    const salvar = !aoVivo || $('vivoGravar').checked;
    if (usaTela && !$('semFonte').hidden) throw { name: '', message: $('semFonte').textContent };
    const daTela = usaTela && !eAparelho($('fonte').value), plano = daTela ? await pc.plano() : null, d = new Date(), z = n => String(n).padStart(2, '0');
    const base = `gravacao_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
    if (plano?.ramLivre < 1.2e9) toast('Pouca memória RAM livre. Feche o navegador.', 'amarelo');
    if (!aoVivo && plano?.direto && querDireto()) { if (await gravarDireto(plano, base + '.mp4')) { iniciando = false; return; } encerrar(); }
    motor.postMessage({ alivio: 0, soltarIA: true }); await conferirCamera();
    const fps = plano?.fps || +$('fps').value, altura = Math.min(aoVivo ? 1080 : 1e4, plano?.altura || +$('altura').value); fpsAtual = fps;
    // Live tem tamanho fixo; em pé, a altura escolhida vira a largura.
    const largo = Math.round(altura * 8 / 9) * 2, fixo = aoVivo ? { vivo: true, fps, largura: emPe ? altura : largo, altura: emPe ? largo : altura } : null;
    let video, somPc = null, extra = '';
    if (usaTela) {
      const f = await comecarFonte(fps, altura, $('usaSom').checked);
      video = f.video; somPc = f.som || placa?.som;
      if (f.semSom) extra = placa ? ' Atenção: não achei o som da placa. Escolha em Ajustes, Som.' : ' Atenção: não consegui pegar o som do PC.';
      // A câmera entra sempre na montagem, mesmo desligada, para poder ligar no meio da gravação.
      const c = camSaida.clone(); limpar.push(() => c.stop());
      video = juntar(video, c, { ...(fixo || { fps }), espera: foraDoJogo(), atraso: atrasoDa(f) });
    } else {
      const c = video = camSaida.clone(); limpar.push(() => c.stop());
      if (aoVivo || temExtras()) video = juntar(null, c, fixo || { fps });
    }

    const faixas = [video];
    if (mic || somPc || aoVivo || (usaTela && $('usaSom').checked)) {
      await audio();
      const destino = ctx.createMediaStreamDestination(); destino.channelCount = 2;
      const m = mudo = ctx.createGain(); atrasoSom = ctx.createDelay(1); atrasoSom.delayTime.value = usaTela ? atrasoDa(atual) / 1000 : 0; m.connect(atrasoSom).connect(destino); const separar = await misturar(m);
      const silencio = ctx.createConstantSource(); silencio.offset.value = 0; silencio.connect(destino); silencio.start(); // live exige faixa de som
      limpar.push(() => { silencio.stop(); separar(); mudo = atrasoSom = null; });
      faixas.push(destino.stream.getAudioTracks()[0]);
    }
    const mimeType = formato(faixas.length > 1), nome = `${base}.${mimeType.includes('mp4') ? 'mp4' : 'webm'}`;
    const somNoArquivo = faixas.length > 1 && mimeType.includes('mp4') ? mimeType.includes('mp4a') ? 'aac' : 'opus' : null;
    if (aoVivo && !mimeType.includes('mp4')) throw new Error('este PC não consegue comprimir o vídeo no formato das lives (H.264).');
    const r = new MediaRecorder(new MediaStream(faixas), { mimeType, audioBitsPerSecond: 160000,
      videoBitsPerSecond: aoVivo ? taxaVivo(altura, fps) : taxa(),
      ...(aoVivo ? { videoKeyFrameIntervalDuration: 2000 } : {}) });
    if (aoVivo) { $('estados').replaceChildren(); await pc.vivoComecar(ids, somNoArquivo); }
    const separa = salvar && !!somNoArquivo && $('separarSons').checked, caminho = salvar ? await pc.criarArquivo(nome, fps, somNoArquivo, separa) : ''; criou = salvar;
    let separados = []; if (separa) try { separados = gravarSeparados(somNoArquivo, usaTela ? atrasoDa(atual) / 1000 : 0); } catch (e) { console.warn('faixas:', e); } usouMic = !!mic;
    let fila = Promise.resolve(), erro = null, bytes = 0;
    r.ondataavailable = e => {
      if (!e.data.size) return;
      fila = fila.then(async () => { if (erro) return;
        const b = await e.data.arrayBuffer();
        if (aoVivo && await pc.vivoDados(b) && !salvar) throw new Error('nenhuma plataforma aceitou a live.');
        if (salvar) await pc.escrever(b); bytes += e.data.size; }).catch(x => { erro = x; finalizar(); });
    };
    r.onerror = e => { erro = erro || e.error || new Error('a gravação foi interrompida.'); };
    r.onstop = async () => {
      const prontos = Promise.all(separados.map(s => s.parar()));
      const medida = usaTela ? await medir() : null, semVoz = mic && !ficouMudo && picoMic < .003;
      const v = vigia; gravador = null;
      const canaisFim = somAtual; encerrar(); somAtual = canaisFim; $('estado').textContent = 'Salvando...'; $('gravar').disabled = $('pausar').disabled = true;
      await fila; if (aoVivo) await pc.vivoParar(); const conferido = salvar ? await prontos.then(() => pc.fecharArquivo(!gravouAlgo, somNoArquivo, usouMic)).catch(x => { erro = erro || x; }) : null;
      const doSom = vigia === v ? resumoSom(conferido) : []; somAtual = null;
      vivo = false; tela(false); await pc.estado(false); mostrarEspaco();
      const nomeado = aoVivo ? 'A live' : 'A gravação', onde = salvar ? ` O que foi gravado até ali está em ${caminho}` : '';
      aviso(erro ? `${nomeado} parou com problema. ${explicar(erro)}${onde}` : (aoVivo ? 'Live encerrada. ' : '') + (salvar ? `Salvo em ${caminho} (${(bytes / 1e6).toFixed(1)} MB)` : ''));
      const dicas = daTela ? await pc.antigoParar(medida && !mexeuFonte ? medida.fps / fps : null, (performance.now() - inicio + acumulado) / 1000).catch(() => []) : [];
      if (daTela && !mexeuFonte && !dicas.length && medida && medida.fps > 8 && medida.fps < fps * .7 && performance.now() - inicio > 10000) dicas.push(`A tela chegou a só ${Math.round(medida.fps)} quadros por segundo. Se o jogo estava em movimento, limite ele a 60 fps${fps > 30 ? ' e grave em 30 fps' : ' ou grave em 720p'}.`);
      if (gravouAlgo) dicas.unshift(...doSom);
      if (!gravouAlgo && !erro) aviso('O jogo não ficou na frente, então nada foi gravado.');
      if (semVoz && gravouAlgo) dicas.push('O microfone estava ligado, mas não captou nenhum som.');
      if (dicas.length) aviso($('aviso').textContent + ' ' + dicas.join(' '));
      toast(erro ? 'A gravação parou com problema' : aoVivo ? 'Live encerrada' : gravouAlgo ? 'Vídeo salvo' : 'O jogo não apareceu: nada foi gravado', erro ? 'vermelho' : gravouAlgo ? 'verde' : 'amarelo');
      if (fecharDepois) pc.fechar();
    };
    r.start(1000); for (const s of separados) s.comecar(); r.separados = separados; if (daTela) pc.antigoComecar({ fps, altura });
    gravador = r; vivo = aoVivo; espera = pausaManual = foraDoAr = false; gravouAlgo = aoVivo || !foraDoJogo(); picoMic = 0; ficouMudo = micMudo; silenciarPc(false); acumulado = 0; inicio = performance.now();
    tela(true); aviso((extra || (aoVivo ? `Para encerrar a live, aperte ${tecla('gravar')}.` : `Gravando. Para parar, aperte ${tecla('gravar')}.`)).trim());
    $('tempo').textContent = '00:00:00'; situacao();
    conferirEspera(); await pc.estado(true, daTela && !extra && !aoVivo && $('minimizar').checked);
  } catch (e) {
    encerrar(); if (aoVivo) await pc.vivoParar(); if (criou) await pc.fecharArquivo(true); vivo = false; tela(false);
    const m = /(CHAVE|SERVIDOR):(\w+)/.exec(e.message);
    aviso(m ? `Falta ${m[1] === 'CHAVE' ? 'a chave' : 'o servidor'} de ${nomeDe(m[2])}. Preencha em Ajustes, Ao vivo.` : explicar(e));
    toast('Não consegui começar. Veja o gravador.', 'vermelho');
  }
  iniciando = false;
}
function finalizar() { if (gravador && gravador.state !== 'inactive') gravador.stop(); }
function tela(on) {
  acertarPrevia(); mostrarExtras(); document.body.classList.toggle('gravando', on); document.body.classList.toggle('vivo', on && vivo); $('fonte').disabled = on && !atual; $('usaTela').disabled = $('usaSom').disabled = on; if (!on && !$('estados').querySelector('.falhou')) $('estados').replaceChildren();
  $('opcoes').disabled = on; $('gravar').disabled = false; $('pausar').disabled = !on; $('vivo').disabled = on;
  $('gravar').firstChild.textContent = on ? (vivo ? 'Encerrar a live' : 'Parar e salvar') : 'Gravar'; $('pausar').firstChild.textContent = on && vivo ? 'Tela de espera' : 'Pausar';
  $('estado').textContent = on ? (vivo ? 'Ao vivo' : 'Gravando') : 'Pronto para gravar';
  if (!on) document.title = 'Gravador de Tela';
}
function pausar() {
  if (!gravador) return;
  if (vivo) { // na live não dá para pausar: mostra "Já volto" e corta o som
    espera = !espera; juntador.postMessage({ espera: espera || !!atual?.coberta }); mudo.gain.value = espera ? 0 : 1;
    $('pausar').firstChild.textContent = espera ? 'Voltar' : 'Tela de espera'; $('estado').textContent = espera ? 'Tela de espera, sem som' : 'Ao vivo';
    return;
  }
  pausaManual = !pausaManual; acertarPausa();
}
// A gravação para quando a pessoa pausa ou, em "Só o jogo", quando o jogo sai da frente.
function acertarPausa() {
  if (!gravador || gravador.state === 'inactive') return;
  const quer = pausaManual || foraDoAr;
  if (quer && gravador.state === 'recording') { gravador.pause(); gravador.separados?.forEach(s => s.pausar(true)); acumulado += performance.now() - inicio; }
  else if (!quer && gravador.state === 'paused') { gravador.resume(); gravador.separados?.forEach(s => s.pausar(false)); inicio = performance.now(); gravouAlgo = true; }
  $('pausar').firstChild.textContent = pausaManual ? 'Continuar' : 'Pausar'; $('estado').textContent = pausaManual ? 'Pausado' : foraDoAr ? 'Esperando o jogo' : 'Gravando';
}
$('economia').onchange = () => {
  if ($('economia').checked) $('fps').value = '30';
  trocando = trocando.then(conferirCamera).catch(e => mudarModo('desligada').then(() => aviso(explicar(e))));
};
$('gravar').onclick = () => gravador ? finalizar() : gravar();
$('pausar').onclick = pausar;
$('vivo').onclick = () => gravar(true);

/* ---------- plataformas da live ---------- */
const NOMES = { youtube: 'YouTube', twitch: 'Twitch', facebook: 'Facebook', instagram: 'Instagram', outra: 'Outra (TikTok, Kick...)' };
const marcadas = () => Object.keys(NOMES).filter(id => $('p_' + id).checked);
const criada = id => id.startsWith('mais_'), nomeDe = id => criada(id) ? NOMES[id] : NOMES[id].split(' ')[0];
function guardarMarcadas() { localStorage.plataformas = JSON.stringify(marcadas()); contarPlataformas(); }
// Cada plataforma recebe uma cópia do vídeo, então a internet de envio é multiplicada.
function contarPlataformas() {
  const n = marcadas().length;
  $('envioVivo').textContent = n < 2 ? '' : `${n} plataformas marcadas: cada uma recebe uma cópia do vídeo. Reserve uns ${Math.ceil(n * (taxaVivo(Math.min(1080, +$('altura').value), +$('fps').value) + 128e3) / 1e6 * 1.3)} Mbps de internet de envio.`;
}
function montarPlataforma(id, info, ligada) {
  const minha = criada(id), d = document.createElement('div'); d.className = 'plataforma';
  if (minha) NOMES[id] = info.nome || 'Plataforma ' + id.slice(5);
  d.innerHTML = `<label class="liga"><input type="checkbox" id="p_${id}"> <span></span></label><div>
      ${minha ? '<label class="campo">Nome <input class="nome" maxlength="40" spellcheck="false"></label>' : ''}
      <label class="campo">Servidor <input type="text" spellcheck="false" placeholder="rtmps://..."></label>
      <label class="campo">Chave de transmissão <input type="password" autocomplete="off"></label>
      ${minha ? '<button class="simples" style="margin-top:10px">Remover</button>' : id === 'outra' ? '' : '<button style="margin-top:8px">Abrir a página da chave</button>'}</div>`;
  const caixa = d.querySelector('[type=checkbox]'), corpo = d.lastElementChild, url = d.querySelector('[type=text]'), chave = d.querySelector('[type=password]'), botao = d.querySelector('button'), nome = d.querySelector('.nome');
  const dica = t => { chave.placeholder = t ? 'Chave salva' : 'Cole a chave aqui'; };
  d.querySelector('span').textContent = NOMES[id];
  caixa.checked = ligada; corpo.hidden = !ligada; url.value = info.url; dica(info.temChave);
  caixa.onchange = () => {
    corpo.hidden = !caixa.checked; guardarMarcadas();
    if (id === 'instagram' && caixa.checked) { $('formato').value = 'pe'; $('formato').onchange(); }
  };
  url.onchange = () => pc.salvarPlataforma(id, { url: url.value });
  chave.onchange = async () => {
    if (!chave.value.trim()) return;
    try { dica(await pc.salvarPlataforma(id, { chave: chave.value })); chave.value = ''; } catch { aviso('Não consegui salvar a chave.'); }
  };
  if (minha) {
    nome.value = NOMES[id];
    nome.onchange = () => { NOMES[id] = nome.value.trim() || 'Plataforma ' + id.slice(5); d.querySelector('span').textContent = NOMES[id]; pc.salvarPlataforma(id, { nome: NOMES[id] }); };
    botao.onclick = async () => { // apaga a chave junto, então pede dois cliques
      if (!botao.dataset.certeza) { botao.dataset.certeza = 1; botao.textContent = 'Clique de novo para remover'; setTimeout(() => { delete botao.dataset.certeza; botao.textContent = 'Remover'; }, 4000); return; }
      if (await pc.removerPlataforma(id)) { d.remove(); delete NOMES[id]; guardarMarcadas(); }
    };
  } else if (botao) botao.onclick = () => pc.paginaDaChave(id);
  $('plataformas').append(d); return nome;
}
async function montarPlataformas() {
  const info = await pc.plataformas(); let ligadas = [];
  try { ligadas = JSON.parse(localStorage.plataformas || '[]'); } catch {}
  for (const id of Object.keys(info)) montarPlataforma(id, info[id], ligadas.includes(id));
  $('novaPlataforma').onclick = async () => {
    const tipo = $('tipoPlataforma').value, base = tipo ? NOMES[tipo] : '', id = await pc.criarPlataforma(tipo), n = Object.values(NOMES).filter(x => base && x.startsWith(base)).length + 1;
    const novo = { ...(await pc.plataformas())[id], nome: base ? `${base} ${n}` : 'Plataforma ' + id.slice(5) };
    await pc.salvarPlataforma(id, { nome: novo.nome }); const campo = montarPlataforma(id, novo, true); guardarMarcadas(); campo.focus(); campo.select();
  };
  for (const id of ['altura', 'fps', 'formato']) $(id).addEventListener('change', contarPlataformas); contarPlataformas();
}
$('formato').onchange = () => { $('opCortar').hidden = $('formato').value !== 'pe'; };
pc.aoVivo(m => {
  let d = document.getElementById('e_' + m.id);
  if (!d) { d = document.createElement('div'); d.id = 'e_' + m.id; d.append(document.createElement('i'), document.createElement('span')); $('estados').append(d); }
  d.className = m.estado; d.lastChild.textContent = (NOMES[m.id] ? nomeDe(m.id) : 'Plataforma') + ': ' + m.texto;
});
const niveis = { mic: 0, pc: 0 }, amostras = new Float32Array(1024); let vezMedida = 0;
setInterval(() => {
  if (gravador) {
    const s = Math.floor((acumulado + (gravador.state === 'recording' ? performance.now() - inicio : 0)) / 1000);
    const t = [s / 3600, s / 60 % 60, s % 60].map(n => String(Math.floor(n)).padStart(2, '0')).join(':');
    if ($('tempo').textContent !== t || gravador.state !== 'recording') $('tempo').textContent = t, document.title = (vivo ? 'Ao vivo ' : gravador.state === 'paused' ? 'Pausado ' : 'Gravando ') + t;
  }
  let pico = 0;
  if (mic) { analisador.getFloatTimeDomainData(amostras); for (const v of amostras) pico = Math.max(pico, Math.abs(v)); }
  if (gravador) picoMic = Math.max(picoMic, pico);
  const olhando = !gravador || document.hasFocus(); if (olhando) $('nivel').value = pico; let picoPc = 0;
  if (gravador || placa) { if (analisadorPc) { analisadorPc.getFloatTimeDomainData(amostras); for (const v of amostras) picoPc = Math.max(picoPc, Math.abs(v)); } if (juntador && gravador && !gravador.cair && ++vezMedida % 10 === 0) medir().then(m => { if (m) pc.antigoMedida(Math.min(1, m.agora / fpsAtual)); }); }
  if (olhando) $('nivelPc').value = picoPc; niveis.mic = micMudo ? 0 : pico; niveis.pc = picoPc;
}, 200);

(async () => {
  if (document.readyState === 'loading') await new Promise(ok => addEventListener('DOMContentLoaded', ok, { once: true })); // espera os outros arquivos do programa
  const i = await pc.inicio();
  if (i.novidade) { aviso(i.novidade.texto); toast(i.novidade.texto, i.novidade.cor); }
  $('nomePasta').textContent = i.pasta; arquivos.imagem = i.imagem; arquivos.video = i.video;
  await montarPlataformas(); $('formato').onchange();
  await listarFontes(); mostrar(); mostrarEspaco(); tirarFoto();
  if ($('usaMic').checked) await abrirMic(localStorage.microfone); // volta como estava da última vez
})();
