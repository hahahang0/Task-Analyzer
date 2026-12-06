# Task Analyzer web edition

This is a separate browser implementation. The existing Electron app and its ChatGPT integration remain unchanged.

## Current scope

- Reuses the existing HTML, CSS, renderer, workspace, draft formatting, and Python conversion algorithms.
- Provides browser file selection, per-session processing jobs, download links, OCR, request limits, and cleanup of temporary files.
- Keeps the Task Analyzer, File Converter, and OCR endpoints locked until a ChatGPT session is connected and plan use is authorized.
- Keeps hosted ChatGPT authentication and AI requests disabled behind `ai-adapter.mjs` until OpenAI authorizes and configures the website integration. No API key or alternative AI provider is used.

## Local run

1. Install Node.js 22+, Python 3, Tesseract OCR, and LibreOffice.
2. Install the Python packages from the project-root `converter-requirements.txt` in a virtual environment.
3. In this folder, run `npm install --omit=optional` once, then set `PYTHON_BIN` if your environment's Python command is not `python`/`python3`.
4. Run `npm start` from `web/` and open `http://localhost:3000`.

In production set `SESSION_SECRET` to a random value of at least 32 characters. When using a reverse proxy, set `TRUST_PROXY=1` and enable HTTPS.

With the server running and the Python converter dependencies installed, run `npm run test:smoke` from this folder to check the hosted page, disabled AI boundary, PDF conversion, downloads, and session isolation.

## Deployment

`Dockerfile` includes Python, the required Python libraries, LibreOffice, and Tesseract. `render.yaml` provides a free-tier prototype configuration. Free instances sleep when idle, have limited CPU/memory, and use ephemeral storage. Conversion jobs queue and run one at a time to limit memory pressure. The service stores uploads only in temporary job directories, removes inputs after conversion, and removes outputs within 15 minutes. In-memory sessions and jobs are cleared on restart, so visitors must restart interrupted work after a service restart.

The free tier is for low-volume evaluation. Large PDFs, scanned files, office conversions, or simultaneous visitors may exceed its resources. Do not treat this configuration as a production availability guarantee.

## ChatGPT website integration

`ai-adapter.mjs` is the hosted AI boundary. Do not add OAuth or token handling until the website integration and ChatGPT plan-use permissions are approved. The approved client ID, exact HTTPS callback, permitted scopes, and any server-side client secret must be configured through the deployment secret manager; never place credentials in frontend code or source control.

## Privacy and limitations

Uploads are isolated by anonymous server session and job ID, not by permanent user accounts. Inputs are deleted after a completed conversion; output downloads expire after 15 minutes. Session/job state is in memory and disappears on restart. Both document tools and AI features remain unavailable until the website ChatGPT integration is approved, configured, and connected. The desktop app's local sign-in does not unlock the website. Mobile usability and document-output fidelity still require review on the target browsers.
