// Descobre se o som está saindo por fone ou por caixa. O Windows guarda o tipo de cada saída de som no registro.
const { execFile } = require('child_process');
const CHAVE = 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\MMDevices\\Audio\\Render';
const TIPO = { 1: 'caixa', 2: 'caixa', 3: 'fone', 5: 'fone', 6: 'fone', 8: 'caixa', 9: 'monitor' };
const PARECE_FONE = /fones?\b|headphone|headset|earphone|earbud|airpod|\bbuds\b|auscultador/i;
// O reg.exe escreve acentos em outro código, ou sem acento: na comparação, a letra estranha vale por qualquer uma.
const contem = (rotulo, nome) => new RegExp(nome.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[^\x20-\x7e]/g, '.{0,1}'), 'i').test(rotulo.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

const DOS = { 0xb5: 'Á', 0x90: 'É', 0xa0: 'á', 0x82: 'é', 0xa1: 'í', 0xa2: 'ó', 0xa3: 'ú', 0x83: 'â', 0x88: 'ê', 0x93: 'ô', 0xc6: 'ã', 0xe4: 'õ', 0x87: 'ç' };

// Lê a resposta do reg.exe e devolve as saídas ligadas agora: [{ nome, tipo }]
function lerSaidas(texto) {
  const l = {}; let id = '';
  for (const linha of texto.split(/\r?\n/)) {
    const k = /\\Render\\(\{[^\\]+\})(\\Properties)?\s*$/i.exec(linha); if (k) { id = k[1].toLowerCase(); l[id] ||= {}; continue; }
    if (/^HKEY_/i.test(linha)) { id = ''; continue; }
    const v = /^\s+(\S+)\s+REG_(\w+)\s+(.*?)\s*$/.exec(linha); if (!id || !v) continue; const n = v[1].toLowerCase(), d = l[id];
    if (n === 'devicestate') d.estado = parseInt(v[3], 16) & 15;
    else if (n === '{a45c254e-df1c-4efd-8020-67d146a850e0},2') d.parte = v[3];
    else if (n === '{b3f8fa53-0004-438e-9003-51a46e139bfc},6') d.aparelho = v[3];
    else if (n === '{1da5d803-d492-4edd-8c23-e0c0ffee7f0e},0') d.forma = parseInt(v[3], 16);
  }
  return Object.values(l).filter(d => d.estado === 1 && d.parte).map(d => { const nome = d.aparelho ? `${d.parte} (${d.aparelho})` : d.parte; return { nome, tipo: PARECE_FONE.test(nome) ? 'fone' : TIPO[d.forma] || '' }; });
}
// "rotulo" é o nome da saída padrão, como o navegador mostra: "Padrão - Alto-falantes (Realtek)".
function qual(saidas, rotulo) {
  const minha = saidas.filter(s => contem(rotulo, s.nome)).sort((a, b) => b.nome.length - a.nome.length)[0];
  const tipo = minha?.tipo || (PARECE_FONE.test(rotulo) ? 'fone' : ''), outro = tipo === 'fone' ? null : saidas.find(s => s !== minha && s.tipo === 'fone');
  return { tipo, outroFone: outro ? outro.nome.replace(/[^\x20-\x7e]/g, c => DOS[c.charCodeAt()] || '') : '' };
}
const perguntar = rotulo => new Promise(ok => {
  if (process.platform !== 'win32') return ok(qual([], rotulo));
  execFile('reg.exe', ['query', CHAVE, '/s'], { windowsHide: true, maxBuffer: 2e7, encoding: 'latin1', timeout: 8000 }, (_, saida) => { try { ok(qual(lerSaidas(saida || ''), rotulo)); } catch { ok(qual([], rotulo)); } });
});
module.exports = { perguntar, lerSaidas, qual };
