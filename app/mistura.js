// Mistura a voz e o som do PC sem estourar. Roda no fio de som do navegador.
// 1. Descobre se o microfone está ouvindo o jogo pela caixa de som e, nesse caso, só o abre quando há voz.
// 2. Abaixa o jogo enquanto a pessoa fala.
// 3. Segura os picos antes do limite, olhando 5 ms à frente.
const PASSO = 480, JANELA = 1000, TETO = .89, ADIANTE = 240;
class Mistura {
  constructor() {
    this.mic = new Float32Array(JANELA); this.pc = new Float32Array(JANELA); this.i = 0; this.n = 0; this.somaM = this.somaP = 0;
    this.eco = false; this.ligacao = 0; this.vazao = 0; this.ruido = .001; this.voz = 0; this.fala = 0; this.falou = 0; this.calmo = 0; this.picos = 0;
    this.gMic = 1; this.gPc = 1; this.gLim = 1; this.abaixar = true; this.fone = false;
    this.fila = [new Float32Array(ADIANTE), new Float32Array(ADIANTE)]; this.pico = new Float32Array(ADIANTE); this.j = 0; this.maior = 0;
  }
  // Compara o volume dos dois ao longo do tempo: se o microfone sobe e desce junto com o jogo, é eco.
  conferirEco() {
    const q = Math.min(this.n, JANELA), L = x => Math.log(x + 3e-4); if (q < 500) return;
    const em = (v, k) => v[(this.i - 1 - k + JANELA * 2) % JANELA]; let melhor = 0;
    const m = [], p = []; for (let k = 0; k < q; k++) { m.push(L(em(this.mic, k))); p.push(L(em(this.pc, k))); }
    for (let a = 0; a <= 30; a += 2) {
      let sm = 0, sp = 0, mm = 0, pp = 0, mp = 0, c = q - a;
      for (let k = 0; k < c; k++) { const x = m[k], y = p[k + a]; sm += x; sp += y; mm += x * x; pp += y * y; mp += x * y; }
      const vm = mm / c - (sm / c) ** 2, vp = pp / c - (sp / c) ** 2; if (vm < .02 || vp < .05) continue;
      melhor = Math.max(melhor, (mp / c - sm * sp / c / c) / Math.sqrt(vm * vp));
    }
    this.ligacao = melhor;
    if (this.fone) { this.eco = false; this.calmo = 0; } // no fone, o que sobe junto com o jogo é a pessoa falando
    else if (melhor > .6) { this.eco = true; this.calmo = 0; } else if (melhor < .25 && ++this.calmo > 15) this.eco = false;
    const r = []; for (let k = 0; k + 12 < q; k += 3) { let t = 0; for (let a = 0; a <= 12; a++) t = Math.max(t, em(this.pc, k + a)); if (t > .01) r.push(em(this.mic, k) / t); }
    if (r.length > 40) { r.sort((a, b) => a - b); this.vazao = r[Math.floor(r.length * .6)]; }
  }
  passo() {
    const m = Math.sqrt(this.somaM / PASSO), p = Math.sqrt(this.somaP / PASSO); this.somaM = this.somaP = 0;
    this.mic[this.i] = m; this.pc[this.i] = p; this.i = (this.i + 1) % JANELA; this.n++;
    this.ruido = m < this.ruido ? this.ruido * .9 + m * .1 : Math.min(this.ruido * 1.0015 + 1e-7, .05);
    let perto = 0; for (let a = 1; a <= 25; a++) perto = Math.max(perto, this.pc[(this.i - a + JANELA) % JANELA]);
    const minimo = Math.max(.006, this.ruido * 4, this.eco ? perto * this.vazao * 2.2 : 0);
    this.voz = m > minimo ? Math.min(this.voz + 1, 12) : Math.max(this.voz - .5, 0);
    if (this.voz >= 4) this.fala = 45; else if (this.fala) this.fala--; // segura um pouco para não cortar o fim das palavras
    if (this.fala) this.falou++;
    if (this.n % 200 === 0) this.conferirEco();
  }
  // e: [micE, micD, pcE, pcD]; s: [saídaE, saídaD]
  processar(e, s) {
    const N = s[0].length;
    for (let k = 0; k < N; k++) {
      const m = (e[0][k] + e[1][k]) / 2, p = (e[2][k] + e[3][k]) / 2; this.somaM += m * m; this.somaP += p * p;
      if (++this.maior >= PASSO) { this.maior = 0; this.passo(); }
      const aMic = this.eco && !this.fala ? .03 : 1, aPc = this.abaixar && this.fala ? .5 : 1;
      this.gMic += (aMic - this.gMic) * (aMic > this.gMic ? .004 : .0004); this.gPc += (aPc - this.gPc) * (aPc < this.gPc ? .0003 : .00005);
      const E = e[0][k] * this.gMic + e[2][k] * this.gPc, D = e[1][k] * this.gMic + e[3][k] * this.gPc, j = this.j, sE = this.fila[0][j], sD = this.fila[1][j];
      this.fila[0][j] = E; this.fila[1][j] = D; this.pico[j] = Math.max(Math.abs(E), Math.abs(D)); this.j = (j + 1) % ADIANTE;
      const pede = this.pico[j] > TETO ? TETO / this.pico[j] : 1;
      if (pede < this.gLim && !(this.segura > 0 && pede >= this.alvo)) { this.alvo = Math.min(pede, this.segura > 0 ? this.alvo : 1); this.queda = (this.gLim - this.alvo) / (ADIANTE - 1); this.segura = ADIANTE * 2; this.picos++; }
      if (this.segura > 0) { this.segura--; this.gLim = Math.max(this.alvo, this.gLim - this.queda); if (pede <= this.alvo * 1.0001) this.segura = ADIANTE * 2; } else this.gLim += (1 - this.gLim) * .0002;
      s[0][k] = Math.max(-TETO, Math.min(TETO, sE * this.gLim)); s[1][k] = Math.max(-TETO, Math.min(TETO, sD * this.gLim));
    }
  }
}
if (typeof registerProcessor === 'function') {
  registerProcessor('mistura', class extends AudioWorkletProcessor {
    constructor() { super(); this.m = new Mistura(); this.vivo = true; this.v = 0; this.zero = new Float32Array(128); this.port.onmessage = e => { if (e.data === 'fim') this.vivo = false; else Object.assign(this.m, e.data); }; }
    process([mic, pc], [s]) {
      const z = this.zero; this.m.processar([mic[0] || z, mic[1] || mic[0] || z, pc[0] || z, pc[1] || pc[0] || z], s);
      if (++this.v % 375 === 0) this.port.postMessage({ eco: this.m.eco, ligacao: this.m.ligacao, vazao: this.m.vazao, falou: this.m.falou / 100, picos: this.m.picos });
      return this.vivo;
    }
  });
} else module.exports = Mistura;
