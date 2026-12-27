const { contextBridge, ipcRenderer } = require('electron');
const chamar = nome => (...a) => ipcRenderer.invoke(nome, ...a);
contextBridge.exposeInMainWorld('pc', {
  inicio: chamar('inicio'), fontes: chamar('fontes'), usarFonte: chamar('usar-fonte'),
  escolherFundo: chamar('escolher-fundo'), escolherPasta: chamar('escolher-pasta'), abrirPasta: chamar('abrir-pasta'),
  criarArquivo: chamar('criar-arquivo'), escrever: chamar('escrever'), fecharArquivo: chamar('fechar-arquivo'),
  espacoLivre: chamar('espaco-livre'), estado: chamar('estado'), fechar: chamar('fechar'),
  plataformas: chamar('plataformas'), salvarPlataforma: chamar('salvar-plataforma'), paginaDaChave: chamar('pagina-da-chave'),
  vivoComecar: chamar('vivo-comecar'), vivoDados: chamar('vivo-dados'), vivoParar: chamar('vivo-parar'),
  atalhos: chamar('atalhos'), soltarAtalhos: chamar('soltar-atalhos'), mudarAtalho: chamar('mudar-atalho'), atalhosPadrao: chamar('atalhos-padrao'),
  avisar: chamar('avisar'), chat: chamar('chat'),
  aoMudarPrevia: f => ipcRenderer.on('previa', (_, v) => f(v)),
  aoVivo: f => ipcRenderer.on('vivo', (_, m) => f(m)),
  aoAgir: f => ipcRenderer.on('acao', (_, a) => f(a))
});
