const fs = require('fs/promises');
const path = require('path');

const summariesDir = path.join(__dirname, '..', '..', 'summaries');

function getOllamaConfig() {
  return {
    baseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
    model: process.env.OLLAMA_MODEL || 'llama3.1:8b',
    chunkSize: Number.parseInt(process.env.CHUNK_SIZE || '12000', 10)
  };
}

async function analyzeTranscript(transcript, videoFilename) {
  await fs.mkdir(summariesDir, { recursive: true });
  const { chunkSize } = getOllamaConfig();
  const chunks = splitText(transcript, chunkSize);

  console.log(`[ollama] Transcricao dividida em ${chunks.length} bloco(s).`);

  let sourceText = transcript;
  if (chunks.length > 1) {
    const partials = [];
    for (let index = 0; index < chunks.length; index += 1) {
      console.log(`[ollama] Resumindo bloco ${index + 1}/${chunks.length}`);
      const partial = await summarizeChunk(chunks[index], index + 1, chunks.length);
      partials.push(partial);
    }
    sourceText = partials.join('\n\n');
  }

  console.log('[ollama] Gerando analise final consolidada.');
  const finalAnalysis = await generateJsonAnalysis(sourceText);
  const normalized = normalizeAnalysis(finalAnalysis);
  const summaryPath = getExpectedSummaryPath(videoFilename);

  await fs.writeFile(summaryPath, JSON.stringify(normalized, null, 2), 'utf8');
  return { summaryPath, analysis: normalized };
}

function splitText(text, maxLength) {
  if (text.length <= maxLength) return [text];

  const chunks = [];
  let cursor = 0;

  while (cursor < text.length) {
    const end = Math.min(cursor + maxLength, text.length);
    let sliceEnd = end;
    const lastParagraph = text.lastIndexOf('\n\n', end);
    const lastSentence = text.lastIndexOf('. ', end);

    if (lastParagraph > cursor + maxLength * 0.5) {
      sliceEnd = lastParagraph;
    } else if (lastSentence > cursor + maxLength * 0.5) {
      sliceEnd = lastSentence + 1;
    }

    chunks.push(text.slice(cursor, sliceEnd).trim());
    cursor = sliceEnd;
  }

  return chunks.filter(Boolean);
}

async function summarizeChunk(chunk, index, total) {
  const prompt = `
Voce e um assistente especializado em analisar treinamentos corporativos.
Analise o bloco ${index} de ${total} da transcricao abaixo e gere uma sintese fiel.
Inclua objetivos do treinamento, conceitos ensinados, processos citados, termos importantes e possiveis perguntas respondidas pelo bloco.
Nao invente informacoes que nao estejam no texto.

Transcricao:
${chunk}
`.trim();

  return callOllama(prompt);
}

async function generateJsonAnalysis(transcript) {
  const prompt = createAnalysisPrompt(transcript);
  const raw = await callOllama(prompt, true);
  return parseJsonFromModel(raw);
}

function createAnalysisPrompt(transcript) {
  return `
Você é um assistente especializado em analisar treinamentos corporativos. Com base na transcrição abaixo, retorne APENAS um JSON válido com:
{
  "short_summary": "",
  "detailed_summary": "",
  "topics": [],
  "keywords": [],
  "category": "",
  "qa": [
    {
      "question": "",
      "answer": ""
    }
  ]
}

Regras:
- "short_summary": escreva entre 2 e 4 frases objetivas.
- "detailed_summary": escreva um resumo completo em paragrafos, cobrindo contexto, conteudo ensinado, exemplos e conclusoes.
- "topics": liste de 5 a 12 topicos principais.
- "keywords": liste de 8 a 20 palavras-chave ou expressoes importantes.
- "category": sugira uma categoria curta para classificar o treinamento.
- "qa": crie de 5 a 12 perguntas e respostas que ajudem alguem a revisar o conteudo.
- Nao inclua Markdown, comentarios ou texto fora do JSON.
- Nao invente informacoes que nao estejam sustentadas pela transcricao.

Transcrição:
${transcript}
`.trim();
}

async function askQuestionAboutVideo({ question, transcript, video }) {
  const context = buildQuestionContext(question, transcript, video);
  const prompt = `
Voce e um assistente especializado em responder perguntas sobre treinamentos corporativos.
Responda em portugues do Brasil, de forma clara e objetiva, usando apenas o contexto abaixo.
Se a resposta nao estiver no contexto, diga que nao encontrou essa informacao na transcricao/resumo.

Contexto do treinamento:
${context}

Pergunta:
${question}
`.trim();

  return callOllama(prompt);
}

function buildQuestionContext(question, transcript, video = {}) {
  const parts = [
    `Arquivo: ${video.filename || 'video'}`,
    `Categoria: ${video.category || 'nao definida'}`,
    `Resumo curto: ${video.short_summary || 'nao gerado'}`,
    `Resumo detalhado: ${video.detailed_summary || 'nao gerado'}`,
    `Topicos: ${(video.topics || []).join(', ') || 'nao gerados'}`,
    `Palavras-chave: ${(video.keywords || []).join(', ') || 'nao geradas'}`,
    `Perguntas e respostas existentes: ${formatQa(video.qa || [])}`,
    `Trechos relevantes da transcricao:\n${selectRelevantTranscript(question, transcript)}`
  ];

  return parts.join('\n\n');
}

function formatQa(qa) {
  if (!qa.length) return 'nao geradas';
  return qa
    .slice(0, 12)
    .map((item) => `Pergunta: ${item.question || ''}\nResposta: ${item.answer || ''}`)
    .join('\n');
}

function selectRelevantTranscript(question, transcript) {
  if (!transcript) return 'transcricao nao disponivel';

  const chunks = splitText(transcript, 1800);
  const terms = normalizeTerms(question);
  const scored = chunks.map((chunk, index) => ({
    index,
    chunk,
    score: scoreChunk(chunk, terms)
  }));

  const selected = scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .sort((a, b) => a.index - b.index)
    .map((item) => item.chunk);

  return selected.join('\n\n---\n\n') || transcript.slice(0, 7000);
}

function normalizeTerms(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/i)
    .filter((term) => term.length > 2);
}

function scoreChunk(chunk, terms) {
  const normalized = chunk
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return terms.reduce((score, term) => {
    return score + (normalized.includes(term) ? 1 : 0);
  }, 0);
}

async function callOllama(prompt, jsonMode = false) {
  const { baseUrl, model } = getOllamaConfig();
  const response = await fetch(`${baseUrl}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt,
      stream: false,
      format: jsonMode ? 'json' : undefined
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Ollama respondeu com HTTP ${response.status}: ${body}`);
  }

  const data = await response.json();
  return data.response || '';
}

function parseJsonFromModel(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('O modelo nao retornou um JSON valido.');
    }
    return JSON.parse(match[0]);
  }
}

function normalizeAnalysis(analysis) {
  return {
    short_summary: String(analysis.short_summary || ''),
    detailed_summary: String(analysis.detailed_summary || ''),
    topics: Array.isArray(analysis.topics) ? analysis.topics : [],
    keywords: Array.isArray(analysis.keywords) ? analysis.keywords : [],
    category: String(analysis.category || ''),
    qa: Array.isArray(analysis.qa) ? analysis.qa : []
  };
}

module.exports = {
  analyzeTranscript,
  askQuestionAboutVideo,
  getExpectedSummaryPath,
  splitText
};

function getExpectedSummaryPath(videoFilename) {
  return path.join(summariesDir, `${path.parse(videoFilename).name}.json`);
}
