# Training Video Analyzer

Aplicacao web local para processar videos de treinamentos, extrair audio com FFmpeg, transcrever com Whisper local, analisar com Llama via Ollama e salvar tudo em SQLite.

## Funcionalidades

- Lista videos encontrados em `/videos`
- Escaneia novos videos sob demanda
- Processa um video individual ou todos os pendentes
- Extrai audio para `/audios`
- Gera transcricoes em `/transcripts`
- Gera analises em `/summaries`
- Salva status, resumos, topicos, palavras-chave, categoria e perguntas/respostas no SQLite
- Busca por nome, caminho, categoria, palavras-chave, resumos e transcricoes
- Chat por video para fazer perguntas com base na transcricao e nos resumos
- Processamento incremental: reaproveita audio, transcricao e resumo ja existentes
- Interface EJS responsiva com tema escuro

## Requisitos

1. Instalar Node.js 18 ou superior
2. Instalar FFmpeg e garantir que `ffmpeg` e `ffprobe` estejam no PATH
3. Instalar Whisper local:

   ```bash
   pip install -U openai-whisper
   ```

4. Instalar Ollama em https://ollama.com
5. Baixar o modelo Llama:

   ```bash
   ollama pull llama3.1:8b
   ```

## Instalacao

1. Instale as dependencias:

   ```bash
   npm install
   ```

2. Crie o arquivo `.env` a partir do exemplo:

   ```bash
   cp .env.example .env
   ```

   No Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Ajuste as variaveis se quiser:

   ```env
   PORT=3000
   WHISPER_MODEL=medium
   WHISPER_LANGUAGE=Portuguese
   WHISPER_DEVICE=cuda
   CUDA_VISIBLE_DEVICES=0
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=llama3.1:8b
   CHUNK_SIZE=12000
   ```

   Para forcar a transcricao na sua RTX 2060 Super, mantenha `WHISPER_DEVICE=cuda`.
   Se houver mais de uma GPU NVIDIA no computador, ajuste `CUDA_VISIBLE_DEVICES` para o indice correto; em maquinas com uma unica placa, normalmente e `0`.

4. Coloque os videos na pasta `/videos`.

5. Rode a aplicacao:

   ```bash
   npm run dev
   ```

   Para producao/local simples:

   ```bash
   npm start
   ```

6. Abra:

   ```text
   http://localhost:3000
   ```

## Fluxo de processamento

1. Clique em **Escanear pasta** para cadastrar videos encontrados em `/videos`.
2. Clique em **Processar video** em um item especifico ou **Processar todos**.
3. O backend atualiza o status:
   - `pendente`
   - `extraindo áudio`
   - `transcrevendo`
   - `resumindo`
   - `concluído`
   - `erro`
4. Os logs aparecem no terminal em cada etapa.

## Endpoints

- `GET /api/videos`
- `POST /api/videos/scan`
- `POST /api/videos/:id/process`
- `POST /api/videos/process-all`
- `GET /api/videos/:id`
- `POST /api/videos/:id/chat`
- `GET /api/search?q=termo`

## Observacoes

- O processamento roda em background para nao travar a interface.
- Ao processar novamente, a aplicacao reaproveita arquivos existentes:
  - audio em `/audios`
  - transcricao em `/transcripts`
  - resumo/analise em `/summaries`
- Transcricoes grandes sao divididas em blocos; cada bloco e resumido e depois a analise final consolidada e gerada.
- A tela de detalhes inclui um chat que envia perguntas ao Ollama usando os dados ja processados como contexto.
- Se o Ollama ou Whisper nao estiverem instalados/configurados, o video ficara com status `erro` e a mensagem aparecera na tela de detalhes.
- O banco SQLite fica em `database.sqlite` na raiz do projeto.
