// De onde vem a imagem: tela, janela, só o jogo ou placa de captura.
// Acompanha em tempo real o que abre e fecha, inclusive durante a live.
const eAparelho = id => id.startsWith('aparelho:'), eJanela = id => id.startsWith('window:');
const PARECE_PLACA = /captur|hdmi|elgato|avermedia|live gamer|cam link|game ?link|ezcap|magewell|blackmagic|decklink|macrosilicon|usb ?3?\.?0? ?video$/i;
let placa = null, frente = null, escolhida = localStorage.fonteFixa || '', nomeEscolhida = '';
let atual = null, esperandoFonte = false, trocandoFonte = false, mexeuFonte = false, listando = null, janelaVisivel = true;
const nomeAparelho = d => d.label.replace(/ \([\da-f]{4}:[\da-f]{4}\)$/i, ''), ePlaca = d => PARECE_PLACA.test(nomeAparelho(d));
const idTela = () => $('fonte').querySelector('[data-tela]')?.value || '';
const idCaptura = () => eAparelho($('fonte').value) || $('fonte').value === 'jogo' ? idTela() : $('fonte').value;

/* ---------- lista viva ---------- */
async function aparelhos() { return (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'videoinput' && d.deviceId); }
// O fim do título costuma ser o nome do programa: "Página - Opera".
const programa = n => { const p = n.split(/ [-–—] /); return p.length > 1 ? p.at(-1).trim() : ''; };
function parecida(janelas, nome) { return janelas.find(j => j.nome === nome) || (programa(nome) && janelas.find(j => programa(j.nome) === programa(nome))); }
const listarFontes = () => listando ??= atualizarLista().finally(() => { listando = null; });
async function atualizarLista() {
  const s = $('fonte'), aberto = escolhaAberta(), [l, cams] = await Promise.all([pc.fontes(aberto), aparelhos()]);
  if (!l.some(f => !eJanela(f.id))) return; // busca falhou: fica a lista anterior
  const telas = l.filter(f => !eJanela(f.id)), janelas = l.filter(f => eJanela(f.id)), itens = [];
  telas.forEach((f, i) => itens.push({ id: f.id, texto: telas.length > 1 ? 'Tela inteira ' + (i + 1) : 'Tela inteira', tela: f.tela }));
  const soJogo = nomeJogo ? `Só o jogo: ${nomeJogo}` : 'Só o jogo (esconde o resto)';
  if (frente || nomeJogo) itens.push({ id: 'jogo', texto: soJogo });
  for (const [i, d] of cams.entries()) itens.push({ id: 'aparelho:' + d.deviceId, texto: (ePlaca(d) ? 'Placa de captura: ' : 'Câmera: ') + (nomeAparelho(d) || i + 1) });
  // O jogo aparece uma vez só, em "Só o jogo", e não some quando o Alt+Tab minimiza ele.
  for (const f of janelas) if (!f.jogo || f.id === escolhida || !frente) itens.push({ id: f.id, texto: 'Janela: ' + f.nome.slice(0, 60) + (f.minimizada ? ' (minimizada)' : ''), nome: f.nome, minimizada: f.minimizada });
  if (!escolhida) escolhida = telas[0]?.id || itens[0].id;
  let item = itens.find(x => x.id === escolhida);
  if (!item && eJanela(escolhida)) { // fechou e abriu de novo: é a mesma janela com outro número
    const j = janelas.length && parecida(janelas, nomeEscolhida); if (j) { escolhida = j.id; item = itens.find(x => x.id === j.id); }
  }
  const sumida = !item || !!item.minimizada; // continua na lista, para não trocar sozinho para a tela inteira e mostrar o que não devia
  if (!item) itens.push(item = { ausente: true, id: escolhida, texto: escolhida === 'jogo' ? soJogo : eAparelho(escolhida) ? 'Placa de captura desconectada' : (nomeEscolhida || 'Janela').slice(0, 50) + ' (fechada ou minimizada)', nome: nomeEscolhida });
  if (item.nome) nomeEscolhida = item.nome;
  if (aberto && escolhaAberta()) mostrarGrade(itens, l);
  const nova = JSON.stringify(itens);
  if (s.dataset.lista !== nova) {
    s.dataset.lista = nova; s.replaceChildren(...itens.map(x => { const o = new Option(x.texto, x.id); if (x.tela !== undefined) o.dataset.tela = x.tela; if (x.nome) o.dataset.nome = x.nome; return o; }));
  }
  if (s.value !== escolhida) { s.value = escolhida; tirarFoto(); }
  $('semFonte').hidden = !sumida || !!gravador; $('semFonte').textContent = eAparelho(escolhida) ? 'Conecte a placa de captura.' : 'Essa janela está fechada ou minimizada. Quando ela voltar, aparece aqui sozinha.';
  if (sumida && placa && eAparelho(escolhida)) fecharPlaca();
  if (!sumida && eAparelho(escolhida) && !placa) abrirPlaca().catch(e => aviso(explicar(e)));
  if (atual && vivo) await acompanharLive(sumida);
}
// A cada segundo com a escolha aberta; senão, a cada dois, e só quando faz falta, para não pesar no jogo.
let batida = 0, nomeJogo = '';
pc.ouvir('jogo', j => { const n = j?.nome || ''; if (n !== nomeJogo) { nomeJogo = n; if (!iniciando) listarFontes().catch(() => {}); } });
setInterval(() => {
  if (iniciando || (!escolhaAberta() && ++batida % 2)) return;
  if (gravador ? atual && (eJanela(escolhida) || esperandoFonte || escolhaAberta() || document.hasFocus()) : janelaVisivel) listarFontes().catch(() => {});
}, 1000);

/* ---------- escolher com miniaturas ---------- */
const escolhaAberta = () => $('escolher').matches(':popover-open');
const cartoes = new Map();
function mostrarGrade(itens, fontes) {
  const foto = Object.fromEntries(fontes.map(f => [f.id, f.foto])), tela = fontes.find(f => !eJanela(f.id))?.foto;
  for (const [id, b] of cartoes) if (!itens.some(x => x.id === id)) { b.remove(); cartoes.delete(id); }
  for (const x of itens) {
    let b = cartoes.get(x.id);
    if (!b) {
      b = document.createElement('button'); const q = document.createElement('span'); q.className = 'quadro'; b.append(q, document.createElement('span')); cartoes.set(x.id, b); $('grade').append(b);
      b.onclick = async () => {
        const id = b.item.minimizada ? await pc.abrirJanela(x.id) : x.id; $('escolher').hidePopover();
        if (!id || $('fonte').value === id || ![...$('fonte').options].some(o => o.value === id)) return;
        $('fonte').value = id; $('fonte').dispatchEvent(new Event('change'));
        if (id === 'jogo' && x.id !== id) toast('Vou mostrar só o jogo', 'verde');
      };
    }
    b.item = x; b.classList.toggle('minimizada', !!x.minimizada);
    const u = x.id === 'jogo' ? tela : foto[x.id], [q, n] = b.children, nome = x.texto.replace(/^Janela: /, '');
    if (u) q.style.backgroundImage = `url(${u})`; q.textContent = u ? '' : eAparelho(x.id) ? 'Imagem da placa' : 'Sem prévia';
    n.textContent = b.title = nome; b.disabled = !!x.ausente; b.setAttribute('aria-pressed', x.id === escolhida);
  }
}
function abrirEscolha(e) {
  e.preventDefault(); if ($('fonte').disabled || iniciando || escolhaAberta()) return;
  $('escolher').showPopover(); (listando || Promise.resolve()).then(listarFontes).then(() => cartoes.get(escolhida)?.focus()).catch(() => {});
}
$('fonte').addEventListener('mousedown', e => { e.preventDefault(); if (!$('fonte').disabled) $('fonte').focus(); }); // não abre a lista comum
$('fonte').addEventListener('click', abrirEscolha);
$('fonte').addEventListener('keydown', e => { if ([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) abrirEscolha(e); });
$('escolher').addEventListener('toggle', e => { if (e.newState === 'closed') { cartoes.clear(); $('grade').replaceChildren(); } });
addEventListener('focus', () => { if (!gravador && !iniciando) listarFontes(); });
navigator.mediaDevices.addEventListener('devicechange', () => { if (!iniciando) listarFontes().catch(() => {}); });
pc.aoMudarPrevia(v => { janelaVisivel = v; if (v && !gravador && !iniciando) listarFontes(); });

$('fonte').addEventListener('change', async () => {
  escolhida = $('fonte').value; const o = $('fonte').selectedOptions[0]; nomeEscolhida = o.dataset.nome || o.text;
  if (eAparelho(escolhida) || escolhida === 'jogo') localStorage.fonteFixa = escolhida; else delete localStorage.fonteFixa;
  mostrarFonte();
  try { if (eAparelho(escolhida)) await abrirPlaca(); else if (!atual) fecharPlaca(); if (atual) await trocarFonte(); if (!eAparelho(escolhida)) fecharPlaca(); } catch (e) { aviso(explicar(e)); }
});
function mostrarFonte() {
  const p = eAparelho($('fonte').value) && $('usaTela').checked;
  $('nomeSom').textContent = p ? 'Som da placa' : 'Som do PC'; $('placa').hidden = !p || !placa; if (p) $('fotoTela').hidden = true;
}

/* ---------- só o jogo ---------- */
// O Windows avisa qual programa está na frente. Fora do jogo, quem assiste vê "Já volto".
pc.ouvir('frente', f => { const antes = frente; frente = f; if (!antes) listarFontes(); conferirEspera(); });
// A troca de programa é percebida em centésimos de segundo. O atraso, em milésimos, esconde esse intervalo.
let atrasoSom = null;
const atrasoDa = f => !f || eAparelho(f.id) ? 0 : f.id === 'jogo' ? 150 : 60; // na tela comum, só o bastante para acertar o compasso
function acertarAtraso() { juntador?.postMessage({ atraso: atrasoDa(atual) }); if (atrasoSom) atrasoSom.delayTime.value = atrasoDa(atual) / 1000; for (const a of atrasosSeparados) a.delayTime.value = atrasoDa(atual) / 1000 + SEPARADO; }
// Na gravação comum, o que acontece fora do jogo nem entra no vídeo.
function sairDoAr() { foraDoAr = true; acertarPausa(); toast('Fora do jogo: a gravação espera ele voltar', 'amarelo'); }
function voltouAoAr() { if (!foraDoAr || atual?.coberta) return; foraDoAr = false; acertarPausa(); toast('Gravando o jogo', 'verde'); }
const foraDoJogo = () => atual?.id === 'jogo' && !frente?.jogo;
function conferirEspera() {
  if (!atual || !juntador) return;
  const antes = !!atual.coberta, agora = esperandoFonte || foraDoJogo();
  juntador.postMessage({ espera: espera || agora }); if (atual.porta) atual.porta.gain.value = agora && !eAparelho(atual.id) ? 0 : 1;
  if (!gravador) return; atual.coberta = agora; if (antes === agora) return; mexeuFonte = true;
  if (!vivo) { if (agora) sairDoAr(); return; } // ao voltar, espera a primeira imagem do jogo
  if (!espera) $('estado').textContent = agora ? 'Tela de espera: ' + (atual.id === 'jogo' ? 'o jogo não está na frente' : 'a fonte fechou') : vivo ? 'Ao vivo' : 'Gravando';
  toast(agora ? 'Tela de espera: quem assiste vê "Já volto"' : 'Imagem de volta', agora ? 'amarelo' : 'verde');
}

/* ---------- placa de captura ---------- */
// A placa e a webcam dividem a conexão USB. Se não couber as duas, a placa pede menos: 30 quadros e, depois, 720p.
let abrindoPlaca = Promise.resolve(), nivelPlaca = +localStorage.nivelPlaca || 0;
const idCamera = () => camReal?.getVideoTracks()[0]?.getSettings().deviceId;
function guardarNivel(n) { nivelPlaca = n; localStorage.nivelPlaca = n; }
const proximoNivel = () => +$('fps').value > 30 ? nivelPlaca + 1 : 2; // em 30 quadros, só falta baixar para 720p
function pedirPlaca(id) {
  const a = nivelPlaca > 1 ? Math.min(720, +$('altura').value) : +$('altura').value;
  return comPrazo(navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id }, width: { ideal: Math.round(a * 16 / 9) }, height: { ideal: a }, frameRate: { ideal: nivelPlaca ? 30 : +$('fps').value } } }));
}
// Solta a placa e deixa ela mais leve, para a webcam abrir primeiro. Gravando, não mexe na imagem.
function aliviarPlaca() { if (!placa || atual || gravador || nivelPlaca > 1) return false; guardarNivel(proximoNivel()); soltarPlaca(); return true; }
const abrirPlaca = () => abrindoPlaca = abrindoPlaca.catch(() => {}).then(async () => {
  const id = $('fonte').value.slice(9); if (!eAparelho($('fonte').value) || (placa?.id === id && placa.faixa.readyState === 'live')) return;
  soltarPlaca();
  if (idCamera() === id) {
    if (!ePlaca({ label: camReal.getVideoTracks()[0].label })) throw new Error('esse aparelho já é a sua webcam. Escolha a placa de captura na lista, ou troque a webcam em Ajustes, Câmera.');
    await abrirCamera(''); // a placa estava sendo usada como webcam: procura a webcam de verdade
  }
  let stream; for (;;) try { stream = await pedirPlaca(id); break; } catch (e) { if (!camReal || nivelPlaca > 1 || e.name === 'OverconstrainedError') throw e; guardarNivel(proximoNivel()); }
  const eu = placa = { id, stream, faixa: stream.getVideoTracks()[0], som: null };
  eu.faixa.addEventListener('ended', () => { if (placa !== eu) return; fecharPlaca(); if (atual?.id === 'aparelho:' + id) sumiu(atual); listarFontes(); });
  $('placa').srcObject = stream; mostrarFonte(); await ligarSomPlaca();
  const c = eu.faixa.getSettings(); $('infoPlaca').textContent = `Recebendo ${c.width}x${c.height}, ${Math.round(c.frameRate)} quadros por segundo.` + (eu.som ? '' : ' Sem som da placa.');
});
function soltarPlaca() { if (!placa) return; const p = placa; placa = null; desligarSomPlaca(p); parar(p.stream); $('placa').srcObject = null; $('infoPlaca').textContent = ''; }
function fecharPlaca() { soltarPlaca(); mostrarFonte(); }
function desligarSomPlaca(p) { if (!p?.som) return; p.no.disconnect(); parar(p.som); p.som = null; }
const palavras = n => n.toLowerCase().replace(/\(.*?\)/g, ' ').split(/[^a-z0-9]+/).filter(x => x.length > 2 && !['usb', 'usb3', 'usb2', 'video', 'audio', 'device', 'digital', 'interface', 'microfone', 'microphone'].includes(x));
async function acharSomPlaca(video) {
  const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId)), v = (await aparelhos()).find(d => d.deviceId === video);
  const s = $('somPlaca'), quer = localStorage.somPlaca || 'auto';
  s.replaceChildren(new Option('Automático', 'auto'), ...l.map(d => new Option(d.label || 'Entrada de som', d.deviceId)), new Option('Sem som', 'nenhum')); s.value = l.some(d => d.deviceId === quer) || quer === 'nenhum' ? quer : 'auto';
  if (s.value === 'nenhum') return ''; if (s.value !== 'auto') return s.value;
  const p = palavras(v?.label || ''), miolo = d => /\((?!.*\()(.*)\)$/.exec(d.label)?.[1] || d.label;
  return (l.find(d => v?.groupId && d.groupId === v.groupId) || l.find(d => palavras(miolo(d)).some(x => p.includes(x))) || l.find(d => PARECE_PLACA.test(d.label) || /digital audio|áudio digital/i.test(d.label)))?.deviceId || '';
}
async function ligarSomPlaca() {
  const p = placa; if (!p) return; desligarSomPlaca(p);
  const id = await acharSomPlaca(p.id); if (!$('usaSom').checked || !id) return;
  const som = await navigator.mediaDevices.getUserMedia({ audio: { ...SOM_PC, deviceId: { exact: id } } }).catch(() => null); if (!som) return;
  if (placa !== p) return parar(som);
  await audio(); p.som = som; p.no = ctx.createMediaStreamSource(som); p.no.connect(ganhoPc); if ($('ouvirPlaca').checked) p.no.connect(ctx.destination);
}
$('somPlaca').onchange = () => { localStorage.somPlaca = $('somPlaca').value; ligarSomPlaca(); };
$('ouvirPlaca').addEventListener('change', ligarSomPlaca); $('usaSom').addEventListener('change', () => { if (placa) ligarSomPlaca(); }); $('usaTela').addEventListener('change', mostrarFonte);
for (const x of ['altura', 'fps']) $(x).addEventListener('change', () => { guardarNivel(0); if (placa && !gravador) { soltarPlaca(); abrirPlaca().catch(e => aviso(explicar(e))); } });

/* ---------- captura no jeito compatível ---------- */
// Devolve a imagem e o som da fonte escolhida.
async function capturar(fps, altura, comSom) {
  const id = $('fonte').value;
  if (eAparelho(id)) {
    await abrirPlaca(); if (!placa) throw new Error('a placa de captura não respondeu.');
    const video = placa.faixa.clone(); return { id, video, som: null, semSom: comSom && !placa.som, parar: () => video.stop() };
  }
  // Olhar a tela no mesmo ritmo do jogo faz perder imagens por falta de compasso: olha mais vezes que o vídeo precisa.
  const vezes = fps < 60 ? fps * 1.5 : fps;
  const pedir = audio => navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: vezes, max: vezes }, height: { max: altura }, width: { max: Math.round(altura * 32 / 9) } }, audio });
  const falhou = () => { throw new Error('não consegui gravar essa tela ou janela. Escolha de novo na lista.'); };
  await pc.usarFonte(idCaptura(), comSom);
  const t = await pedir(comSom ? SOM_PC : false).catch(async () => {
    if (!comSom) falhou();
    await pc.usarFonte(idCaptura(), false); return pedir(false).catch(falhou); // sem saída de som no PC: grava só a imagem
  });
  return { id, video: t.getVideoTracks()[0], som: t.getAudioTracks()[0] || null, semSom: comSom && !t.getAudioTracks()[0], parar: () => parar(t) };
}
async function ligarSomFonte(f) {
  if (eAparelho(f.id)) return usarSom(null); // o som da placa de captura é cuidado à parte
  if (!f.comSom) return; await audio();
  f.porta = ctx.createGain(); f.porta.connect(ganhoPc); const no = f.som && ctx.createMediaStreamSource(new MediaStream([f.som])); if (no) no.connect(f.porta);
  usarSom(f.vigiado = { faixa: f.som, no, alvo: f.porta });
}
const soltarFonte = f => { if (!f) return; f.solta = true; soltarSom(f.vigiado); f.porta?.disconnect(); f.parar(); };
async function comecarFonte(fps, altura, comSom) {
  mexeuFonte = false;
  const f = atual = { ...await capturar(fps, altura, comSom), fps, altura, comSom }; esperandoFonte = false; pc.vigiar(f.id === 'jogo');
  f.video.addEventListener('ended', () => sumiu(f)); await ligarSomFonte(f);
  limpar.push(() => { soltarFonte(atual); atual = null; esperandoFonte = false; pc.vigiar(false); if (!eAparelho($('fonte').value)) fecharPlaca(); });
  return f;
}
// Troca a imagem sem parar a gravação nem a live.
async function trocarFonte() {
  if (!atual || trocandoFonte) return; trocandoFonte = mexeuFonte = true;
  try {
    const { fps, altura, comSom } = atual, f = { ...await capturar(fps, altura, comSom), fps, altura, comSom };
    if (!atual || !juntador) return soltarFonte(f);
    await ligarSomFonte(f); f.video.addEventListener('ended', () => sumiu(f));
    const tela = new MediaStreamTrackProcessor({ track: f.video, maxBufferSize: 1 }).readable, velha = atual;
    f.coberta = velha.coberta; atual = f; esperandoFonte = false; pc.vigiar(f.id === 'jogo'); juntador.postMessage({ tela }, [tela]); acertarAtraso(); soltarFonte(velha); conferirEspera();
  } finally { trocandoFonte = false; }
}
function sumiu(f) {
  if (atual !== f || f.solta || !gravador) return;
  if (!vivo) return finalizar(); // gravação comum: salva o que já foi gravado
  f.morta = true; esperandoFonte = true; conferirEspera(); listarFontes();
}
// Na live, a janela que fecha não derruba nada: espera ela voltar e reconecta.
async function acompanharLive(sumida) {
  if (sumida) { if (++atual.faltas >= 2 && !esperandoFonte) { esperandoFonte = true; conferirEspera(); } atual.faltas ||= 1; return; }
  atual.faltas = 0;
  if (atual.morta || atual.id !== $('fonte').value) { await trocarFonte().catch(() => {}); return; }
  if (esperandoFonte) { esperandoFonte = false; conferirEspera(); }
}
