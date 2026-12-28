// Lado do gravador no controle pelo celular: mostra o QR code, conta o que está acontecendo e obedece aos pedidos.
const CAMPOS = ['volMic', 'volPc', 'canto', 'tamanho', 'fundo', 'fonte', 'altura', 'qualidade'], DO_CELULAR = ['pausar', 'mic', 'extras', 'chat', 'situacao', 'desligada', 'normal', 'efeito'];
let celular = { ligado: false, aparelhos: 0 };

function estadoCelular() {
  const g = !!gravador, p = g && (vivo ? espera : gravador.state === 'paused'), campos = {};
  for (const id of CAMPOS) { const e = $(id); campos[id] = { valor: e.value, travado: e.matches(':disabled') || (['canto', 'tamanho'].includes(id) && vivo && $('formato').value === 'pe'), ...(e.options ? { opcoes: [...e.options].map(o => [o.value, o.textContent]) } : {}) }; }
  const n = v => Math.round(Math.min(1, v || 0) * 50) / 50;
  return { gravando: g, vivo, pausado: !!p, ocupado: iniciando || (!g && $('gravar').disabled), tempo: g ? $('tempo').textContent : '00:00:00', texto: iniciando ? 'Preparando...' : g ? (vivo ? (espera ? 'Ao vivo, em espera' : 'Ao vivo') : p ? 'Pausado' : 'Gravando') : $('estado').textContent,
    aviso: $('aviso').textContent, mic: !!mic && !micMudo, somPc: $('usaSom').checked && !(g && pcMudo), modo, extras: temExtras(), nivelMic: n(niveis.mic), nivelPc: n(niveis.pc),
    lives: [...$('estados').children].map(d => d.textContent), recado: ultimoRecado, campos };
}
setInterval(() => { if (celular.ligado && celular.aparelhos) pc.celularEstado(estadoCelular()); }, 250);

async function obedecer({ acao, valor }) {
  if (acao === 'iniciar' || acao === 'entrar-ao-vivo') { if (!gravador && !iniciando && !$('gravar').disabled) await gravar(acao === 'entrar-ao-vivo', true); }
  else if (acao === 'parar') { if (gravador) finalizar(); }
  else if (acao === 'somPc') { if (gravador) alternarSom(); else if (!$('usaSom').disabled) $('usaSom').click(); }
  else if (DO_CELULAR.includes(acao)) agir(acao);
  else if (acao.startsWith('campo:') && CAMPOS.includes(acao.slice(6))) {
    const id = acao.slice(6), e = $(id), v = String(valor); if (estadoCelular().campos[id].travado) return;
    if (e.options ? ![...e.options].some(o => o.value === v) : !Number.isFinite(+v)) return;
    e.value = v; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true }));
    if (id === 'canto' || id === 'tamanho') { mostrar(); juntador?.postMessage({ lugar: { canto: $('canto').value, tamanho: +$('tamanho').value } }); }
  }
}
pc.ouvir('celular-pedido', p => obedecer(p).catch(e => aviso(explicar(e))));
pc.ouvir('celular', m => { Object.assign(celular, m); mostrarCelular(); if (m.aparelhos) pc.celularEstado(estadoCelular()); });

function mostrarCelular() {
  const n = celular.aparelhos; $('abrirCelular').textContent = celular.ligado && n ? (n > 1 ? n + ' celulares ligados' : 'Celular ligado') : 'Controlar pelo celular';
  $('celularEstado').textContent = !celular.ligado ? '' : n ? (n > 1 ? `${n} celulares conectados.` : 'Celular conectado. Pode fechar esta janela.') : 'Esperando o celular...';
}
function desenharQr() {
  const ip = $('celularRede').value, c = $('qr'), g = c.getContext('2d'); if (!ip) return; const link = `http://${ip}:${celular.porta}/#${celular.chave}`;
  const q = qrcode(0, 'M'); q.addData(link); q.make(); const n = q.getModuleCount() + 8, k = Math.floor(280 / n) || 1; c.width = c.height = n * k; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000';
  for (let y = 0; y < n - 8; y++) for (let x = 0; x < n - 8; x++) if (q.isDark(y, x)) g.fillRect((x + 4) * k, (y + 4) * k, k, k);
  $('celularLink').textContent = link;
}
async function usarCelular(op) {
  celular = await pc.celular(op); const l = celular.enderecos, antes = $('celularRede').value;
  $('celularRede').replaceChildren(...l.map(e => new Option(`${e.nome} (${e.ip})`, e.ip))); if (l.some(e => e.ip === antes)) $('celularRede').value = antes;
  $('celularLigado').hidden = !celular.ligado || !l.length; $('celularRede').parentElement.hidden = l.length < 2;
  $('celularErro').textContent = celular.ligado ? (l.length ? '' : 'Este PC não está em nenhuma rede. Ligue o Wi-Fi ou o cabo e abra de novo.') : celular.erro ? 'Não consegui abrir o controle neste PC. Reinicie o gravador e tente de novo.' : '';
  if (celular.ligado) desenharQr(); mostrarCelular();
}
$('abrirCelular').onclick = async () => { $('celularJanela').showPopover(); await usarCelular('ligar'); };
$('celularRede').onchange = desenharQr;
$('celularTrocar').onclick = () => usarCelular('trocar');
$('celularDesligar').onclick = async () => { await usarCelular('desligar'); $('celularJanela').hidePopover(); };
$('celularFechar').onclick = () => $('celularJanela').hidePopover();
pc.celular().then(c => { celular = c; mostrarCelular(); });
