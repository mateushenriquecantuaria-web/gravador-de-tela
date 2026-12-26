// Worker que monta o vídeo final: tela + câmera, deitado ou em pé.
let mostrarCam = false, espera = false, montar = null;
onmessage = ({ data: o }) => {
  if (!o.saida) {
    if ('mostrarCam' in o) mostrarCam = o.mostrarCam;
    if ('espera' in o) espera = o.espera;
    if (montar) montar(); return;
  }
  const canvas = new OffscreenCanvas(o.largura || 2, o.altura || 2), g = canvas.getContext('2d', { alpha: false });
  const saida = o.saida.getWriter(), emPe = o.largura && o.largura < o.altura;
  let tela = null, cam = null, ultimo = 0;
  mostrarCam = !!o.cam && o.comCamera;
  // Encaixa a imagem na área: inteira, ou cortando as sobras para preencher.
  function encaixar(f, x, y, w, h, cortar) {
    const k = (cortar ? Math.max : Math.min)(w / f.displayWidth, h / f.displayHeight), l = f.displayWidth * k, a = f.displayHeight * k;
    if (cortar) { const sw = w / k, sh = h / k; g.drawImage(f, (f.displayWidth - sw) / 2, (f.displayHeight - sh) / 2, sw, sh, x, y, w, h); return; }
    if (l < w - 1 || a < h - 1) { g.fillStyle = '#000'; g.fillRect(x, y, w, h); }
    g.drawImage(f, x + (w - l) / 2, y + (h - a) / 2, l, a);
  }
  montar = () => {
    if (o.tela ? !tela : !cam) return;
    if (canvas.width === 2) { canvas.width = tela.displayWidth & ~1; canvas.height = tela.displayHeight & ~1; }
    const L = canvas.width, A = canvas.height;
    if (espera) {
      g.fillStyle = '#111827'; g.fillRect(0, 0, L, A); g.fillStyle = '#e5e7eb'; g.textAlign = 'center';
      g.font = `600 ${Math.round(Math.min(L, A) / 9)}px "Segoe UI",sans-serif`; g.fillText('Já volto', L / 2, A / 2);
    } else if (!o.tela) encaixar(cam, 0, 0, L, A, true);
    else if (emPe && cam && mostrarCam) {
      const c = Math.round(L * 9 / 16); // câmera em cima, tela embaixo
      encaixar(cam, 0, 0, L, c, true); encaixar(tela, 0, c, L, A - c, o.cortar);
    } else {
      encaixar(tela, 0, 0, L, A, emPe && o.cortar);
      if (cam && mostrarCam) {
        const w = L * o.tamanho * (o.redonda ? 9 / 16 * 1.4 : 1), h = o.redonda ? w : w * 9 / 16;
        const x = o.canto[1] === 'd' ? L * .98 - w : L * .02, y = o.canto[0] === 'b' ? A * .97 - h : A * .03;
        g.save(); g.beginPath(); g.roundRect(x, y, w, h, o.redonda ? w / 2 : L * .008); g.clip();
        encaixar(cam, x, y, w, h, true); g.restore();
      }
    }
    ultimo = performance.now();
    if (saida.desiredSize > 0) saida.write(new VideoFrame(canvas, { timestamp: Math.round(ultimo * 1000) })).catch(() => {});
  };
  async function ler(stream, chegou) {
    const r = stream.getReader();
    for (;;) { const { done, value } = await r.read(); if (done) return; chegou(value); }
  }
  if (o.tela) ler(o.tela, f => { if (tela) tela.close(); tela = f; montar(); });
  // Tela parada não gera quadros: nesse caso a câmera puxa o vídeo.
  if (o.cam) ler(o.cam, f => { if (cam) cam.close(); cam = f; if (!o.tela || performance.now() - ultimo > 40) montar(); });
  // Ao vivo não pode parar de enviar, senão a plataforma derruba a live.
  if (o.vivo) setInterval(() => { if (performance.now() - ultimo > 1500 / o.fps) montar(); }, 1000 / o.fps);
};
