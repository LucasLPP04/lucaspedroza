#!/bin/sh
# Monta a pasta para publicar pelo painel da Cloudflare (arrastar e soltar).
# O painel não compila a pasta functions/, então ela vira um arquivo único _worker.js.
set -e
cd "$(dirname "$0")"
python3 build.py
rm -rf dist .fnbuild && cp -r public dist
npx wrangler pages functions build functions --outdir .fnbuild --build-output-directory dist
cp .fnbuild/index.js dist/_worker.js && rm -rf .fnbuild
printf '{"version":1,"include":["/api/*","/painel","/portaria","/saldo"],"exclude":[]}\n' > dist/_routes.json
mkdir -p ../entrega && rm -f ../entrega/site-ame.zip && (cd dist && zip -qr ../../entrega/site-ame.zip .)
echo "pronto: entrega/site-ame.zip"
