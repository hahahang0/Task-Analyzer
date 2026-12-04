import assert from 'node:assert/strict';

const base = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const checks = [];
const pass = (message) => checks.push(`PASS: ${message}`);

const homeResponse = await fetch(base);
const home = await homeResponse.text();
assert.equal(homeResponse.status, 200);
assert.match(home, /pdf-loader\.js/);
assert.equal(home.split('web-bridge.js').length - 1, 1);
pass('browser page loads with one web bridge');

const pdfWorker = await fetch(`${base}/vendor/pdfjs/pdf.worker.mjs`);
assert.equal(pdfWorker.status, 200);
pass('PDF.js worker is served');

const stateResponse = await fetch(`${base}/api/state`);
const state = await stateResponse.json();
const cookie = stateResponse.headers.getSetCookie()[0]?.split(';')[0];
assert.ok(cookie);
assert.equal(state.webMode, true);
assert.equal(state.ai.enabled, false);
pass('anonymous session receives isolated web state with AI disabled');

const blockedAi = await fetch(`${base}/api/ai/generate`, {
  method: 'POST',
  headers: { cookie, origin: base, 'x-csrf-token': state.csrfToken, 'content-type': 'application/json' },
  body: '{}',
});
assert.equal(blockedAi.status, 503);
assert.equal((await blockedAi.json()).error, 'ai_unavailable');
pass('hosted AI requests stay disabled');

const pdf = makeTextPdf('Task Analyzer Web Smoke Test');
const form = new FormData();
form.append('tool', 'pdf-text');
form.append('mode', 'layout');
form.append('order', '0');
form.append('pages', '');
form.append('angle', '90');
form.append('scan', 'false');
form.append('files', new Blob([pdf], { type: 'application/pdf' }), 'smoke.pdf');
const upload = await fetch(`${base}/api/converter/run`, {
  method: 'POST',
  headers: { cookie, origin: base, 'x-csrf-token': state.csrfToken },
  body: form,
});
if (upload.status !== 202) throw new Error(`Upload returned ${upload.status}: ${await upload.text()}`);
const { jobId } = await upload.json();

let job;
for (let attempt = 0; attempt < 60; attempt++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  const response = await fetch(`${base}/api/jobs/${encodeURIComponent(jobId)}`, { headers: { cookie } });
  assert.equal(response.status, 200);
  job = await response.json();
  if (job.status === 'completed' || job.status === 'failed') break;
}
assert.equal(job?.status, 'completed', JSON.stringify(job));
assert.equal(job.results.length, 1);

const download = await fetch(`${base}${job.results[0].downloadUrl}`, { headers: { cookie } });
assert.equal(download.status, 200);
assert.match(await download.text(), /Task Analyzer Web Smoke Test/);
pass('PDF upload converts through the existing Python converter and downloads extracted text');

const otherSession = await fetch(`${base}/api/state`);
const otherCookie = otherSession.headers.getSetCookie()[0]?.split(';')[0];
const isolated = await fetch(`${base}/api/jobs/${encodeURIComponent(jobId)}`, { headers: { cookie: otherCookie } });
assert.equal(isolated.status, 404);
pass('a second anonymous session cannot access the first session’s job');

console.log(checks.join('\n'));

function makeTextPdf(text) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET\n`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    `5 0 obj << /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream\nendobj\n`,
  ];
  let output = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(output));
    output += object;
  }
  const xrefOffset = Buffer.byteLength(output);
  output += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) output += `${String(offset).padStart(10, '0')} 00000 n \n`;
  output += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(output, 'latin1');
}
