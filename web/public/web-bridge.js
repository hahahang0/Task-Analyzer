(() => {
  'use strict';
  const unavailable = 'AI features are temporarily unavailable while approved website authentication is being configured.';
  const stateListeners = new Set();
  const selectedFiles = [];
  let csrfToken = '';
  let input;
  let stateRequest;
  let state = {
    webMode: true, provider: 'chatgpt', sdkAvailable: false,
    session: { status: 'disconnected', sharing: false }, profiles: [], models: [], selectedModel: '',
  };
  const request = async (url, options = {}) => {
    const headers = new Headers(options.headers || {});
    if (csrfToken && options.method && options.method !== 'GET') headers.set('x-csrf-token', csrfToken);
    const response = await fetch(url, { credentials: 'same-origin', ...options, headers });
    const type = response.headers.get('content-type') || '';
    const body = type.includes('application/json') ? await response.json() : null;
    if (!response.ok) throw new Error(body?.message || `Request failed (${response.status}).`);
    return body;
  };
  async function getState() {
    if (stateRequest) return stateRequest;
    stateRequest = request('/api/state').then((result) => {
      csrfToken = result.csrfToken;
      state = result;
      for (const callback of stateListeners) callback(state);
      return state;
    });
    try { return await stateRequest; }
    finally { stateRequest = null; }
  }
  function fileInput() {
    if (input) return input;
    input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    document.body.append(input);
    return input;
  }
  const api = {
    isWeb: true,
    getState,
    onState(callback) { stateListeners.add(callback); return () => stateListeners.delete(callback); },
    onProgress() { return () => {}; },
    async signIn() { throw new Error(unavailable); },
    async disconnect() { throw new Error(unavailable); },
    async setModel() { throw new Error(unavailable); },
    async generate() { throw new Error(unavailable); },
    async cancel() { return true; },
    openUsage() { window.open('https://chatgpt.com/settings/usage', '_blank', 'noopener,noreferrer'); },
    async openTeamDraft({ email, subject, body } = {}) {
      const valid = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
      if (!valid.test(email || '') || typeof subject !== 'string' || typeof body !== 'string') throw new Error('Invalid email draft.');
      location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    },
    async nativeOCR(bytes) {
      const form = new FormData();
      form.append('image', new Blob([bytes], { type: 'image/png' }), 'image.png');
      const result = await request('/api/ocr', { method: 'POST', body: form });
      return result.text;
    },
    async converterPick(tool) {
      await new Promise((resolve) => {
        const picker = fileInput();
        const accepts = { 'pdf-word': '.pdf', 'word-pdf': '.doc,.docx', 'image-word': 'image/*,.tif,.tiff,.bmp', 'image-pdf': 'image/*,.tif,.tiff,.bmp', 'pdf-image': '.pdf', 'pdf-text': '.pdf', 'image-text': 'image/*,.tif,.tiff,.bmp', 'excel-pdf': '.xls,.xlsx,.ods', 'ppt-pdf': '.ppt,.pptx,.odp', merge: '.pdf', split: '.pdf', compress: '.pdf', rotate: '.pdf', extract: '.pdf', reorder: '.pdf' };
        picker.accept = accepts[tool] || '';
        picker.onchange = () => {
          selectedFiles.splice(0, selectedFiles.length, ...Array.from(picker.files || []));
          picker.value = '';
          resolve();
        };
        picker.addEventListener('cancel', resolve, { once: true });
        picker.click();
      });
      return selectedFiles.map((file, id) => ({ id, name: file.name }));
    },
    async converterClear() { selectedFiles.length = 0; return []; },
    async converterRun(options) {
      const form = new FormData();
      form.append('tool', options.tool);
      form.append('mode', options.mode);
      form.append('order', (options.order || []).join(','));
      form.append('scan', String(!!options.scan));
      form.append('pages', options.pages || '');
      form.append('angle', String(options.angle || 90));
      for (const file of selectedFiles) form.append('files', file, file.name);
      const { jobId } = await request('/api/converter/run', { method: 'POST', body: form });
      const deadline = Date.now() + 10 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        const job = await request(`/api/jobs/${encodeURIComponent(jobId)}`);
        if (job.status === 'completed') return { results: job.results, errors: job.errors || [], reviews: [] };
        if (job.status === 'failed') return { results: [], errors: job.errors || ['Conversion failed.'], reviews: [] };
      }
      throw new Error('Conversion is taking too long. Try a smaller file or a faster connection.');
    },
    async saveDraftPdf(sections) {
      if (!Array.isArray(sections) || sections.length !== 1 || sections[0]?.language !== 'English') throw new Error('English-only draft required.');
      if (/[\u0900-\u097f]/.test(sections[0].text || '')) throw new Error('Please remove Nepali/Devanagari text before exporting.');
      const win = window.open('', '_blank');
      if (!win) throw new Error('Allow pop-ups to print the PDF draft.');
      win.opener = null;
      const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Task draft</title><style>@page{size:A4;margin:25.4mm}body{margin:0}${DraftFormat.css}</style><body class="academic-paper">${DraftFormat.render(sections[0].text)}</body></html>`;
      win.document.open(); win.document.write(html); win.document.close();
      win.addEventListener('load', () => setTimeout(() => win.print(), 250), { once: true });
      return { saved: true };
    },
  };
  window.taskBriefAI = api;
  getState().catch(() => {});
})();
