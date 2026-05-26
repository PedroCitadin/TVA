const fs = require('fs/promises');
const path = require('path');
const { execFile } = require('child_process');

const transcriptsDir = path.join(__dirname, '..', '..', 'transcripts');

function execFileAsync(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { windowsHide: true, ...options },
      (error, stdout, stderr) => {
        if (error) {
          error.stdout = stdout;
          error.stderr = stderr;
          reject(error);
          return;
        }
        resolve({ stdout, stderr });
      }
    );

    child.stdout?.on('data', (data) => process.stdout.write(data));
    child.stderr?.on('data', (data) => process.stderr.write(data));
  });
}

async function transcribeAudio(audioPath) {
  await fs.mkdir(transcriptsDir, { recursive: true });
  const model = process.env.WHISPER_MODEL || 'medium';
  const language = process.env.WHISPER_LANGUAGE || 'Portuguese';
  const device = process.env.WHISPER_DEVICE || 'cuda';
  const cudaVisibleDevices = process.env.CUDA_VISIBLE_DEVICES || '0';
  const env = {
    ...process.env,
    CUDA_VISIBLE_DEVICES: cudaVisibleDevices
  };

  console.log(
    `[whisper] Transcrevendo "${audioPath}" com modelo ${model} no device ${device} ` +
      `(CUDA_VISIBLE_DEVICES=${cudaVisibleDevices})`
  );
  await execFileAsync('whisper', [
    audioPath,
    '--language',
    language,
    '--model',
    model,
    '--device',
    device,
    '--output_format',
    'txt',
    '--output_dir',
    transcriptsDir
  ], { env });

  const transcriptPath = getExpectedTranscriptPath(audioPath);
  const transcript = await fs.readFile(transcriptPath, 'utf8');
  return { transcriptPath, transcript };
}

module.exports = {
  transcribeAudio,
  getExpectedTranscriptPath
};

function getExpectedTranscriptPath(audioPath) {
  return path.join(transcriptsDir, `${path.parse(audioPath).name}.txt`);
}
