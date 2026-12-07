/**
 * Live end-to-end check for real AI music generation.
 *
 * Proves the deployment generates actual audio with the configured provider, and that a
 * 3-minute request is reported honestly:
 *   - registers a throwaway account, requests mode=music with duration=180
 *   - downloads the produced track and measures its real length with ffprobe
 *   - asserts the audio is real (not placeholder) and that the reply never claims 3 minutes
 *     when the measured audio is shorter
 *
 * Usage: node scripts/music-live-check.mjs https://your-app-url [duration]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const base = (process.argv[2] || '').replace(/\/+$/, '');
const requestedDuration = Number(process.argv[3]) || 180;
if (!base) {
  console.error('usage: node scripts/music-live-check.mjs <base-url> [duration]');
  process.exit(2);
}

let failures = 0;
let cookie = '';

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function call(pathname, { method = 'GET', body, auth = true } = {}) {
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(auth && cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  for (const value of res.headers.getSetCookie?.() || []) {
    const pair = value.split(';')[0];
    if (pair.includes('=')) cookie = pair;
  }
  let data = null;
  let raw = '';
  try {
    raw = await res.text();
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  return { status: res.status, data, raw };
}

async function measure(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      filePath,
    ]);
    const value = Number.parseFloat(stdout.trim());
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

const config = await call('/api/config', { auth: false });
check('public config reports the music provider as connected', config.data?.providers?.music === true, JSON.stringify(config.data?.providers));
check('public config advertises a 180 second limit', config.data?.providers?.musicMaxSeconds === 180, String(config.data?.providers?.musicMaxSeconds));

const email = `music.live.${Date.now()}@example.com`;
const register = await call('/api/auth/register', {
  method: 'POST',
  auth: false,
  body: { email, name: 'Music Live Check', password: 'Sifre12345', language: 'en', theme: 'light' },
});
check('throwaway account created', register.status === 201, `status ${register.status}`);

if (register.status === 201) {
  console.log(`\n  generating ${requestedDuration}s of music (this can take a few minutes)...`);
  const started = Date.now();
  const gen = await call('/api/chat', {
    method: 'POST',
    body: { mode: 'music', message: 'calm ambient piano', duration: requestedDuration },
  });
  const elapsed = Math.round((Date.now() - started) / 1000);
  check('music request succeeded', gen.status === 200, `status ${gen.status} after ${elapsed}s; body: ${String(gen.raw || '').slice(0, 240)}`);

  const attachment = gen.data?.assistantMessage?.attachments?.[0];
  check('reply carries a generated audio attachment', attachment?.kind === 'music' && typeof attachment?.url === 'string', JSON.stringify(attachment));

  if (attachment?.url) {
    const fileRes = await fetch(`${base}${attachment.url}`, { headers: cookie ? { cookie } : {} });
    check('audio file is downloadable', fileRes.status === 200, `status ${fileRes.status}`);
    const buffer = Buffer.from(await fileRes.arrayBuffer());
    check('audio file contains real data (not an empty placeholder)', buffer.length > 50_000, `${buffer.length} bytes`);

    const tmp = path.join(os.tmpdir(), `music-live-${Date.now()}.mp3`);
    fs.writeFileSync(tmp, buffer);
    const seconds = await measure(tmp);
    fs.rmSync(tmp, { force: true });

    check('audio length is measurable', seconds !== null, String(seconds));
    check('audio is a real multi-second track', seconds !== null && seconds >= 5, `${seconds}s`);
    if (seconds !== null) {
      const withinLimit = Math.abs(seconds - requestedDuration) <= 3;
      console.log(`  info measured ${seconds.toFixed(1)}s of audio in ${elapsed}s (requested ${requestedDuration}s)`);
      check(`track honours the ${requestedDuration}s request (measured, tolerance 3s)`, withinLimit, `${seconds.toFixed(1)}s`);

      const content = String(gen.data?.assistantMessage?.content || '');
      if (!withinLimit) {
        check(
          'reply states the real shorter length instead of claiming the full request',
          /only produced|but the provider/i.test(content),
          content.slice(0, 240),
        );
      } else {
        check('reply reports the measured track length', /\d+s|\d+:\d{2}/.test(content), content.slice(0, 240));
      }
    }
  }

  const removed = await call('/api/auth/me', { method: 'DELETE' });
  check('throwaway account deleted', removed.status === 200 || removed.status === 204, `status ${removed.status}`);
}

if (failures > 0) {
  console.error(`\n${failures} live music check(s) failed`);
  process.exit(1);
}
console.log('\nall live music checks passed');
