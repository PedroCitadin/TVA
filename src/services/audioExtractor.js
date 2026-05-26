const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

const audiosDir = path.join(__dirname, '..', '..', 'audios');

function execFileAsync(command, args) {
  return new Promise((resolve, reject) => {
    const child = execFile(command, args, { windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });

    child.stdout?.on('data', (data) => process.stdout.write(data));
    child.stderr?.on('data', (data) => process.stderr.write(data));
  });
}

async function extractAudio(video) {
  await fs.mkdir(audiosDir, { recursive: true });
  const audioPath = getExpectedAudioPath(video.filename);

  console.log(`[audio] Extraindo audio de "${video.filename}" para "${audioPath}"`);
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    video.filepath,
    '-vn',
    '-acodec',
    'pcm_s16le',
    '-ar',
    '16000',
    '-ac',
    '1',
    audioPath
  ]);

  return audioPath;
}

async function getDuration(filepath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'default=noprint_wrappers=1:nokey=1',
      filepath
    ]);
    const seconds = Number.parseFloat(stdout.trim());
    if (!Number.isFinite(seconds)) return null;
    return formatDuration(seconds);
  } catch (error) {
    console.warn('[ffprobe] Nao foi possivel obter duracao:', error.message);
    return null;
  }
}

function formatDuration(totalSeconds) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

module.exports = {
  extractAudio,
  getDuration,
  getExpectedAudioPath
};

function getExpectedAudioPath(filename) {
  const baseName = path.parse(filename).name;
  return path.join(audiosDir, `${baseName}.wav`);
}
