// Página do celular. A chave vem no QR code, depois do #, e nunca aparece no endereço pedido ao PC.
const $ = id => document.getElementById(id);
let chave = location.hash.slice(1), estado = null, mexendo = {}, certeza = 0, ouvido = 0, corte = null, recadoVisto = null, sumir = 0;
try { if (chave) localStorage.chave = chave; else chave = localStorage.chave || ''; } catch {}
const ligacao = t => { $('ligacao').textContent = t; $('ligacao').hidden = !t; $('painel').inert = !!t; };
function recado(t, cor = '') { const r = $('recado'); r.textContent = t; r.className = 'ver ' + cor; clearTimeout(sumir); sumir = setTimeout(() => { r.className = cor; }, 2600); }

async function pedir(acao, valor) {
  navigator.vibrate?.(15);
  try {
    const r = await fetch('pedido', { method: 'POST', headers: { 'X-Chave': chave, 'Content-Type': 'application/json' }, body: JSON.stringify({ acao, valor }), signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw 0;
  } catch { recado('O comando não chegou ao PC', 'vermelho'); }
}

function mostrar(e) {
  estado = e; const g = e.gravando;
  document.body.classList.toggle('gravando', g); document.body.classList.toggle('vivo', g && e.vivo);
  $('tempo').textContent = e.tempo; $('estado').textContent = e.texto; $('aviso').textContent = e.aviso;
  if (Date.now() > certeza) $('gravar').textContent = g ? (e.vivo ? 'Encerrar a live' : 'Parar e salvar') : 'Gravar';
  $('gravar').disabled = e.ocupado; $('vivo').disabled = g || e.ocupado; $('pausar').disabled = !g || e.ocupado;
  $('pausar').textContent = e.vivo && g ? (e.pausado ? 'Voltar à live' : 'Tela de espera') : e.pausado ? 'Continuar' : 'Pausar';
  $('mic').setAttribute('aria-pressed', e.mic); $('somPc').setAttribute('aria-pressed', e.somPc);
  $('nivelMic').value = e.nivelMic; $('nivelPc').value = e.nivelPc; $('extras').hidden = !e.extras;
  for (const b of $('modos').children) b.setAttribute('aria-pressed', b.dataset.acao === e.modo);
  $('lives').replaceChildren(...e.lives.map(t => Object.assign(document.createElement('div'), { textContent: t })));
  for (const c of document.querySelectorAll('[data-campo]')) {
    const v = e.campos[c.dataset.campo]; if (!v) { c.disabled = true; continue; }
    c.disabled = v.travado;
    if (v.opcoes) { const j = JSON.stringify(v.opcoes); if (c.dataset.lista !== j && document.activeElement !== c) { c.dataset.lista = j; c.replaceChildren(...v.opcoes.map(([valor, nome]) => new Option(nome, valor))); } }
    if (Date.now() > (mexendo[c.dataset.campo] || 0) && document.activeElement !== c) c.value = v.valor;
  }
  if (e.recado && e.recado.n !== recadoVisto) { if (recadoVisto !== null) recado(e.recado.texto, e.recado.cor); recadoVisto = e.recado.n; } else if (recadoVisto === null) recadoVisto = 0;
}

async function ouvir() {
  if (!chave) return ligacao('Leia o QR code que aparece no gravador do PC.');
  corte = new AbortController(); let r;
  try {
    r = await fetch('estado', { headers: { 'X-Chave': chave }, signal: corte.signal });
    if (r.status === 401) { ligacao('Este código foi trocado. Leia o QR code de novo no gravador.'); return; }
    if (!r.ok) throw 0;
    const l = r.body.getReader(), d = new TextDecoder(); let t = ''; ouvido = Date.now(); ligacao('');
    for (;;) {
      const { done, value } = await l.read(); if (done) break;
      ouvido = Date.now(); t += d.decode(value, { stream: true }); const p = t.split('\n'); t = p.pop();
      const u = p.filter(Boolean).pop(); if (u) mostrar({ ...JSON.parse(u) });
    }
  } catch {}
  ligacao('Sem ligação com o PC. Tentando de novo...'); setTimeout(ouvir, 1500);
}
setInterval(() => { if (ouvido && Date.now() - ouvido > 12000) { ouvido = 0; corte?.abort(); } }, 2000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && ouvido && Date.now() - ouvido > 6000) { ouvido = 0; corte?.abort(); } });
addEventListener('hashchange', () => location.reload());

/* ---------- prévia ---------- */
// Pede uma imagem de cada vez e só com a página aberta e à vista, para não pesar no jogo.
let ver = true, endereco = ''; try { ver = localStorage.previa !== 'nao'; } catch {}
const esperar = ms => new Promise(ok => setTimeout(ok, ms)), naTela = () => { const r = $('quadro').getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
const semImagem = t => { $('semImagem').textContent = t; if (t) $('imagem').hidden = true; };
function mostrarBotao() { $('verPrevia').setAttribute('aria-pressed', ver); $('quadro').hidden = !ver; }
$('verPrevia').onclick = () => { ver = !ver; try { localStorage.previa = ver ? 'sim' : 'nao'; } catch {} mostrarBotao(); };
$('imagem').onload = () => { $('quadro').classList.toggle('pe', $('imagem').naturalHeight > $('imagem').naturalWidth); };
(async () => {
  mostrarBotao();
  for (;;) {
    const comeco = Date.now();
    if (ver && !document.hidden && !$('painel').inert && naTela()) try {
      const r = await fetch('previa', { headers: { 'X-Chave': chave }, signal: AbortSignal.timeout(6000) });
      if (r.ok) { const antes = endereco; $('imagem').src = endereco = URL.createObjectURL(await r.blob()); await $('imagem').decode().catch(() => {}); if (antes) URL.revokeObjectURL(antes); $('imagem').hidden = false; semImagem(''); }
      else if (r.status === 503) semImagem(await r.text());
    } catch {}
    await esperar(Math.max(150, (estado?.gravando ? 500 : 1500) - (Date.now() - comeco)));
  }
})();

$('gravar').onclick = () => {
  if (!estado) return; if (!estado.gravando) return pedir('iniciar');
  // Encerrar pede dois toques, para não acabar por acidente no bolso.
  if (Date.now() > certeza) { certeza = Date.now() + 3000; $('gravar').textContent = 'Toque de novo para confirmar'; setTimeout(() => { if (estado) mostrar(estado); }, 3050); return; }
  certeza = 0; pedir('parar');
};
$('vivo').onclick = () => { if (Date.now() > certeza) { certeza = Date.now() + 3000; $('vivo').textContent = 'Toque de novo'; setTimeout(() => { $('vivo').textContent = 'Entrar ao vivo'; certeza = 0; }, 3050); return; } certeza = 0; $('vivo').textContent = 'Entrar ao vivo'; pedir('entrar-ao-vivo'); };
document.addEventListener('click', e => { const b = e.target.closest('[data-acao]'); if (b) pedir(b.dataset.acao); });
for (const c of document.querySelectorAll('[data-campo]')) {
  let espera = 0; const nome = c.dataset.campo;
  c.addEventListener(c.type === 'range' ? 'input' : 'change', () => { mexendo[nome] = Date.now() + 1500; clearTimeout(espera); espera = setTimeout(() => pedir('campo:' + nome, c.value), c.type === 'range' ? 120 : 0); if (c.type !== 'range') c.blur(); });
}
ouvir();
