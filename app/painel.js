// Tela do programa: abas, prévia, vídeos, jogos conhecidos e gravação direta pela placa de vídeo.
const criar = (tag, texto, classe) => { const e = document.createElement(tag); if (texto) e.textContent = texto; if (classe) e.className = classe; return e; };
const botao = (texto, f) => { const b = criar('button', texto); b.onclick = f; return b; };

/* ---------- abas ---------- */
let vista = 'gravarVista', naFrente = true;
function abrirVista(v) {
  vista = v; for (const b of $('abas').children) b.setAttribute('aria-current', b.dataset.vista === v);
  document.querySelectorAll('.vista').forEach(e => { e.hidden = e.id !== v; });
  if (v === 'videosVista') listarVideos(); else if (v === 'ajustesVista') listarJogos(); else tirarFoto();
}
$('abas').onclick = e => { const b = e.target.closest('button'); if (b) abrirVista(b.dataset.vista); };
function abrirPagina(p) {
  for (const b of $('secoes').children) b.setAttribute('aria-current', b.dataset.pagina === p);
  document.querySelectorAll('.pagina').forEach(e => { e.hidden = e.id !== p; }); if (p === 'pgAuto') { pc.lerPc(); listarJogos(); }
}
$('secoes').onclick = e => { const b = e.target.closest('button'); if (b) abrirPagina(b.dataset.pagina); };
new MutationObserver(() => { $('semCam').hidden = !$('opCam').hidden; }).observe($('opCam'), { attributes: true });
// O conta-gotas precisa da imagem da câmera, que fica na tela Gravar.
$('pegarCor').addEventListener('click', () => { if (pegando) abrirVista('gravarVista'); });

/* ---------- prévia ---------- */
let tirando = false, urlFoto = '';
async function tirarFoto() {
  if (tirando || gravador || iniciando || !naFrente || vista !== 'gravarVista' || !$('fonte').value || eAparelho($('fonte').value)) return;
  if (!$('usaTela').checked) { $('fotoTela').hidden = true; return; }
  tirando = true;
  try {
    const f = await pc.foto(idCaptura());
    if (f && !gravador && !eAparelho($('fonte').value)) { const u = URL.createObjectURL(new Blob([f], { type: 'image/jpeg' })); $('fotoTela').src = u; if (urlFoto) URL.revokeObjectURL(urlFoto); urlFoto = u; $('fotoTela').hidden = false; }
  } finally { tirando = false; }
}
setInterval(tirarFoto, 3000);
addEventListener('focus', () => { naFrente = true; tirarFoto(); }); addEventListener('blur', () => { naFrente = false; });
$('fonte').addEventListener('change', tirarFoto); $('usaTela').addEventListener('change', tirarFoto);

/* ---------- PC e jogo ---------- */
const gb = n => (n / 1024 ** 3).toFixed(n < 10 * 1024 ** 3 ? 1 : 0).replace('.', ',') + ' GB';
pc.ouvir('pc', p => {
  const l = [['Vídeo', p.placas.map(x => x.nome + (x.integrada ? ' (integrado)' : '')).join(', ') || 'Não identificado']], i = p.placas.find(x => x.integrada);
  if (i?.memoria) l.push(['Memória reservada para o vídeo', gb(i.memoria)]);
  l.push(['Memória RAM', `${gb(p.ram)}, ${gb(p.livre)} livres` + (p.pentes ? `, ${p.pentes.usados} de ${p.pentes.total} encaixes usados` : '')]);
  l.push(['Gravação direta', p.estado || (p.direto ? 'Funciona, com o ' + p.direto : 'Não disponível neste PC. Usando o jeito compatível.')]);
  $('esteP').replaceChildren(...l.flatMap(([a, b]) => [criar('dt', a), criar('dd', b)]));
  if (p.integrada && p.pentes?.usados === 1 && p.pentes.total > 1) $('esteP').append(criar('dt', 'Dica'), criar('dd', 'Seu PC usa um pente de memória só. Com dois iguais, os jogos em vídeo integrado costumam rodar bem melhor.'));
});
pc.ouvir('jogo', j => {
  $('jogoAgora').replaceChildren(...(j ? [criar('b', j.nome), criar('span', `${j.altura}p, ${j.fps} fps`)] : []));
  if (vista === 'ajustesVista') listarJogos();
});
pc.ouvir('dizer', d => toast(d.texto, d.cor));
async function listarJogos() {
  const l = await pc.jogos();
  $('jogos').replaceChildren(...(l.length ? l.map(j => {
    const d = criar('div', '', 'jogo'), s = criar('select'), t = criar('label', '', 'liga'), c = criar('input'); c.type = 'checkbox'; c.checked = !!j.travado;
    s.append(...[...new Set([1440, 1080, 900, 720, j.altura])].sort((a, b) => b - a).map(a => new Option(a + 'p', a, false, a === j.altura))); s.setAttribute('aria-label', 'Resolução de ' + j.nome);
    s.onchange = () => { c.checked = true; pc.mudarJogo(j.id, { altura: +s.value, travado: true }); }; c.onchange = () => pc.mudarJogo(j.id, { travado: c.checked });
    t.append(c, 'Fixar'); d.append(criar('b', j.nome), s, t, botao('Esquecer', async () => { await pc.mudarJogo(j.id, { esquecer: true }); listarJogos(); })); return d;
  }) : [criar('small', 'Nenhum ainda. Abra um jogo com o gravador ligado e ele aparece aqui.')]));
}
$('provar').onclick = async () => {
  $('provar').disabled = true; $('provaTexto').textContent = 'Conferindo. Três cores vão piscar no canto da tela.';
  const r = await pc.provarPlaca(); $('provar').disabled = false;
  $('provaTexto').textContent = !r ? 'Pare a gravação primeiro.' : r.ok ? 'A gravação direta funciona neste PC.' : 'A gravação direta não funcionou. ' + (r.erros.length ? 'Mande este texto para quem fez o programa: ' + r.erros.join(' | ') : '');
};
const mandarPreferencias = () => pc.preferencias({ automatico: $('automatico').checked, maximo: $('altura').value, fps: $('fps').value });
for (const id of ['automatico', 'altura', 'fps', 'economia']) $(id).addEventListener('change', () => setTimeout(() => { mandarPreferencias(); $('notaAuto').hidden = !$('automatico').checked; }));
$('direto').addEventListener('change', () => { trocando = trocando.then(conferirCamera).catch(() => {}); });
$('notaAuto').hidden = !$('automatico').checked;
mandarPreferencias(); pc.lerPc();
pc.ouvir('prioridade', n => { $('prioridadeTexto').textContent = n >= 4 ? 'Prioridade no vídeo do PC: alta.' : n === 3 ? 'Prioridade no vídeo do PC: acima do normal.' : 'O Windows não deu prioridade no vídeo do PC. Para conseguir, abra o gravador como administrador.'; });
pc.ouvir('aliviar', n => {
  motor.postMessage({ alivio: n }); if (modo === 'desligada') return;
  const pesado = modo === 'efeito' && $('fundo').value === 'video';
  if (n === 3 && gravador && pesado) toast('Vídeo do PC cheio: fundo da câmera virou cor lisa', 'amarelo');
});

/* ---------- vídeos ---------- */
const relogio = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
const tamanhoDe = n => n >= 1e9 ? (n / 1e9).toFixed(1).replace('.', ',') + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB';
let vezLista = 0;
async function listarVideos() {
  const minha = ++vezLista, l = await pc.videos(); mostrarFila(await pc.fila()); if (minha !== vezLista) return;
  if (!l.length) return $('listaVideos').replaceChildren(criar('p', 'Nenhum vídeo ainda. O que você gravar aparece aqui.'));
  const linhas = l.map(v => {
    const d = criar('div', '', 'linhaVideo'), foto = criar('div', '', 'vazia'), nome = criar('div'), dur = criar('span'), acoes = criar('div', '', 'acoes');
    const quando = new Date(v.data).toLocaleString('pt-BR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    nome.append(criar('b', quando), criar('span', v.nome));
    acoes.append(botao('Assistir', () => pc.abrirVideo(v.nome)), ...(/_youtube\.mp4$/.test(v.nome) ? [] : [botao('Para o YouTube', async () => { const e = await pc.prepararYoutube(v.nome); if (e) toast(e, 'amarelo'); })]), botao('Na pasta', () => pc.mostrarVideo(v.nome)), botao('Apagar', async () => { if (await pc.apagarVideo(v.nome).catch(() => false)) d.remove(); }));
    const preencher = i => { if (!i) return;
      if (i.faixas > 2 && !d.separa) { d.separa = botao('Separar sons', async () => { d.separa.disabled = true; try { const f = await pc.separarSons(v.nome); toast('Sons separados, ao lado do vídeo', 'verde'); d.separa.textContent = 'Sons separados'; } catch (e) { d.separa.disabled = false; toast('Não consegui separar os sons deste vídeo', 'vermelho'); } }); acoes.firstChild.after(d.separa); }
       dur.textContent = i.duracao ? relogio(i.duracao) : ''; const f = criar('img'); f.alt = ''; f.src = '/miniatura/' + i.id + '.jpg'; f.onerror = () => f.replaceWith(criar('div', '', 'vazia')); d.firstChild.replaceWith(f); };
    d.append(foto, nome, dur, criar('span', tamanhoDe(v.tamanho)), acoes); if (v.duracao !== undefined) preencher(v); return { d, v, preencher };
  });
  $('listaVideos').replaceChildren(...linhas.map(x => x.d));
  for (const x of linhas) { if (minha !== vezLista || vista !== 'videosVista') return; if (x.v.duracao === undefined) x.preencher(await pc.miniatura(x.v.nome)); }
}
function mostrarFila(l) {
  $('montagens').replaceChildren(...l.map(t => {
    const d = criar('div', '', 'montagem'), p = criar('progress'); p.max = 100; p.value = t.pct; const m = t.estado === 'montando';
    d.append(criar('div', t.nome + (t.youtube ? (m ? `: preparando para o YouTube, ${t.pct}%` : ': espera o jogo fechar para preparar') : m ? `: juntando a câmera, ${t.pct}%` : t.estado === 'falhou' ? ': não consegui juntar. A gravação está guardada.' : ': espera o jogo fechar para juntar a câmera')), p, m ? criar('span') : botao(t.estado === 'falhou' ? 'Tentar de novo' : t.youtube ? 'Preparar agora' : 'Juntar agora', () => pc.montarAgora())); return d;
  }));
}
pc.ouvir('fila', f => {
  mostrarFila(f.lista);
  if (f.pronto) { if (vista === 'videosVista') listarVideos(); if (!gravador && /espera|Juntando/.test($('aviso').textContent)) aviso('Vídeo pronto: ' + f.pronto); }
  else if (!gravador) { const m = f.lista.find(t => t.estado === 'montando'); if (m && /espera|Juntando/.test($('aviso').textContent)) aviso(`Juntando a câmera ao vídeo: ${m.pct}%`); }
  if (f.falhou && f.youtube) toast('Não consegui preparar o vídeo. O original está guardado.', 'vermelho');
  else if (f.pronto && f.youtube) toast('Vídeo pronto para o YouTube', 'verde');
  else if (f.falhou && !gravador) aviso('Não consegui juntar a câmera ao vídeo. A gravação está guardada; tente de novo na aba Vídeos.');
});

/* ---------- gravação direta ---------- */
const querDireto = () => $('direto').checked && !(mic && $('separarSons').checked) && $('usaTela').checked && !eAparelho($('fonte').value) && $('fonte').value !== 'jogo' && !temExtras(); // a gravação direta só sabe juntar uma câmera
const situacaoCam = () => ({ ligada: modo !== 'desligada', canto: $('canto').value, tamanho: +$('tamanho').value, redonda: $('redonda').checked });
// Devolve true se começou. Se não der, o programa grava do jeito compatível.
async function gravarDireto(plano, nome) {
  motor.postMessage({ leve: true, fixo: true, soltarIA: true, alivio: 0 });
  await audio();
  const pego = $('usaSom').checked ? await pegarSom() : null, somPc = pego?.faixa || null, destino = ctx.createMediaStreamDestination(); destino.channelCount = 2;
  const m = mudo = ctx.createGain(), silencio = ctx.createConstantSource(), fonte = somPc && ctx.createMediaStreamSource(new MediaStream([somPc])), c = camSaida.clone();
  m.connect(destino); const separar = await misturar(m); silencio.offset.value = 0; silencio.connect(destino); silencio.start(); if (fonte) fonte.connect(ganhoPc);
  const som = { faixa: somPc, no: fonte, alvo: ganhoPc, extra: pego?.parar }; if ($('usaSom').checked) usarSom(som);
  limpar.push(() => { silencio.stop(); separar(); mudo = null; soltarSom(som); c.stop(); motor.postMessage({ fixo: false, alivio: 0 }); });
  const stream = new MediaStream([c, ...destino.stream.getAudioTracks()]);
  let r = null, fila = Promise.resolve(), erro = null, ordem = Promise.resolve();
  // Câmera e som vão para um arquivo à parte, que começa um pouco antes da tela.
  function ligarSom(pronto) {
    r = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 2.5e6, audioBitsPerSecond: 160000 }); fila = pronto;
    r.ondataavailable = e => { if (e.data.size) fila = fila.then(async () => { if (!erro) await pc.diretoSom(await e.data.arrayBuffer()); }).catch(x => { if (!erro) { erro = x; finalizar(); } }); };
    const h = Date.now(); r.start(1000); fila = fila.then(() => { if (!erro) return pc.diretoSomInicio(h); }); // o tempo zero do arquivo é este pedido
  }
  const desligarSom = async () => { if (r.state !== 'inactive') { const f = new Promise(ok => { r.onstop = ok; }); r.stop(); await f; } await fila; };
  const taxaDireta = { 720: 5e6, 900: 7e6, 1080: 9e6, 1440: 16e6 }[plano.altura] || 9e6;
  const comeco = pc.diretoComecar({ fonte: $('fonte').value, tela: $('fonte').selectedOptions[0]?.dataset.tela, nome, altura: plano.altura, fps: plano.fps, taxa: taxaDireta * { normal: 1, alta: 2, maxima: 3.5 }[$('qualidade').value] * (plano.fps === 60 ? 1.5 : 1) });
  ligarSom(comeco.then(x => { if (x.erro) throw Object.assign(new Error(x.erro), { direto: true }); }).catch(x => { erro = x; }));
  const resposta = await comeco;
  if (resposta.erro) { await desligarSom().catch(() => {}); console.warn('gravação direta:', resposta.erro); return false; }
  pc.diretoEvento({ hora: 0, ...situacaoCam() });
  juntador = { temCam: true, postMessage: x => { if ('mostrarCam' in x || x.lugar) pc.diretoEvento(situacaoCam()); } }; limpar.push(() => { juntador = null; });
  const fechar = async () => { await pc.diretoPararTela(); await desligarSom(); await pc.diretoPausar(); };
  const abrir = async () => { // depois da pausa, um trecho novo; os dois são emendados no final
    const p = pc.diretoContinuar().then(e => { if (e) { console.warn('trecho novo:', e); throw new Error('a placa de vídeo parou de responder.'); } }); ligarSom(p.catch(x => { erro = x; }));
    await p; await fila; await pc.diretoEvento({ hora: 0, ...situacaoCam() });
  };
  let parado = false, quedas = 0;
  gravador = {
    state: 'recording', stream,
    pause() { this.state = 'paused'; ordem = ordem.then(fechar).catch(x => { erro ??= x; }); },
    resume() { this.state = 'recording'; ordem = ordem.then(abrir).catch(x => { erro ??= x; finalizar(); }); },
    cair() { if (parado) return; if (++quedas > 3) { erro = new Error('a placa de vídeo parou de responder.'); return finalizar(); } ordem = ordem.then(async () => { if (parado) return; await fechar(); await abrir(); }).catch(x => { erro ??= x; finalizar(); }); },
    stop() {
      if (parado) return; parado = true; const pausada = this.state === 'paused'; this.state = 'inactive';
      ordem.then(async () => {
        $('estado').textContent = 'Salvando...'; $('gravar').disabled = $('pausar').disabled = true;
        if (!pausada) { await pc.diretoPararTela().catch(() => {}); await desligarSom().catch(x => { erro ??= x; }); }
        const semVoz = mic && !ficouMudo && picoMic < .003, f = await pc.diretoParar().catch(x => ({ erro: x.message }));
        const doSom = resumoSom(); gravador = null; encerrar(); tela(false); await pc.estado(false); mostrarEspaco(); tirarFoto();
        const dicas = [...doSom, ...(f?.dicas || []), ...(semVoz ? ['O microfone estava ligado, mas não captou nenhum som.'] : [])], falhou = erro || f?.erro;
        aviso([erro ? 'A gravação parou com problema. ' + explicar(erro) : '', f?.erro ? 'Não consegui finalizar o vídeo. As partes estão guardadas; tente de novo na aba Vídeos.' : f?.depois ? (f.esperando ? 'Gravação guardada. Ela espera o jogo fechar para juntar a câmera.' : 'Juntando a câmera ao vídeo...') : f ? 'Salvo em ' + f.caminho : '', ...dicas].filter(Boolean).join(' '));
        toast(falhou ? 'A gravação parou com problema' : f?.depois ? 'Gravação guardada' : 'Vídeo salvo', falhou ? 'vermelho' : 'verde');
        if (vista === 'videosVista') listarVideos(); if (fecharDepois) pc.fechar();
      });
    }
  };
  vivo = espera = pausaManual = foraDoAr = false; gravouAlgo = true; picoMic = 0; ficouMudo = micMudo; silenciarPc(false); acumulado = 0; inicio = performance.now();
  tela(true); aviso(($('usaSom').checked && !somPc ? 'Atenção: não consegui pegar o som do PC. ' : '') + `Gravando em ${resposta.altura}p, ${plano.fps} fps. Para parar, aperte ${tecla('gravar')}.`);
  $('tempo').textContent = '00:00:00'; situacao();
  await pc.estado(true, (!$('usaSom').checked || !!somPc) && $('minimizar').checked);
  return true;
}
pc.ouvir('direto-caiu', () => gravador?.cair?.());

/* ---------- atualização ---------- */
async function procurarNova() {
  $('procurarNova').disabled = true; $('versaoTexto').textContent = 'Procurando...';
  const r = await pc.procurarAtualizacao(), n = r.nova; $('procurarNova').disabled = false;
  $('versaoTexto').textContent = r.erro || (!n ? `Você está na versão mais nova: ${r.versao}.` : n.completo ? `A versão ${n.versao} precisa do instalador completo, que está no GitHub do programa.` : `Versão ${n.versao} disponível (${tamanhoDe(n.tamanho)}). Você está na ${r.versao}.`);
  $('novidades').replaceChildren(...(n?.novidades || []).map(t => criar('li', t)));
  $('atualizarJa').hidden = $('temNova').hidden = !n; $('atualizarJa').hidden ||= n.completo; if (n) $('temNova').textContent = `Nova versão ${n.versao}`;
}
$('procurarNova').onclick = procurarNova; $('temNova').onclick = () => { abrirVista('ajustesVista'); abrirPagina('pgVersao'); };
$('atualizarJa').onclick = async () => {
  $('atualizarJa').disabled = $('procurarNova').disabled = true; $('baixado').hidden = false; $('baixado').value = 0;
  const e = await pc.instalarAtualizacao(); if (!e) return;
  $('versaoTexto').textContent = e; $('baixado').hidden = true; $('atualizarJa').disabled = $('procurarNova').disabled = false;
};
pc.ouvir('atualizacao', m => { $('baixado').value = m.pct; $('versaoTexto').textContent = m.pct < 100 ? `Baixando: ${m.pct}%` : 'Pronto. O programa vai fechar e abrir de novo.'; });
setTimeout(procurarNova, 4000);
pc.ouvir('consertados', n => { if (!gravador) aviso(n > 1 ? `Consertei o som de ${n} vídeos já gravados.` : 'Consertei o som de um vídeo já gravado.'); if (vista === 'videosVista') abrirVista('videosVista'); });
