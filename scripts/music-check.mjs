/**
 * Focused checks for the music generation pipeline:
 *  - the 180 second product limit and its clamping
 *  - real duration measurement with ffprobe (so a 3-minute claim needs real audio)
 *  - joining provider clips into one genuine 3-minute file
 *  - the honest "not configured" path: no placeholder audio without MUSIC_API_KEY
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  generateMusic,
  normaliseMusicDuration,
  measureAudioSeconds,
  concatAudioFiles,
  MUSIC_MAX_SECONDS,
  MUSIC_MIN_SECONDS,
} from '../server/ai.js';

const execFileAsync = promisify(execFile);
let failures = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

check('product limit is 180 seconds', MUSIC_MAX_SECONDS === 180, String(MUSIC_MAX_SECONDS));
check('minimum is 5 seconds', MUSIC_MIN_SECONDS === 5, String(MUSIC_MIN_SECONDS));
check('180 is accepted unchanged', normaliseMusicDuration(180) === 180, String(normaliseMusicDuration(180)));
check('longer requests clamp to 180', normaliseMusicDuration(600) === 180, String(normaliseMusicDuration(600)));
check('shorter requests clamp to 5', normaliseMusicDuration(2) === 5, String(normaliseMusicDuration(2)));
check('missing duration falls back to 30', normaliseMusicDuration(undefined) === 30, String(normaliseMusicDuration(undefined)));
check('string duration is parsed', normaliseMusicDuration('120') === 120, String(normaliseMusicDuration('120')));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's7kgbt-music-check-'));
try {
  const clipA = path.join(dir, 'clip-a.mp3');
  const clipB = path.join(dir, 'clip-b.mp3');
  await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90', '-q:a', '9', clipA]);
  await execFileAsync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=90', '-q:a', '9', clipB]);

  const single = await measureAudioSeconds(clipA);
  check('a 90s clip measures as 90s', single !== null && Math.abs(single - 90) < 1, String(single));

  const joined = path.join(dir, 'track.mp3');
  await concatAudioFiles([clipA, clipB], joined);
  const total = await measureAudioSeconds(joined);
  check('joining two clips produces a real 180s track', total !== null && Math.abs(total - 180) < 1.5, String(total));
  check('joined file is real audio data', fs.statSync(joined).size > 100_000, `${fs.statSync(joined).size} bytes`);

  const previousKey = process.env.MUSIC_API_KEY;
  delete process.env.MUSIC_API_KEY;
  let error = null;
  try {
    await generateMusic({ prompt: 'calm ambient piano', duration: 180 });
  } catch (caught) {
    error = caught;
  }
  if (previousKey !== undefined) process.env.MUSIC_API_KEY = previousKey;
  check(
    'without MUSIC_API_KEY the API reports not configured instead of fake audio',
    error?.status === 503 && error?.code === 'music_not_configured',
    `${error?.status} ${error?.code}`,
  );
  check(
    'the not-configured message names the provider and where to get a token',
    /Replicate/.test(error?.message || '') && /replicate\.com\/account\/api-tokens/.test(error?.message || ''),
    error?.message,
  );
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n${failures} music check(s) failed`);
  process.exit(1);
}
console.log('\nall music checks passed');
