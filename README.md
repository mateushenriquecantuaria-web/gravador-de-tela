# Gravador de Tela

Programa para Windows 10 e 11 (64 bits) que grava a tela, o som do PC, o microfone e a câmera, e também transmite ao vivo.

## Baixar

**[Baixar o instalador (4 MB)](https://github.com/mateushenriquecantuaria-web/gravador-de-tela/raw/main/instalador/Instalar-Gravador-de-Tela.exe)**

O instalador baixa cerca de 280 MB de componentes. Se aparecer "O Windows protegeu o computador", clique em **Mais informações > Executar assim mesmo**: o programa não tem assinatura digital.

## O que faz

- Grava a tela inteira ou uma janela, em 720p, 900p, 1080p ou 1440p, a 30 ou 60 fps.
- **Gravação direta:** captura e comprime a tela dentro da placa de vídeo (AMD, Intel ou NVIDIA). A câmera é juntada ao vídeo depois que o jogo fecha. Se a placa não aceitar, usa o jeito compatível.
- **Modo Automático:** reconhece o jogo, faz um teste rápido na primeira vez, lembra a melhor resolução de cada um e alivia a câmera se a placa de vídeo encher.
- **Placa de captura** como imagem principal, com o som dela, para gravar ou transmitir videogame e outro PC.
- **Fontes em tempo real:** a lista mostra o que abre e fecha, e dá para trocar a imagem no meio da live. Se a janela transmitida fechar, aparece "Já volto" até ela abrir de novo.
- **Só o jogo:** mostra a tela só enquanto o jogo está na frente. Na live, fora do jogo aparece "Já volto"; na gravação, esse trecho fica de fora do vídeo.
- **Escolha com miniaturas:** o painel da imagem mostra na hora o que abriu e fechou, também durante a live. Jogo e programa minimizados continuam na lista.
- **Quantas plataformas de live você quiser:** cada uma com nome, servidor e chave próprios.
- **Até 3 câmeras ao mesmo tempo:** as extras entram sem fundo, cada uma com canto e tamanho próprios.
- **Controle pelo celular, com prévia do vídeo:** um QR code abre no celular uma página para gravar, parar, pausar, entrar ao vivo e mexer em som, câmera e imagem. Funciona só na rede de casa e exige a chave do código (`app/controle.js`). O desenho do QR code usa [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), licença MIT.
- **Jogo e voz em faixas separadas**, para editar depois. O vídeo sai com três faixas de som (tudo junto, jogo e voz), e **Separar sons** cria um arquivo para cada uma. Ligue em Ajustes, Som.
- **Reconhece fone de ouvido:** mostra por onde o som está saindo, avisa quando o fone é ligado ou desligado e, no fone, mantém o microfone sempre aberto.
- **Vigia do som do PC:** religa se ele cair ou se o aparelho mudar, avisa quando falta e confere o arquivo no final.
- **Atualização pelo programa:** avisa quando há versão nova, baixa deste repositório, confere e troca. Se a nova não abrir, volta para a anterior.
- **Para o YouTube:** cria uma cópia em 1440p do vídeo gravado, sem mexer no original.
- Lista os vídeos gravados, com miniatura e duração, e recupera gravações interrompidas.
- **Modo leve** para vídeo integrado (Ryzen G/GT, Intel): 30 fps e câmera tratada em tamanho menor, para sobrar mais placa de vídeo para o jogo. Liga sozinho na primeira vez, se o programa reconhecer a placa.
- Troca o fundo da câmera por desfoque, cor, imagem ou vídeo, com IA ou pano verde.
- Transmite para YouTube, Twitch, Facebook, Instagram e outros servidores RTMP, em mais de um ao mesmo tempo.
- Grava em qualidade Normal, Alta ou Máxima, sem limite de tamanho ou duração, e mostra quanto cabe no disco.
- Mostra o chat do YouTube, da Twitch ou do Kick translúcido, por cima do jogo (em janela ou tela cheia sem borda). Quem assiste não vê: o programa confere isso antes de abrir.
- Testa o microfone (grava 5 segundos e toca de volta) e confere se o som do PC está em estéreo.
- Salva os vídeos em `Vídeos\Gravador de Tela`.

## Atalhos

| Atalho | O que faz |
|---|---|
| Ctrl+Shift+F1 | Ligar / silenciar o som do jogo |
| Ctrl+Shift+F2 | Ligar / desligar a câmera |
| Ctrl+Shift+F3 | Mudar a câmera de canto |
| Ctrl+Shift+F4 | Ver se está gravando |
| Ctrl+Shift+F5 | Mostrar / esconder o chat |
| Ctrl+Shift+F6 | Ligar / silenciar o microfone |
| Ctrl+Shift+F7 | Gravar / parar e salvar / encerrar a live |
| Ctrl+Shift+F8 | Pausar / tela de espera na live |
| Ctrl+Shift+F9 | Desligar a câmera |
| Ctrl+Shift+F10 | Câmera normal |
| Ctrl+Shift+F11 | Câmera com fundo |

Dá para trocar os comandos por uma tecla só ou por outra combinação, e usar o controle. Letra ou número sozinho só funciona durante a gravação ou live.

## Chave de transmissão

Quem tem a sua chave pode transmitir no seu canal. O programa guarda a chave cifrada no seu PC. Nunca coloque chaves neste repositório.

## Para desenvolver

Precisa de Node.js 22 ou mais novo. Para gerar o instalador, precisa também do NSIS.

```bash
npm install
```

```bash
npm start
```

```bash
npm run instalador
```

Para gerar um instalador completo, que não baixa nada, junte em uma pasta o Electron para Windows (com `electron.exe` renomeado para `GravadorDeTela.exe`) e o FFmpeg em `resources/ffmpeg.exe`, e rode depois do comando anterior:

```bash
makensis -DCOMPLETO=/caminho/da/pasta instalador.nsi
```

Fora do programa instalado, as lives usam o `ffmpeg` que estiver no PATH.

| Arquivo | Função |
|---|---|
| `app/main.js` | Janela, atalhos, captura e gravação no disco |
| `app/app.js` | Interface e controle da gravação |
| `app/camera.js` | Recorte da pessoa e troca do fundo |
| `app/juntar.js` | Junta a tela e a câmera |
| `app/aovivo.js` | Envio para as plataformas |
| `app/fontes.js` | Fontes de imagem: telas, janelas, só o jogo e placa de captura |
| `app/painel.js`, `app/estilo.css` | Abas, prévia, lista de vídeos e gravação direta na interface |
| `app/direto.js` | Captura e compressão dentro da placa de vídeo, e montagem da câmera depois |
| `app/automatico.js` | Modo Automático: reconhece o PC e o jogo e coordena a gravação |
| `app/perfil.js` | Regras que escolhem a resolução e aprendem com cada jogo |
| `app/sistema.js` | Lê do Windows o programa na frente, o uso da placa e a memória |

Para publicar uma versão: mude o número, rode `npm run instalador` e depois `npm run publicar -- "novidade"`. O programa lê a pasta `atualizacao/` do `main`.

## Componentes de terceiros

[Koffi](https://koffi.dev/) (MIT) e a fonte [Barlow](https://github.com/jpt/barlow) (OFL) vão dentro do programa.

[Electron](https://www.electronjs.org/), [MediaPipe](https://github.com/google-ai-edge/mediapipe) (Apache 2.0) e [FFmpeg](https://ffmpeg.org/) (GPL, baixado pelo instalador da [distribuição do Gyan](https://github.com/GyanD/codexffmpeg)).
