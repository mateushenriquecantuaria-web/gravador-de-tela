// Worker que monta o vídeo final: tela + câmera, deitado ou em pé.
// Caminho leve: cola a câmera direto nos dados da tela, usando só o processador.
// Assim a gravação não disputa a placa de vídeo com o jogo.
let pedeFoto = false, extrasVisiveis = true, porExtra = null, mostrarCam = false, espera = false, relatar = null, mudarLugar = null, trocarTela = null, esperar = null;
onmessage = ({ data: o }) => {
  if (!o.saida) {
    if ('mostrarCam' in o) mostrarCam = o.mostrarCam;
    if ('atraso' in o && esperar) esperar(espera, o.atraso);
    if ('espera' in o && esperar) esperar(o.espera);
    if (o.tela && trocarTela) trocarTela(o.tela);
    if (o.lugar && mudarLugar) mudarLugar(o.lugar);
    if (o.relatorio && relatar) relatar();
    if (o.foto) pedeFoto = true;
    if ('extrasVisiveis' in o) extrasVisiveis = o.extrasVisiveis;
    if (porExtra && (o.extra || 'soltarExtra' in o)) porExtra(o);
    return;
  }
  const saida = o.saida.getWriter(), emPe = o.largura && o.largura < o.altura;
  let L = 0, A = 0, canvas = null, g = null, tela = null, cam = null, novaTela = false, novaCam = false;
  let pronto = null, estadoPronto = '', leveFalhou = false, inicio = 0, chegaram = 0, leves = 0, montados = 0;
  // Cada câmera guarda a própria imagem já recortada e convertida. A primeira é a principal.
  const principal = { mudou: false, recorte: null, pronta: null }, extras = [];
  const naTela = () => { const l = cam && mostrarCam && o.tela && !emPe ? [principal] : []; return extrasVisiveis ? l.concat(extras.filter(e => e?.f)) : l; };
  mostrarCam = !!o.cam && o.comCamera; espera = !!o.espera;
  // "Só o jogo": a imagem sai com um pequeno atraso, para dar tempo de esconder o Alt+Tab antes de ele aparecer.
  const folga = 1050 / o.fps; let atraso = o.atraso || 0, emFila = [], segurar = 0, aAvisar = 0;
  esperar = (v, novo = atraso) => {
    if (novo !== atraso) { atraso = novo; if (!atraso) { segurar = 0; soltarFila(); } }
    if (v) { segurar = 0; soltarFila(); } else if (espera) { aAvisar = 3; if (atraso) { soltarFila(); segurar = performance.now() + 250; } } // o Alt+Tab ainda está sumindo da tela
    espera = v;
  };
  const soltarFila = () => emFila.splice(0).forEach(x => x.f.close());
  const usar = f => { if (tela) tela.close(); tela = f; novaTela = true; };
  function avancar() {
    const agora = performance.now();
    // Uma imagem por quadro do vídeo. A folga de um quadro para cada lado absorve a diferença de compasso entre o jogo e o vídeo.
    while (emFila.length > 1 && (agora - emFila[0].t > atraso + folga || emFila.length > 12)) emFila.shift().f.close();
    if (emFila.length && agora - emFila[0].t >= atraso - folga) { usar(emFila.shift().f); if (segurar && agora > segurar) segurar = 0; }
    if (segurar && agora > segurar + 1200) segurar = 0; // tela parada não manda imagem nova
  }
  // Canto e tamanho da câmera podem mudar no meio da gravação.
  mudarLugar = l => { Object.assign(o, l); estadoPronto = ''; for (const c of [principal, ...extras]) if (c) c.recorte = null; };

  function definirTamanho() {
    const f = o.tela ? tela : cam;
    L = o.largura; A = o.altura; if (!o.tela && !L) { L = f.displayWidth & ~1; A = f.displayHeight & ~1; }
    // Sem tamanho fixo, ou live deitada com a tela já em 16:9: usa o tamanho da captura.
    if (o.tela && !emPe && (!L || (f.displayWidth <= L && Math.abs(f.displayWidth / f.displayHeight - 16 / 9) < .01))) { L = f.displayWidth & ~1; A = f.displayHeight & ~1; }
  }
  // Câmeras no mesmo canto são empilhadas. Na live em pé, as extras ficam na parte da tela, abaixo da câmera principal.
  function lugares(l) {
    const par = n => Math.round(n / 2) * 2, usados = {}, topo = emPe && o.tela && cam && mostrarCam ? L * 9 / 16 : 0, alto = A - topo;
    return l.map(c => {
      const q = c === principal ? o : c, redonda = c === principal && o.redonda;
      const w = par(L * q.tamanho * (redonda ? 9 / 16 * 1.4 : 1) * (emPe ? 1.6 : 1)), h = redonda ? w : par(w * 9 / 16), ja = usados[q.canto] || 0; usados[q.canto] = ja + h + A * .02;
      return { w, h, x: par(q.canto[1] === 'd' ? L * .98 - w : L * .02), y: par(Math.max(0, topo + (q.canto[0] === 'b' ? alto * .97 - h - ja : alto * .03 + ja))), raio: redonda ? w / 2 : L * .008 };
    });
  }
  // Encaixa a imagem na área: inteira, ou cortando as sobras para preencher.
  function encaixar(g, f, x, y, w, h, cortar) {
    const k = (cortar ? Math.max : Math.min)(w / f.displayWidth, h / f.displayHeight), l = f.displayWidth * k, a = f.displayHeight * k;
    if (cortar) { const sw = w / k, sh = h / k; g.drawImage(f, (f.displayWidth - sw) / 2, (f.displayHeight - sh) / 2, sw, sh, x, y, w, h); return; }
    if (l < w - 1 || a < h - 1) { g.fillStyle = '#000'; g.fillRect(x, y, w, h); }
    g.drawImage(f, x + (w - l) / 2, y + (h - a) / 2, l, a);
  }

  /* ---------- caminho leve ---------- */
  function prepararCamera(c, f, p) {
    if (c.recorte?.width !== p.w || c.recorte.height !== p.h) { c.recorte = new OffscreenCanvas(p.w, p.h); c.g = c.recorte.getContext('2d', { willReadFrequently: true }); }
    const q = c.g; q.clearRect(0, 0, p.w, p.h);
    q.save(); q.beginPath(); q.roundRect(0, 0, p.w, p.h, p.raio); q.clip(); encaixar(q, f, 0, 0, p.w, p.h, true); q.restore();
    return { ...p, rgba: q.getImageData(0, 0, p.w, p.h).data };
  }
  // Converte a câmera uma vez por imagem nova dela. A tela muda mais vezes e reaproveita o resultado.
  function converterYUV(c, fmt, cs) {
    const s = c.rgba, [kr, kb] = cs.matrix === 'bt709' ? [.2126, .0722] : [.299, .114], kg = 1 - kr - kb;
    const ey = cs.fullRange ? 1 : 219 / 255, ec = cs.fullRange ? 1 : 224 / 255, oy = cs.fullRange ? 0 : 16;
    const w2 = c.w / 2, h2 = c.h / 2, y = new Uint8Array(c.w * c.h), a = new Uint8Array(c.w * c.h), u = new Uint8Array(w2 * h2), v = new Uint8Array(w2 * h2), a2 = new Uint8Array(w2 * h2);
    for (let n = 0, i = 0; n < y.length; n++, i += 4) { a[n] = s[i + 3]; if (a[n]) y[n] = oy + ey * (kr * s[i] + kg * s[i + 1] + kb * s[i + 2]) + .5; }
    const cu = ec * .5 / (1 - kb), cv = ec * .5 / (1 - kr);
    for (let j = 0, n = 0; j < c.h; j += 2) for (let x = 0; x < c.w; x += 2, n++) {
      let r = 0, g = 0, z = 0, t = 0;
      for (const i of [(j * c.w + x) * 4, (j * c.w + x + 1) * 4, ((j + 1) * c.w + x) * 4, ((j + 1) * c.w + x + 1) * 4]) { const q = s[i + 3]; r += s[i] * q; g += s[i + 1] * q; z += s[i + 2] * q; t += q; }
      if (!t) continue;
      r /= t; g /= t; z /= t; const l = kr * r + kg * g + kb * z; u[n] = 128 + (z - l) * cu + .5; v[n] = 128 + (r - l) * cv + .5; a2[n] = t / 4;
    }
    if (fmt !== 'NV12') return [camada(y, a, c.w, c.h, 1), camada(u, a2, w2, h2, 2), camada(v, a2, w2, h2, 2)];
    const uv = new Uint8Array(c.w * h2), auv = new Uint8Array(c.w * h2);
    for (let n = 0; n < u.length; n++) { uv[2 * n] = u[n]; uv[2 * n + 1] = v[n]; auv[2 * n] = auv[2 * n + 1] = a2[n]; }
    return [camada(y, a, c.w, c.h, 1), camada(uv, auv, c.w, h2, 1, 2)];
  }
  // Em cada linha, só as pontas arredondadas precisam de conta. O miolo é copiado de uma vez.
  function camada(cor, a, w, h, dx, dy = dx) {
    const miolo = new Uint32Array(h * 2);
    for (let j = 0; j < h; j++) { let i = 0, f = w; while (i < w && a[j * w + i] < 255) i++; while (f > i && a[j * w + f - 1] < 255) f--; miolo[2 * j] = i; miolo[2 * j + 1] = f; }
    return { cor, a, w, h, dx, dy, miolo };
  }
  function colarYUV(b, plano, c) {
    c.camadas.forEach(({ cor, a, w, h, dx, dy, miolo }, p) => {
      for (let j = 0; j < h; j++) {
        const d = plano[p].offset + (c.y / dy + j) * plano[p].stride + c.x / dx, o = j * w, i = miolo[2 * j], f = miolo[2 * j + 1];
        const misturar = (x, fim) => { for (; x < fim; x++) { const t = a[o + x]; if (t) b[d + x] = b[d + x] + (cor[o + x] - b[d + x]) * t / 255 + .5; } };
        misturar(0, i); if (f > i) b.set(cor.subarray(o + i, o + f), d + i); misturar(f, w);
      }
    });
  }
  function colarRGB(b, plano, fmt, c) {
    const s = c.rgba, bgr = fmt[0] === 'B', p = plano[0];
    for (let j = 0; j < c.h; j++) for (let x = 0; x < c.w; x++) {
      const i = (j * c.w + x) * 4, d = p.offset + (c.y + j) * p.stride + (c.x + x) * 4, a = s[i + 3] / 255; if (!a) continue;
      for (let k = 0; k < 3; k++) { const n = d + (bgr ? 2 - k : k); b[n] = b[n] + (s[i + k] - b[n]) * a + .5; }
    }
  }
  const FORMATOS = ['I420', 'NV12', 'BGRA', 'BGRX', 'RGBA', 'RGBX'];
  async function montarLeve() {
    const f = tela.clone();
    try {
      const n = f.allocationSize();
      if (!pronto || pronto.b.length !== n) pronto = { b: new Uint8Array(n) };
      const plano = await f.copyTo(pronto.b), cs = f.colorSpace;
      const l = naTela(), onde = lugares(l), yuv = f.format === 'I420' || f.format === 'NV12';
      l.forEach((c, i) => {
        const p = onde[i], chave = `${f.format}|${cs.matrix}|${cs.fullRange}|${p.x}|${p.y}|${p.w}|${p.h}`;
        if (c.mudou || !c.recorte || c.pronta?.chave !== chave) { c.pronta = prepararCamera(c, c === principal ? cam : c.f, p); c.pronta.chave = chave; if (yuv) c.pronta.camadas = converterYUV(c.pronta, f.format, cs); c.mudou = false; }
        if (yuv) colarYUV(pronto.b, plano, c.pronta); else colarRGB(pronto.b, plano, f.format, c.pronta);
      });
      pronto.init = { format: f.format, codedWidth: f.visibleRect.width, codedHeight: f.visibleRect.height, layout: plano, colorSpace: cs.toJSON() };
      return pronto;
    } finally { f.close(); }
  }

  /* ---------- caminho completo: em pé, só câmera ou tela de espera ---------- */
  function montarCanvas() {
    if (!canvas) { canvas = new OffscreenCanvas(L, A); g = canvas.getContext('2d', { alpha: false }); }
    if (espera || segurar) {
      g.fillStyle = '#111827'; g.fillRect(0, 0, L, A); g.fillStyle = '#e5e7eb'; g.textAlign = 'center';
      g.font = `600 ${Math.round(Math.min(L, A) / 9)}px "Segoe UI",sans-serif`; g.fillText('Já volto', L / 2, A / 2); return;
    }
    if (!o.tela) encaixar(g, cam, 0, 0, L, A, true);
    else if (emPe && cam && mostrarCam) {
      const c = Math.round(L * 9 / 16); // câmera em cima, tela embaixo
      encaixar(g, cam, 0, 0, L, c, true); encaixar(g, tela, 0, c, L, A - c, o.cortar);
    } else encaixar(g, tela, 0, 0, L, A, emPe && o.cortar);
    const l = naTela(), onde = lugares(l);
    l.forEach((c, i) => { const p = onde[i]; g.save(); g.beginPath(); g.roundRect(p.x, p.y, p.w, p.h, p.raio); g.clip(); encaixar(g, c === principal ? cam : c.f, p.x, p.y, p.w, p.h, true); g.restore(); });
  }

  /* ---------- prévia no celular: a imagem pronta, pequena, tirada da memória ---------- */
  let mini = null, gm = null, dadosMini = null;
  function mandarFoto(daMemoria) {
    const k = Math.min(1, 480 / Math.max(L, A)), l = Math.round(L * k), a = Math.round(A * k);
    if (mini?.width !== l || mini.height !== a) { mini = new OffscreenCanvas(l, a); gm = mini.getContext('2d', { alpha: false, willReadFrequently: true }); dadosMini = gm.createImageData(l, a); }
    if (daMemoria) { reduzir(dadosMini.data, l, a); gm.putImageData(dadosMini, 0, 0); } else gm.drawImage(canvas, 0, 0, l, a);
    mini.convertToBlob({ type: 'image/jpeg', quality: .65 }).then(b => b.arrayBuffer()).then(b => postMessage({ foto: b }, [b]), () => postMessage({ foto: null }));
  }
  // Cada ponto da prévia é a média de quatro pontos do vídeo.
  function reduzir(d, l, a) {
    const b = pronto.b, { format: fmt, layout: p, colorSpace: cs } = pronto.init, p0 = p[0], yuv = fmt === 'I420' || fmt === 'NV12', passoX = L / l, passoY = A / a, mx = passoX >> 1, my = passoY >> 1;
    const [kr, kb] = cs.matrix === 'bt709' ? [.2126, .0722] : [.299, .114], kg = 1 - kr - kb, ey = cs.fullRange ? 1 : 255 / 219, ec = cs.fullRange ? 1 : 255 / 224, oy = cs.fullRange ? 0 : 16;
    const rv = 2 * (1 - kr) * ec, bu = 2 * (1 - kb) * ec, gu = bu * kb / kg, gv = rv * kr / kg, r = fmt[0] === 'B' ? 2 : 0;
    for (let j = 0, n = 0; j < a; j++) {
      const y = j * passoY | 0, l0 = p0.offset + y * p0.stride, l1 = l0 + my * p0.stride;
      for (let i = 0; i < l; i++, n += 4) {
        const x = i * passoX | 0;
        if (yuv) {
          const v0 = ((b[l0 + x] + b[l0 + x + mx] + b[l1 + x] + b[l1 + x + mx]) / 4 - oy) * ey, c = (y >> 1) * p[1].stride + p[1].offset; let u, v;
          if (fmt === 'NV12') { const q = c + (x >> 1) * 2; u = b[q]; v = b[q + 1]; } else { u = b[c + (x >> 1)]; v = b[p[2].offset + (y >> 1) * p[2].stride + (x >> 1)]; }
          u -= 128; v -= 128; d[n] = v0 + rv * v; d[n + 1] = v0 - gu * u - gv * v; d[n + 2] = v0 + bu * u;
        } else { const q0 = l0 + x * 4, q1 = l1 + x * 4, m = mx * 4, s = c => (b[q0 + c] + b[q0 + m + c] + b[q1 + c] + b[q1 + m + c]) / 4; d[n] = s(r); d[n + 1] = s(1); d[n + 2] = s(2 - r); }
        d[n + 3] = 255;
      }
    }
  }

  async function quadro(timestamp) {
    avancar(); if (o.tela ? !tela : !cam) return;
    const coberta = espera || !!segurar;
    if (!L) definirTamanho();
    if (!inicio) inicio = performance.now();
    const estado = `${mostrarCam}|${coberta}|${naTela().length}`, mudou = novaTela || novaCam || estado !== estadoPronto;
    const leve = o.tela && !emPe && !coberta && !leveFalhou && FORMATOS.includes(tela.format) && tela.visibleRect.width === L && tela.visibleRect.height === A;
    let f, daMemoria = false;
    if (leve) {
      try {
        if (mudou || !pronto?.init) { novaTela = novaCam = false; await montarLeve(); montados++; leves++; }
        f = new VideoFrame(pronto.b, { ...pronto.init, timestamp }); daMemoria = true;
      } catch { leveFalhou = true; }
    }
    if (!f) {
      if (mudou || !canvas || leve) { novaTela = novaCam = false; if (pronto) pronto.init = null; montarCanvas(); montados++; }
      f = new VideoFrame(canvas, { timestamp });
    }
    estadoPronto = estado;
    if (pedeFoto) { pedeFoto = false; try { mandarFoto(daMemoria); } catch { postMessage({ foto: null }); } }
    if (saida.desiredSize > 0) saida.write(f).catch(() => {}); else f.close();
    if (!coberta && aAvisar && !--aAvisar) postMessage({ aberta: true });
  }
  // Ritmo constante: um quadro a cada intervalo exato, sem engasgo.
  (async () => {
    const passo = 1000 / o.fps, base = performance.now();
    for (let n = 0; ;) {
      const agora = performance.now(), atual = Math.floor((agora - base) / passo);
      if (atual >= n) { n = atual + 1; await quadro(Math.round((base + atual * passo) * 1000)); }
      await new Promise(ok => setTimeout(ok, Math.max(0, base + n * passo - performance.now())));
    }
  })();
  // Conta segundo a segundo. Menu e tela parada ficam fora da média, para não parecer engasgo.
  const segundos = [];
  function contar() { if (inicio) { chegaram++; const s = Math.floor((performance.now() - inicio) / 1000); segundos[s] = (segundos[s] || 0) + 1; } }
  function media(l) { const v = Array.from(l, x => x || 0), a = v.filter(x => x >= o.fps * .3); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : v.length ? v.reduce((x, y) => x + y, 0) / v.length : 0; }
  const cheios = () => { const n = Math.floor((performance.now() - inicio) / 1000), l = []; for (let i = 0; i < n; i++) l.push(segundos[i] || 0); return l; };
  relatar = () => postMessage({ relatorio: { fps: !inicio ? 0 : media(cheios()) || chegaram * 1000 / (performance.now() - inicio), agora: inicio ? media(cheios().slice(-2)) : 0, leve: leves / Math.max(1, montados) } });

  async function ler(stream, chegou, guardar) {
    const r = stream.getReader(); if (guardar) guardar(r);
    for (;;) { const { done, value } = await r.read(); if (done) return; await chegou(value); }
  }
  // A tela pode ser trocada no meio: a última imagem fica até a nova chegar.
  let leitor = null;
  // A captura tem poucas vagas para imagens. Se a fila do atraso segurasse as originais, ela pararia de mandar novas:
  // por isso guarda uma cópia e devolve a vaga na hora.
  let livre = null, ultima = null;
  // A captura também repete imagens iguais. Elas tomariam na fila o lugar das novas.
  function repetida(b) {
    if (!ultima || ultima.byteLength !== b.byteLength) return false;
    const n = b.byteLength >> 2, x = new Uint32Array(b, 0, n), y = new Uint32Array(ultima, 0, n); for (let i = 0; i < n; i++) if (x[i] !== y[i]) return false; return true;
  }
  async function copiar(f) {
    try {
      if (!FORMATOS.includes(f.format)) throw 0;
      const n = f.allocationSize(); let b = livre; livre = null; if (b?.byteLength !== n) b = new ArrayBuffer(n);
      const layout = await f.copyTo(b); if (repetida(b)) { livre = b; return null; }
      const c = new VideoFrame(b, { format: f.format, codedWidth: f.visibleRect.width, codedHeight: f.visibleRect.height, displayWidth: f.displayWidth, displayHeight: f.displayHeight, layout, colorSpace: f.colorSpace.toJSON(), timestamp: f.timestamp });
      livre = ultima; ultima = b; return c;
    } catch { return null; } finally { f.close(); }
  }
  const lerTela = s => { let meu; ler(s, async f => { if (leitor !== meu) return f.close();
    const t = performance.now(); if (!atraso || !tela) { contar(); return usar(f); } if (t < segurar) { ultima = null; return f.close(); }
    const c = await copiar(f); if (!c) return; contar(); if (leitor !== meu || !atraso) return c.close(); emFila.push({ f: c, t }); }, r => { leitor = meu = r; }).catch(() => {}); };
  if (o.tela) lerTela(o.tela);
  trocarTela = s => { soltarFila(); leitor?.cancel().catch(() => {}); leveFalhou = false; lerTela(s); };
  if (o.cam) ler(o.cam, f => { if (cam) cam.close(); cam = f; principal.mudou = true; if (mostrarCam || !o.tela) novaCam = true; });
  porExtra = ({ extra: x, soltarExtra: i }) => {
    if (!x) { extras[i]?.f?.close(); extras[i] = null; novaCam = true; return; }
    const e = extras[x.i] = { canto: x.canto, tamanho: x.tamanho, f: null, mudou: false, recorte: null, pronta: null };
    ler(x.stream, f => { if (extras[x.i] !== e) return f.close(); e.f?.close(); e.f = f; e.mudou = true; if (extrasVisiveis) novaCam = true; }).catch(() => {});
  };
};
