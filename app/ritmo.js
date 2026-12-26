// Acerta o tempo dos quadros enquanto o MP4 é gravado, sem recomprimir nada.
// O navegador anota a hora em que cada quadro chegou; aqui eles voltam a ter intervalos iguais.
class Ritmo {
  constructor(fps) { this.fps = fps; this.sobra = Buffer.alloc(0); this.passar = 0; this.trilha = 0; this.passo = 0; this.ultimo = null; this.livre = false; }

  // Recebe um pedaço do arquivo e devolve o que já pode ir para o disco.
  processar(b) {
    if (this.livre) return b;
    const saida = [];
    b = this.sobra.length ? Buffer.concat([this.sobra, b]) : b; this.sobra = Buffer.alloc(0);
    while (b.length) {
      if (this.passar) { const n = Math.min(this.passar, b.length); saida.push(b.subarray(0, n)); this.passar -= n; b = b.subarray(n); continue; }
      if (b.length < 16) break;
      let n = b.readUInt32BE(0); if (n === 1) n = Number(b.readBigUInt64BE(8));
      const tipo = b.toString('latin1', 4, 8);
      if (n < 8 || !/^[a-z0-9 ]{4}$/i.test(tipo)) { this.livre = true; saida.push(b); return Buffer.concat(saida); } // não é MP4: não mexe
      if (tipo !== 'moov' && tipo !== 'moof') { this.passar = n; continue; }
      if (b.length < n) break;
      const bloco = Buffer.from(b.subarray(0, n)), copia = Buffer.from(bloco);
      try { tipo === 'moov' ? this.lerInicio(bloco) : this.acertar(bloco); saida.push(bloco); } catch { this.livre = true; saida.push(copia, b.subarray(n)); return Buffer.concat(saida); }
      b = b.subarray(n);
    }
    this.sobra = Buffer.from(b);
    return Buffer.concat(saida);
  }
  resto() { const r = this.sobra; this.sobra = Buffer.alloc(0); return r; }

  static *caixas(b, ini = 8, fim = b.length) {
    for (let a = ini; a + 8 <= fim;) { const n = b.readUInt32BE(a); if (n < 8 || a + n > fim) throw new Error('mp4'); yield [b.toString('latin1', a + 4, a + 8), b.subarray(a, a + n)]; a += n; }
  }
  static achar(b, ...nomes) { for (const nome of nomes) { b = [...Ritmo.caixas(b)].find(c => c[0] === nome)?.[1]; if (!b) return null; } return b; }

  lerInicio(moov) {
    for (const [t, trak] of Ritmo.caixas(moov)) {
      if (t !== 'trak' || Ritmo.achar(trak, 'mdia', 'hdlr').toString('latin1', 16, 20) !== 'vide') continue;
      const tkhd = Ritmo.achar(trak, 'tkhd'), mdhd = Ritmo.achar(trak, 'mdia', 'mdhd');
      this.trilha = tkhd.readUInt32BE(tkhd[8] ? 28 : 20);
      this.passo = Math.round(mdhd.readUInt32BE(mdhd[8] ? 28 : 20) / this.fps);
    }
  }
  proximo(t, inicioDoBloco) {
    if (this.ultimo === null) return t;
    const ideal = this.ultimo + this.passo, erro = t - ideal;
    if (erro > this.passo) return this.ultimo + Math.round((t - this.ultimo) / this.passo) * this.passo; // faltou quadro: deixa o espaço
    if (erro < -this.passo && !inicioDoBloco) return this.ultimo + Math.round(this.passo / 2); // sobrou quadro: alcança o som
    return ideal;
  }
  acertar(moof) {
    for (const [t, traf] of Ritmo.caixas(moof)) {
      if (t !== 'traf' || Ritmo.achar(traf, 'tfhd').readUInt32BE(12) !== this.trilha || !this.passo) continue;
      const truns = [...Ritmo.caixas(traf)].filter(c => c[0] === 'trun').map(c => c[1]), tfdt = Ritmo.achar(traf, 'tfdt');
      if (!tfdt || truns.length !== 1 || !(truns[0].readUInt32BE(8) & 0x100)) continue;
      const trun = truns[0], op = trun.readUInt32BE(8), n = trun.readUInt32BE(12);
      const inicio = 16 + (op & 1 ? 4 : 0) + (op & 4 ? 4 : 0), salto = 4 * [0x100, 0x200, 0x400, 0x800].filter(f => op & f).length;
      let real = tfdt[8] ? Number(tfdt.readBigUInt64BE(12)) : tfdt.readUInt32BE(12), antes = null;
      for (let i = 0; i < n; i++) {
        const p = inicio + i * salto, dur = trun.readUInt32BE(p), novo = this.proximo(real, i === 0);
        if (i === 0) tfdt[8] ? tfdt.writeBigUInt64BE(BigInt(novo), 12) : tfdt.writeUInt32BE(novo, 12);
        else trun.writeUInt32BE(novo - this.ultimo, antes);
        this.ultimo = novo; antes = p; real += dur;
      }
      if (antes !== null) trun.writeUInt32BE(this.passo, antes);
    }
  }
}
module.exports = Ritmo;
