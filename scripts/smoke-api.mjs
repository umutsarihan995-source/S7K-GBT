/**
 * API regression smoke test for the chat background, chat menu actions (pin, lock,
 * share, project, files, archive, delete) and the voice catalogue.
 *
 * Runs the real server against a throwaway DATA_DIR so it never touches app data.
 * Usage: node scripts/smoke-api.mjs
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 3211;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = mkdtempSync(path.join(tmpdir(), 's7-smoke-'));
const root = path.resolve(import.meta.dirname, '..');

let cookie = '';
let failures = 0;

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.error(`  FAIL ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function api(pathname, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(cookie ? { cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.getSetCookie?.() || [];
  for (const value of setCookie) {
    const pair = value.split(';')[0];
    if (pair.startsWith('s7_session=') || pair.startsWith('session=')) cookie = pair;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      /* server not listening yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('server did not become ready');
}

const child = spawn(process.execPath, ['server/index.js'], {
  cwd: root,
  env: { ...process.env, DATA_DIR, PORT: String(PORT), NODE_ENV: 'test' },
  stdio: 'ignore',
});

try {
  await waitForServer();

  console.log('account + background');
  const email = `smoke.${Date.now()}@example.com`;
  const register = await api('/api/auth/register', {
    method: 'POST',
    body: { email, name: 'Smoke Test', password: 'Sifre12345', language: 'tr', theme: 'light' },
  });
  check('register returns 201', register.status === 201, `status ${register.status}`);
  check('account keeps the chosen language', register.data?.user?.language === 'tr');

  const background = await api('/api/preferences/background', {
    method: 'PATCH',
    body: { background: 'preset:sky' },
  });
  check('background save echoes value', background.data?.background === 'preset:sky');
  const me = await api('/api/auth/me');
  check('background persisted on the account', me.data?.user?.background === 'preset:sky');

  console.log('chat menu actions');
  const created = await api('/api/chats', { method: 'POST', body: { title: 'Smoke sohbet' } });
  check('chat created', created.status === 201 && Boolean(created.data?.chat?.id));
  const chatId = created.data.chat.id;

  const pin = await api(`/api/chats/${chatId}/pin`, { method: 'POST', body: {} });
  check('pin sets pinned', pin.data?.chat?.pinned === true);
  const unpin = await api(`/api/chats/${chatId}/pin`, { method: 'POST', body: { pinned: false } });
  check('unpin clears pinned', unpin.data?.chat?.pinned === false);

  const lock = await api(`/api/chats/${chatId}/lock`, { method: 'POST', body: { password: 'gizli1234' } });
  check('lock issues an unlock token', typeof lock.data?.unlockToken === 'string');
  const lockedRead = await api(`/api/chats/${chatId}`);
  check('locked chat is gated', lockedRead.status === 403 && lockedRead.data?.error === 'chat_locked');
  const lockedShare = await api(`/api/chats/${chatId}/share`, { method: 'POST', body: {} });
  check('locked chat cannot be shared', lockedShare.status === 409);
  const wrong = await api(`/api/chats/${chatId}/unlock`, { method: 'POST', body: { password: 'yanlis' } });
  check('wrong password rejected', wrong.status === 401);
  const unlocked = await api(`/api/chats/${chatId}/unlock`, { method: 'POST', body: { password: 'gizli1234' } });
  check('correct password unlocks', typeof unlocked.data?.unlockToken === 'string');
  const tokenRead = await api(`/api/chats/${chatId}`, {
    headers: { 'x-chat-unlock': unlocked.data.unlockToken },
  });
  check('unlock token opens the chat', tokenRead.status === 200 && Array.isArray(tokenRead.data?.messages));

  const unsetLock = await api(`/api/chats/${chatId}/lock/remove`, {
    method: 'POST',
    body: { password: 'gizli1234' },
  });
  check('lock removed', unsetLock.data?.chat?.locked === false);

  const share = await api(`/api/chats/${chatId}/share`, { method: 'POST', body: {} });
  check('share link created', typeof share.data?.shareId === 'string');
  const publicShare = await api(`/api/shared/${share.data.shareId}`);
  check(
    'shared chat readable without login',
    publicShare.status === 200 && Array.isArray(publicShare.data?.share?.messages),
    `status ${publicShare.status}`,
  );
  const revoke = await api(`/api/chats/${chatId}/share`, { method: 'DELETE' });
  check('share revoked', revoke.data?.ok === true);

  const files = await api(`/api/chats/${chatId}/files`);
  check('uploaded files listing works', Array.isArray(files.data?.files));

  const project = await api('/api/projects', { method: 'POST', body: { name: 'Smoke proje' } });
  check('project created', Boolean(project.data?.project?.id));
  const assigned = await api(`/api/chats/${chatId}`, {
    method: 'PATCH',
    body: { projectId: project.data.project.id },
  });
  check('chat added to project', assigned.data?.chat?.projectId === project.data.project.id);

  const archived = await api(`/api/chats/${chatId}`, { method: 'PATCH', body: { archived: true } });
  check('chat archived', archived.data?.chat?.archived === true);

  const voices = await api('/api/voice/voices');
  const catalog = voices.data || {};
  check(
    'voice catalogue shape is valid',
    Array.isArray(catalog.voices) && typeof catalog.providers === 'object' && catalog.providers?.device === true,
  );
  check(
    'voice catalogue only lists configured providers',
    catalog.voices.every((voice) => catalog.providers?.[voice.provider] === true),
  );
  const configuredCloud = Boolean(catalog.providers?.gemini || catalog.providers?.groq);
  check(
    'voice catalogue voices match configured providers',
    configuredCloud ? catalog.voices.length > 0 : catalog.voices.length === 0,
  );

  const emptyPreview = await api('/api/voice/preview', { method: 'POST', body: {} });
  check('voice preview requires a voice', emptyPreview.status === 400);

  const removed = await api(`/api/chats/${chatId}`, { method: 'DELETE' });
  check('chat deleted', removed.data?.ok === true);
  const list = await api('/api/chats');
  const stillThere = (list.data?.chats || []).some((chat) => chat.id === chatId);
  check('deleted chat gone from history', !stillThere);
} catch (error) {
  failures += 1;
  console.error('  FAIL unexpected error:', error.message);
} finally {
  child.kill('SIGTERM');
  rmSync(DATA_DIR, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n${failures} smoke check(s) failed`);
  process.exit(1);
}
console.log('\nall smoke checks passed');
