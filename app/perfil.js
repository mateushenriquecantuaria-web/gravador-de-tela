// Decide como gravar cada jogo neste PC. Só contas: nada aqui mexe no Windows.
const ALTURAS = [1440, 1080, 900, 720];
const IGNORAR = /^(explorer|searchhost|shellexperiencehost|startmenuexperiencehost|applicationframehost|lockapp|dwm|textinputhost|gravadordetela|electron|steam|steamwebhelper|epicgameslauncher|chrome|msedge|firefox|opera|brave|vlc|wmplayer|obs64|discord|spotify|code|taskmgr|powerpnt|photos|whatsapp|mpc-hc64)(\.exe)?$/i;

// Do melhor para o mais leve, sem passar do que a pessoa escolheu nem do tamanho da tela.
function degraus({ maximo, fps, tela, integrada }) {
  const teto = Math.min(maximo || 1080, tela || 1080), l = ALTURAS.filter(a => a <= teto);
  if (!l.includes(teto) && teto >= 480) l.unshift(teto & ~1);
  const r = l.map(altura => ({ altura, fps: 30 }));
  if (fps === 60 && !integrada) r.unshift({ altura: l[0], fps: 60 });
  return r;
}
// Primeira escolha, antes de conhecer o jogo.
function inicial(d, pc) {
  if (!pc.integrada) return 0;
  const alvo = pc.memoria && pc.memoria < 1e9 || pc.ramLivre < 2.5e9 ? 900 : 1080;
  const i = d.findIndex(x => x.altura <= alvo); return i < 0 ? d.length - 1 : i;
}
const indice = (d, p) => { const i = d.findIndex(x => x.altura === p.altura && x.fps === p.fps); return i >= 0 ? i : Math.max(0, d.findIndex(x => x.altura <= p.altura)); };
const podeSerJogo = a => !!a && a.cheia && !!a.exe && !IGNORAR.test(a.exe);
const ehJogo = a => podeSerJogo(a) && a.gpuJogo >= 20;

const PARADA = .3; // abaixo disso, a tela está parada: menu, pausa ou carregamento

// Aprende com a gravação que terminou. "entregue" vai de 0 a 1: quanto do ritmo pedido chegou de verdade.
function aprender(perfil, d, m) {
  const p = { bons: 0, ...perfil }; let i = indice(d, p);
  if (!(m.segundos >= 20)) return p;
  p.entregue = +m.entregue.toFixed(2); p.gpu = Math.round(m.gpu);
  if (m.entregue < .85 && m.gpu >= 85) { p.falhou = d[i].altura * d[i].fps; i = Math.min(d.length - 1, i + 1); p.bons = 0; }
  else if (m.entregue >= .96 && m.gpu < 80) {
    // Só tenta subir depois de algumas gravações com folga, e demora mais para repetir o que já falhou.
    p.bons++; const acima = d[i - 1];
    if (acima && p.bons >= (acima.altura * acima.fps >= (p.falhou || Infinity) ? 6 : 2)) { i--; p.bons = 0; }
  } else p.bons = 0;
  return Object.assign(p, d[i]);
}
// Teste rápido: fica com a melhor imagem que chegou inteira, ou com a mais fluida.
function escolher(testes) {
  return testes.find(t => t.entregue >= .93) || testes.reduce((a, b) => b.entregue > a.entregue + .04 ? b : a);
}
// Durante a gravação: 0 = tudo normal, 3 = câmera no mínimo.
// Os dois primeiros níveis quase não aparecem no vídeo, por isso entram cedo, antes de a imagem engasgar. Com folga, volta.
class Alivio {
  constructor() { this.nivel = 0; this.cheia = 0; this.folga = 0; }
  // Devolve true quando o nível muda. Menu e tela parada (quase nenhuma imagem nova) não contam como engasgo.
  amostra(gpu, entregue) {
    const parada = entregue !== null && entregue < PARADA, falta = !parada && (entregue === null ? gpu >= 97 : entregue < .85);
    if (gpu < 80) { this.cheia = 0; if (this.nivel && ++this.folga >= (this.nivel === 3 ? 20 : 8)) { this.folga = 0; this.nivel--; return true; } return false; }
    this.folga = 0; if (parada) return false;
    const pede = this.nivel === 0 ? gpu >= 88 : this.nivel === 1 ? gpu >= 90 && (falta || gpu >= 94) : gpu >= 92 && falta;
    this.cheia = pede ? this.cheia + 1 : 0;
    if (this.nivel >= 3 || this.cheia < [2, 2, 5][this.nivel]) return false;
    this.cheia = 0; this.nivel++; return true;
  }
}
function resumo(m, pc) {
  const l = [];
  if (m.entregue < .85 && m.gpu >= 85) l.push(`Faltou placa de vídeo (${Math.round(m.gpu)}% em uso). No jogo, baixe as sombras e a resolução${m.altura > 720 ? '. A próxima gravação deste jogo já sai mais leve' : ''}.`);
  else if (m.entregue < .85) l.push('A tela chegou com menos quadros que o normal, mas a placa de vídeo tinha folga. O próprio jogo pode estar mais lento, ou o processador ocupado.');
  if (pc.ramLivre < 1.5e9) l.push('A memória RAM estava quase cheia. Feche o navegador antes de jogar.');
  return l;
}
module.exports = { degraus, inicial, indice, ehJogo, podeSerJogo, aprender, escolher, Alivio, PARADA, resumo };
