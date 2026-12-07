/**
 * Verifies the Cloudflare Workers AI image contract used by server/ai.js:
 * endpoint URL, bearer auth, request format, response parsing and error mapping.
 * Run: node scripts/image-check.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ACCOUNT = 'a'.repeat(32);
const TOKEN = 'test-token-not-real-0000';
const T2I = '@cf/black-forest-labs/flux-1-schnell';
const EDIT = '@cf/black-forest-labs/flux-2-klein-4b';

process.env.IMAGE_API_KEY = TOKEN;
process.env.IMAGE_ACCOUNT_ID = ACCOUNT;
process.env.IMAGE_MODEL = T2I;
process.env.IMAGE_EDIT_MODEL = EDIT;

const { generateImage, imageDiagnostics } = await import('../server/ai.js');

let failures = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  ok   ${name}`))
    .catch((err) => {
      failures += 1;
      console.log(`  FAIL ${name}\n       ${err.message}`);
    });
}
function assert(cond, message) {
  if (!cond) throw new Error(message);
}

// A 1x1 PNG so mime sniffing has real bytes to inspect.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const calls = [];
function stubFetch(handler) {
  calls.length = 0;
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options);
  };
}
function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
function imageResponse(buffer, mime = 'image/png') {
  return new Response(buffer, { status: 200, headers: { 'content-type': mime } });
}

await check('text-to-image calls the Workers AI run endpoint with the account id and model', async () => {
  stubFetch(() => jsonResponse({ result: { image: PNG.toString('base64') }, success: true }));
  await generateImage({ prompt: 'a red apple', steps: 4 });
  const { url, options } = calls[0];
  assert(
    url === `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/ai/run/${T2I}`,
    `unexpected URL: ${url}`,
  );
  assert(options.method === 'POST', 'method must be POST');
});

await check('authentication uses the bearer token from IMAGE_API_KEY', async () => {
  assert(calls[0].options.headers.Authorization === `Bearer ${TOKEN}`, 'Authorization header missing the bearer token');
  assert(
    (calls[0].options.headers['Content-Type'] || '').includes('application/json'),
    'JSON content type required for text-to-image',
  );
});

await check('request body matches the published schema (prompt + steps only)', async () => {
  const body = JSON.parse(calls[0].options.body);
  assert(typeof body.prompt === 'string' && body.prompt.length > 0, 'prompt is required');
  assert(body.prompt.length <= 2048, 'prompt must stay within the 2048 character limit');
  assert(Number.isInteger(body.steps) && body.steps >= 1 && body.steps <= 8, 'steps must be an integer 1-8');
  const extra = Object.keys(body).filter((key) => !['prompt', 'steps'].includes(key));
  assert(extra.length === 0, `schema forbids additional properties, found: ${extra.join(', ')}`);
});

await check('base64 result is decoded to real image bytes with a sniffed mime type', async () => {
  stubFetch(() => jsonResponse({ result: { image: PNG.toString('base64') }, success: true }));
  const out = await generateImage({ prompt: 'a red apple' });
  assert(Buffer.isBuffer(out.buffer) && out.buffer.equals(PNG), 'decoded bytes do not match the provider image');
  assert(out.mime === 'image/png', `expected image/png, got ${out.mime}`);
  assert(out.edited === false, 'a fresh generation must not be flagged as an edit');
  assert(out.provider === 'cloudflare-workers-ai', 'provider must be reported as cloudflare-workers-ai');
});

await check('a binary image response is accepted as well as a JSON envelope', async () => {
  stubFetch(() => imageResponse(PNG));
  const out = await generateImage({ prompt: 'a red apple' });
  assert(out.buffer.equals(PNG), 'binary image body was not captured');
  assert(out.mime === 'image/png', 'content-type was not used as the mime type');
});

await check('steps outside the schema range are clamped instead of failing', async () => {
  stubFetch(() => jsonResponse({ result: { image: PNG.toString('base64') } }));
  await generateImage({ prompt: 'a red apple', steps: 99 });
  assert(JSON.parse(calls[0].options.body).steps === 8, 'steps should clamp to the maximum of 8');
});

const errorCases = [
  [401, 'image_auth_failed'],
  [403, 'image_auth_failed'],
  [404, 'image_model_missing'],
  [429, 'image_rate_limited'],
  [400, 'image_bad_request'],
  [422, 'image_bad_request'],
  [500, 'image_failed'],
];

for (const [status, code] of errorCases) {
  await check(`HTTP ${status} maps to ${code} as a 503 JSON error`, async () => {
    stubFetch(() => jsonResponse({ success: false, errors: [{ message: 'provider says no' }] }, status));
    let caught = null;
    try {
      await generateImage({ prompt: 'a red apple' });
    } catch (err) {
      caught = err;
    }
    assert(caught, 'the provider error was swallowed');
    assert(caught.code === code, `expected code ${code}, got ${caught.code}`);
    assert(caught.status === 503, `expected HTTP 503 (avoids proxy body masking), got ${caught.status}`);
    assert(/provider says no/.test(caught.message), 'the provider detail should be preserved for the user');
  });
}

await check('an image upload switches to the editing model and sends multipart input', async () => {
  stubFetch(() => jsonResponse({ result: { image: PNG.toString('base64') } }));
  const out = await generateImage({ prompt: 'make it blue', image: PNG, imageMime: 'image/png' });
  const { url, options } = calls[0];
  assert(url.includes(EDIT), `editing must use ${EDIT}, got ${url}`);
  assert(options.body instanceof FormData, 'editing must send multipart form data');
  assert(options.body.get('prompt') === 'make it blue', 'the edit instruction was not sent');
  assert(options.body.get('input_image') instanceof Blob, 'the source image was not attached');
  assert(out.edited === true, 'the result must be flagged as an edit');
});

await check('a rejected edit reports image_edit_unsupported with a clear limitation', async () => {
  stubFetch(() => jsonResponse({ success: false, errors: [{ message: 'invalid input' }] }, 400));
  let caught = null;
  try {
    await generateImage({ prompt: 'make it blue', image: PNG, imageMime: 'image/png' });
  } catch (err) {
    caught = err;
  }
  assert(caught, 'the edit failure was swallowed');
  assert(caught.code === 'image_edit_unsupported', `expected image_edit_unsupported, got ${caught.code}`);
  assert(/editing is unavailable/i.test(caught.message), 'the limitation must be explained to the user');
  assert(/text-to-image generation still works/i.test(caught.message), 'the message should say generation still works');
});

await check('an empty prompt is rejected before any provider call', async () => {
  stubFetch(() => jsonResponse({ result: { image: PNG.toString('base64') } }));
  let caught = null;
  try {
    await generateImage({ prompt: '   ' });
  } catch (err) {
    caught = err;
  }
  assert(caught?.code === 'empty_prompt', `expected empty_prompt, got ${caught?.code}`);
  assert(calls.length === 0, 'no provider request should be made for an empty prompt');
});

await check('a missing IMAGE_API_KEY reports not configured instead of fake output', async () => {
  const saved = process.env.IMAGE_API_KEY;
  process.env.IMAGE_API_KEY = '';
  stubFetch(() => jsonResponse({ result: { image: PNG.toString('base64') } }));
  let caught = null;
  try {
    await generateImage({ prompt: 'a red apple' });
  } catch (err) {
    caught = err;
  }
  process.env.IMAGE_API_KEY = saved;
  assert(caught?.code === 'image_not_configured', `expected image_not_configured, got ${caught?.code}`);
  assert(/IMAGE_API_KEY/.test(caught.message), 'the message must name the variable to add');
  assert(calls.length === 0, 'no request should be attempted without a key');
});

await check('diagnostics report the Cloudflare provider, endpoint and models', async () => {
  stubFetch(() => jsonResponse({ success: true, result: { status: 'active' } }));
  const info = await imageDiagnostics({ probe: false });
  assert(info.provider === 'cloudflare-workers-ai', `unexpected provider ${info.provider}`);
  assert(info.configured === true, 'configured should be true when the key is present');
  assert(info.model === T2I && info.editModel === EDIT, 'both models should be reported');
  assert(info.endpoint.includes('/ai/run/'), 'the endpoint shape should be documented');
  assert(!JSON.stringify(info).includes(TOKEN), 'diagnostics must never expose the API key');
});

await check('the client bundle never contains the key or the Cloudflare endpoint', async () => {
  const dir = path.join(process.cwd(), 'dist', 'assets');
  if (!fs.existsSync(dir)) return;
  const bundle = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith('.js'))
    .map((file) => fs.readFileSync(path.join(dir, file), 'utf8'))
    .join('\n');
  assert(!bundle.includes(TOKEN), 'the API key leaked into the client bundle');
  assert(!bundle.includes('api.cloudflare.com'), 'the provider endpoint must stay server-side');
  assert(!bundle.includes('IMAGE_API_KEY'.concat('=')), 'the key value must not be inlined in the client');
});

if (failures > 0) {
  console.log(`\n${failures} image check(s) failed`);
  process.exit(1);
}
console.log('\nall image checks passed');
