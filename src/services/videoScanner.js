const fs = require('fs/promises');
const path = require('path');
const { run, get, all, parseVideo } = require('../db');

const videoExtensions = new Set([
  '.mp4',
  '.mov',
  '.mkv',
  '.avi',
  '.webm',
  '.m4v',
  '.wmv'
]);

const videosDir = path.join(__dirname, '..', '..', 'videos');

async function scanVideos() {
  console.log('[scan] Escaneando pasta de videos:', videosDir);
  await fs.mkdir(videosDir, { recursive: true });

  const entries = await fs.readdir(videosDir, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .filter((filename) => videoExtensions.has(path.extname(filename).toLowerCase()));

  let created = 0;
  let updated = 0;

  for (const filename of files) {
    const filepath = path.join(videosDir, filename);
    const existing = await get('SELECT id FROM videos WHERE filename = ?', [filename]);

    if (existing) {
      await run(
        'UPDATE videos SET filepath = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [filepath, existing.id]
      );
      updated += 1;
    } else {
      await run(
        `INSERT INTO videos (filename, filepath, status)
         VALUES (?, ?, 'pendente')`,
        [filename, filepath]
      );
      created += 1;
    }
  }

  console.log(`[scan] Finalizado. Novos: ${created}. Atualizados: ${updated}.`);
  const rows = await all('SELECT * FROM videos ORDER BY created_at DESC');
  return rows.map(parseVideo);
}

module.exports = {
  scanVideos,
  videoExtensions,
  videosDir
};
