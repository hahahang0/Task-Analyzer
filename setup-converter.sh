#!/bin/bash
set -e
cd "$(dirname "$0")"
python3 -m venv .converter-venv
.converter-venv/bin/python -m pip install --no-cache-dir --upgrade pip
.converter-venv/bin/python -m pip install --no-cache-dir -r converter-requirements.txt
echo 'Python conversion engine ready. Install LibreOffice and Tesseract separately if needed.'
