// Lê o Windows em segundo plano: programa na frente, uso da placa de vídeo e memória.
// Só consulta informações públicas do Windows. Não abre, não lê e não altera o jogo.
const { parentPort } = require('worker_threads'), path = require('path'), { execFile } = require('child_process');

/* ---------- partes que não dependem do Windows ---------- */
// Soma o uso por motor da placa: vários programas dividem o mesmo motor 3D.
function somarPlaca(itens, pid) {
  const motores = {}; let jogo = 0;
  for (const { nome, valor } of itens) {
    const m = /^pid_(\d+)_(luid_\w+_phys_\d+_eng_\d+)_engtype_3D$/i.exec(nome); if (!m || !(valor >= 0)) continue;
    motores[m[2]] = (motores[m[2]] || 0) + valor; if (+m[1] === pid) jogo += valor;
  }
  return { gpu: Math.min(100, Math.max(0, ...Object.values(motores))), gpuJogo: Math.min(100, jogo) };
}
// Tabela da BIOS (SMBIOS): conta os pentes de memória instalados.
function contarPentes(b) {
  let i = 8, total = 0, usados = 0;
  while (i + 4 <= b.length) {
    const tipo = b[i], n = b[i + 1]; if (n < 4 || tipo === 127) break;
    if (tipo === 17 && n >= 14) { total++; const t = b.readUInt16LE(i + 12); if (t && t !== 0xffff) usados++; }
    i += n; while (i + 1 < b.length && (b[i] || b[i + 1])) i++;
    i += 2;
  }
  return total ? { usados, total } : null;
}
function lerPlacas(texto) {
  const placas = {}; let chave = '';
  for (const l of texto.split(/\r?\n/)) {
    if (/^HKEY/.test(l)) { chave = /\\(\d{4})$/.exec(l.trim())?.[1] || ''; continue; }
    const m = /^\s+(\S+)\s+REG_(\w+)\s+(.*)$/.exec(l); if (!m || !chave) continue;
    const p = placas[chave] ??= { nome: '', driver: '', memoria: 0 }, v = m[3].trim();
    if (m[1] === 'DriverDesc') p.nome = v;
    else if (m[1] === 'DriverVersion') p.driver = v;
    else if (m[1] === 'HardwareInformation.qwMemorySize') p.memoria = m[2] === 'BINARY' ? Number(Buffer.from(v, 'hex').readBigUInt64LE()) : Number(v);
    else if (m[1] === 'HardwareInformation.MemorySize' && !p.memoria) p.memoria = m[2] === 'BINARY' ? Buffer.from(v, 'hex').readUInt32LE() : Number(v);
  }
  const marca = n => /AMD|Radeon|ATI /i.test(n) ? 'amd' : /NVIDIA|GeForce/i.test(n) ? 'nvidia' : /Intel/i.test(n) ? 'intel' : '';
  const integrada = n => /Radeon(\(TM\))?( (RX )?Vega \d+)?( \d{3}M?)? Graphics|Intel.*(HD|UHD|Iris)|Intel\(R\)( Arc\(TM\))? Graphics/i.test(n);
  return Object.values(placas).filter(p => marca(p.nome)).map(p => ({ ...p, marca: marca(p.nome), integrada: integrada(p.nome) }));
}
module.exports = { somarPlaca, contarPentes, lerPlacas, ligar };

/* ---------- Windows ---------- */
function ligar() {
  const k = require('./koffi/koffi.node'), u = k.load('user32.dll'), n = k.load('kernel32.dll');
  const RECT = k.struct('RECT', { e: 'int32', c: 'int32', d: 'int32', b: 'int32' }), PONTO = k.struct('PONTO', { x: 'int32', y: 'int32' });
  const MON = k.struct('MON', { tam: 'uint32', tela: RECT, util: RECT, marcas: 'uint32' });
  const f = {
    frente: u.func('uintptr_t __stdcall GetForegroundWindow()'), pidDe: u.func('uint32 __stdcall GetWindowThreadProcessId(uintptr_t h, _Out_ uint32 *pid)'),
    retangulo: u.func('int __stdcall GetWindowRect(uintptr_t h, _Out_ RECT *r)'), titulo: u.func('int __stdcall GetWindowTextW(uintptr_t h, void *t, int n)'),
    monitorDe: u.func('uintptr_t __stdcall MonitorFromWindow(uintptr_t h, uint32 m)'), monitorEm: u.func('uintptr_t __stdcall MonitorFromPoint(PONTO p, uint32 m)'),
    monitor: u.func('int __stdcall GetMonitorInfoW(uintptr_t h, _Inout_ MON *m)'),
    abrir: n.func('uintptr_t __stdcall OpenProcess(uint32 a, int b, uint32 pid)'), fechar: n.func('int __stdcall CloseHandle(uintptr_t h)'),
    caminho: n.func('int __stdcall QueryFullProcessImageNameW(uintptr_t h, uint32 m, void *t, _Inout_ uint32 *n)'),
    existe: u.func('int __stdcall IsWindow(uintptr_t h)'), visivel: u.func('int __stdcall IsWindowVisible(uintptr_t h)'), minimizada: u.func('int __stdcall IsIconic(uintptr_t h)'),
    mostrar: u.func('int __stdcall ShowWindowAsync(uintptr_t h, int n)'),
    bios: n.func('uint32 __stdcall GetSystemFirmwareTable(uint32 p, uint32 id, void *b, uint32 n)')
  };
  const texto = (b, n) => b.toString('utf16le', 0, n * 2);
  const nomes = new Map();
  function nomeDo(pid) {
    if (nomes.has(pid)) return nomes.get(pid);
    let exe = ''; const h = f.abrir(0x1000, 0, pid); // só leitura do nome
    if (h) { const b = Buffer.alloc(2048), t = [1023]; if (f.caminho(h, 0, b, t)) exe = path.win32.basename(texto(b, t[0])); f.fechar(h); }
    if (nomes.size > 200) nomes.clear();
    nomes.set(pid, exe); return exe;
  }
  function frente() {
    const h = f.frente(); if (!h) return null;
    const pid = [0]; f.pidDe(h, pid); const r = {}; f.retangulo(h, r);
    const m = { tam: 40, tela: { e: 0, c: 0, d: 0, b: 0 }, util: { e: 0, c: 0, d: 0, b: 0 }, marcas: 0 }; f.monitor(f.monitorDe(h, 2), m);
    const b = Buffer.alloc(512), t = m.tela;
    return { pid: pid[0], exe: nomeDo(pid[0]), titulo: texto(b, Math.max(0, f.titulo(h, b, 255))), cheia: t.d > t.e && r.e <= t.e && r.c <= t.c && r.d >= t.d && r.b >= t.b };
  }
  // Ordem de atendimento na placa de vídeo, só dos processos do próprio gravador. Tenta alta (4) e depois acima do normal (3).
  let naPlaca = () => 0;
  try {
    const dar = k.load('gdi32.dll').func('int32 __stdcall D3DKMTSetProcessSchedulingPriorityClass(uintptr_t h, int c)');
    naPlaca = (pid, sim) => { const h = f.abrir(0x1200, 0, pid) || f.abrir(0x200, 0, pid); if (!h) return 0; try { return (sim ? [4, 3] : [2]).find(c => dar(h, c) >= 0) || 0; } finally { f.fechar(h); } };
  } catch {}
  let oculta = () => false; // programa da loja fechado deixa uma janela escondida para trás
  try { const d = k.load('dwmapi.dll').func('int __stdcall DwmGetWindowAttribute(uintptr_t h, uint32 a, _Out_ uint32 *v, uint32 n)'); oculta = h => { const v = [0]; return d(h, 14, v, 4) === 0 && !!v[0]; }; } catch {}
  function janela(h) {
    if (!f.existe(h) || !f.visivel(h) || oculta(h)) return null;
    const pid = [0]; f.pidDe(h, pid); return { exe: nomeDo(pid[0]), minimizada: !!f.minimizada(h) };
  }
  // Contadores de desempenho, com o nome em inglês para funcionar em qualquer idioma do Windows.
  let ler = () => [];
  try {
    const p = k.load('pdh.dll');
    const abrir = p.func('uint32 __stdcall PdhOpenQueryW(void *a, uintptr_t b, _Out_ uintptr_t *q)'), somar = p.func('uint32 __stdcall PdhAddEnglishCounterW(uintptr_t q, str16 c, uintptr_t u, _Out_ uintptr_t *h)');
    const coletar = p.func('uint32 __stdcall PdhCollectQueryData(uintptr_t q)'), lista = p.func('uint32 __stdcall PdhGetFormattedCounterArrayW(uintptr_t h, uint32 f, _Inout_ uint32 *n, _Out_ uint32 *t, void *b)');
    const q = [0], h = [0];
    if (abrir(null, 0, q) === 0 && somar(q[0], '\\GPU Engine(*engtype_3D)\\Utilization Percentage', 0, h) === 0) {
      coletar(q[0]);
      ler = () => {
        if (coletar(q[0])) return [];
        const n = [0], t = [0]; lista(h[0], 0x200, n, t, null); if (!n[0]) return [];
        const b = Buffer.alloc(n[0]); if (lista(h[0], 0x200, n, t, b)) return [];
        return decodificar(k, b, t[0]);
      };
    }
  } catch {}
  return {
    frente, ler, janela, naPlaca, mostrar: h => f.mostrar(h, 4), // 4: volta da barra de tarefas sem passar na frente
    monitorEm: (x, y) => String(f.monitorEm({ x, y }, 2)),
    pentes() { const n = f.bios(0x52534D42, 0, null, 0); if (!n) return null; const b = Buffer.alloc(n); f.bios(0x52534D42, 0, b, n); return contarPentes(b); }
  };
}
// Cada item tem 24 bytes: endereço do nome, estado e valor.
function decodificar(k, b, total) {
  const r = [];
  for (let i = 0; i < total; i++) if (b.readUInt32LE(i * 24 + 8) <= 1) r.push({ nome: k.decode(b, i * 24, 'str16'), valor: b.readDoubleLE(i * 24 + 16) });
  return r;
}
module.exports.decodificar = decodificar;

if (parentPort) {
  let s = null, passo = 5000, hora = null, rapido = null, ultima = ''; const responder = m => parentPort.postMessage(m);
  try { if (process.platform === 'win32') s = ligar(); } catch (e) { responder({ erro: String(e.message) }); }
  const medir = () => {
    try { const j = s.frente(); responder({ amostra: { ...(j || { pid: 0, exe: '', titulo: '', cheia: false }), ...somarPlaca(s.ler(), j?.pid) } }); } catch {}
    hora = setTimeout(medir, passo);
  };
  if (s) {
    hora = setTimeout(medir, 1500);
    const chave = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
    execFile('reg.exe', ['query', chave, '/s'], { windowsHide: true, maxBuffer: 2e7 }, (_, saida) => {
      let pentes = null; try { pentes = s.pentes(); } catch {}
      responder({ pc: { placas: lerPlacas(saida || ''), pentes } });
    });
  } else responder({ pc: { placas: [], pentes: null } });
  // Em "Só o jogo", confere a cada 40 milésimos qual programa está na frente. É uma consulta muito leve.
  const conferir = () => {
    try { const j = s.frente(), eu = j ? `${j.pid}|${j.cheia}` : ''; if (eu !== ultima) { ultima = eu; responder({ frente: j || { pid: 0, exe: '', titulo: '', cheia: false } }); } } catch {}
  };
  parentPort.on('message', m => {
    if ('rapido' in m && s) { clearInterval(rapido); rapido = null; ultima = ''; if (m.rapido) rapido = setInterval(conferir, 40); }
    if (m.passo && m.passo !== passo) { passo = m.passo; if (s) { clearTimeout(hora); hora = setTimeout(medir, passo); } }
    if (m.janelas) { const r = {}; for (const h of m.janelas) try { r[h] = s && s.janela(h); } catch {} responder({ janelas: r, vez: m.vez }); }
    if (m.prioridade) { let r = 9; for (const p of m.prioridade) try { r = Math.min(r, s ? s.naPlaca(p, m.sim) : 0); } catch { r = 0; } if (m.sim && s) responder({ prioridade: r }); }
    if (m.mostrar && s) try { s.mostrar(m.mostrar); } catch {}
    if (m.monitor) { let v = null; try { v = s && s.monitorEm(m.monitor.x, m.monitor.y); } catch {} responder({ monitor: v, vez: m.vez }); }
  });
}
