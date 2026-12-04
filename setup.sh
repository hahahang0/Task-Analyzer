#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
command -v node >/dev/null || { echo 'Install Node.js 22.12 or later first.'; exit 1; }
command -v npm >/dev/null || { echo 'Install npm first.'; exit 1; }
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if(a<22||(a===22&&b<12)){console.error("Node.js 22.12 or later required");process.exit(1)}'
if [ "$#" -gt 1 ]; then echo 'Usage: bash setup.sh [old-working-project]'; exit 1; fi
if [ "$#" -eq 1 ]; then
  old="$(cd "$1" && pwd)"
  src="$old/vendor/sign-in-with-chatgpt-devkit"
  [ -f "$src/packages/local/package.json" ] || { echo "SDK not found in $src. Run bash setup.sh without an argument for converter-only installation."; exit 1; }
  if [ "$old" != "$PWD" ]; then
    mkdir -p vendor/sign-in-with-chatgpt-devkit
    rsync -a --exclude=node_modules --exclude=.git "$src/" vendor/sign-in-with-chatgpt-devkit/
  fi
fi
if [ -f vendor/sign-in-with-chatgpt-devkit/packages/local/package.json ]; then
  node - <<'JS'
const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));const sdk=require('./vendor/sign-in-with-chatgpt-devkit/packages/local/package.json');if(sdk.name!=='@siwc/local')throw Error('Unexpected SDK package name');p.workspaces=['vendor/sign-in-with-chatgpt-devkit/packages/local'];p.dependencies['@siwc/local']=sdk.version;fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');
JS
else
  node - <<'JS'
const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));delete p.workspaces;delete p.dependencies['@siwc/local'];fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');
JS
  echo 'No local ChatGPT SDK supplied. File Converter can run; AI analysis requires the SDK.'
fi
npm install --no-audit --no-fund
if [ -f vendor/sign-in-with-chatgpt-devkit/packages/local/package.json ]; then npm run build:siwc; fi
npm run check
echo 'Desktop setup complete. Run bash setup-converter.sh for conversion dependencies, then npm start.'
