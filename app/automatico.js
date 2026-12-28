// Modo Automático: reconhece o PC e o jogo, escolhe como gravar, alivia durante o jogo e lembra o que funcionou.
const { app, ipcMain, screen, shell, dialog } = require('electron'), { Worker } = require('worker_threads'), path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const perfil = require('./perfil.js'), direto = require('./direto.js');
const PROVA = 1; // aumenta quando o jeito de provar a placa muda

exports.preparar = ({ janela, config, salvar, pastaVideos }) => {
  const enviar = (canal, m) => { if (!janela.isDestroyed()) janela.webContents.send(canal, m); };
  const pc = { placas: [], pentes: null, integrada: false, memoria: 0, ramTotal: os.totalmem(), get ramLivre() { return os.freemem(); } };
  let motor = null, descobrindo = null, amostra = null, jogo = null, automatico = true, sessao = null, testando = null, seguidas = 0, preferencias = { maximo: 1080, fps: 30 };
  config.jogos ??= {};
  // Da 2.2 à 2.3, "Só o jogo" perdia quadros por culpa do programa, e não do jogo: esquece o que foi aprendido errado.
  if (!config.reaprender) { config.reaprender = 1; for (const [k, j] of Object.entries(config.jogos)) if (!j.travado) delete config.jogos[k]; salvar(); }

  /* ---------- conhecer o PC ---------- */
  const vigia = new Worker(path.join(__dirname, 'sistema.js')), monitores = new Map(); let vez = 0, soube;
  const pcLido = new Promise(ok => { soube = ok; setTimeout(ok, 8000); });
  vigia.on('error', () => soube()); vigia.unref();
  vigia.on('message', m => {
    if (m.pc) {
      Object.assign(pc, m.pc); const i = pc.placas.find(p => p.integrada);
      pc.integrada = !!i && pc.placas.length === 1; pc.memoria = pc.integrada ? i.memoria : 0; soube();
    }
    if (m.janelas) { monitores.get(m.vez)?.(m.janelas); monitores.delete(m.vez); }
    if ('monitor' in m) { monitores.get(m.vez)?.(m.monitor); monitores.delete(m.vez); }
    if (m.amostra) receber(m.amostra);
    if (m.frente) avisarFrente(m.frente);
    if ('prioridade' in m) enviar('prioridade', m.prioridade);
  });
  // Com o vídeo integrado cheio, pede ao Windows que atenda a captura antes do resto. Ela é curta; o jogo quase não sente.
  const priorizar = (pids, sim) => vigia.postMessage({ prioridade: pids, sim });
  let vigiando = false, vista = '', ultima = 0; const cheios = new Set(); // programas já vistos em tela cheia
  const perguntar = m => new Promise(ok => { const v = ++vez; monitores.set(v, ok); setTimeout(() => { monitores.delete(v); ok(null); }, 1500); vigia.postMessage({ ...m, vez: v }); });
  const ritmo = () => vigia.postMessage({ passo: vigiando ? 500 : sessao || testando ? 2000 : 5000 });
  const monitorDe = d => new Promise(ok => { const t = direto.telaFisica(d), v = ++vez; monitores.set(v, ok); setTimeout(() => ok(null), 1500); vigia.postMessage({ monitor: { x: t.x + (t.l >> 1), y: t.y + (t.a >> 1) }, vez: v }); });

  const assinatura = () => PROVA + '|' + pc.placas.map(p => p.nome + p.driver).join('|');
  function descobrir(deNovo) {
    return descobrindo ??= (async () => {
      await pcLido;
      if (!deNovo && config.motor?.assinatura === assinatura()) { motor = config.motor.motor; return; }
      if (!pc.placas.length && !direto.TESTE) return;
      mostrarPc('Conferindo a gravação direta...');
      const r = await direto.descobrir(pc.placas);
      motor = r.motor; config.motor = { assinatura: assinatura(), motor, erros: r.erros.slice(-6) }; salvar();
    })().catch(() => {}).finally(() => { descobrindo = null; mostrarPc(); fila.andar(); });
  }
  function mostrarPc(estado) {
    enviar('pc', { placas: pc.placas.map(({ nome, memoria, integrada }) => ({ nome, memoria, integrada })), pentes: pc.pentes, ram: pc.ramTotal, livre: os.freemem(), integrada: pc.integrada,
      direto: motor ? { amd: 'compressor da AMD', nvidia: 'compressor da NVIDIA', intel: 'compressor da Intel', teste: 'teste' }[motor.marca] : '', estado: estado || '' });
  }

  /* ---------- conhecer o jogo ---------- */
  const nomeDo = a => (a.titulo || chave(a)).replace(/[™®©]/g, '').trim().slice(0, 40) || chave(a);
  const aberto = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }; // sinal 0 só pergunta se existe
  const chave = a => a.exe.toLowerCase().replace(/\.exe$/, '');
  const degraus = () => perfil.degraus({ ...preferencias, tela: direto.telaFisica(screen.getPrimaryDisplay()).a, integrada: pc.integrada });
  const doJogo = () => { const d = degraus(), p = jogo && config.jogos[jogo.chave]; return p ? d[perfil.indice(d, p)] : d[perfil.inicial(d, pc)]; };
  function mostrarJogo(extra) {
    const p = jogo && config.jogos[jogo.chave];
    enviar('jogo', jogo ? { nome: jogo.nome, ...doJogo(), conhecido: !!p, travado: !!p?.travado, ...extra } : null);
  }
  const avisarFrente = a => enviar('frente', { jogo: !!a.cheia && !!vista && !!a.exe && chave(a) === vista });
  function receber(a) {
    amostra = a;
    // Jogo já reconhecido continua valendo nas telas de carregamento, quando a placa descansa.
    if (perfil.ehJogo(a)) vista = chave(a);
    if (perfil.podeSerJogo(a)) cheios.add(chave(a));
    avisarFrente(a);
    if (vigiando && sessao && Date.now() - ultima < 1900) return; ultima = Date.now();
    if (sessao) return medirSessao(a);
    const antes = jogo?.chave;
    if (perfil.ehJogo(a)) {
      const c = chave(a), nome = nomeDo(a);
      if (c !== antes) { jogo = { chave: c, nome, pid: a.pid }; seguidas = 0; } else Object.assign(jogo, { nome, pid: a.pid });
      if (config.jogos[c]) config.jogos[c].nome = nome;
      if (fila.atual && !fila.atual.t.agora) fila.parar(); // o jogo tem preferência
      // Jogo novo: espera ele estar rodando de verdade antes de testar.
      if (automatico && !config.jogos[c] && motor && !testando && !fila.atual && ++seguidas >= 5) conhecer();
    } else if (jogo && !aberto(jogo.pid)) { jogo = null; seguidas = 0; } // Alt+Tab não conta como fechar
    if (jogo?.chave !== antes) { mostrarJogo(); setTimeout(() => fila.andar(), 5000); }
  }
  // Grava alguns segundos sem salvar, em cada tamanho, e fica com o melhor.
  async function conhecer() {
    if (testando || sessao || !motor || !jogo) return false;
    const eu = testando = { parou: false }, c = jogo.chave, nome = jogo.nome, d = degraus(), testes = []; ritmo();
    enviar('dizer', { texto: `Conhecendo ${nome}. Leva uns 15 segundos.`, cor: '' });
    try {
      for (const g of d.slice(0, 3)) {
        const p = eu.p = new direto.Processo(direto.comando(motor, { alvo: { tela: screen.getPrimaryDisplay() }, ...g, taxa: 9e6, segundos: 5 }));
        const h = setTimeout(() => p.matar(), 12000); await p.fim; clearTimeout(h);
        if (eu.parou || jogo?.chave !== c) return false;
        const e = p.m.tempo > 2 ? Math.min(1, (p.m.quadros - p.m.repetidos) / p.m.tempo / g.fps) : 0;
        testes.push({ ...g, entregue: e }); if (e >= .93) break;
      }
      if (!testes.some(t => t.entregue > .1)) return false; // tela parada ou captura indisponível: não dá para concluir nada
      const { altura, fps, entregue } = perfil.escolher(testes);
      config.jogos[c] = { nome, altura, fps, entregue: +entregue.toFixed(2), bons: 0 }; salvar(); mostrarJogo();
      enviar('dizer', { texto: `${nome}: vou gravar em ${altura}p, ${fps} fps`, cor: 'verde' }); return true;
    } finally { testando = null; seguidas = 0; ritmo(); }
  }

  /* ---------- gravação ---------- */
  const fila = new direto.Fila(extra => enviar('fila', { lista: fila.estado(), ...extra }));
  fila.motor = () => motor; fila.livre = () => !sessao && !testando && !jogo && !descobrindo;
  const raiz = () => path.join(pastaVideos(), '_montando');
  // Procura gravações interrompidas agora, antes de qualquer gravação nova existir.
  fila.carregar(raiz()); setTimeout(() => { if (fila.lista.length) { fila.avisar(); fila.andar(); } }, 6000);

  function medirSessao(a) {
    const s = sessao, e = s.p ? s.p.entregue(s.fps) : s.antigo; if (s.parada) return;
    if (perfil.ehJogo(a)) { jogo = { chave: chave(a), nome: nomeDo(a), pid: a.pid }; s.jogo ??= { ...jogo }; }
    if (e === null || e >= perfil.PARADA) s.gpu.push(a.gpu); // menu parado não diz nada sobre o jogo
    if (e !== null && e >= perfil.PARADA) { s.soma += e; s.vezes++; }
    if (automatico && s.alivio.amostra(a.gpu, e)) enviar('aliviar', s.alivio.nivel);
  }
  const abrirSessao = o => { sessao = { gpu: [], alivio: new perfil.Alivio(), soma: 0, vezes: 0, jogo: jogo && { ...jogo }, fps: o.fps, altura: o.altura, comeco: Date.now(), quadros: 0, novos: 0, tempo: 0, antigo: null }; ritmo(); return sessao; };
  // Fecha a conta da gravação: aprende sobre o jogo e devolve as dicas.
  function concluir(s, entregue, segundos) {
    if (s.vezes >= 5) entregue = s.soma / s.vezes;
    const m = { altura: s.altura, fps: s.fps, entregue, segundos, gpu: s.gpu.length ? s.gpu.reduce((a, b) => a + b, 0) / s.gpu.length : 0 };
    if (automatico && s.jogo) {
      const p = config.jogos[s.jogo.chave] || { nome: s.jogo.nome, altura: s.altura, fps: s.fps };
      if (!p.travado) { config.jogos[s.jogo.chave] = { ...perfil.aprender(p, degraus(), m), nome: s.jogo.nome }; salvar(); }
    }
    mostrarJogo();
    return segundos >= 10 && entregue > .25 ? perfil.resumo(m, pc) : []; // tela quase parada não diz nada sobre o PC
  }

  async function novoTrecho(s) {
    const n = s.segs.length, seg = { video: path.join(s.pasta, `tela${n}.mkv`), som: path.join(s.pasta, `som${n}.webm`), inicio: 0, inicioSom: 0, fps: s.fps, taxa: s.taxa, cor: s.cor, eventos: [] };
    s.segs.push(seg); s.som = fs.createWriteStream(seg.som); s.som.on('error', () => {});
    const p = s.p = new direto.Processo(direto.comando(motor, { ...s.alvo, fps: s.fps, altura: s.altura, taxa: s.taxa, saida: seg.video }), os.constants.priority.PRIORITY_ABOVE_NORMAL);
    const h = setInterval(() => { if (p.inicio) seg.inicio = p.inicio; }, 20);
    for (let i = 0; i < 350 && !(p.inicio && p.m.quadros > 0) && !p.saiu; i++) await new Promise(ok => setTimeout(ok, 20));
    clearInterval(h); seg.inicio = p.inicio;
    if (!p.inicio || !p.m.quadros || p.saiu) { await p.matar(); return p.erro || 'a placa não entregou imagem.'; }
    priorizar([p.p.pid], true);
    p.fim.then(() => { if (sessao === s && s.p === p && !s.parada) enviar('direto-caiu', p.erro.slice(-300)); });
    guardar(s); return '';
  }
  const guardar = s => { try { fs.writeFileSync(path.join(s.pasta, 'trabalho.json'), JSON.stringify({ final: path.basename(s.final), segs: s.segs })); } catch {} };
  async function fecharTrecho(s) {
    const p = s.p; if (!p) return; s.p = null; await p.parar();
    s.quadros += p.m.quadros; s.novos += p.m.quadros - p.m.repetidos; s.tempo += p.m.tempo;
  }

  const ipc = (n, f) => ipcMain.handle(n, (_, ...a) => f(...a));
  ipc('preferencias', o => { automatico = !!o.automatico; preferencias = { maximo: +o.maximo || 1080, fps: +o.fps || 30 }; mostrarJogo(); });
  ipc('vigiar', v => { vigiando = !!v; ritmo(); vigia.postMessage({ rapido: vigiando }); });
  ipc('plano', async () => {
    if (testando) { testando.parou = true; await testando.p?.matar(); }
    if (descobrindo) await Promise.race([descobrindo, new Promise(ok => setTimeout(ok, 12000))]);
    fila.parar(); const g = automatico ? doJogo() : { altura: preferencias.maximo, fps: preferencias.fps };
    return { ...g, direto: !!motor && !descobrindo, integrada: pc.integrada, ramLivre: os.freemem() };
  });
  ipc('direto-comecar', async o => {
    if (!motor || sessao) return { erro: 'indisponível' };
    const [tipo, id] = String(o.fonte).split(':'), telas = screen.getAllDisplays();
    let alvo;
    if (tipo === 'window') { if (direto.TESTE) return { erro: 'janela' }; alvo = { alvo: { janela: +id } }; }
    else {
      const d = telas.find(t => String(t.id) === String(o.tela)) || screen.getPrimaryDisplay();
      alvo = { alvo: { tela: d }, monitor: telas.length > 1 && !direto.TESTE ? await monitorDe(d) : null };
      if (telas.length > 1 && !direto.TESTE && !alvo.monitor) return { erro: 'monitor' };
    }
    const nativa = alvo.alvo.tela ? direto.telaFisica(alvo.alvo.tela).a : 0, menor = nativa && o.altura < nativa && motor.escala;
    const s = abrirSessao({ fps: o.fps, altura: nativa && !motor.escala ? nativa : Math.min(o.altura, nativa || o.altura) });
    const final = path.join(pastaVideos(), path.basename(o.nome));
    Object.assign(s, { alvo, taxa: Math.round(o.taxa), cor: menor ? motor.corMenor || motor.cor : motor.cor, final, pasta: path.join(raiz(), path.basename(o.nome, '.mp4')), segs: [] });
    let erro;
    try { fs.mkdirSync(s.pasta, { recursive: true }); erro = await novoTrecho(s); } catch (e) { erro = e.message; }
    if (!erro) return { altura: s.altura };
    sessao = null; ritmo(); s.som?.destroy(); fs.rmSync(s.pasta, { recursive: true, force: true }); try { fs.rmdirSync(raiz()); } catch {}
    config.falhas = (config.falhas || 0) + 1; if (config.falhas >= 3) { motor = null; config.falhas = 0; config.motor = { assinatura: assinatura(), motor: null, erros: [erro.slice(-300)] }; mostrarPc(); }
    salvar(); return { erro: erro.slice(-300) };
  });
  ipc('direto-som-inicio', h => { const g = sessao?.segs?.at(-1); if (g) { g.inicioSom = h; guardar(sessao); } });
  ipc('direto-som', d => new Promise((ok, falha) => { if (!sessao?.som) return ok(); sessao.som.write(Buffer.from(d), e => e ? falha(e) : ok()); }));
  ipc('direto-evento', e => { const g = sessao?.segs?.at(-1); if (g) { g.eventos.push({ hora: Date.now(), ...e }); guardar(sessao); } });
  ipc('direto-pausar', async () => { const s = sessao; if (s?.segs && !s.som.writableEnded) await new Promise(ok => s.som.end(ok)); });
  ipc('direto-continuar', async () => { const s = sessao; if (!s?.segs) return 'sem gravação'; const e = await novoTrecho(s); s.parada = false; if (e) { s.segs.pop(); s.som.destroy(); s.parada = true; } return e; });
  // A janela para o som depois da tela, para a voz cobrir o vídeo inteiro.
  ipc('direto-parar-tela', async () => { const s = sessao; if (s?.segs) { s.parada = true; await fecharTrecho(s); } });
  ipc('direto-parar', async () => {
    const s = sessao; if (!s?.segs) return null; sessao = null; ritmo();
    if (!s.som.writableEnded) await new Promise(ok => s.som.end(ok));
    config.falhas = 0; guardar(s);
    const dicas = concluir(s, s.tempo ? Math.min(1, s.novos / s.tempo / s.fps) : 1, s.tempo), t = { pasta: s.pasta, final: s.final, segs: s.segs.filter(g => g.inicio && g.inicioSom) };
    const comCamera = fila.temCamera(t), fim = fila.por(t);
    if (comCamera) return { caminho: s.final, depois: true, esperando: !!jogo, dicas };
    const r = await fim; return { ...r, dicas };
  });
  // Mesmo no jeito antigo, dá para medir a placa e aprender sobre o jogo.
  ipc('antigo-comecar', o => { if (!sessao) abrirSessao(o); });
  ipc('antigo-medida', e => { if (sessao && !sessao.segs) sessao.antigo = e; });
  ipc('antigo-parar', (e, seg) => { const s = sessao; if (!s || s.segs) return []; sessao = null; ritmo(); return e === null ? [] : concluir(s, Math.min(1, e), seg); });

  ipc('montar-agora', () => fila.andar(true));
  ipc('fila', () => fila.estado());
  ipc('preparar-youtube', async n => {
    const origem = dentro(n), nome = path.basename(origem).replace(/\.\w+$/, '') + '_youtube.mp4', i = await direto.medirArquivo(origem);
    if (!i.duracao || !i.l) return 'Não consegui ler esse vídeo.';
    if (Math.min(i.l, i.a) >= 1440) return 'Esse vídeo já está em 1440p ou mais.';
    if (fs.existsSync(dentro(nome)) || fila.lista.some(t => path.basename(t.final) === nome)) return 'Esse vídeo já foi preparado, ou está na fila.';
    const t = { pasta: path.join(raiz(), path.basename(nome, '.mp4')), final: dentro(nome), youtube: path.basename(origem), segs: [] };
    fs.mkdirSync(t.pasta, { recursive: true }); fila.gravarEstado(t); fila.por(t); fila.avisar(); return '';
  });
  ipc('pc', () => { mostrarPc(descobrindo ? 'Conferindo a gravação direta...' : ''); mostrarJogo(); });
  ipc('provar-placa', async () => { if (sessao || testando) return; await descobrir(true); return { ok: !!motor, erros: config.motor?.erros || [] }; });
  ipc('jogos', () => Object.entries(config.jogos).map(([id, j]) => ({ id, ...j })).sort((a, b) => a.nome.localeCompare(b.nome)));
  ipc('mudar-jogo', (id, o) => {
    const j = Object.hasOwn(config.jogos, id) && config.jogos[id]; if (!j) return;
    if (o.esquecer) delete config.jogos[id];
    else { if (+o.altura) j.altura = +o.altura; if (+o.fps) j.fps = +o.fps; if ('travado' in o) j.travado = !!o.travado; }
    salvar(); mostrarJogo();
  });

  /* ---------- vídeos gravados ---------- */
  const minis = path.join(app.getPath('userData'), 'miniaturas'), arqInfo = path.join(minis, 'info.json'); let info = null;
  const dentro = n => path.join(pastaVideos(), path.basename(String(n)));
  const id = (n, s) => crypto.createHash('sha1').update(n + s.size + s.mtimeMs).digest('hex').slice(0, 20);
  ipc('videos', async () => {
    let l = []; try { l = await fs.promises.readdir(pastaVideos()); } catch {}
    if (!info) try { info = JSON.parse(fs.readFileSync(arqInfo, 'utf8')); } catch { info = {}; }
    const r = await Promise.all(l.filter(n => /\.(mp4|webm)$/i.test(n)).map(async nome => { try { const s = await fs.promises.stat(dentro(nome)), i = id(nome, s); return { nome, tamanho: s.size, data: s.mtimeMs, id: i, ...info[i] }; } catch { return null; } }));
    return r.filter(Boolean).sort((a, b) => b.data - a.data).slice(0, 200);
  });
  ipc('miniatura', async nome => { // uma por vez, e nunca durante a gravação
    if (sessao) return null; const arq = dentro(nome);
    try {
      const i = id(path.basename(arq), await fs.promises.stat(arq)); if (info[i]) return { id: i, ...info[i] };
      fs.mkdirSync(minis, { recursive: true }); const m = await direto.medirArquivo(arq);
      const p = new direto.Processo(['-v', 'error', '-ss', String(Math.min(3, m.duracao / 3)), '-i', arq, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', '-y', path.join(minis, i + '.jpg')]); await p.fim;
      info[i] = { duracao: m.duracao, altura: m.a, faixas: m.faixas }; fs.writeFileSync(arqInfo, JSON.stringify(info)); return { id: i, ...info[i] };
    } catch { return null; }
  });
  ipc('separar-sons', async n => { const f = await require('./faixasom.js').separar(dentro(n)); shell.showItemInFolder(f[0]); return f.map(x => path.basename(x)); });
  ipc('abrir-video', n => shell.openPath(dentro(n)));
  ipc('mostrar-video', n => shell.showItemInFolder(dentro(n)));
  ipc('apagar-video', async n => {
    const r = await dialog.showMessageBox(janela, { type: 'question', message: 'Mandar este vídeo para a Lixeira?', detail: path.basename(n), buttons: ['Mandar para a Lixeira', 'Cancelar'], defaultId: 1, cancelId: 1 });
    if (r.response !== 0) return false; await shell.trashItem(dentro(n)); return true;
  });

  if (direto.TESTE) process.on('amostra', receber); // só nos testes, fora do programa instalado
  descobrir();
  app.on('before-quit', () => { fila.parar(); });
  const numero = id => +String(id).split(':')[1];
  return {
    minis, priorizar, ocupado: () => !!sessao || !!fila.atual,
    // Diz, de cada janela, se ela ainda existe, se está minimizada e se é o jogo.
    async janelas(ids) {
      const r = direto.TESTE ? global.janelasTeste || {} : await perguntar({ janelas: ids.map(numero) }); if (!r) return null;
      return Object.fromEntries(ids.map(id => { const j = r[numero(id)], c = j && chave(j); return [id, j && { minimizada: j.minimizada, jogo: !!c && c === vista, cheio: cheios.has(c) }]; }));
    },
    // Janela minimizada escolhida na lista: se for jogo, passa a valer como "Só o jogo"; senão, volta da barra de tarefas.
    async abrirJanela(id) {
      const r = direto.TESTE ? global.janelasTeste || {} : await perguntar({ janelas: [numero(id)] }), j = r?.[numero(id)]; if (!j) return '';
      if (chave(j) === vista || cheios.has(chave(j))) { vista = chave(j); return 'jogo'; }
      if (j.minimizada) vigia.postMessage({ mostrar: numero(id) }); return id;
    },
    // A janela travou ou fechou: encerra a captura e deixa as partes prontas para montar depois.
    interromper() { const s = sessao; sessao = null; if (s?.segs) { guardar(s); s.p?.parar(); s.som?.end(); setTimeout(() => { fila.carregar(raiz(), sessao?.pasta); fila.andar(); }, 3000); } }
  };
};
