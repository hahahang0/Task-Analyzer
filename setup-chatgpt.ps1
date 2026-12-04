param([Parameter(Mandatory=$true)][string]$SdkPath)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$source = (Resolve-Path -LiteralPath $SdkPath).Path
$manifest = Join-Path $source 'packages/local/package.json'
if (!(Test-Path -LiteralPath $manifest)) { throw 'Select the original sign-in-with-chatgpt-devkit directory containing packages/local/package.json.' }
$destination = Join-Path $PSScriptRoot 'vendor/sign-in-with-chatgpt-devkit'
if ($source -ne $destination) {
  New-Item -ItemType Directory -Force -Path $destination | Out-Null
  robocopy $source $destination /E /XD node_modules .git | Out-Null
  if ($LASTEXITCODE -ge 8) { throw 'SDK copy failed.' }
}
node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json'));const sdk=require('./vendor/sign-in-with-chatgpt-devkit/packages/local/package.json');if(sdk.name!=='@siwc/local')throw Error('Unexpected SDK name');p.workspaces=['vendor/sign-in-with-chatgpt-devkit/packages/local'];p.dependencies['@siwc/local']=sdk.version;fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\n');"
if ($LASTEXITCODE -ne 0) { throw 'SDK configuration failed.' }
npm.cmd install
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
npm.cmd run build:siwc
if ($LASTEXITCODE -ne 0) { throw 'SDK build failed.' }
npm.cmd run check
if ($LASTEXITCODE -ne 0) { throw 'Syntax check failed.' }
