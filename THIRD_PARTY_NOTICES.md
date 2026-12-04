# Componentes de terceiros

O instalador do Jarvis Desktop redistribui os componentes abaixo, sem modificações, cada um sob sua própria licença.

| Componente | Uso | Licença |
|---|---|---|
| [OpenJarvis](https://github.com/open-jarvis/OpenJarvis) | Servidor e agentes de IA | Apache License 2.0 |
| [Ollama](https://github.com/ollama/ollama) | Execução local do modelo de linguagem | MIT |
| [llama.cpp / ggml](https://github.com/ggml-org/llama.cpp) (dentro do Ollama) | Inferência | MIT |
| [Qwen3.5 2B](https://ollama.com/library/qwen3.5) | Modelo de linguagem | Licença do modelo Qwen (consulte a página do modelo) |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper) e modelo `Systran/faster-whisper-base` | Reconhecimento de voz | MIT |
| [OpenAI Whisper](https://github.com/openai/whisper) (pesos originais) | Reconhecimento de voz | MIT |
| [Python](https://www.python.org) | Runtime | PSF License |
| Pacotes Python (FastAPI, Uvicorn, NumPy, CTranslate2, etc.) | Dependências do OpenJarvis | Licenças próprias, incluídas nas pastas `*.dist-info` |
| [Electron](https://www.electronjs.org) / Chromium | Interface | MIT / licenças do Chromium (`LICENSES.chromium.html`) |
| Microsoft Visual C++ Runtime | Bibliotecas de sistema | Licença de redistribuição da Microsoft |

Os ícones em `assets/` vêm do projeto OpenJarvis (Apache License 2.0).

As vozes usadas são as vozes instaladas no próprio Windows do usuário (não são redistribuídas).
