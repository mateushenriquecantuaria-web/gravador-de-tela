// Fone ou caixa: mostra na tela, avisa quando muda e ajusta o microfone. No fone, o microfone não ouve o jogo.
let ouvindo = { tipo: '', nome: '', outroFone: '' }, vezOuvir = 0, conhecidoOuvir = false;
const usaFone = () => $('comoOuco').value === 'auto' ? ouvindo.tipo === 'fone' : $('comoOuco').value === 'fone';
const usaCaixa = () => $('comoOuco').value === 'auto' ? ['caixa', 'monitor'].includes(ouvindo.tipo) : $('comoOuco').value === 'caixa';
function mostrarOuvir() {
  const nome = ouvindo.nome || 'saída do Windows', manual = $('comoOuco').value !== 'auto', t = usaFone() ? 'Fone de ouvido' : ouvindo.tipo === 'monitor' && !manual ? 'Som na TV ou monitor' : usaCaixa() ? 'Caixa de som' : 'Som';
  $('saidaTexto').textContent = `${t}: ${nome}`; $('saidaTexto').title = $('saidaTexto').textContent;
  $('ouvirTexto').textContent = usaFone() ? `${manual ? 'Você marcou fone' : 'Fone reconhecido'}: ${nome}. O microfone fica sempre aberto, sem cortes.`
    : (usaCaixa() ? `O som sai por ${nome}. O microfone pode pegar o jogo: use fone para falar.` : `Não consegui saber se ${nome} é fone ou caixa. Escolha acima.`) + (ouvindo.outroFone && !manual ? ` Há um fone ligado (${ouvindo.outroFone}), mas o Windows está usando outra saída.` : '');
  misturador?.port.postMessage({ fone: usaFone() });
}
async function conferirOuvir() {
  const vez = ++vezOuvir, d = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).find(x => x.kind === 'audiooutput' && x.deviceId === 'default');
  const r = d ? await pc.saidaSom(d.label).catch(() => ({ tipo: '', outroFone: '' })) : { tipo: '', outroFone: '' }; if (vez !== vezOuvir) return;
  const antes = usaFone(), nome = (d?.label || '').replace(/^[^(]*? - /, ''), mudou = conhecidoOuvir && nome !== ouvindo.nome; ouvindo = { ...r, nome }; conhecidoOuvir = true; mostrarOuvir();
  if (!mudou || antes === usaFone()) return;
  if (usaFone()) toast('Fone de ouvido conectado', 'verde'); else toast(mic && !micMudo ? 'Fone desconectado. O microfone pode pegar o jogo' : 'Fone desconectado', 'amarelo');
}
let esperaOuvir = 0; navigator.mediaDevices.addEventListener('devicechange', () => { clearTimeout(esperaOuvir); esperaOuvir = setTimeout(conferirOuvir, 900); }); // um fone novo gera vários avisos seguidos
$('comoOuco').addEventListener('change', mostrarOuvir);
mostrarOuvir(); conferirOuvir();
