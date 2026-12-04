FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PYTHON_BIN=/opt/venv/bin/python \
    TESSERACT_BIN=/usr/bin/tesseract \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-venv tesseract-ocr libreoffice-writer libreoffice-calc libreoffice-impress \
    fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY converter-requirements.txt ./
RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
    && /opt/venv/bin/pip install --no-cache-dir -r converter-requirements.txt

COPY web/package*.json ./web/
RUN cd web && npm ci --omit=dev --omit=optional

COPY converter.py ai-layout.py ./
COPY web ./web

EXPOSE 3000
CMD ["node", "web/server.mjs"]
