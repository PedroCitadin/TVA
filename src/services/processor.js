const fs = require('fs/promises');
const { get, run, parseVideo } = require('../db');
const { extractAudio, getDuration, getExpectedAudioPath } = require('./audioExtractor');
const { transcribeAudio, getExpectedTranscriptPath } = require('./whisperService');
const { analyzeTranscript, getExpectedSummaryPath } = require('./ollamaService');

const activeJobs = new Set();

async function updateStatus(id, status, extra = {}) {
  const fields = ['status = ?', 'updated_at = CURRENT_TIMESTAMP'];
  const values = [status];

  for (const [key, value] of Object.entries(extra)) {
    fields.push(`${key} = ?`);
    values.push(value);
  }

  values.push(id);
  await run(`UPDATE videos SET ${fields.join(', ')} WHERE id = ?`, values);
  console.log(`[video:${id}] Status: ${status}`);
}

async function processVideo(id) {
  if (activeJobs.has(id)) {
    console.log(`[video:${id}] Processamento ja esta em andamento.`);
    return getVideo(id);
  }

  activeJobs.add(id);

  try {
    const video = await getVideo(id);
    if (!video) throw new Error('Video nao encontrado.');

    const duration = await getDuration(video.filepath);
    await run('UPDATE videos SET duration = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
      duration,
      id
    ]);

    await updateStatus(id, 'extraindo áudio', { error_message: null });
    const audioPath = await ensureAudio(video);
    await updateStatus(id, 'transcrevendo', {
      audio_path: audioPath,
      duration
    });
    const { transcriptPath, transcript } = await ensureTranscript(video, audioPath);

    await updateStatus(id, 'resumindo', {
      transcript_path: transcriptPath
    });
    const { summaryPath, analysis } = await ensureAnalysis(video, transcript);

    await updateStatus(id, 'concluído', {
      summary_path: summaryPath,
      short_summary: analysis.short_summary,
      detailed_summary: analysis.detailed_summary,
      topics_json: JSON.stringify(analysis.topics),
      keywords_json: JSON.stringify(analysis.keywords),
      category: analysis.category,
      qa_json: JSON.stringify(analysis.qa),
      error_message: null,
      processed_at: new Date().toISOString()
    });

    console.log(`[video:${id}] Processamento concluido.`);
    return getVideo(id);
  } catch (error) {
    console.error(`[video:${id}] Erro:`, error);
    await updateStatus(id, 'erro', {
      error_message: error.message || String(error)
    });
    throw error;
  } finally {
    activeJobs.delete(id);
  }
}

function enqueueVideo(id) {
  processVideo(id).catch((error) => {
    console.error(`[queue] Falha no processamento do video ${id}:`, error.message);
  });
}

async function enqueueAllPending() {
  const rows = await require('../db').all(
    "SELECT id FROM videos WHERE status IN ('pendente', 'erro') ORDER BY created_at ASC"
  );

  for (const row of rows) {
    enqueueVideo(row.id);
  }

  return rows.length;
}

async function getVideo(id) {
  const row = await get('SELECT * FROM videos WHERE id = ?', [id]);
  return parseVideo(row);
}

async function ensureAudio(video) {
  const existingPath = video.audio_path || getExpectedAudioPath(video.filename);
  if (await hasFile(existingPath)) {
    console.log(`[video:${video.id}] Audio existente reaproveitado: ${existingPath}`);
    return existingPath;
  }

  return extractAudio(video);
}

async function ensureTranscript(video, audioPath) {
  const existingPath = video.transcript_path || getExpectedTranscriptPath(audioPath);
  if (await hasFile(existingPath)) {
    console.log(`[video:${video.id}] Transcricao existente reaproveitada: ${existingPath}`);
    return {
      transcriptPath: existingPath,
      transcript: await fs.readFile(existingPath, 'utf8')
    };
  }

  return transcribeAudio(audioPath);
}

async function ensureAnalysis(video, transcript) {
  if (hasCompleteAnalysis(video) && await hasFile(video.summary_path)) {
    console.log(`[video:${video.id}] Resumo existente reaproveitado: ${video.summary_path}`);
    return {
      summaryPath: video.summary_path,
      analysis: {
        short_summary: video.short_summary,
        detailed_summary: video.detailed_summary,
        topics: video.topics,
        keywords: video.keywords,
        category: video.category,
        qa: video.qa
      }
    };
  }

  const existingSummaryPath = video.summary_path || getExpectedSummaryPath(video.filename);
  if (await hasFile(existingSummaryPath)) {
    const fileAnalysis = await readSummaryJson(existingSummaryPath);
    if (fileAnalysis) {
      console.log(`[video:${video.id}] Analise JSON existente reaproveitada: ${existingSummaryPath}`);
      return {
        summaryPath: existingSummaryPath,
        analysis: fileAnalysis
      };
    }
  }

  return analyzeTranscript(transcript, video.filename);
}

function hasCompleteAnalysis(video) {
  return Boolean(
    video.short_summary &&
    video.detailed_summary &&
    video.category &&
    Array.isArray(video.topics) &&
    video.topics.length > 0 &&
    Array.isArray(video.keywords) &&
    video.keywords.length > 0
  );
}

async function readSummaryJson(filepath) {
  try {
    const raw = await fs.readFile(filepath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      short_summary: String(parsed.short_summary || ''),
      detailed_summary: String(parsed.detailed_summary || ''),
      topics: Array.isArray(parsed.topics) ? parsed.topics : [],
      keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [],
      category: String(parsed.category || ''),
      qa: Array.isArray(parsed.qa) ? parsed.qa : []
    };
  } catch {
    return null;
  }
}

async function hasFile(filepath) {
  if (!filepath) return false;
  try {
    const stat = await fs.stat(filepath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

async function hydrateVideoFiles(video) {
  if (!video) return null;

  const transcript = video.transcript_path
    ? await readOptional(video.transcript_path)
    : '';
  const summary = video.summary_path
    ? await readOptional(video.summary_path)
    : '';

  return {
    ...video,
    transcript,
    summary
  };
}

async function readOptional(filepath) {
  try {
    return await fs.readFile(filepath, 'utf8');
  } catch {
    return '';
  }
}

module.exports = {
  processVideo,
  enqueueVideo,
  enqueueAllPending,
  getVideo,
  hydrateVideoFiles
};
