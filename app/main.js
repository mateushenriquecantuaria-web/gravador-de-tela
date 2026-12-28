// Processo principal: janela, atalhos, captura da tela e gravação no disco.
const { app, BrowserWindow, ipcMain, session, desktopCapturer, dialog, protocol, net, shell, nativeImage, powerSaveBlocker, Menu } = require('electron');
const path = require('path'), os = require('os'), fs = require('fs'), { pathToFileURL } = require('url');
const aovivo = require('./aovivo.js'), Ritmo = require('./ritmo.js'), jogo = require('./jogo.js'), automatico = require('./automatico.js'), atualizar = require('./atualizar.js'), faixaSom = require('./faixasom.js'), controle = require('./controle.js');

app.setAppUserModelId('br.gravador.tela');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('enable-unsafe-swiftshader'); // PC sem placa de vídeo compatível: usa o processador
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

let janela = null, fonteId = null, comSom = false, gravando = false, podeFechar = false, bloqueio = null;
let arquivo = null; // { fluxo, caminho, ritmo }
const arqConfig = () => path.join(app.getPath('userData'), 'pastas.json');
let config = {}, auto = null;
const salvarConfig = () => { try { fs.writeFileSync(arqConfig(), JSON.stringify(config)); } catch {} };
const pastaVideos = () => config.pasta && fs.existsSync(config.pasta) ? config.pasta : path.join(app.getPath('videos'), 'Gravador de Tela');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (janela) { janela.restore(); janela.focus(); } });
  app.whenReady().then(iniciar);
}
app.on('window-all-closed', async () => { await aovivo.pararTudo(); app.quit(); });

function iniciar() {
  try { config = JSON.parse(fs.readFileSync(arqConfig(), 'utf8')) || {}; } catch {}
  protocol.handle('app', req => {
    const url = new URL(req.url);
    // Só entrega os arquivos do programa e os fundos escolhidos pelo usuário.
    if (url.pathname.startsWith('/fundo/')) {
      const c = config[url.pathname.slice(7)];
      return c && fs.existsSync(c) ? net.fetch(pathToFileURL(c).href) : new Response('', { status: 404 });
    }
    if (url.pathname.startsWith('/miniatura/')) {
      const c = path.join(auto.minis, path.basename(url.pathname));
      return fs.existsSync(c) ? net.fetch(pathToFileURL(c).href) : new Response('', { status: 404 });
    }
    const alvo = path.join(__dirname, path.normalize(decodeURIComponent(url.pathname)));
    if (!alvo.startsWith(__dirname + path.sep)) return new Response('', { status: 403 });
    return net.fetch(pathToFileURL(alvo).href);
  });
  const s = session.defaultSession;
  s.setPermissionRequestHandler((_, p, ok) => ok(['media', 'display-capture'].includes(p)));
  s.setDisplayMediaRequestHandler(async (_, ok) => {
    try {
      const video = (await buscar(String(fonteId).split(':')[0] === 'window' ? 'window' : 'screen')).find(f => f.id === fonteId);
      ok(video ? { video, ...(comSom && process.platform === 'win32' ? { audio: 'loopback' } : {}) } : {});
    } catch { ok({}); }
  });

  Menu.setApplicationMenu(null);
  janela = new BrowserWindow({
    width: 1120, height: 760, minWidth: 760, minHeight: 560, backgroundColor: '#191a1c', icon: path.join(__dirname, 'icone.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false }
  });
  // Faz o botão da barra de tarefas (e o fixado) usar o nosso ícone.
  const ico = path.join(process.resourcesPath, 'icone.ico');
  if (process.platform === 'win32' && fs.existsSync(ico)) janela.setAppDetails({
    appId: 'br.gravador.tela', appIconPath: ico, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: 'Gravador de Tela' });
  janela.loadURL('app://gravador/index.html');
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', e => e.preventDefault());
  janela.webContents.on('render-process-gone', () => { aovivo.pararTudo(); auto.interromper(); if (arquivo) for (const x of [arquivo, ...Object.values(arquivo.sons)]) x.fluxo.end(); arquivo = null; gravando = false; jogo.gravando(false); janela.reload(); });
  janela.on('minimize', () => janela.webContents.send('previa', false));
  for (const e of ['restore', 'show']) janela.on(e, () => janela.webContents.send('previa', true));
  janela.on('close', e => {
    if (gravando && !podeFechar) { e.preventDefault(); janela.webContents.send('acao', 'salvar-e-fechar'); }
  });

  aovivo.preparar(m => { if (!janela.isDestroyed()) janela.webContents.send('vivo', m); });

  jogo.preparar({ janela, config, salvar: salvarConfig });
  controle.preparar({ janela, config, salvar: salvarConfig });
  auto = automatico.preparar({ janela, config, salvar: salvarConfig, pastaVideos });
  atualizar.preparar({ janela, ocupado: () => gravando || auto.ocupado(), fechar: () => { podeFechar = true; janela.close(); } });
  // Vídeos que saíram com o som escondido são consertados ao abrir o programa.
  setTimeout(async () => { if (gravando) return; const n = await faixaSom.consertarPasta(pastaVideos(), () => gravando); if (n && !janela.isDestroyed()) janela.webContents.send('consertados', n); }, 3000);
  ipcMain.handle('inicio', () => ({ novidade: atualizar.abriu(), pasta: pastaVideos(), imagem: nomeDe('imagem'), video: nomeDe('video') }));
}
// Telas e janelas em buscas separadas: se a de janelas travar, as telas continuam funcionando.
function buscar(tipo, foto) {
  return Promise.race([desktopCapturer.getSources({ types: [tipo], thumbnailSize: foto ? { width: 256, height: 144 } : { width: 0, height: 0 } }),
    new Promise(ok => setTimeout(ok, 3000, null))]).catch(() => null);
}
let conhecidas = new Map(); // janelas já vistas: a busca do Windows pula as minimizadas e falha quando a placa está cheia
const nomeDe = t => config[t] && fs.existsSync(config[t]) ? path.basename(config[t]) : '';

ipcMain.handle('fontes', async (_, foto) => { // com foto só enquanto a pessoa está escolhendo
  const minha = janela.getMediaSourceId();
  const [telas, janelas] = await Promise.all([buscar('screen', foto), buscar('window', foto)]);
  const limpa = f => ({ id: f.id, nome: f.name, tela: f.display_id, foto: foto && !f.thumbnail.isEmpty() ? 'data:image/jpeg;base64,' + f.thumbnail.toJPEG(70).toString('base64') : '' });
  const achadas = (janelas || []).filter(f => f.id !== minha && f.name).map(limpa), ids = new Set(achadas.map(f => f.id));
  const antigas = [...conhecidas.values()].filter(f => !ids.has(f.id)), estado = await auto.janelas([...ids, ...antigas.map(f => f.id)]);
  // Quem não veio na busca continua na lista enquanto a janela existir.
  const juntas = [...achadas.map(f => ({ ...f, foto: f.foto || conhecidas.get(f.id)?.foto || '' })), ...antigas.filter(f => estado ? estado[f.id] : !janelas)].map(f => ({ ...f, minimizada: false, ...estado?.[f.id] }));
  conhecidas = new Map(juntas.map(f => [f.id, f]));
  return [...(telas || []).map(limpa), ...juntas.sort((a, b) => a.nome.localeCompare(b.nome))];
});
// Foto do que vai ser gravado, para a prévia. Só é pedida com a janela na frente e sem gravar.
ipcMain.handle('foto', async (_, id) => {
  if (gravando) return null;
  const f = await Promise.race([desktopCapturer.getSources({ types: [String(id).split(':')[0] === 'window' ? 'window' : 'screen'], thumbnailSize: { width: 960, height: 540 } }), new Promise(ok => setTimeout(ok, 3000, []))]).catch(() => []);
  const i = f.find(x => x.id === id)?.thumbnail; return i && !i.isEmpty() ? new Uint8Array(i.toJPEG(75)) : null;
});
ipcMain.handle('abrir-janela', (_, id) => auto.abrirJanela(id));
ipcMain.handle('usar-fonte', (_, id, som) => { fonteId = id; comSom = som; });
ipcMain.handle('escolher-fundo', async (_, tipo) => {
  if (tipo !== 'imagem' && tipo !== 'video') return '';
  const filtro = tipo === 'imagem' ? { name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'bmp', 'webp'] } : { name: 'Vídeos', extensions: ['mp4', 'webm', 'mov', 'mkv'] };
  const r = await dialog.showOpenDialog(janela, { title: 'Escolher fundo', properties: ['openFile'], filters: [filtro] });
  if (r.canceled) return '';
  config[tipo] = r.filePaths[0]; salvarConfig();
  return nomeDe(tipo);
});
ipcMain.handle('escolher-pasta', async () => {
  const r = await dialog.showOpenDialog(janela, { title: 'Onde salvar os vídeos', properties: ['openDirectory', 'createDirectory'] });
  if (!r.canceled) { config.pasta = r.filePaths[0]; salvarConfig(); }
  return pastaVideos();
});
ipcMain.handle('abrir-pasta', () => { fs.mkdirSync(pastaVideos(), { recursive: true }); return shell.openPath(pastaVideos()); });

ipcMain.handle('saida-som', (_, rotulo) => require('./fone.js').perguntar(String(rotulo)));
ipcMain.handle('espaco-livre', async () => {
  let p = pastaVideos(); while (!fs.existsSync(p) && path.dirname(p) !== p) p = path.dirname(p);
  try { const s = await fs.promises.statfs(p); return s.bavail * s.bsize; } catch { return null; }
});
ipcMain.handle('criar-arquivo', async (_, nome, fps, som, separar) => {
  fs.mkdirSync(pastaVideos(), { recursive: true });
  const caminho = path.join(pastaVideos(), path.basename(nome));
  const fluxo = fs.createWriteStream(caminho, { flags: 'wx' });
  await new Promise((ok, falha) => { fluxo.once('open', ok); fluxo.once('error', falha); });
  fluxo.on('error', () => {}); // o erro chega pelo retorno de cada escrita
  arquivo = { fluxo, caminho, ritmo: new Ritmo(fps === 60 ? 60 : 30), inicio: new faixaSom.Inicio(som), sons: {} };
  if (separar) for (const q of ['jogo', 'voz']) { const c = caminho.replace(/\.mp4$/, '') + `.${q}.parte`, f = fs.createWriteStream(c); f.on('error', () => {}); arquivo.sons[q] = { fluxo: f, caminho: c, ritmo: new Ritmo(30) }; }
  return caminho;
});
ipcMain.handle('escrever', (_, dados) => new Promise((ok, falha) => {
  if (!arquivo) return falha(new Error('o arquivo não está aberto.'));
  arquivo.fluxo.write(arquivo.ritmo.processar(arquivo.inicio.processar(Buffer.from(dados))), e => e ? falha(e) : ok());
}));
ipcMain.handle('escrever-som', (_, qual, dados) => new Promise((ok, falha) => {
  const s = arquivo && Object.hasOwn(arquivo.sons, qual) && arquivo.sons[qual]; if (!s) return ok();
  s.fluxo.write(s.ritmo.processar(Buffer.from(dados)), e => e ? falha(e) : ok());
}));
ipcMain.handle('fechar-arquivo', async (_, apagar, som, comVoz) => {
  if (!arquivo) return null;
  const { fluxo, caminho, ritmo, sons } = arquivo; arquivo = null; const partes = Object.values(sons);
  for (const s of partes) await new Promise(ok => { s.fluxo.once('close', ok); s.fluxo.end(s.ritmo.resto()); if (s.fluxo.destroyed) ok(); });
  if (apagar || !som || !comVoz) for (const s of partes.splice(0)) fs.rmSync(s.caminho, { force: true });
  await new Promise(ok => { fluxo.once('close', ok); fluxo.end(ritmo.resto()); if (fluxo.destroyed) ok(); });
  if (apagar) { fs.rmSync(caminho, { force: true }); return null; } // só o arquivo vazio que acabou de ser criado
  if (!som) return null;
  await faixaSom.consertar(caminho, som).catch(() => false); const tem = await faixaSom.temSom(caminho).catch(() => null);
  const pronto = partes.length > 0 && await faixaSom.organizar(caminho, partes.map(s => s.caminho)).catch(() => false);
  if (!pronto) await faixaSom.organizar(caminho).catch(() => {});
  for (const s of partes) if (pronto) fs.rmSync(s.caminho, { force: true }); else faixaSom.salvarParte(s.caminho); // sem espaço para juntar: ficam ao lado do vídeo
  return tem;
});
ipcMain.handle('estado', (_, on, minimizar) => {
  gravando = on; jogo.gravando(on);
  if (bloqueio !== null) { powerSaveBlocker.stop(bloqueio); bloqueio = null; }
  if (on) bloqueio = powerSaveBlocker.start('prevent-app-suspension');
  // Durante a gravação, o Windows atende o gravador antes dos programas comuns.
  for (const p of app.getAppMetrics()) try { os.setPriority(p.pid, on ? os.constants.priority.PRIORITY_ABOVE_NORMAL : os.constants.priority.PRIORITY_NORMAL); } catch {}
  auto?.priorizar(app.getAppMetrics().filter(p => p.type === 'GPU' || p.type === 'Browser').map(p => p.pid), on);
  if (process.platform === 'win32') janela.setOverlayIcon(on ? nativeImage.createFromPath(path.join(__dirname, 'gravando.png')) : null, on ? 'Gravando ou ao vivo' : '');
  if (on && minimizar) janela.minimize();
});
ipcMain.handle('fechar', () => { podeFechar = true; janela.close(); });
