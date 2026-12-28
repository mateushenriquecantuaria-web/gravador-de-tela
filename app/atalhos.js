// Atalhos de teclado e controle, avisos na tela e chat durante o jogo.
const ACOES = { gravar: 'Gravar / parar (ou encerrar a live)', pausar: 'Pausar a gravação (na live, tela "Já volto")', mic: 'Ligar / silenciar o microfone', somPc: 'Ligar / silenciar o som do jogo', camera: 'Ligar / desligar a câmera', canto: 'Mudar a câmera de canto', tamanho: 'Mudar o tamanho da câmera', extras: 'Mostrar / esconder as outras câmeras', chat: 'Mostrar / esconder o chat', situacao: 'Ver se está gravando', desligada: 'Câmera desligada', normal: 'Câmera normal', efeito: 'Câmera com fundo' };
const BOTOES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'Cima', 'Baixo', 'Esquerda', 'Direita', 'Xbox'];
const CONTROLE_PADRAO = { gravar: [8, 0], pausar: [8, 1], mic: [8, 2], chat: [8, 3], situacao: [8, 13], camera: [8, 12], canto: [8, 15] };
let teclas = {}, controle = CONTROLE_PADRAO, escolhendo = null, segurando = '', desde = 0, disparou = false, maior = [];
try { // combinações novas do programa não tomam as que a pessoa já escolheu
  const meu = JSON.parse(localStorage.controle), usadas = Object.values(meu).map(c => String([...c].sort((x, y) => x - y)));
  controle = { ...Object.fromEntries(Object.entries(CONTROLE_PADRAO).filter(([, c]) => !usadas.includes(String([...c].sort((x, y) => x - y))))), ...meu };
} catch {}
const nomeTecla = t => t ? t.replace(/num(\w+)$/, (_, n) => 'Numérico ' + ({ add: '+', sub: '-', mult: '*', div: '/', dec: ',' }[n] || n)) : 'Nenhuma', nomeCombo = c => c?.length ? c.map(b => BOTOES[b] || 'Botão ' + b).join(' + ') : 'Nenhum';
const chaveDe = c => [...(c || [])].sort((x, y) => x - y).join(); // a ordem dos botões não importa
const tecla = a => teclas[a] ? nomeTecla(teclas[a]) : 'o botão da tela';
let ultimoRecado = { n: 0, texto: '', cor: '' }; // o celular mostra o mesmo aviso
const toast = (t, cor) => { ultimoRecado = { n: ultimoRecado.n + 1, texto: t, cor: cor || '' }; if ($('avisosTela').checked) pc.avisar(t, cor).catch(() => {}); };

function montarAtalhos() {
  $('tabelaAtalhos').replaceChildren(...Object.entries(ACOES).map(([a, nome]) => {
    const d = document.createElement('div'), n = document.createElement('span'); d.className = 'atalho'; n.textContent = nome; d.append(n);
    for (const [tipo, texto] of [['tecla', nomeTecla(teclas[a])], ['controle', nomeCombo(controle[a])]]) {
      if (tipo === 'controle' && !$('usaControle').checked) continue;
      const b = document.createElement('button'), agora = escolhendo && escolhendo.acao === a && escolhendo.tipo === tipo;
      b.textContent = agora ? (tipo === 'tecla' ? 'Aperte as teclas...' : 'Segure os botões...') : texto;
      b.setAttribute('aria-label', `${nome}, ${tipo === 'tecla' ? 'teclado' : 'controle'}: ${b.textContent}`);
      b.onclick = () => escolher(agora ? null : { acao: a, tipo }); d.append(b);
    }
    return d;
  }));
  document.querySelectorAll('[data-tecla]').forEach(e => { e.textContent = teclas[e.dataset.tecla] ? nomeTecla(teclas[e.dataset.tecla]) : ''; });
}
function receberTeclas(r) { teclas = r.atalhos; $('atalhosOcupados').textContent = r.ocupadas.length ? 'Já usado por outro programa: ' + r.ocupadas.join(', ') + '. Escolha outro.' : /^[A-Z0-9]$/.test(r.atalhos.gravar) ? `Atenção: a tecla ${r.atalhos.gravar} fica presa no comando Gravar enquanto o programa estiver aberto, e não vai digitar em outros programas.` : ''; montarAtalhos(); }
async function escolher(e) {
  escolhendo = e; maior = []; montarAtalhos();
  if (e?.tipo === 'tecla') { await pc.soltarAtalhos(); return; }
  receberTeclas(await pc.mudarAtalho('', '')); // liga os atalhos de novo
}
addEventListener('keydown', async e => {
  if (!escolhendo) return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') return escolher(null);
  const { acao, tipo } = escolhendo;
  if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey) {
    if (tipo === 'controle') { controle = { ...controle, [acao]: [] }; localStorage.controle = JSON.stringify(controle); return escolher(null); }
    escolhendo = null; return receberTeclas(await pc.mudarAtalho(acao, ''));
  }
  if (tipo !== 'tecla' || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
  const NUM = { Add: 'add', Subtract: 'sub', Multiply: 'mult', Divide: 'div', Decimal: 'dec' };
  const k = /^Numpad(\d|Add|Subtract|Multiply|Divide|Decimal)$/.test(e.code) ? 'num' + (NUM[e.code.slice(6)] || e.code.slice(6)) : /^Key[A-Z]$/.test(e.code) ? e.code[3] : /^Digit\d$/.test(e.code) ? e.code[5] : e.key.replace('Arrow', '');
  const t = (e.ctrlKey ? 'Ctrl+' : '') + (e.altKey ? 'Alt+' : '') + (e.shiftKey ? 'Shift+' : '') + k;
  const r = await pc.mudarAtalho(acao, t); escolhendo = null; receberTeclas(r);
  if (r.atalhos[acao] !== t) $('atalhosOcupados').textContent = 'Essa tecla não serve. Use F1 a F11, uma letra, um número, o teclado numérico, Insert, Home, End, PageUp ou PageDown, ou uma combinação com Ctrl ou Alt.';
}, true);
$('atalhosPadrao').onclick = async () => { escolhendo = null; controle = CONTROLE_PADRAO; delete localStorage.controle; receberTeclas(await pc.atalhosPadrao()); };

/* ---------- controle ---------- */
function lerControle() {
  if (!$('usaControle').checked) return;
  const ps = navigator.getGamepads().filter(Boolean);
  $('estadoControle').textContent = ps.length ? 'Controle conectado. Segure a combinação por meio segundo, ou um botão sozinho por 1 segundo.' : 'Nenhum controle encontrado. Conecte e aperte um botão.';
  const juntos = ps.map(p => p.buttons.map((b, i) => b.pressed || b.value > .5 ? i : -1).filter(i => i >= 0)).sort((a, b) => b.length - a.length)[0] || [];
  if (escolhendo?.tipo === 'controle') {
    if (juntos.length > maior.length) maior = juntos;
    if (!juntos.length && maior.length) {
      const { acao } = escolhendo;
      controle = Object.fromEntries(Object.entries({ ...controle, [acao]: maior }).map(([a, c]) => [a, a !== acao && chaveDe(c) === chaveDe(maior) ? [] : c]));
      localStorage.controle = JSON.stringify(controle); segurando = ''; escolher(null);
    }
    return;
  }
  const chave = chaveDe(juntos);
  if (chave !== segurando) { segurando = chave; desde = performance.now(); disparou = false; return; }
  if (!juntos.length || disparou || performance.now() - desde < (juntos.length > 1 ? 450 : 1000)) return;
  const acao = Object.keys(controle).find(a => chaveDe(controle[a]) === chave);
  if (acao) { disparou = true; agir(acao); }
}
setInterval(lerControle, 50);
$('usaControle').addEventListener('change', () => { if (escolhendo) escolher(null); $('estadoControle').hidden = !$('usaControle').checked; montarAtalhos(); });

/* ---------- comandos ---------- */
const textoMic = () => !mic ? 'microfone desligado' : micMudo ? 'microfone mudo' : 'microfone ligado';
function situacao() {
  if (!gravador) return toast(`Parado, ${textoMic()}`, '');
  const p = gravador.state === 'paused';
  toast(`${vivo ? (espera ? 'Ao vivo, tela de espera' : 'Ao vivo') : p ? 'Pausado' : 'Gravando'} ${$('tempo').textContent}, ${textoMic()}`, p || espera ? 'amarelo' : 'vermelho');
}
async function alternarMic() {
  if (iniciando) return;
  if (gravador && gravador.stream.getAudioTracks().length === 0) return toast('Esta gravação começou sem som. Pare e grave de novo.', 'amarelo');
  if (!mic) {
    $('usaMic').checked = true; await abrirMic(localStorage.microfone); salvarAjustes();
    return toast(mic ? 'Microfone ligado' : 'Não consegui ligar o microfone', mic ? 'verde' : 'vermelho');
  }
  silenciarMic(!micMudo); toast(micMudo ? 'Microfone mudo' : 'Microfone ligado', micMudo ? 'amarelo' : 'verde');
}
// Muda no vídeo na hora e já deixa salvo para a próxima vez.
function trocarLugar(id, ordem, nome) {
  if (gravador && vivo && $('formato').value === 'pe') return toast('Na live em pé a câmera fica fixa em cima', 'amarelo');
  $(id).value = ordem[(ordem.indexOf($(id).value) + 1) % ordem.length]; salvarAjustes(); mostrar();
  if (juntador) juntador.postMessage({ lugar: { canto: $('canto').value, tamanho: +$('tamanho').value } });
  toast(nome + $(id).selectedOptions[0].textContent.toLowerCase(), modo === 'desligada' ? 'amarelo' : 'verde');
}
let ultimoModo = 'normal';
function alternarSom() {
  if (!gravador) return toast('Isso funciona durante a gravação', 'amarelo');
  silenciarPc(!pcMudo); toast(pcMudo ? 'Som do jogo silenciado no vídeo' : 'Som do jogo ligado', pcMudo ? 'amarelo' : 'verde');
}
const opcoesChat = () => ({ estilo: $('estiloChat').value, link: $('linkChat').value, lado: $('ladoChat').value, opacidade: $('fundoChat').value, noVideo: $('chatNoVideo').checked });
async function abrirChat(op) {
  const r = await pc.chat(op, opcoesChat());
  const t = { 'sem-link': 'Cole um link do YouTube, Twitch ou Kick em Ajustes, Chat.', 'sem-internet': 'O chat não abriu. Confira o link e a internet.', 'aparece': 'Não abri o chat: neste PC ele apareceria no vídeo para quem assiste. Se não se importar, marque "Quem assiste também vê o chat".' }[r] || '';
  $('estadoChat').textContent = t || (r === 'nao-conferi' ? 'Não consegui conferir se o chat fica fora do vídeo. Faça uma gravação curta antes da live.' : op === 'mexer' && r === 'aberto' ? 'Chat aberto. Aceite os avisos do site, se houver, e clique aqui de novo para esconder.' : '');
  if (t && op === 'alternar') toast({ 'sem-link': 'Falta o link do chat no gravador', aparece: 'Chat não aberto: apareceria no vídeo' }[r] || 'O chat não abriu', 'amarelo');
}
$('testarChat').onclick = () => abrirChat('mexer');
for (const id of ['ladoChat', 'fundoChat', 'estiloChat']) $(id).addEventListener('input', () => pc.chat('arrumar', opcoesChat()));
// Ao desmarcar, fecha o chat aberto para a conferência acontecer de novo ao abrir.
$('chatNoVideo').addEventListener('change', () => pc.chat('esconder', opcoesChat()));
function agir(a) {
  if (['normal', 'efeito'].includes(modo)) ultimoModo = modo;
  if (a === 'gravar') gravador ? finalizar() : gravar(false, true);
  else if (a === 'pausar') { if (!gravador) return toast('Nada sendo gravado', ''); pausar(); situacao(); }
  else if (a === 'mic') alternarMic();
  else if (a === 'somPc') alternarSom();
  else if (a === 'camera') agir(modo === 'desligada' ? ultimoModo : 'desligada');
  else if (a === 'canto') trocarLugar('canto', ['bd', 'be', 'ce', 'cd'], 'Câmera: ');
  else if (a === 'tamanho') trocarLugar('tamanho', ['0.15', '0.22', '0.32'], 'Câmera ');
  else if (a === 'extras') alternarExtras();
  else if (a === 'chat') abrirChat('alternar');
  else if (a === 'situacao') situacao();
  else if (a === 'salvar-e-fechar') { fecharDepois = true; gravador ? finalizar() : pc.fechar(); }
  else if (['desligada', 'normal', 'efeito'].includes(a)) mudarModo(a).then(() => toast({ desligada: 'Câmera desligada', normal: 'Câmera normal', efeito: 'Câmera com fundo' }[modo], modo === 'desligada' ? '' : 'verde'));
}
pc.aoAgir(agir);
$('estadoControle').hidden = !$('usaControle').checked;
pc.atalhos().then(receberTeclas);
