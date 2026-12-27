// Worker que monta o vídeo final: tela + câmera, deitado ou em pé.
// Caminho leve: cola a câmera direto nos dados da tela, usando só o processador.
// Assim a gravação não disputa a placa de vídeo com o jogo.
let mostrarCam = false, espera = false, relatar = null, mudarLugar = null, trocarTela = null, esperar = null;
onmessage = ({ data: o }) => {
  if (!o.saida) {
    if ('mostrarCam' in o) mostrarCam = o.mostrarCam;
    if ('atraso' in o && esperar) esperar(espera, o.atraso);
    if ('espera' in o && esperar) esperar(o.espera);
    if (o.tela && trocarTela) trocarTela(o.tela);
    if (o.lugar && mudarLugar) mudarLugar(o.lugar);
    if (o.relatorio && relatar) relatar();
    return;
  }
  const saida = o.saida.getWriter(), emPe = o.largura && o.largura < o.altura;
  let L = 0, A = 0, canvas = null, g = null, tela = null, cam = null, novaTela = false, novaCam = false;
  let pronto = null, estadoPronto = '', recorte = null, leveFalhou = false, inicio = 0, chegaram = 0, leves = 0, montados = 0;
  mostrarCam = !!o.cam && o.comCamera; espera = !!o.espera;
  // "Só o jogo": a imagem sai com um pequeno atraso, para dar tempo de esconder o Alt+Tab antes de ele aparecer.
  let atraso = o.atraso || 0, emFila = [], segurar = 0, aAvisar = 0;
  esperar = (v, novo = atraso) => {
    if (novo !== atraso) { atraso = novo; if (!atraso) { segurar = 0; soltarFila(); } }
    if (v) { segurar = 0; soltarFila(); } else if (espera) { aAvisar = 3; if (atraso) { soltarFila(); segurar = performance.now() + 250; } } // o Alt+Tab ainda está sumindo da tela
    espera = v;
  };
  const soltarFila = () => emFila.splice(0).forEach(x => x.f.close());
  const usar = f => { if (tela) tela.close(); tela = f; novaTela = true; };
  function avancar() {
    const agora = performance.now();
    while (emFila.length && (agora - emFila[0].t >= atraso || emFila.length > 5)) { usar(emFila.shift().f); if (segurar && agora > segurar) segurar = 0; }
    if (segurar && agora > segurar + 1200) segurar = 0; // tela parada não manda imagem nova
  }
  // Canto e tamanho da câmera podem mudar no meio da gravação.
  mudarLugar = l => { Object.assign(o, l); recorte = null; estadoPronto = ''; };

  function definirTamanho() {
    const f = o.tela ? tela : cam;
    L = o.largura; A = o.altura;
    // Sem tamanho fixo, ou live deitada com a tela já em 16:9: usa o tamanho da captura.
    if (o.tela && !emPe && (!L || (f.displayWidth <= L && Math.abs(f.displayWidth / f.displayHeight - 16 / 9) < .01))) { L = f.displayWidth & ~1; A = f.displayHeight & ~1; }
  }
  function lugarDaCamera() {
    const par = n => Math.round(n / 2) * 2;
    const w = par(L * o.tamanho * (o.redonda ? 9 / 16 * 1.4 : 1)), h = o.redonda ? w : par(w * 9 / 16);
    return { w, h, x: par(o.canto[1] === 'd' ? L * .98 - w : L * .02), y: par(o.canto[0] === 'b' ? A * .97 - h : A * .03), raio: o.redonda ? w / 2 : L * .008 };
  }
  // Encaixa a imagem na área: inteira, ou cortando as sobras para preencher.
  function encaixar(g, f, x, y, w, h, cortar) {
    const k = (cortar ? Math.max : Math.min)(w / f.displayWidth, h / f.displayHeight), l = f.displayWidth * k, a = f.displayHeight * k;
    if (cortar) { const sw = w / k, sh = h / k; g.drawImage(f, (f.displayWidth - sw) / 2, (f.displayHeight - sh) / 2, sw, sh, x, y, w, h); return; }
    if (l < w - 1 || a < h - 1) { g.fillStyle = '#000'; g.fillRect(x, y, w, h); }
    g.drawImage(f, x + (w - l) / 2, y + (h - a) / 2, l, a);
  }

  /* ---------- caminho leve ---------- */
  function prepararCamera(f) {
    const p = lugarDaCamera();
    if (!recorte) { const c = new OffscreenCanvas(p.w, p.h); recorte = { c, g: c.getContext('2d', { willReadFrequently: true }) }; }
    const q = recorte.g; q.clearRect(0, 0, p.w, p.h);
    q.save(); q.beginPath(); q.roundRect(0, 0, p.w, p.h, p.raio); q.clip(); encaixar(q, f, 0, 0, p.w, p.h, true); q.restore();
    return { ...p, rgba: q.getImageData(0, 0, p.w, p.h).data };
  }
  function colarYUV(b, plano, fmt, c, cs) {
    const s = c.rgba, [kr, kb] = cs.matrix === 'bt709' ? [.2126, .0722] : [.299, .114], kg = 1 - kr - kb;
    const ey = cs.fullRange ? 1 : 219 / 255, ec = cs.fullRange ? 1 : 224 / 255, oy = cs.fullRange ? 0 : 16;
    const nv = fmt === 'NV12', py = plano[0], pu = plano[1], pv = nv ? null : plano[2];
    for (let j = 0; j < c.h; j++) {
      let d = py.offset + (c.y + j) * py.stride + c.x, i = j * c.w * 4;
      for (let x = 0; x < c.w; x++, d++, i += 4) {
        const a = s[i + 3]; if (!a) continue;
        const y = oy + ey * (kr * s[i] + kg * s[i + 1] + kb * s[i + 2]);
        b[d] = a === 255 ? y + .5 : b[d] + (y - b[d]) * a / 255 + .5;
      }
    }
    const cu = ec * .5 / (1 - kb), cv = ec * .5 / (1 - kr);
    for (let j = 0; j < c.h; j += 2) for (let x = 0; x < c.w; x += 2) {
      let r = 0, v = 0, z = 0, a = 0;
      for (const i of [(j * c.w + x) * 4, (j * c.w + x + 1) * 4, ((j + 1) * c.w + x) * 4, ((j + 1) * c.w + x + 1) * 4]) { const t = s[i + 3]; r += s[i] * t; v += s[i + 1] * t; z += s[i + 2] * t; a += t; }
      if (!a) continue;
      r /= a; v /= a; z /= a; a /= 1020;
      const y = kr * r + kg * v + kb * z, U = 128 + (z - y) * cu, V = 128 + (r - y) * cv, lin = (c.y + j) / 2, col = (c.x + x) / 2;
      const iu = pu.offset + lin * pu.stride + col * (nv ? 2 : 1), iv = nv ? iu + 1 : pv.offset + lin * pv.stride + col;
      b[iu] = b[iu] + (U - b[iu]) * a + .5; b[iv] = b[iv] + (V - b[iv]) * a + .5;
    }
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
      if (cam && mostrarCam) {
        const c = prepararCamera(cam);
        if (f.format === 'I420' || f.format === 'NV12') colarYUV(pronto.b, plano, f.format, c, cs); else colarRGB(pronto.b, plano, f.format, c);
      }
      pronto.init = { format: f.format, codedWidth: f.visibleRect.width, codedHeight: f.visibleRect.height, layout: plano, colorSpace: cs.toJSON() };
      return pronto;
    } finally { f.close(); }
  }

  /* ---------- caminho completo: em pé, só câmera ou tela de espera ---------- */
  function montarCanvas() {
    if (!canvas) { canvas = new OffscreenCanvas(L, A); g = canvas.getContext('2d', { alpha: false }); }
    if (espera || segurar) {
      g.fillStyle = '#111827'; g.fillRect(0, 0, L, A); g.fillStyle = '#e5e7eb'; g.textAlign = 'center';
      g.font = `600 ${Math.round(Math.min(L, A) / 9)}px "Segoe UI",sans-serif`; g.fillText('Já volto', L / 2, A / 2);
    } else if (!o.tela) encaixar(g, cam, 0, 0, L, A, true);
    else if (emPe && cam && mostrarCam) {
      const c = Math.round(L * 9 / 16); // câmera em cima, tela embaixo
      encaixar(g, cam, 0, 0, L, c, true); encaixar(g, tela, 0, c, L, A - c, o.cortar);
    } else {
      encaixar(g, tela, 0, 0, L, A, emPe && o.cortar);
      if (cam && mostrarCam) {
        const p = lugarDaCamera();
        g.save(); g.beginPath(); g.roundRect(p.x, p.y, p.w, p.h, p.raio); g.clip(); encaixar(g, cam, p.x, p.y, p.w, p.h, true); g.restore();
      }
    }
  }

  async function quadro(timestamp) {
    avancar(); if (o.tela ? !tela : !cam) return;
    const coberta = espera || !!segurar;
    if (!L) definirTamanho();
    if (!inicio) inicio = performance.now();
    const estado = `${mostrarCam}|${coberta}`, mudou = novaTela || (novaCam && (mostrarCam || !o.tela)) || estado !== estadoPronto;
    const leve = o.tela && !emPe && !coberta && !leveFalhou && FORMATOS.includes(tela.format) && tela.visibleRect.width === L && tela.visibleRect.height === A;
    let f;
    if (leve) {
      try {
        if (mudou || !pronto?.init) { novaTela = novaCam = false; await montarLeve(); montados++; leves++; }
        f = new VideoFrame(pronto.b, { ...pronto.init, timestamp });
      } catch { leveFalhou = true; }
    }
    if (!f) {
      if (mudou || !canvas || leve) { novaTela = novaCam = false; if (pronto) pronto.init = null; montarCanvas(); montados++; }
      f = new VideoFrame(canvas, { timestamp });
    }
    estadoPronto = estado;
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
  relatar = () => postMessage({ relatorio: { fps: inicio ? chegaram * 1000 / (performance.now() - inicio) : 0, leve: leves / Math.max(1, montados) } });

  async function ler(stream, chegou, guardar) {
    const r = stream.getReader(); if (guardar) guardar(r);
    for (;;) { const { done, value } = await r.read(); if (done) return; chegou(value); }
  }
  // A tela pode ser trocada no meio: a última imagem fica até a nova chegar.
  let leitor = null;
  const lerTela = s => { let meu; ler(s, f => { if (leitor !== meu) return f.close(); if (inicio) chegaram++;
    const t = performance.now(); if (!atraso || !tela) usar(f); else if (t < segurar) f.close(); else emFila.push({ f, t }); }, r => { leitor = meu = r; }).catch(() => {}); };
  if (o.tela) lerTela(o.tela);
  trocarTela = s => { soltarFila(); leitor?.cancel().catch(() => {}); leveFalhou = false; lerTela(s); };
  if (o.cam) ler(o.cam, f => { if (cam) cam.close(); cam = f; novaCam = true; });
};
