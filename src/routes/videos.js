const express = require('express');
const { all, get, parseVideo } = require('../db');
const { scanVideos } = require('../services/videoScanner');
const {
  enqueueVideo,
  enqueueAllPending,
  getVideo,
  hydrateVideoFiles
} = require('../services/processor');
const { askQuestionAboutVideo } = require('../services/ollamaService');

const router = express.Router();

router.get('/api/videos', async (req, res, next) => {
  try {
    const rows = await all('SELECT * FROM videos ORDER BY created_at DESC');
    res.json(rows.map(parseVideo));
  } catch (error) {
    next(error);
  }
});

router.post('/api/videos/scan', async (req, res, next) => {
  try {
    const videos = await scanVideos();
    res.json({ ok: true, videos });
  } catch (error) {
    next(error);
  }
});

router.post('/api/videos/:id/process', async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const video = await getVideo(id);
    if (!video) {
      res.status(404).json({ error: 'Video nao encontrado.' });
      return;
    }

    enqueueVideo(id);
    res.status(202).json({ ok: true, message: 'Processamento iniciado.' });
  } catch (error) {
    next(error);
  }
});

router.post('/api/videos/process-all', async (req, res, next) => {
  try {
    const count = await enqueueAllPending();
    res.status(202).json({ ok: true, queued: count });
  } catch (error) {
    next(error);
  }
});

router.get('/api/videos/:id', async (req, res, next) => {
  try {
    const video = await hydrateVideoFiles(await getVideo(Number.parseInt(req.params.id, 10)));
    if (!video) {
      res.status(404).json({ error: 'Video nao encontrado.' });
      return;
    }
    res.json(video);
  } catch (error) {
    next(error);
  }
});

router.post('/api/videos/:id/chat', async (req, res, next) => {
  try {
    const question = String(req.body.question || '').trim();
    if (!question) {
      res.status(400).json({ error: 'Informe uma pergunta.' });
      return;
    }

    const video = await hydrateVideoFiles(await getVideo(Number.parseInt(req.params.id, 10)));
    if (!video) {
      res.status(404).json({ error: 'Video nao encontrado.' });
      return;
    }

    if (!video.transcript && !video.short_summary && !video.detailed_summary) {
      res.status(409).json({
        error: 'Processe o video antes de conversar sobre o conteudo.'
      });
      return;
    }

    const answer = await askQuestionAboutVideo({
      question,
      transcript: video.transcript,
      video
    });

    res.json({ answer });
  } catch (error) {
    next(error);
  }
});

router.get('/api/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.json([]);
      return;
    }

    const like = `%${q}%`;
    const rows = await all(
      `SELECT * FROM videos
       WHERE filename LIKE ?
          OR filepath LIKE ?
          OR short_summary LIKE ?
          OR detailed_summary LIKE ?
          OR topics_json LIKE ?
          OR keywords_json LIKE ?
          OR category LIKE ?
          OR qa_json LIKE ?
          OR transcript_path IN (
            SELECT transcript_path FROM videos WHERE transcript_path LIKE ?
          )
       ORDER BY updated_at DESC`,
      [like, like, like, like, like, like, like, like, like]
    );

    const withTranscriptMatches = [];
    for (const row of rows) {
      withTranscriptMatches.push(parseVideo(row));
    }

    const directRows = await all('SELECT * FROM videos ORDER BY updated_at DESC');
    for (const row of directRows) {
      if (rows.some((matched) => matched.id === row.id)) continue;
      const video = parseVideo(row);
      const hydrated = await hydrateVideoFiles(video);
      if (hydrated.transcript.toLowerCase().includes(q.toLowerCase())) {
        withTranscriptMatches.push(video);
      }
    }

    res.json(withTranscriptMatches);
  } catch (error) {
    next(error);
  }
});

router.get('/', async (req, res, next) => {
  try {
    const rows = await all('SELECT * FROM videos ORDER BY created_at DESC');
    res.render('index', {
      videos: rows.map(parseVideo),
      query: ''
    });
  } catch (error) {
    next(error);
  }
});

router.get('/videos/:id', async (req, res, next) => {
  try {
    const row = await get('SELECT * FROM videos WHERE id = ?', [req.params.id]);
    const video = await hydrateVideoFiles(parseVideo(row));
    if (!video) {
      res.status(404).render('video', {
        video: null,
        transcript: '',
        error: 'Video nao encontrado.'
      });
      return;
    }

    res.render('video', {
      video,
      transcript: video.transcript,
      error: null
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
