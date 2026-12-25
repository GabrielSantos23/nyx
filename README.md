# Nyx

**Assistente de Desktop Híbrido: O poder da nuvem com a privacidade do local.**

O Nyx é um assistente de IA moderno que une modelos de IA locais (**Ollama**) e em nuvem (**Groq**, **Gemini** e **Claude**) em uma interface nativa fluida. Construído com a stack **Electron + React + Rust**, ele oferece baixa latência no processamento de áudio e uma experiência de overlay que não interrompe seu fluxo de trabalho.

## Demo

![Demo Nyx AI Assistant - Assistente de Reunião em Tempo Real e Transcrição](assets/nyx-meeting-assistant-demo.gif)

Este exemplo mostra o app de verdade, transcrevendo áudio em tempo real:

- Transcrição em tempo real enquanto a conversa acontece
- Entendimento contínuo do contexto, mesmo com vários participantes falando
- Análise de prints dos slides compartilhados
- Sugestões imediatas do que dizer em seguida
- Perguntas de acompanhamento e respostas diretas e objetivas
- Tudo ao vivo, sem precisar gravar ou fazer qualquer processamento depois

### Download Nyx

_The privacy-first AI assistant for meetings._

[![Download for Windows](https://img.shields.io/badge/Download_for-Windows-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/GabrielSantos23/nyx/releases/latest)

## O que ele faz

**Durante a conversa (overlay)**

- **Sessão com microfone e áudio do sistema ao mesmo tempo**: a transcrição separa o que você disse (`Me`) do que os outros disseram (`Them`).
- **Ações rápidas**: o que dizer agora, perguntas de acompanhamento, checagem de fatos, com quem estou falando e resumo.
- **Perguntas detectadas**: as perguntas feitas a você aparecem na hora; um clique gera a resposta.
- **`Ctrl + Enter`**: lê a tela e a conversa e ajuda com o que você precisa.
- **Auto answer**: responde sozinho a tudo que o outro lado disser, sem tocar no teclado (ideal para entrevistas).
- **Smart mode**: respostas mais pensadas, um pouco mais lentas.
- **Modos**: instruções e arquivos de texto próprios para cada tipo de conversa (entrevista, vendas, reunião, suporte, aula ou os seus).
- **Undetectable**: o Nyx some do compartilhamento de tela e da barra de tarefas.

**Depois da conversa (painel)**

- Notas com resumo, pontos principais e próximos passos, escritas quando a sessão termina.
- Transcrição completa, e-mail de follow-up e opção de retomar a sessão.
- Perguntas sobre uma sessão ou sobre todas elas, pela busca do topo.

## Como funciona?

- **IA Híbrida**: Escolha entre privacidade total com **Llama 3/Mistral** via Ollama ou modelos na nuvem com **Groq**, **Google Gemini** e **Claude** (chave em [platform.claude.com](https://platform.claude.com/settings/keys) ou, só para uso pessoal e rodando pelo código, o seu plano do Claude pelo Claude Code instalado no PC). Com um modelo local, perguntas, prints e notas nunca vão para a nuvem (para a transcrição também ficar no PC, escolha o Whisper local).
- **Transcrição de Áudio em Rust e em tempo real** : Captura de áudio de alta performance via módulo nativo (`nyx-audio`) para garantir que o sistema não trave.
- **Overlay UI**: Pressione um atalho e acesse a janela flutuante (`/overlay`) instantaneamente sobre qualquer app.
- **Arquitetura separada**: Backend Node.js isolado para gerenciar WebSockets e chaves de API, mantendo o processo do Electron leve e seguro.

## Transcrição em Tempo Real (Speech-to-Text)

O sistema de transcrição foi feito para ter **baixa latência** e **máxima segurança**. Diferente de implementações simples que rodam no frontend, esse app usa uma arquitetura de três camadas:

1.  **Captura Nativa (Rust)**: O módulo `nyx-audio` acessa diretamente o driver de áudio do sistema (WASAPI no Windows) para capturar o áudio do sistema sem gargalos de performance. O microfone é capturado em uma janela oculta.
2.  **Streaming de audio**: O processo principal envia o áudio para o motor escolhido. O Google passa por um **Backend Local (Node.js)** isolado.
3.  **Reconhecimento**: **Deepgram** ou **Google Cloud** em tempo real, ou **Whisper** (whisper.cpp) rodando no próprio computador.

para que as **chaves de API nunca sejam expostas** no frontend e que o processamento pesado de áudio não trave a interface do usuário.

## Stack

- **Frontend**: React (Vite), TailwindCSS, Framer Motion.
- **Shell**: Electron (IPC para comunicação).
- **Core Nativo**: Rust (captura de áudio).
- **Dados**: sessões em arquivos JSON locais; chaves de API criptografadas pelo sistema operacional.

---

## Atalhos de Teclado (Keybindings)

Todos podem ser trocados em **Settings > Keybinds**. Fora os dois primeiros, só funcionam com o overlay visível.

### Gerais

| Ação                      |   Atalho (Win/Linux)    |  Atalho (Mac)   |
| :------------------------ | :---------------------: | :-------------: |
| **Alternar Visibilidade** |       `Ctrl + B`        |     `⌘ + B`     |
| **Mostrar/Centralizar**   | `Ctrl + Shift + Espaço` | `⌘ + ⇧ + Space` |
| **Ajuda com a tela**      |     `Ctrl + Enter`      |   `⌘ + Enter`   |
| **Nova conversa**         |       `Ctrl + R`        |     `⌘ + R`     |
| **Tirar Screenshot**      |       `Ctrl + H`        |     `⌘ + H`     |
| **Screenshot Seletivo**   |   `Ctrl + Shift + H`    |   `⌘ + ⇧ + H`   |

### Movimentação da Janela

| Ação                    |   Atalho   |
| :---------------------- | :--------: |
| **Mover para Cima**     | `Ctrl + ↑` |
| **Mover para Baixo**    | `Ctrl + ↓` |
| **Mover para Esquerda** | `Ctrl + ←` |
| **Mover para Direita**  | `Ctrl + →` |

---

## Começando

### Pré-requisitos

- **Node.js** v20+
- **Rust/Cargo** (para o módulo nativo)
- **Ollama** rodando localmente (opcional, para modelos locais)
- **Transcrição**: chave gratuita do Deepgram ou Whisper local (veja abaixo)

### Instalação rápida

1. **Clone e instale as dependências base:**

```bash
git clone https://github.com/GabrielSantos23/nyx.git
cd nyx && npm install

```

2. **Configure o Backend (Serviços de API):**

```bash
cd backend && npm install

```

3. **Compile o módulo de áudio (Rust):**

```bash
cd ../native-module
cargo build --release

```

### Configuração de Credenciais

Escolha o motor de transcrição em **Settings > Audio > Transcription**:

| Motor | Custo | Como configurar |
| :-- | :-- | :-- |
| **Deepgram** (padrão) | Crédito grátis para contas novas | Crie uma chave em [console.deepgram.com](https://console.deepgram.com/signup) e cole no Nyx |
| **Whisper local** (Windows) | Grátis, sem limite | Clique em **Download Whisper** (200 MB). O áudio não sai do computador |
| **Google Cloud** | 60 minutos por mês | Envie o JSON da Service Account |

Em desenvolvimento, o JSON do Google também pode ficar na pasta `/backend`, com o nome `gen-lang-client-*.json`.

---

## 💻 Desenvolvimento

Para subir o ambiente completo (Vite + Electron + Backend Server):

```bash
npm run app:dev

```

Para rodar os testes (Node 22.18+):

```bash
npm test

```

### Estrutura de Pastas

- `/electron`: janelas e funcoes do aplicativo.
- `/src`: UI em React e estilo.
- `/backend`: Proxy para APIs externas e WebSockets.
- `/native-module`: Rust para captura de audio.

## 📦 Build

Para gerar o .exe de produção:

```bash
npm run app:build

```

---
