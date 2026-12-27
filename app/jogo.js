// Coisas para usar durante o jogo: atalhos de teclado, avisos rápidos e chat por cima da tela.
const { BrowserWindow, globalShortcut, ipcMain, screen, session } = require('electron');

const PADRAO = { gravar: 'F7', pausar: 'F8', desligada: 'F9', normal: 'F10', efeito: 'F11', mic: 'F6', chat: 'F5', situacao: 'F4' };
for (const k in PADRAO) PADRAO[k] = 'Ctrl+Shift+' + PADRAO[k];
// Exige Ctrl ou Alt com outra tecla, ou uma tecla F sozinha, para não atrapalhar a digitação.
const VALIDO = /^(?:(?=.*(?:Ctrl|Alt)\+)(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Insert|Delete|Home|End|PageUp|PageDown|Up|Down|Left|Right)|(?:Shift\+)?F(?:[1-9]|1[013-9]|2[0-4]))$/;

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
  const atalhos = () => ({ ...PADRAO, ...config.atalhos });
  let ocupadas = [], toast = null, toastPronto = null, sumir = null, chat = null, chatUrl = '', opcoes = {};
  function registrar() {
    globalShortcut.unregisterAll(); ocupadas = [];
    for (const [a, t] of Object.entries(atalhos())) {
      if (!t) continue;
      try { if (!globalShortcut.register(t, () => agir(a))) ocupadas.push(t); } catch { ocupadas.push(t); }
    }
    return { atalhos: atalhos(), ocupadas };
  }
  registrar();
  ipcMain.handle('atalhos', () => ({ atalhos: atalhos(), ocupadas }));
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
  function arrumarChat() {
    if (!chat || chat.isDestroyed()) return;
    const a = screen.getPrimaryDisplay().workArea, l = Math.min(360, Math.round(a.width * .25)), h = Math.round(a.height * .55);
    chat.setBounds({ x: opcoes.lado === 'd' ? a.x + a.width - l - 16 : a.x + 16, y: a.y + Math.round(a.height * .12), width: l, height: h });
    chat.setOpacity(Math.min(1, Math.max(.3, +opcoes.opacidade || .8)));
    chat.setContentProtection(!opcoes.noVideo);
  }
  ipcMain.handle('chat', async (_, op, o) => {
    if (o) opcoes = o;
    if (op === 'arrumar') { arrumarChat(); return ''; }
    const aberto = chat && !chat.isDestroyed() && chat.isVisible();
    if (op === 'alternar' && aberto) { chat.hide(); return 'escondido'; }
    if (op === 'mexer' && aberto && chat.mexendo) { chat.hide(); return 'escondido'; }
    const url = enderecoDoChat(String(opcoes.link || '').trim());
    if (!url) return 'sem-link';
    if (!chat || chat.isDestroyed()) {
      chat = porCima({ backgroundColor: '#16191d', webPreferences: { partition: 'persist:chat', sandbox: true, contextIsolation: true, nodeIntegration: false } });
      chatUrl = '';
      chat.webContents.on('will-navigate', (e, para) => { if (new URL(para).hostname !== new URL(chatUrl).hostname) e.preventDefault(); });
    }
    // "Mexer" deixa clicar no chat, para aceitar avisos do site; no jogo os cliques passam direto.
    chat.mexendo = op === 'mexer'; chat.setIgnoreMouseEvents(!chat.mexendo); chat.setFocusable(chat.mexendo); chat.setAlwaysOnTop(true, 'screen-saver');
    arrumarChat(); chat.mexendo ? chat.show() : chat.showInactive();
    if (url !== chatUrl) {
      chatUrl = url;
      try { await chat.loadURL(url); } catch (e) { if (e.code !== 'ERR_ABORTED') { chatUrl = ''; if (!chat.isDestroyed()) chat.hide(); return 'sem-internet'; } }
    }
    return 'aberto';
  });
  janela.on('closed', () => { clearTimeout(sumir); for (const j of [toast, chat]) if (j && !j.isDestroyed()) j.destroy(); });
};
exports.enderecoDoChat = enderecoDoChat; exports.VALIDO = VALIDO;
