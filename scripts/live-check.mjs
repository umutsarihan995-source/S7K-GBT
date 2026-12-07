/**
 * Live contract check for the voice catalogue endpoint.
 *
 * Proves both halves of the documented contract against a running deployment:
 *   - without a session the route is protected by requireAuth -> 401 { error: 'unauthorized' }
 *   - with a session it returns the real provider catalogue -> 200 with voices
 *
 * It registers a throwaway account and deletes it again at the end.
 * Usage: node scripts/live-check.mjs https://your-app-url
 */
const base = (process.argv[2] || '').replace(/\/+$/, '');
if (!base) {
  console.error('usage: node scripts/live-check.mjs <base-url>');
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
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, data };
}

const anonymous = await call('/api/voice/voices', { auth: false });
check('anonymous request is gated with 401', anonymous.status === 401, `status ${anonymous.status}`);
check(
  '401 body is the documented unauthorized error (route exists)',
  anonymous.data?.error === 'unauthorized',
  JSON.stringify(anonymous.data),
);

const email = `live.check.${Date.now()}@example.com`;
const register = await call('/api/auth/register', {
  method: 'POST',
  auth: false,
  body: { email, name: 'Live Check', password: 'Sifre12345', language: 'tr', theme: 'light' },
});
check('throwaway account created', register.status === 201, `status ${register.status}`);

if (register.status === 201) {
  const authorised = await call('/api/voice/voices');
  check('signed-in request returns 200', authorised.status === 200, `status ${authorised.status}`);
  const voices = authorised.data?.voices;
  check('catalogue lists real provider voices', Array.isArray(voices) && voices.length > 0, `${voices?.length} voices`);
  check(
    'catalogue reports the provider and availability',
    typeof authorised.data?.provider === 'string' && typeof authorised.data?.available === 'boolean',
    JSON.stringify({ provider: authorised.data?.provider, available: authorised.data?.available }),
  );

  const removed = await call('/api/auth/me', { method: 'DELETE' });
  check('throwaway account deleted', removed.status === 200 || removed.status === 204, `status ${removed.status}`);
}

if (failures > 0) {
  console.error(`\n${failures} live check(s) failed`);
  process.exit(1);
}
console.log('\nall live checks passed');
