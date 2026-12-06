import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import rateLimit from 'express-rate-limit';
import session from 'express-session';
import helmet from 'helmet';
import multer from 'multer';
import { aiStatus, unavailable } from './ai-adapter.mjs';

const execFileAsync = promisify(execFile);
const webRoot = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(webRoot, '..');
const publicRoot = path.join(webRoot, 'public');
const tempRoot = path.resolve(process.env.TEMP_STORAGE_DIR || path.join(os.tmpdir(), 'task-analyzer-web'));
const port = Number(process.env.PORT || 3000);
const production = process.env.NODE_ENV === 'production';
const sessionSecret = process.env.SESSION_SECRET;
if (production && (!sessionSecret || sessionSecret.length < 32)) {
  throw new Error('Set SESSION_SECRET to a random value of at least 32 characters.');
}

const allowed = {
  'pdf-word': ['pdf'], 'word-pdf': ['doc', 'docx'],
  'image-word': ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'bmp'],
  'image-pdf': ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'bmp'],
  'pdf-image': ['pdf'], 'pdf-text': ['pdf'],
  'image-text': ['png', 'jpg', 'jpeg', 'webp', 'tif', 'tiff', 'bmp'],
  'excel-pdf': ['xls', 'xlsx', 'ods'], 'ppt-pdf': ['ppt', 'pptx', 'odp'],
  merge: ['pdf'], split: ['pdf'], compress: ['pdf'], rotate: ['pdf'],
  extract: ['pdf'], reorder: ['pdf'],
};
const outputExtension = {
  'pdf-word': 'docx', 'word-pdf': 'pdf', 'image-word': 'docx',
  'image-pdf': 'pdf', 'pdf-image': 'zip', 'pdf-text': 'txt',
  'image-text': 'txt', 'excel-pdf': 'pdf', 'ppt-pdf': 'pdf',
  merge: 'pdf', split: 'zip', compress: 'pdf', rotate: 'pdf',
  extract: 'pdf', reorder: 'pdf',
};
const jobs = new Map();
const conversionQueue = [];
let activeConversions = 0;
const MAX_ACTIVE_CONVERSIONS = 1;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_TOTAL_BYTES = 150 * 1024 * 1024;
const MAX_FILES = 15;
const JOB_TTL_MS = 15 * 60 * 1000;
const PYTHON = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

await fs.mkdir(tempRoot, { recursive: true });

const app = express();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'blob:'],
      workerSrc: ["'self'", 'blob:'], connectSrc: ["'self'"],
      objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(session({
  name: 'task-analyzer.sid',
  secret: sessionSecret || crypto.randomBytes(32).toString('hex'),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: production, maxAge: 2 * 60 * 60 * 1000 },
}));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 120, standardHeaders: 'draft-8', legacyHeaders: false }));
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.get('origin');
    if (origin && new URL(origin).host !== req.get('host')) return res.status(403).json({ error: 'cross_origin_request' });
    if (!req.session.csrfToken || req.get('x-csrf-token') !== req.session.csrfToken) {
      return res.status(403).json({ error: 'csrf_check_failed' });
    }
  }
  next();
});

app.get('/api/state', (req, res) => {
  req.session.csrfToken ||= crypto.randomBytes(32).toString('base64url');
  const auth = req.session.chatgptAuthorization;
  const connected = auth?.connected === true && auth?.planUsageAuthorized === true;
  res.json({
    webMode: true,
    csrfToken: req.session.csrfToken,
    sdkAvailable: false,
    provider: 'chatgpt',
    session: { status: connected ? 'connected' : 'disconnected', sharing: connected },
    profiles: [], models: [], selectedModel: '',
    ai: aiStatus(),
  });
});
app.get('/api/ai/status', (_req, res) => res.json(aiStatus()));
app.all('/api/ai/*path', (_req, res) => unavailable(res));

function requireChatGPTAuthorization(req, res, next) {
  const auth = req.session.chatgptAuthorization;
  if (auth?.connected === true && auth?.planUsageAuthorized === true) return next();
  return res.status(403).json({
    error: 'chatgpt_authorization_required',
    message: 'Connect and authorize ChatGPT before using document tools.',
  });
}

const uploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false });
const makeUpload = ({ maxFiles = MAX_FILES, fileFilter } = {}) => multer({
  storage: multer.diskStorage({
    destination(req, _file, callback) { callback(null, req.uploadDir); },
    filename(_req, file, callback) {
      const ext = path.extname(file.originalname).toLowerCase();
      callback(null, `${crypto.randomUUID()}${ext}`);
    },
  }),
  limits: { fileSize: MAX_FILE_BYTES, files: maxFiles, fields: 12, parts: maxFiles + 12 },
  fileFilter,
});

async function startUpload(req, res, next) {
  try {
    req.uploadId = crypto.randomUUID();
    req.uploadDir = path.join(tempRoot, req.uploadId, 'input');
    await fs.mkdir(req.uploadDir, { recursive: true, mode: 0o700 });
    next();
  } catch (error) { next(error); }
}

const converterUpload = makeUpload();
const ocrUpload = makeUpload({ maxFiles: 1, fileFilter(_req, file, callback) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp', '.tif', '.tiff', '.bmp'].includes(ext)) return callback(new Error('Choose a supported image file.'));
  callback(null, true);
} });

function safeBaseName(name) {
  const stem = path.parse(String(name || 'file')).name
    .normalize('NFKC').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
  return stem || 'file';
}

function runPython(args, timeout) {
  return execFileAsync(PYTHON, args, { cwd: projectRoot, timeout, maxBuffer: 2 * 1024 * 1024, windowsHide: true });
}

async function processConversion(job) {
  job.status = 'running';
  const outDir = path.join(job.directory, 'output');
  await fs.mkdir(outDir, { recursive: true, mode: 0o700 });
  const batch = job.options.tool !== 'merge' && job.files.length > 1;
  const groups = batch ? job.files.map((file) => [file]) : [job.files];
  const results = [];
  const errors = [];
  for (const [index, group] of groups.entries()) {
    const source = group[0];
    const outName = `${safeBaseName(source.originalname)}-${job.options.tool}${batch && index ? `-${index + 1}` : ''}.${outputExtension[job.options.tool]}`;
    const destination = path.join(outDir, `${index}-${outName}`);
    const args = [path.join(projectRoot, 'converter.py'), '--tool', job.options.tool,
      '--output', destination, '--pages', job.options.pages.slice(0, 1000),
      '--angle', String([90, 180, 270].includes(job.options.angle) ? job.options.angle : 90)];
    if (job.options.scan) args.push('--scan');
    args.push('--mode', job.options.mode, '--', ...group.map((file) => file.path));
    try {
      await runPython(args, 10 * 60 * 1000);
      const stat = await fs.stat(destination);
      if (!stat.isFile() || !stat.size) throw new Error('No output was produced.');
      results.push({ path: destination, name: outName });
    } catch (error) {
      errors.push(`${source.originalname}: ${String(error.stderr || error.message).trim().slice(0, 1200)}`);
    }
  }
  job.results = results;
  job.errors = errors;
  job.status = results.length ? 'completed' : 'failed';
  job.expiresAt = Date.now() + JOB_TTL_MS;
  await fs.rm(path.join(job.directory, 'input'), { recursive: true, force: true });
}

function startQueuedConversions() {
  while (activeConversions < MAX_ACTIVE_CONVERSIONS && conversionQueue.length) {
    const job = conversionQueue.shift();
    if (!jobs.has(job.id) || job.status !== 'queued') continue;
    activeConversions++;
    processConversion(job).catch(async (error) => {
      job.status = 'failed';
      job.errors = [String(error.message || error).slice(0, 1200)];
      job.expiresAt = Date.now() + JOB_TTL_MS;
      await fs.rm(path.join(job.directory, 'input'), { recursive: true, force: true }).catch(() => {});
    }).finally(() => {
      activeConversions--;
      startQueuedConversions();
    });
  }
}

app.post('/api/converter/run', requireChatGPTAuthorization, uploadLimiter, startUpload, (req, res, next) => {
  converterUpload.array('files', MAX_FILES)(req, res, async (uploadError) => {
    if (uploadError) return next(uploadError);
    const files = req.files || [];
    try {
      if (!files.length) {
        await fs.rm(path.join(tempRoot, req.uploadId), { recursive: true, force: true });
        return res.status(400).json({ error: 'no_files', message: 'Select at least one file.' });
      }
      const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
      if (totalBytes > MAX_TOTAL_BYTES) {
        await fs.rm(path.join(tempRoot, req.uploadId), { recursive: true, force: true });
        return res.status(413).json({ error: 'total_size_limit', message: 'Selected files exceed the 150 MB total upload limit.' });
      }
      const tool = String(req.body.tool || '');
      if (!allowed[tool]) throw Object.assign(new Error('Unknown conversion tool.'), { status: 400 });
      const mode = ['layout', 'visual', 'ocr', 'ai'].includes(req.body.mode) ? req.body.mode : 'layout';
      if (mode === 'ai') {
        await fs.rm(path.join(tempRoot, req.uploadId), { recursive: true, force: true });
        return res.status(503).json({ error: 'ai_unavailable', message: aiStatus().message });
      }
      if (tool === 'merge' && mode !== 'layout') throw Object.assign(new Error('Merge PDF only supports the local conversion mode.'), { status: 400 });
      for (const file of files) {
        const ext = path.extname(file.originalname).slice(1).toLowerCase();
        if (!allowed[tool].includes(ext)) throw Object.assign(new Error(`Unsupported file for ${tool}: ${file.originalname}`), { status: 400 });
      }
      const order = String(req.body.order || '').split(',').filter(Boolean).map(Number);
      const ordered = order.length === files.length && new Set(order).size === files.length && order.every((i) => Number.isInteger(i) && i >= 0 && i < files.length)
        ? order.map((i) => files[i]) : files;
      if (tool === 'merge' && files.length < 2) throw Object.assign(new Error('Select at least two PDFs to merge.'), { status: 400 });
      if (jobs.size >= 40) throw Object.assign(new Error('The service is busy. Try again shortly.'), { status: 503 });
      const job = {
        id: req.uploadId,
        owner: req.sessionID,
        directory: path.join(tempRoot, req.uploadId),
        files: ordered,
        options: { tool, mode, pages: String(req.body.pages || ''), angle: Number(req.body.angle), scan: req.body.scan === 'true' },
        status: 'queued', results: [], errors: [], expiresAt: Date.now() + JOB_TTL_MS,
      };
      jobs.set(job.id, job);
      res.status(202).json({ jobId: job.id });
      conversionQueue.push(job);
      startQueuedConversions();
    } catch (error) {
      await fs.rm(path.join(tempRoot, req.uploadId), { recursive: true, force: true }).catch(() => {});
      next(error);
    }
  });
});

app.get('/api/jobs/:jobId', requireChatGPTAuthorization, (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job || job.owner !== req.sessionID || job.expiresAt <= Date.now()) return res.status(404).json({ error: 'job_not_found' });
  res.json({
    status: job.status,
    errors: job.errors,
    results: job.results.map((file, index) => ({
      name: file.name,
      downloadUrl: `/api/jobs/${encodeURIComponent(job.id)}/files/${index}`,
    })),
    expiresAt: job.expiresAt,
  });
});

app.get('/api/jobs/:jobId/files/:index', requireChatGPTAuthorization, async (req, res, next) => {
  const job = jobs.get(req.params.jobId);
  const index = Number(req.params.index);
  if (!job || job.owner !== req.sessionID || job.status !== 'completed' || job.expiresAt <= Date.now() || !Number.isInteger(index) || !job.results[index]) {
    return res.status(404).json({ error: 'file_not_found' });
  }
  try {
    await fs.access(job.results[index].path);
    res.download(job.results[index].path, job.results[index].name, (error) => { if (error && !res.headersSent) next(error); });
  } catch (error) { next(error); }
});

app.post('/api/ocr', requireChatGPTAuthorization, uploadLimiter, startUpload, (req, res, next) => {
  ocrUpload.single('image')(req, res, async (uploadError) => {
    if (uploadError) return next(uploadError);
    try {
      if (!req.file) throw Object.assign(new Error('Choose an image first.'), { status: 400 });
      const { stdout } = await execFileAsync(process.env.TESSERACT_BIN || 'tesseract', [req.file.path, 'stdout', '-l', 'eng'], {
        timeout: 90_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true,
      });
      res.json({ text: stdout });
    } catch (error) { next(error); }
    finally { await fs.rm(path.join(tempRoot, req.uploadId), { recursive: true, force: true }).catch(() => {}); }
  });
});

app.use('/vendor/mammoth', express.static(path.join(webRoot, 'node_modules/mammoth'), { immutable: true, maxAge: '1d' }));
app.use('/vendor/pdfjs', express.static(path.join(webRoot, 'node_modules/pdfjs-dist/build'), { immutable: true, maxAge: '1d' }));
app.use('/vendor/tesseract', express.static(path.join(webRoot, 'node_modules/tesseract.js/dist'), { immutable: true, maxAge: '1d' }));
app.use(express.static(publicRoot, { maxAge: production ? '1h' : 0, index: 'index.html' }));
app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
app.use((error, req, res, _next) => {
  console.error('Web request failed:', error.message);
  if (req.uploadId) void fs.rm(path.join(tempRoot, req.uploadId), { recursive: true, force: true }).catch(() => {});
  const status = Number(error.status) || (error.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  res.status(status).json({
    error: error.code || 'request_failed',
    message: status === 500 ? 'The request could not be completed. Please try again.' : error.message,
  });
});

const cleanup = setInterval(async () => {
  const now = Date.now();
  for (const [id, job] of jobs) {
    if (job.status !== 'running' && job.expiresAt <= now) {
      jobs.delete(id);
      if (job.status === 'queued') {
        const index = conversionQueue.indexOf(job);
        if (index >= 0) conversionQueue.splice(index, 1);
      }
      await fs.rm(job.directory, { recursive: true, force: true }).catch(() => {});
    }
  }
}, 60_000);
cleanup.unref();

const server = app.listen(port, '0.0.0.0', () => console.log(`Task Analyzer web listening on ${port}`));
async function shutdown() {
  clearInterval(cleanup);
  server.close();
  await Promise.all([...jobs.values()].map((job) => fs.rm(job.directory, { recursive: true, force: true }).catch(() => {})));
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
