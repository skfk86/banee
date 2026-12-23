#!/bin/sh
# يعيد بناء نسخة Firebase المضمّنة في www/vendor/firebase بنفس FB_VERSION في index.html
set -e
V=$(grep -o "FB_VERSION = '[0-9.]*'" www/index.html | grep -o "[0-9.]*")
ROOT=$(pwd); T=$(mktemp -d); cd "$T"; npm init -y >/dev/null; npm i --silent firebase@$V esbuild@0.24.0
for m in app auth firestore; do echo "export * from 'firebase/$m';" > firebase-$m.js; done
rm -rf "$ROOT/www/vendor/firebase"
npx esbuild firebase-app.js firebase-auth.js firebase-firestore.js --bundle --splitting --format=esm --minify --legal-comments=none --outdir="$ROOT/www/vendor/firebase"

# ── MCP TypeScript SDK الرسمي (MIT): العميل والنقلان وOAuth فقط، حزمة واحدة للمتصفح تُحمَّل عند الحاجة ──
MCP_V=1.32.3
T2=$(mktemp -d); cd "$T2"; npm init -y >/dev/null; npm i --silent @modelcontextprotocol/sdk@$MCP_V esbuild@0.24.0
cat > entry.js <<'X'
export { Client } from '@modelcontextprotocol/sdk/client/index.js';
export { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
export { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
export { UnauthorizedError, auth } from '@modelcontextprotocol/sdk/client/auth.js';
X
npx esbuild entry.js --bundle --format=esm --platform=browser --minify --target=es2020 --legal-comments=eof --outfile="$ROOT/www/vendor/mcp-sdk.js"
echo "MCP SDK $MCP_V → www/vendor/mcp-sdk.js"
