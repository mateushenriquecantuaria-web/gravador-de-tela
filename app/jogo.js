// Coisas para usar durante o jogo: atalhos de teclado, avisos rápidos e chat por cima da tela.
const { BrowserWindow, globalShortcut, ipcMain, screen, session, desktopCapturer } = require('electron'), os = require('os');

const PADRAO = { gravar: 'F7', pausar: 'F8', desligada: 'F9', normal: 'F10', efeito: 'F11', mic: 'F6', chat: 'F5', situacao: 'F4', canto: 'F3', camera: 'F2', somPc: 'F1' };
for (const k in PADRAO) PADRAO[k] = 'Ctrl+Shift+' + PADRAO[k];
PADRAO.tamanho = PADRAO.extras = '';
// Tecla sozinha ou combinação. Letra ou número sozinhos só ficam presos durante a gravação (veja "comum").
const VALIDO = /^(?:(?=.*(?:Ctrl|Alt)\+)(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1\d|2[0-4])|num(?:\d|add|sub|mult|div|dec)|Insert|Delete|Home|End|PageUp|PageDown|Up|Down|Left|Right)|(?:Shift\+)?(?:F(?:[1-9]|1[013-9]|2[0-4])|num(?:\d|add|sub|mult|div|dec)|Insert|Home|End|PageUp|PageDown)|[A-Z0-9])$/;
const comum = t => /^[A-Z0-9]$/.test(t);

// Aceita só os endereços de chat conhecidos.
function enderecoDoChat(texto) {
  let u; try { u = new URL(/^https?:/i.test(texto) ? texto : 'https://' + texto); } catch { return null; }
  const h = u.hostname.replace(/^(www|m)\./, ''), p = u.pathname.split('/').filter(Boolean);
  if (h === 'youtube.com' || h === 'youtu.be' || h === 'studio.youtube.com') {
    const id = h === 'youtu.be' ? p[0] : u.searchParams.get('v') || (['live', 'video'].includes(p[0]) ? p[1] : '');
    return /^[\w-]{11}$/.test(id || '') ? `https://www.youtube.com/live_chat?is_popout=1&v=${id}` : null;
  }
  const canal = p[0] === 'popout' || p[0] === 'u' ? p[1] : p[0];
  if (!/^[\w-]{2,40}$/.test(canal || '')) return null;
  if (h === 'twitch.tv') return `https://www.twitch.tv/popout/${canal}/chat?popout=&darkpopout`;
  if (h === 'kick.com') return `https://kick.com/popout/${canal}/chat`;
  return null;
}

exports.preparar = ({ janela, config, salvar }) => {
  const agir = a => { if (!janela.isDestroyed()) janela.webContents.send('acao', a); };
  // Um atalho novo do programa não toma a tecla que a pessoa já escolheu para outra coisa.
  const atalhos = () => {
    const meus = config.atalhos || {}, usadas = Object.values(meus);
    return { ...Object.fromEntries(Object.entries(PADRAO).map(([a, t]) => [a, usadas.includes(t) ? '' : t])), ...meus };
  };
  let gravando = false;
  let ocupadas = [], toast = null, toastPronto = null, sumir = null, chat = null, chatUrl = '', opcoes = {};
  function registrar() {
    globalShortcut.unregisterAll(); ocupadas = [];
    for (const [a, t] of Object.entries(atalhos())) {
      if (!t || (comum(t) && !gravando && a !== 'gravar')) continue;
      try { if (!globalShortcut.register(t, () => agir(a))) ocupadas.push(t); } catch { ocupadas.push(t); }
    }
    return { atalhos: atalhos(), ocupadas };
  }
  registrar();
  ipcMain.handle('atalhos', () => ({ atalhos: atalhos(), ocupadas }));
  exports.gravando = on => { gravando = on; registrar(); };
  ipcMain.handle('soltar-atalhos', () => globalShortcut.unregisterAll()); // enquanto escolhe uma tecla nova
  ipcMain.handle('mudar-atalho', (_, acao, tecla) => {
    if (Object.hasOwn(PADRAO, acao) && (tecla === '' || VALIDO.test(tecla))) {
      const novo = atalhos();
      for (const k in novo) if (tecla && novo[k] === tecla) novo[k] = ''; // a mesma tecla não fica em dois comandos
      novo[acao] = tecla; config.atalhos = novo; salvar();
    }
    return registrar();
  });
  ipcMain.handle('atalhos-padrao', () => { delete config.atalhos; salvar(); return registrar(); });

  // Janela que fica por cima do jogo sem receber cliques nem tirar o foco dele.
  const porCima = extra => {
    const j = new BrowserWindow({ show: false, frame: false, resizable: false, focusable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, ...extra });
    j.setAlwaysOnTop(true, 'screen-saver'); j.setIgnoreMouseEvents(true); j.setMenu(null);
    j.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    return j;
  };
  ipcMain.handle('avisar', async (_, texto, cor) => {
    const a = screen.getPrimaryDisplay().workArea;
    if (!toast || toast.isDestroyed()) {
      toast = porCima({ width: 520, height: 60, transparent: true });
      toast.setContentProtection(true); // o Windows deixa este aviso fora da gravação
      toastPronto = toast.loadURL('app://gravador/toast.html');
    }
    await toastPronto; if (toast.isDestroyed()) return;
    await toast.webContents.executeJavaScript(`mostrar(${JSON.stringify(String(texto).slice(0, 120))}, ${JSON.stringify(String(cor || ''))})`);
    toast.setBounds({ x: Math.round(a.x + (a.width - 520) / 2), y: a.y + 24, width: 520, height: 60 });
    toast.showInactive(); clearTimeout(sumir); sumir = setTimeout(() => { if (!toast.isDestroyed()) toast.hide(); }, 2600);
  });

  const s = session.fromPartition('persist:chat');
  s.setPermissionRequestHandler((_, __, ok) => ok(false)); s.setPermissionCheckHandler(() => false);
  s.on('will-download', e => e.preventDefault());
  // Deixa só as letras do chat, sobre um fundo escuro translúcido.
  const estilo = () => `html{background:rgba(8,10,14,${(1 - Math.min(1, Math.max(0, +opcoes.opacidade))).toFixed(2)})!important}
    body,body *:not(img):not(svg):not(svg *){background-color:transparent!important;background-image:none!important;border-color:transparent!important;box-shadow:none!important}
    body *:not([style*="color"]){color:#fff!important}
    body *{text-shadow:0 0 3px #000,0 1px 2px #000!important}
    #author-name{color:#8fc7ff!important}
    yt-live-chat-header-renderer,#input-panel,#ticker,.stream-chat-header,.chat-input,[data-a-target="chat-input"],#chatroom-footer{display:none!important}
    ::-webkit-scrollbar{display:none}`;
  let css = null;
  async function pintarChat() {
    if (!chat || chat.isDestroyed()) return;
    const w = chat.webContents; if (css) { const c = css; css = null; await w.removeInsertedCSS(c).catch(() => {}); }
    if (chat.isDestroyed()) return;
    // Para mexer (aceitar avisos do site), mostra a página normal.
    if (chat.mexendo || opcoes.estilo === 'pagina') { css = await w.insertCSS('html{background:#18181b}').catch(() => null); return; }
    css = await w.insertCSS(estilo(), { cssOrigin: 'user' }).catch(() => null);
  }
  function arrumarChat() {
    if (!chat || chat.isDestroyed()) return;
    const a = screen.getPrimaryDisplay().workArea, l = Math.min(360, Math.round(a.width * .25)), h = Math.round(a.height * .55);
    chat.setBounds({ x: opcoes.lado === 'd' ? a.x + a.width - l - 16 : a.x + 16, y: a.y + Math.round(a.height * .12), width: l, height: h });
    chat.setContentProtection(!opcoes.noVideo);
    return pintarChat();
  }
  // Confere de verdade se este Windows esconde a janela: mostra um quadradinho protegido e fotografa a tela.
  let some = null;
  async function ficaEscondido() {
    if (some !== null) return some;
    if (process.platform === 'win32' && +os.release().split('.')[2] < 19041) return some = false;
    const d = screen.getPrimaryDisplay(), m = porCima({ width: 48, height: 48, transparent: true });
    try {
      m.setContentProtection(true);
      await m.loadURL('data:text/html,<body style="margin:0;background:rgb(255,0,255)">');
      m.setBounds({ x: d.bounds.x + 8, y: d.bounds.y + 8, width: 48, height: 48 }); m.showInactive();
      await new Promise(ok => setTimeout(ok, 350));
      const tam = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
      const f = await Promise.race([desktopCapturer.getSources({ types: ['screen'], thumbnailSize: tam }), new Promise(ok => setTimeout(ok, 4000, []))]);
      const foto = (f.find(x => x.display_id === String(d.id)) || (f.length === 1 ? f[0] : null))?.thumbnail;
      if (!foto || foto.isEmpty()) return null;
      const t = foto.getSize(), k = t.width / d.size.width, p = foto.crop({ x: Math.round(32 * k), y: Math.round(32 * k), width: 1, height: 1 }).toBitmap();
      return some = !(p[0] > 200 && p[1] < 60 && p[2] > 200);
    } catch { return null; } finally { if (!m.isDestroyed()) m.destroy(); }
  }
  ipcMain.handle('chat', async (_, op, o) => {
    if (o) opcoes = o;
    if (op === 'arrumar') { await arrumarChat(); return ''; }
    if (op === 'esconder') { if (chat && !chat.isDestroyed()) chat.hide(); return ''; }
    const aberto = chat && !chat.isDestroyed() && chat.isVisible();
    if (op === 'alternar' && aberto && !chat.mexendo) { chat.hide(); return 'escondido'; }
    if (op === 'mexer' && aberto && chat.mexendo) { chat.hide(); return 'escondido'; }
    const url = enderecoDoChat(String(opcoes.link || '').trim());
    if (!url) return 'sem-link';
    // Se não der para esconder, não abre: quem assiste veria o chat.
    const escondido = opcoes.noVideo ? true : await ficaEscondido();
    if (escondido === false) return 'aparece';
    if (!chat || chat.isDestroyed()) {
      chat = porCima({ transparent: true, webPreferences: { partition: 'persist:chat', sandbox: true, contextIsolation: true, nodeIntegration: false } });
      chatUrl = ''; css = null;
      chat.webContents.on('will-navigate', (e, para) => { if (new URL(para).hostname !== new URL(chatUrl).hostname) e.preventDefault(); });
      chat.webContents.on('dom-ready', () => { css = null; pintarChat(); });
    }
    chat.mexendo = op === 'mexer'; chat.setIgnoreMouseEvents(!chat.mexendo); chat.setFocusable(chat.mexendo); chat.setAlwaysOnTop(true, 'screen-saver');
    await arrumarChat(); if (chat.isDestroyed()) return '';
    chat.mexendo ? chat.show() : chat.showInactive();
    if (url !== chatUrl) {
      chatUrl = url;
      try { await chat.loadURL(url); } catch (e) { if (e.code !== 'ERR_ABORTED') { chatUrl = ''; if (!chat.isDestroyed()) chat.hide(); return 'sem-internet'; } }
    }
    return escondido === null ? 'nao-conferi' : 'aberto';
  });
  janela.on('closed', () => { clearTimeout(sumir); for (const j of [toast, chat]) if (j && !j.isDestroyed()) j.destroy(); });
};
exports.gravando = () => {};
exports.enderecoDoChat = enderecoDoChat; exports.VALIDO = VALIDO;
