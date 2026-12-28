// Outras câmeras ao mesmo tempo, sem efeito de fundo. Cada uma tem o próprio canto e tamanho.
const EXTRAS = 2, extras = []; let extrasVisiveis = true;
const temExtras = () => extras.some(e => e.stream);
const lugarExtra = e => ({ canto: e.canto.value, tamanho: +e.tamanho.value });
function salvarExtras() { localStorage.extras = JSON.stringify(extras.map(e => ({ id: e.id, ...lugarExtra(e) }))); }
const pararExtra = e => { parar(e.stream); e.stream = null; };

async function abrirExtra(e, id) {
  pararExtra(e); const vez = e.vez = (e.vez || 0) + 1; e.id = id; e.aviso.textContent = '';
  if (id) {
    if (camReal?.getVideoTracks()[0]?.getSettings().deviceId === id) e.aviso.textContent = 'Esta já é a câmera principal. Escolha outra.';
    else if (extras.some(x => x !== e && x.stream && x.id === id)) e.aviso.textContent = 'Esta câmera já está em uso logo acima ou abaixo.';
    else try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: id }, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30, max: 30 } } });
      if (vez !== e.vez) return parar(s);
      e.stream = s; s.getVideoTracks()[0].addEventListener('ended', () => {
        if (e.stream !== s) return; e.stream = null; juntador?.postMessage({ soltarExtra: extras.indexOf(e) }); mostrarExtras();
        e.aviso.textContent = 'Esta câmera foi desconectada.'; if (gravador) toast('Uma das câmeras foi desconectada', 'vermelho');
      });
    } catch (x) { e.aviso.textContent = x.name === 'NotReadableError' ? 'Esta câmera está em uso por outro programa, ou as duas estão na mesma entrada USB. Tente outra entrada.' : x.name === 'OverconstrainedError' || x.name === 'NotFoundError' ? 'Câmera não encontrada. Conecte ela e escolha de novo.' : 'Não consegui abrir esta câmera.'; }
  }
  mostrarExtras();
}
async function listarExtras() {
  const l = await aparelhos();
  for (const e of extras) {
    const some = e.id && !l.some(d => d.deviceId === e.id);
    e.lista.replaceChildren(new Option('Nenhuma', ''), ...l.map((d, i) => new Option(nomeAparelho(d) || 'Câmera ' + (i + 1), d.deviceId)), ...(some ? [new Option('Câmera desconectada', e.id)] : []));
    e.lista.value = e.id || '';
    if (e.id && !some && !e.stream && !gravador && !e.aviso.textContent.includes('já')) abrirExtra(e, e.id); // foi ligada de novo
  }
}
// Câmeras no mesmo canto ficam empilhadas, igual ao vídeo.
function mostrarExtras() {
  const ver = janelaAberta && (!gravador || document.hasFocus()), usados = {}, tela = $('usaTela').checked;
  if (tela && modo !== 'desligada') usados[$('canto').value] = $('redonda').checked ? +$('tamanho').value * 9 / 16 * 1.4 * 16 / 9 : +$('tamanho').value;
  for (const e of extras) {
    const on = !!e.stream && extrasVisiveis, v = e.video, { canto, tamanho } = lugarExtra(e); v.hidden = !on;
    const s = on && ver ? e.stream : null; if (v.srcObject !== s) v.srcObject = s; if (!on) continue;
    v.style.inset = 'auto'; v.style.width = tamanho * 100 + '%'; v.style.aspectRatio = 16 / 9; v.style.borderRadius = '4px';
    v.style[canto[0] === 'b' ? 'bottom' : 'top'] = 3 + (usados[canto] || 0) * 100 + '%'; v.style[canto[1] === 'd' ? 'right' : 'left'] = '2%';
    usados[canto] = (usados[canto] || 0) + tamanho + .02;
  }
}
// Entrega as câmeras extras para quem monta o vídeo.
function ligarExtras(w) {
  extras.forEach((e, i) => {
    if (!e.stream) return; const f = e.stream.getVideoTracks()[0].clone(), s = new MediaStreamTrackProcessor({ track: f, maxBufferSize: 1 }).readable; limpar.push(() => f.stop());
    w.postMessage({ extra: { i, stream: s, ...lugarExtra(e) } }, [s]);
  });
  w.postMessage({ extrasVisiveis });
}
function alternarExtras() {
  if (!temExtras()) return toast('Nenhuma outra câmera ligada', 'amarelo');
  extrasVisiveis = !extrasVisiveis; juntador?.postMessage({ extrasVisiveis }); mostrarExtras(); toast(extrasVisiveis ? 'Outras câmeras no vídeo' : 'Outras câmeras escondidas', extrasVisiveis ? 'verde' : 'amarelo');
}

{
  let salvo = []; try { salvo = JSON.parse(localStorage.extras) || []; } catch {}
  for (let i = 0; i < EXTRAS; i++) {
    const linha = document.createElement('div'), n = i + 2, s = salvo[i] || {};
    linha.innerHTML = `<label class="campo">Câmera ${n} <select></select></label><div class="dupla"><label class="campo">Posição <select>${$('canto').innerHTML}</select></label><label class="campo">Tamanho <select>${$('tamanho').innerHTML}</select></label></div><p class="alerta" role="status"></p>`;
    const [lista, canto, tamanho] = linha.querySelectorAll('select'), video = Object.assign(document.createElement('video'), { autoplay: true, muted: true, playsInline: true, hidden: true, className: 'camExtra' });
    $('camerasExtras').append(linha); $('cam').after(video);
    const e = { id: s.id || '', lista, canto, tamanho, video, aviso: linha.lastChild, stream: null }; extras.push(e);
    canto.value = ['bd', 'be', 'cd', 'ce'].includes(s.canto) ? s.canto : ['be', 'cd'][i]; tamanho.value = ['0.15', '0.22', '0.32'].includes(String(s.tamanho)) ? s.tamanho : '0.15';
    lista.onchange = async () => { await abrirExtra(e, lista.value); salvarExtras(); };
    canto.onchange = tamanho.onchange = () => { salvarExtras(); mostrarExtras(); };
  }
  trocando = trocando.then(listarExtras).catch(() => {});
  navigator.mediaDevices.addEventListener('devicechange', () => { if (!iniciando) listarExtras().catch(() => {}); });
  for (const e of ['focus', 'blur']) addEventListener(e, mostrarExtras);
  for (const id of ['canto', 'tamanho', 'redonda', 'usaTela']) $(id).addEventListener('change', mostrarExtras);
}
