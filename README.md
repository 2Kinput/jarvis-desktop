# Jarvis Desktop

Assistente pessoal de IA para Windows, **100% local**: conversa por texto e por voz, um mascote robô que vive
numa barra no topo da tela e vozes personalizáveis. Usa o [OpenJarvis](https://github.com/open-jarvis/OpenJarvis)
como motor e roda o modelo de linguagem no seu próprio PC (via Ollama), sem nuvem e sem conta.

![Modo voz](docs/modo-voz.png)

| Janela principal | Barra de pesquisa | Mascote carregando |
|---|---|---|
| ![Janela](docs/janela.png) | ![Barra](docs/barra-pesquisa.png) | ![Mascote](docs/mascote-carregando.png) |

---

## 📥 Instalação

O instalador já traz **tudo** junto: o app, Python com o OpenJarvis, o Ollama, o modelo de IA (qwen3.5:2b) e o
reconhecimento de voz (Whisper). **Não é preciso instalar mais nada.**

### Requisitos
- Windows 10 (versão 1809 ou mais nova) ou Windows 11, **64 bits**
- ~4 GB de espaço livre
- 8 GB de RAM recomendados (funciona sem placa de vídeo dedicada)
- Microfone (opcional, para falar com o Jarvis)

### Passo a passo
1. Abra a página de **[Releases](../../releases/latest)** e baixe **os três arquivos**:
   - `Jarvis-Setup.exe`
   - `Jarvis-Setup-1.bin`
   - `Jarvis-Setup-2.bin`
2. Coloque os três **na mesma pasta** (por exemplo, em Downloads). O instalador é dividido porque o GitHub
   limita cada arquivo a 2 GB — o `.exe` lê os `.bin` automaticamente.
3. Dê dois cliques em **`Jarvis-Setup.exe`**.
   - Se aparecer *"O Windows protegeu o computador"* (o instalador não tem assinatura digital paga),
     clique em **Mais informações → Executar assim mesmo**.
4. Siga o assistente (em português). Não pede senha de administrador; instala em
   `%LOCALAPPDATA%\Programs\Jarvis`. Você pode criar atalho na Área de Trabalho e iniciar com o Windows.
5. No final, deixe marcado **"Abrir o Jarvis agora"**.

> Na **primeira** abertura o servidor de IA leva cerca de 1 a 2 minutos para ficar pronto
> (o indicador no topo da janela fica verde: **online**).

### Desinstalar
Configurações do Windows → **Aplicativos instalados** → *Jarvis* → Desinstalar. Remove tudo.

---

## 🚀 Como usar

### Conversar por texto
Abra o Jarvis (atalho ou `Ctrl+Shift+J`), digite e tecle **Enter**. As conversas ficam salvas na barra lateral,
com busca, editar, refazer, copiar e exportar em Markdown.

### Falar com o Jarvis (modo voz)
Aperte **`Ctrl+Shift+Espaço`** em qualquer programa (ou o 🎤 da barra do topo):
1. O mascote voa para o centro da tela e vira um **robô sério**.
2. A tela ganha efeitos que reagem à sua voz — **ciano** ouvindo, **âmbar** processando, **vermelho** respondendo.
3. Fale normalmente; quando você faz uma pausa ele para de ouvir sozinho.
4. Ele responde **falando** (voz de robô por padrão) e mostra a legenda; depois volta para a barra.

Clique no robô para encerrar a fala antes; clique de novo ou em **cancelar** para cancelar.

### Barra de pesquisa e mascote
No topo da tela fica uma barra pequena com o mascote **Jarvinho** na base de carregamento.
- **`Alt+J`** ou clique na barra → digite uma pergunta → a resposta aparece logo abaixo.
  "Abrir no Jarvis" leva a pergunta para a janela completa.
- **Arraste** o mascote para tirá-lo da base; **jogue** e ele quica; depois volta voando com jatinhos.
- **Clique**: ele ri. Clique muitas vezes: fica **bravo**… e depois **furioso**.
- **Bateria**: gasta fora da base e recarrega nela (⚡). Com bateria fraca ele volta sozinho e dorme carregando.
- **Clique duplo**: abre o Jarvis. **Clique direito**: menu (passear, dançar, dormir, voz, sons…).
- Para esconder/mostrar: ícone do Jarvis na bandeja → **Mascote na tela**.

### Vozes — adicionar uma voz
Configurações (`Ctrl+,`) → **Voz → Voz do Jarvis**. Já vêm: 🤖 Robô, 🎙 Voz grossa, Natural — Daniel, Natural — Maria.
- **＋ Adicionar voz**: escolha uma voz base do Windows e ajuste velocidade, tom, engrossar, graves, agudos,
  efeito robô, eco metálico, distorção e volume. Use **▶ Ouvir** enquanto ajusta e **Salvar**.
- **Mais vozes do Windows**: no editor, *"Instalar mais vozes do Windows…"* abre
  Configurações → Hora e idioma → Fala → **Adicionar vozes**. Depois clique em **Atualizar lista**.
- **Exportar / Importar**: salve a voz num `.json` para usar em outro PC ou compartilhar.

### Atalhos
| Tecla | Ação |
|---|---|
| `Ctrl+Shift+Espaço` | Falar com o Jarvis (modo voz) |
| `Ctrl+Shift+J` | Mostrar / esconder a janela |
| `Alt+J` | Pesquisar na barra do topo |
| `Ctrl+N` | Nova conversa |
| `Ctrl+,` | Configurações |
| `Esc` | Parar resposta / fala / escuta |

---

## 🛠 Problemas comuns
| Problema | Solução |
|---|---|
| Indicador "erro no servidor" | Configurações → Servidor → **Abrir log**; tente **Reiniciar servidor**. |
| Respostas demoram | O modelo roda no processador. Em PCs mais simples cada resposta leva até ~1 minuto. |
| Não ouve minha voz | Configurações → Voz → **Testar microfone** e escolha o microfone certo. Verifique a permissão de microfone do Windows. |
| Voz em outro idioma | Instale a voz pt-BR em Configurações do Windows → Fala, depois **Atualizar lista** no editor de vozes. |
| Mascote sumiu | Ícone da bandeja → **Mascote na tela**. |
| Alerta do SmartScreen | **Mais informações → Executar assim mesmo** (o instalador não é assinado digitalmente). |

---

## 👩‍💻 Rodar a partir do código / gerar o instalador
Pré-requisitos de desenvolvimento: Node.js 22+, e o [OpenJarvis](https://github.com/open-jarvis/OpenJarvis)
clonado ao lado desta pasta (`../OpenJarvis`) com `uv sync --extra desktop --group desktop-native`, mais o
[Ollama](https://ollama.com) com `ollama pull qwen3.5:2b`.

```powershell
npm install
npm start
```

Gerar o instalador completo (precisa do [Inno Setup 6](https://jrsoftware.org/isinfo.php)):
```powershell
powershell -ExecutionPolicy Bypass -File build\gerar-instalador.ps1
```
Saída em `..\dist\`.

### Estrutura
```
main.js              processo principal (janela, bandeja, atalhos, servidor, mascote, fala)
renderer/            janela de chat (app.js), voz (voice.js: gravação, perfis e efeitos)
mascot/              mascote, barra de pesquisa (mascot.js) e modo voz com efeitos (voicemode.js)
tts-worker.ps1       gera a fala com as vozes do Windows (Windows.Media.SpeechSynthesis)
build/               scripts do instalador (montar.ps1, jarvis.iss, gerar-instalador.ps1)
```

---

## 📄 Licenças e créditos
Código deste repositório: [MIT](LICENSE). O instalador inclui componentes de terceiros, cada um com sua
licença — veja [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
