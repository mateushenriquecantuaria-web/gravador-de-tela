// Vigia do som do PC: percebe quando ele some durante a gravação ou a live, religa sozinho e conta no final como foi.
let somAtual = null; // { faixa, no, alvo, parar } do som do PC em uso
let vigia = null, contouMono = false;
const LIMITES = { religar: 12000, avisar: 25000, tentativas: [0, 3000, 8000, 20000, 60000] };

// Pega só o som: a imagem dessa captura é descartada, a não ser que o PC precise dela.
async function pegarSom() {
  await pc.usarFonte(idCaptura(), true);
  const pedir = () => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 1 } }, audio: SOM_PC });
  let t = await pedir().catch(() => null), faixa = t?.getAudioTracks()[0]; if (!faixa) { parar(t); return null; }
  t.getVideoTracks().forEach(v => v.stop()); await esperar(250);
  if (faixa.readyState === 'ended') { t = await pedir().catch(() => null); faixa = t?.getAudioTracks()[0]; if (!faixa) { parar(t); return null; } }
  return { faixa, parar: () => parar(t) };
}
const saidaPadrao = async () => { const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput'), p = l.find(d => d.deviceId === 'default'); return p ? p.groupId + p.label : ''; };

async function religarSom() {
  const v = vigia, s = somAtual; if (!v || !s || v.religando) return; v.religando = true;
  try {
    const n = await pegarSom().catch(() => null);
    if (vigia !== v || !gravador || somAtual !== s) return n?.parar();
    if (!n) { if (!v.avisado && !v.teveSom) { v.avisado = true; toast('Gravando sem o som do PC. Tentando de novo...', 'vermelho'); } return; }
    s.no?.disconnect(); s.extra?.(); s.extra = n.parar;
    s.faixa = n.faixa; s.no = ctx.createMediaStreamSource(new MediaStream([n.faixa])); s.no.connect(s.alvo); v.religou = true; v.contar = v.teveSom;
  } finally { v.religando = false; }
}
// Diz qual som vigiar. "alvo" é onde ele entra na mistura.
function usarSom(s) { somAtual = s; if (s && vigia) vigia.calado = performance.now(); }
function soltarSom(s) { if (!s) return; s.no?.disconnect(); s.extra?.(); if (somAtual === s) somAtual = null; }

navigator.mediaDevices.addEventListener('devicechange', async () => {
  const v = vigia; if (!v || !somAtual) return; await esperar(800); const agora = await saidaPadrao();
  if (vigia === v && agora !== v.saida) { v.saida = agora; religarSom(); } // trocou de fone ou caixa: o som passa a sair por outro lugar
});

// Junta voz e som do PC em "saida". Se a mistura não carregar, liga os dois direto.
let misturaPronta = null, misturador = null;
async function misturar(saida) {
  misturaPronta ??= ctx.audioWorklet.addModule('mistura.js').then(() => true, e => { console.warn('mistura:', e); return false; });
  if (!await misturaPronta) { ganhoMic.connect(saida); ganhoPc.connect(saida); return () => { ganhoMic.disconnect(saida); ganhoPc.disconnect(saida); }; }
  const n = misturador = new AudioWorkletNode(ctx, 'mistura', { numberOfInputs: 2, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
  n.port.postMessage({ abaixar: $('abaixarJogo').checked, fone: usaFone() }); n.dados = null; let avisou = false;
  n.port.onmessage = e => {
    n.dados = e.data; if (vigia) vigia.mistura = e.data;
    if (e.data.eco && !avisou && mic && !micMudo && gravador) { avisou = true; toast('O microfone está pegando o som do jogo. Use fone de ouvido', 'amarelo'); }
  };
  ganhoMic.connect(n, 0, 0); ganhoPc.connect(n, 0, 1); n.connect(saida);
  return () => { ganhoMic.disconnect(n); ganhoPc.disconnect(n); n.disconnect(); n.port.postMessage('fim'); if (misturador === n) misturador = null; };
}
$('abaixarJogo').addEventListener('change', e => misturador?.port.postMessage({ abaixar: e.target.checked }));

let divisor = null, lados = null;
function lerLados() {
  if (!divisor) { divisor = ctx.createChannelSplitter(2); ganhoPc.connect(divisor); lados = [0, 1].map(i => { const a = ctx.createAnalyser(); a.fftSize = 2048; divisor.connect(a, i); return { a, d: new Float32Array(2048) }; }); }
  const [e, d] = lados.map(l => { l.a.getFloatTimeDomainData(l.d); return l.d; }); let pico = 0, meio = 0, lado = 0;
  for (let i = 0; i < e.length; i++) { pico = Math.max(pico, Math.abs(e[i]), Math.abs(d[i])); meio += (e[i] + d[i]) ** 2; lado += (e[i] - d[i]) ** 2; }
  return { pico, meio, lado };
}
setInterval(() => {
  if (!gravador || !ctx) return;
  const agora = performance.now();
  if (vigia?.gravador !== gravador) { const v = vigia = { gravador, calado: agora, inicio: agora, falhas: 0, proxima: agora, vezes: 0, ouvindo: 0, meio: 0, lado: 0, teveSom: false }; saidaPadrao().then(s => { v.saida = s; }); }
  const v = vigia, esperado = somAtual && $('usaSom').checked && !pcMudo && +$('volPc').value > 0 && gravador.state === 'recording' && !espera && !atual?.coberta;
  if (!esperado) { v.calado = agora; return; }
  const m = lerLados(); v.vigiado = true;
  if (m.pico > 1e-4) {
    if (v.religou && v.contar) v.vezes++; if (v.avisado) toast('O som do PC voltou', 'verde');
    v.calado = agora; v.teveSom = true; v.avisado = v.tentou = false; v.religou = false; v.falhas = 0; v.ouvindo++; v.meio += m.meio; v.lado += m.lado; return;
  }
  const morto = !somAtual.faixa || somAtual.faixa.readyState === 'ended', quieto = agora - v.calado;
  if (morto) { if (agora >= v.proxima && !v.religando) { v.proxima = agora + LIMITES.tentativas[Math.min(++v.falhas, 4)]; religarSom(); } }
  else if (quieto > LIMITES.religar && !v.tentou) { v.tentou = true; religarSom(); }
  if (quieto > LIMITES.avisar && !v.avisado) { v.avisado = true; toast('Sem som do PC há um tempo. O jogo está com som?', 'amarelo'); }
}, 500);

// O que contar para a pessoa quando a gravação termina.
function resumoSom(noArquivo) {
  const v = vigia; vigia = null; if (!v || !v.vigiado || performance.now() - v.inicio < 4000) return [];
  const l = [], db = v.lado ? Math.round(10 * Math.log10(v.meio / v.lado)) : 99, canais = somAtual?.faixa?.getSettings().channelCount, saida = ctx.destination.maxChannelCount;
  const mono = v.ouvindo >= 20 && db > 45;
  if (!v.teveSom) l.push('O som do PC não chegou a esta gravação. Veja se o jogo está com som e use Testar som do PC, em Ajustes, Som.');
  else if (noArquivo === false) l.push('O som do PC foi captado, mas não consegui confirmar que ele está no arquivo. Assista a um trecho antes de publicar.');
  if (v.vezes) l.push(`O som do PC caiu e foi religado ${v.vezes === 1 ? 'uma vez' : v.vezes + ' vezes'}.`);
  if (mono && !contouMono) { contouMono = true; l.push(canais === 1 || saida < 2 ? 'O som saiu em mono porque o aparelho de som do PC está em mono. Isso é comum em fone Bluetooth com o microfone dele ligado.' : 'O som do PC chegou igual dos dois lados (mono). Veja em Ajustes, Som.'); }
  const x = v.mistura; if (x?.eco && mic) l.push('O microfone pegou o som do jogo pela caixa de som. O programa reduziu isso, mas com fone de ouvido fica bem melhor.');
  localStorage.ultimoSom = `Último vídeo (${new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}): ` + (!v.teveSom ? 'sem som do PC' : `som do PC gravado, em ${mono ? 'mono' : v.ouvindo < 20 ? 'trecho curto' : 'estéreo'}`) + `. Religado: ${v.vezes}. Canais: ${canais ?? '?'}, saída: ${saida}, diferença entre os lados: ${v.teveSom ? (db > 90 ? 'nenhuma' : -db + ' dB') : '?'}. Microfone: ${!mic ? 'desligado' : `ligado, voz em ${Math.round(x?.falou || 0)} s, ${x?.eco ? 'pegando o jogo' : 'sem eco'} (${(x?.ligacao || 0).toFixed(2)})`}. Picos contidos: ${x?.picos || 0}.`;
  mostrarUltimoSom(); return l;
}
function mostrarUltimoSom() { $('ultimoSom').textContent = localStorage.ultimoSom || 'Depois de gravar, aparece aqui como ficou o som do PC.'; }
mostrarUltimoSom();
