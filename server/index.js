import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { ROOT } from './db.js';
import { AppError, providerStatus } from './ai.js';
import authRoutes from './routes/auth.js';
import chatRoutes from './routes/chats.js';
import aiRoutes from './routes/ai.js';
import fileRoutes from './routes/files.js';
import shareRoutes, { renderSharePage } from './routes/share.js';
import voiceRoutes from './routes/voice.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob: data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
  );
  next();
});

app.use(express.json({ limit: '3mb' }));

app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 's7kgbt', time: new Date().toISOString() });
});

// Public provider status (no secrets, only booleans/models). Registered here because the
// routers below mount requireAuth at the router level, which would otherwise answer 401
// before this route is ever reached.
app.get('/api/config', (req, res) => {
  res.json({ providers: providerStatus() });
});

app.use('/api/auth', authRoutes);
app.use('/api', chatRoutes);
app.use('/api', aiRoutes);
app.use('/api', fileRoutes);
app.use('/api', voiceRoutes);
app.use('/api', shareRoutes);

// Public share pages render on the server so they open on any phone without an account.
app.get('/s/:shareId', (req, res) => {
  const html = renderSharePage(req.params.shareId);
  if (!html) return res.status(404).type('text/plain').send('Bu paylaşım bağlantısı geçersiz veya kaldırılmış.');
  res.setHeader('Cache-Control', 'no-store');
  res.type('html').send(html);
});
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Unknown API endpoint.' });
});

const distDir = path.join(ROOT, 'dist');
if (fs.existsSync(distDir)) {
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '1h',
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.type('text/plain').send('S7KGBT API is running. Run "npm run build" to build the web interface.');
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err instanceof AppError ? err.status : err.status || err.statusCode || 500;
  const code = err.code || (status === 413 ? 'payload_too_large' : 'server_error');
  if (status >= 500) console.error('[s7kgbt]', err);
  res.status(status).json({
    error: code,
    message:
      err instanceof AppError || status < 500
        ? err.message || 'Request failed.'
        : 'Something went wrong on the server. Please try again.',
  });
});

const PORT = Number(process.env.PORT) || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`S7KGBT listening on http://0.0.0.0:${PORT}`);
});
