const { contextBridge, ipcRenderer } = require('electron');
const chamar = nome => (...a) => ipcRenderer.invoke(nome, ...a);
contextBridge.exposeInMainWorld('pc', {
  inicio: chamar('inicio'), fontes: chamar('fontes'), usarFonte: chamar('usar-fonte'), abrirJanela: chamar('abrir-janela'),
  escolherFundo: chamar('escolher-fundo'), escolherPasta: chamar('escolher-pasta'), abrirPasta: chamar('abrir-pasta'),
  criarArquivo: chamar('criar-arquivo'), escrever: chamar('escrever'), escreverSom: chamar('escrever-som'), separarSons: chamar('separar-sons'), fecharArquivo: chamar('fechar-arquivo'),
  espacoLivre: chamar('espaco-livre'), estado: chamar('estado'), fechar: chamar('fechar'),
  plataformas: chamar('plataformas'), salvarPlataforma: chamar('salvar-plataforma'), paginaDaChave: chamar('pagina-da-chave'), criarPlataforma: chamar('criar-plataforma'), removerPlataforma: chamar('remover-plataforma'),
  vivoComecar: chamar('vivo-comecar'), vivoDados: chamar('vivo-dados'), vivoParar: chamar('vivo-parar'),
  atalhos: chamar('atalhos'), soltarAtalhos: chamar('soltar-atalhos'), mudarAtalho: chamar('mudar-atalho'), atalhosPadrao: chamar('atalhos-padrao'),
  celular: chamar('celular'), celularEstado: e => ipcRenderer.send('celular-estado', e),
  celularFoto: f => ipcRenderer.send('celular-foto', f),
  saidaSom: chamar('saida-som'),
  avisar: chamar('avisar'), chat: chamar('chat'), foto: chamar('foto'),
  preferencias: chamar('preferencias'), plano: chamar('plano'), vigiar: chamar('vigiar'), diretoComecar: chamar('direto-comecar'), diretoSomInicio: chamar('direto-som-inicio'), diretoSom: chamar('direto-som'),
  diretoEvento: chamar('direto-evento'), diretoPausar: chamar('direto-pausar'), diretoContinuar: chamar('direto-continuar'), diretoPararTela: chamar('direto-parar-tela'), diretoParar: chamar('direto-parar'),
  antigoComecar: chamar('antigo-comecar'), antigoMedida: chamar('antigo-medida'), antigoParar: chamar('antigo-parar'),
  procurarAtualizacao: chamar('atualizacao-procurar'), instalarAtualizacao: chamar('atualizacao-instalar'),
  montarAgora: chamar('montar-agora'), prepararYoutube: chamar('preparar-youtube'), fila: chamar('fila'), lerPc: chamar('pc'), provarPlaca: chamar('provar-placa'), jogos: chamar('jogos'), mudarJogo: chamar('mudar-jogo'),
  videos: chamar('videos'), miniatura: chamar('miniatura'), abrirVideo: chamar('abrir-video'), mostrarVideo: chamar('mostrar-video'), apagarVideo: chamar('apagar-video'),
  ouvir: (canal, f) => { if (['pc', 'jogo', 'fila', 'dizer', 'aliviar', 'prioridade', 'direto-caiu', 'frente', 'atualizacao', 'consertados', 'celular', 'celular-pedido', 'celular-previa'].includes(canal)) ipcRenderer.on(canal, (_, m) => f(m)); },
  aoMudarPrevia: f => ipcRenderer.on('previa', (_, v) => f(v)),
  aoVivo: f => ipcRenderer.on('vivo', (_, m) => f(m)),
  aoAgir: f => ipcRenderer.on('acao', (_, a) => f(a))
});
