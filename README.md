# Smart Academic Workspace V12
Consolidated application source: V6 advanced analyzer, V7 workspace and 15 conversion tools, V8 conversion modes. No update patches are required. This is not a signed installer and does not bundle installed dependencies or the private/local @siwc/local authentication SDK, which was absent from all supplied archives.

## macOS installation
1. Free at least 5–10 GB, preferably more if installing LibreOffice. Install Node.js >=22.12 and Python 3 (3.12 recommended for compatibility). Open Terminal in the extracted V12 folder.
2. To retain AI analysis, run `bash setup.sh "$HOME/Downloads/final"` (replace with the actual path of the old working project). This copies the local SDK source from that project and builds it. It does not modify the old project. If the SDK is missing, locate its original source; it is not available on the public npm registry. For a converter-only installation, run `bash setup.sh` with no argument. The app opens without the SDK, but AI sign-in and generation are unavailable.
3. Run `bash setup-converter.sh`. This installs Python packages into a private virtual environment without caching downloads. Install Tesseract and LibreOffice separately if needed: `brew install tesseract` and `brew install --cask libreoffice` (requires Homebrew).
4. Run `npm start`. Choose Task Analyzer or File Converter. Sign in again if necessary. Keep the old project until the new one is verified.

## Conversion quality
PDF to Word has three explicit modes: high-fidelity editable reconstruction using pdf2docx, visual replica (page images, not editable), and OCR editable text (does not retain original layout). Layout mode never silently falls back to plain text and rejects pages without selectable text. Word/Excel/PPT to PDF uses LibreOffice, whose rendering may differ from Microsoft Office. Missing fonts and complex PDF layouts can change formatting. Image-to-Word OCR is text-only; visual mode preserves appearance but is not editable. No universal exact editable PDF reconstruction is promised.

## Analyzer and finalizer
Advanced bilingual brief analysis, requirements, missing information, client questions, team question desk, English academic draft with Times New Roman 16/14/12 pt headings/body, 1.5 spacing, justified paragraphs, and PDF export. AI functions require the compatible local SDK and an eligible connected account. This archive does not add a separate native DOCX draft exporter.

## Verification
JavaScript syntax and Python syntax checked. Local sample conversion tests documented in final response. Full npm dependency installation, macOS Electron UI, live ChatGPT sign-in and high-fidelity PDF layout quality are not verified in this environment. Do not run npm audit fix --force blindly; it can break compatibility.

## V12 AI-assisted editable conversion
Select AI-assisted mode for PDF to Word or Image to Word. Sign in in Task Analyzer first. Confirm the document-data sharing prompt. The engine converts locally, extracts source layout metadata and candidate paragraph/table text, then requests a JSON review using the existing ChatGPT text SDK. It applies only paragraph alignment and spacing changes to matching text. It reports AI warnings about other issues, but does not automatically repair tables, images, fonts or missing content. No page images are sent. Scanned PDF layout conversion is unsupported in this mode; use OCR mode. Image-to-Word uses OCR as its starting point. AI review has a 105,000-character evidence limit and fails explicitly if unavailable; choose local mode manually. Other conversion tools remain local. Do not use AI mode for confidential files without authorization. Exact editable conversion is not guaranteed. Live SDK and Electron integration are untested here. Existing setup instructions apply, with V12 folder name.


## V12: ChatGPT account sign-in only
The dashboard requires an authorized ChatGPT session with plan sharing and an available model. Both tools stay locked until that condition is met. No API-key connection or Claude API connection is included. The original private @siwc/local SDK is NOT included in either the original ZIP or this ZIP. The existing SDK interface is retained; this does not create an independent OAuth integration or guarantee account eligibility. Merely opening chatgpt.com does not authenticate this application.

Windows: if you have the original authorized SDK source, open PowerShell in this project folder, then run ` .\setup-chatgpt.ps1 -SdkPath "C:\path\to\sign-in-with-chatgpt-devkit" ` (replace the example path). The SDK must contain packages/local/package.json. Then run `npm.cmd start`. Without the SDK, `npm.cmd install` and `npm.cmd start` can open the dashboard but cannot unlock the tools. Live sign-in and Windows GUI have not been tested. The PowerShell setup script is untested on Windows.
