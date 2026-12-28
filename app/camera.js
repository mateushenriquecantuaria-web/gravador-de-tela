// Worker da câmera: recorta a pessoa, troca o fundo e devolve o vídeo pronto.
// Fica fora da janela para não travar os botões.
// No modo leve, tudo é feito no processador: o vídeo integrado fica inteiro para o jogo.
import { FilesetResolver, ImageSegmenter } from './ia/vision_bundle.mjs';

let L = 1280, A = 720, leve = false, par = 0, fixo = false, alivio = 0, vezQuadro = 0, vezFundo = 0;
const ML = 256, MA = 144;
const tela = new OffscreenCanvas(L, A);
const gl = tela.getContext('webgl2', { alpha: false, antialias: false });
const mini = new OffscreenCanvas(ML, MA), gm = mini.getContext('2d', { willReadFrequently: true });
const fundo = new OffscreenCanvas(L, A), gFundo = fundo.getContext('2d', { alpha: false }); let noPcAntes = false;
// Montagem no processador. As telas pequenas guardam a máscara e o fundo desfocado; o navegador amplia as duas com suavidade.
const NO_PC = { willReadFrequently: true };
const junto = new OffscreenCanvas(640, 360), gj = junto.getContext('2d', NO_PC);
const molde = new OffscreenCanvas(ML, MA), gd = molde.getContext('2d', NO_PC), pontos = new ImageData(ML, MA);
const nevoa = new OffscreenCanvas(ML, MA), gn = nevoa.getContext('2d', NO_PC), atras = new OffscreenCanvas(640, 360), ga = atras.getContext('2d', NO_PC);
let fundoAtual = nevoa;
const noPc = () => leve && modo === 'efeito' && cfg.recorte === 'ia';
const pausada = new OffscreenCanvas(L, A), gp = pausada.getContext('2d', { alpha: false });
function desenharPausada() {
  gp.fillStyle = '#111827'; gp.fillRect(0, 0, L, A);
  gp.fillStyle = '#e5e7eb'; gp.font = `${L / 23}px "Segoe UI",sans-serif`; gp.textAlign = 'center'; gp.fillText('Câmera pausada', L / 2, A / 2);
}
desenharPausada();
// Modo leve: a câmera aparece pequena no vídeo, então é tratada com um quarto dos pontos.
function mudarTamanho(sim) {
  if (sim === leve) return;
  leve = sim; L = sim ? 640 : 1280; A = sim ? 360 : 720;
  for (const c of [tela, fundo, pausada]) { c.width = L; c.height = A; }
  chaveFundo = ''; desenharPausada();
}

let saida, modo = 'desligada', cfg = {}, ia = null, carregando = null, anterior = null, vez = 0;
let imagem = null, video = null, chaveFundo = '', ultimoTs = 0, prog, uni, texturas;

const VERTICE = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x+1., 1.-p.y)/2.; gl_Position = vec4(p,0,1); }`;
const PIXEL = `#version 300 es
precision highp float; in vec2 uv; out vec4 cor;
uniform sampler2D cam, mascara, fundo; uniform int tipo; uniform vec2 escala, tam; uniform vec3 chave; uniform float tol, suave;
vec2 croma(vec3 c){ float y = dot(c, vec3(.299,.587,.114)); return vec2((c.r-y)*.713, (c.b-y)*.564)*255.; }
float pano(vec2 q){ return clamp((distance(croma(texture(cam,q).rgb), croma(chave)) - tol) / (2. + suave*.5), 0., 1.); }
void main(){
  vec2 q = (uv - .5) * escala + .5;            // preenche o quadro sem distorcer
  vec3 c = texture(cam, q).rgb;
  if (tipo == 0) { cor = vec4(c, 1); return; }
  float m;
  if (tipo == 1) m = texture(mascara, uv).r;
  else {
    vec2 d = vec2(1.5/tam.x, 1.5/tam.y);
    m = (pano(q)*2. + pano(q+d) + pano(q-d) + pano(q+d*vec2(1,-1)) + pano(q+d*vec2(-1,1))) / 6.;
    if (chave.g > chave.r && chave.g > chave.b) c.g = min(c.g, max(c.r, c.b));       // tira o reflexo do pano
    else if (chave.b > chave.r && chave.b > chave.g) c.b = min(c.b, max(c.r, c.g));
  }
  cor = vec4(mix(texture(fundo, uv).rgb, c, m), 1);
}`;
function montarGL() {
  const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); return s; };
  prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERTICE)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, PIXEL));
  gl.linkProgram(prog); gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  uni = n => gl.getUniformLocation(prog, n);
  texturas = ['cam', 'mascara', 'fundo'].map((n, i) => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    gl.uniform1i(uni(n), i); return t;
  });
  chaveFundo = '';
}
// Um jogo pode reiniciar a placa de vídeo: nesse caso remonta tudo.
tela.addEventListener('webglcontextlost', e => e.preventDefault());
tela.addEventListener('webglcontextrestored', montarGL);

function carregarIA() {
  return carregando ??= (async () => {
    const arquivos = await FilesetResolver.forVisionTasks(new URL('./ia', import.meta.url).href, true);
    ia = await ImageSegmenter.createFromOptions(arquivos, {
      baseOptions: { modelAssetPath: new URL('./ia/selfie_segmenter.tflite', import.meta.url).href, delegate: 'CPU' },
      runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false
    });
  })().catch(e => { carregando = null; throw e; });
}
function cobrir(g, img, w, h, L, A) {
  const k = Math.max(L / w, A / h), l = w * k, a = h * k;
  g.drawImage(img, (L - l) / 2, (A - a) / 2, l, a);
}
function mascaraIA(quadro) {
  cobrir(gm, quadro, quadro.displayWidth, quadro.displayHeight, ML, MA);
  ultimoTs = Math.max(ultimoTs + 1, performance.now());
  const r = ia.segmentForVideo(mini, ultimoTs), ms = r.confidenceMasks;
  const m = Float32Array.from(ms[ms.length - 1].getAsFloat32Array());
  r.close();
  // Mistura com o quadro anterior para a borda não tremer.
  if (anterior && anterior.length === m.length) for (let i = 0; i < m.length; i++) m[i] = .7 * m[i] + .3 * anterior[i];
  anterior = m;
  const faixa = .08 + cfg.suavidade / 100 * .4, b = new Uint8Array(m.length), s = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) b[i] = Math.max(0, Math.min(1, (m[i] - .5) / faixa + .5)) * 255;
  for (let y = 0; y < MA; y++) for (let x = 0; x < ML; x++) {
    let t = 0, n = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(MA - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(ML - 1, x + 1); i++) { t += b[j * ML + i]; n++; }
    s[y * ML + x] = t / n;
  }
  if (noPc()) { for (let i = 0, o = 3; i < s.length; i++, o += 4) pontos.data[o] = s[i]; gd.putImageData(pontos, 0, 0); return; }
  gl.activeTexture(gl.TEXTURE1); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ML, MA, 0, gl.RED, gl.UNSIGNED_BYTE, s);
}
// Desfoque feito no processador, em cima da imagem pequena que a IA já usa. No vídeo integrado, o jogo fica com a placa só para ele.
// Três médias seguidas, na horizontal e na vertical, dão o mesmo resultado de um desfoque suave.
const passes = [new Uint8ClampedArray(ML * MA * 4), new Uint8ClampedArray(ML * MA * 4)];
function media(de, para, n, linhas, pn, pl, r) {
  const k = 1 / (2 * r + 1);
  for (let l = 0; l < linhas; l++) for (let c = 0; c < 3; c++) {
    const b = l * pl + c, fim = b + (n - 1) * pn; let s = de[b] * (r + 1);
    for (let i = 1; i <= r; i++) s += de[Math.min(fim, b + i * pn)];
    for (let i = 0, o = b; i < n; i++, o += pn) { para[o] = s * k; s += de[Math.min(fim, o + (r + 1) * pn)] - de[Math.max(b, o - r * pn)]; }
  }
}
function borrar(quadro) {
  if (cfg.recorte !== 'ia') cobrir(gm, quadro, quadro.displayWidth, quadro.displayHeight, ML, MA);
  let [a, b] = passes; a.set(gm.getImageData(0, 0, ML, MA).data);
  const forca = (1 + cfg.desfoque / 8) * .8, r = Math.max(1, Math.round((Math.sqrt(4 * forca * forca + 1) - 1) / 2));
  for (let i = 0; i < 3; i++) { media(a, b, ML, MA, 4, ML * 4, r); media(b, a, MA, ML, ML * 4, 4, r); }
  for (let i = 3; i < a.length; i += 4) a[i] = 255;
  if (noPc()) { gn.putImageData(new ImageData(a, ML, MA), 0, 0); fundoAtual = nevoa; return; }
  gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, ML, MA, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(a.buffer));
}
function enviarFundo(quadro) {
  const pc = noPc(), gf = pc ? ga : gFundo; let origem = fundo, chave = ''; if (pc !== noPcAntes) { noPcAntes = pc; chaveFundo = ''; }
  // Sem arquivo carregado, usa desfoque para nunca mostrar o quarto.
  // Placa no limite: troca o vídeo de fundo por uma cor lisa. A casa continua escondida.
  const pesado = alivio >= 3 && cfg.fundo === 'video';
  const tipo = pesado ? 'cor' : (cfg.fundo === 'imagem' && !imagem) || (cfg.fundo === 'video' && !video) ? 'desfoque' : cfg.fundo;
  // O quarto quase não muda: o fundo desfocado é refeito de vez em quando, e mais raramente com a placa cheia.
  if (tipo === 'desfoque') { chave = 'desfoque' + cfg.desfoque; if (chave !== chaveFundo || ++vezFundo % (alivio ? 12 : 3) === 0) borrar(quadro); chaveFundo = chave; return; }
  if (alivio === 2 && chaveFundo === 'guardado' && tipo === 'video' && ++vezFundo % 20) return;
   if (tipo === 'cor') {
    chave = pesado ? '#23262b' : cfg.corFundo; if (chave === chaveFundo) return;
    gf.fillStyle = chave; gf.fillRect(0, 0, L, A);
  } else if (tipo === 'imagem') {
    chave = 'imagem'; if (chave === chaveFundo) return;
    cobrir(gf, imagem, imagem.width, imagem.height, L, A);
  } else cobrir(gf, video, video.displayWidth, video.displayHeight, L, A);
  chaveFundo = alivio === 2 && tipo === 'video' ? 'guardado' : chave;
  if (pc) { fundoAtual = atras; return; }
  gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, origem);
}
function emitir(canvas) {
  if (saida && saida.desiredSize > 0) saida.write(new VideoFrame(canvas, { timestamp: Math.round(performance.now() * 1000) })).catch(() => {});
}
function processar(quadro) {
  // Sem efeito e já no tamanho certo: repassa a imagem sem gastar placa de vídeo.
  if (modo === 'normal' && ((leve && !fixo) || (quadro.displayWidth === L && quadro.displayHeight === A))) {
    const f = new VideoFrame(quadro, { timestamp: Math.round(performance.now() * 1000) });
    if (saida && saida.desiredSize > 0) saida.write(f).catch(() => {}); else f.close();
    return;
  }
  let tipo = 0;
  if (modo === 'efeito') {
    if (cfg.recorte === 'ia') {
      if (!ia) return emitir(pausada); // enquanto a IA abre, não mostra o fundo verdadeiro
      // No modo leve a IA roda quadro sim, quadro não, e a máscara anterior é reaproveitada.
      if (!leve || !anterior || par++ % (alivio ? 3 : 2) === 0) mascaraIA(quadro);
      tipo = 1;
    } else tipo = 2;
    enviarFundo(quadro);
  }
  if (noPc()) { // pessoa, recortada pela máscara, por cima do fundo
    gj.globalCompositeOperation = 'copy'; cobrir(gj, quadro, quadro.displayWidth, quadro.displayHeight, L, A);
    gj.globalCompositeOperation = 'destination-in'; gj.drawImage(molde, 0, 0, L, A);
    gj.globalCompositeOperation = 'destination-over'; gj.drawImage(fundoAtual, 0, 0, L, A);
    if (!saida || saida.desiredSize <= 0) return;
    // Direto da memória: um quadro feito a partir da tela de desenho passaria pela placa de vídeo.
    const f = new VideoFrame(gj.getImageData(0, 0, L, A).data, { format: 'RGBX', codedWidth: L, codedHeight: A, timestamp: Math.round(performance.now() * 1000) });
    return void saida.write(f).catch(() => {});
  }
  const w = quadro.displayWidth, h = quadro.displayHeight, k = Math.max(L / w, A / h);
  gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, quadro);
  gl.viewport(0, 0, L, A);
  gl.uniform1i(uni('tipo'), tipo); gl.uniform2f(uni('tam'), L, A); gl.uniform2f(uni('escala'), L / (w * k), A / (h * k));
  const c = parseInt((cfg.corPano || '#00b140').slice(1), 16);
  gl.uniform3f(uni('chave'), (c >> 16) / 255, (c >> 8 & 255) / 255, (c & 255) / 255);
  gl.uniform1f(uni('tol'), cfg.tolerancia); gl.uniform1f(uni('suave'), cfg.suavidade);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (!gl.isContextLost()) emitir(tela);
}
function falhou(e) { modo = 'desligada'; anterior = null; emitir(pausada); postMessage({ erro: String(e.message || e) }); }

async function lerCamera(stream) {
  const minha = ++vez, r = stream.getReader(); anterior = null;
  let n = 0, t0 = performance.now();
  for (;;) {
    const { done, value } = await r.read();
    if (done) return;
    if (minha !== vez) { value.close(); r.cancel(); return; }
    // Aliviando: usa menos quadros da câmera (30, 15 e 10 por segundo).
    try { if (modo !== 'desligada' && vezQuadro++ % [1, 2, 2, 3][alivio] === 0) processar(value); } catch (e) { falhou(e); }
    value.close(); n++;
    if (performance.now() - t0 > 1000) { postMessage({ fps: Math.round(n * 1000 / (performance.now() - t0)) }); n = 0; t0 = performance.now(); }
  }
}
async function lerFundo(stream) {
  const r = stream.getReader();
  for (;;) { const { done, value } = await r.read(); if (done) return; if (video) video.close(); video = value; }
}
montarGL();
setInterval(() => { if (modo === 'desligada') emitir(pausada); }, 200);
onmessage = ({ data: d }) => {
  if (d.saida) saida = d.saida.getWriter();
  if (d.cfg) cfg = d.cfg;
  if ('leve' in d) mudarTamanho(d.leve);
  if ('fixo' in d) fixo = d.fixo;
  if ('alivio' in d) { alivio = d.alivio; chaveFundo = ''; }
  // Sem fundo por IA, devolve a memória dela para o jogo.
  if (d.soltarIA && ia && !(modo === 'efeito' && cfg.recorte === 'ia')) { ia.close(); ia = carregando = null; }
  if (d.modo) { modo = d.modo; if (modo === 'desligada') { vez++; emitir(pausada); } }
  if ('imagem' in d) { imagem = d.imagem; chaveFundo = ''; }
  if (d.videoFundo) lerFundo(d.videoFundo);
  if (d.semVideo && video) { video.close(); video = null; }
  if (modo === 'efeito' && cfg.recorte === 'ia' && !ia) carregarIA().catch(falhou);
  if (d.camera) lerCamera(d.camera);
};
