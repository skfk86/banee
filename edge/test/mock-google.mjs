// خادم وهمي يحاكي Firebase identitytoolkit و Gemini، للاختبار المحلي فقط
import http from 'node:http';

export function startMock(port) {
  const state = { mode: 'ok', calls: [] };
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.url.startsWith('/v1/accounts:lookup')) {
        const t = (JSON.parse(body || '{}').idToken || '');
        const m = /^tok-([a-z0-9]+)-/.exec(t);
        return m ? send(200, { users: [{ localId: m[1], email: m[1] + '@test.dev' }] }) : send(400, { error: { message: 'INVALID_ID_TOKEN' } });
      }
      const g = /^\/v1beta\/models\/([^:]+):generateContent/.exec(req.url);
      if (g) {
        state.calls.push({ model: g[1], key: req.headers['x-goog-api-key'], body: JSON.parse(body) });
        const mode = typeof state.mode === 'function' ? state.mode(g[1]) : state.mode;
        if (mode === 'dayquota') return send(429, { error: { message: 'Quota exceeded for metric: GenerateRequestsPerDayPerProjectPerModel' } });
        if (mode === 'busy') return send(503, { error: { message: 'overloaded' } });
        return send(200, { candidates: [{ content: { parts: [{ text: 'مرحبا من ' + g[1] }] } }], usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500 } });
      }
      send(404, {});
    });
  });
  return new Promise(r => srv.listen(port, '127.0.0.1', () => r({ state, close: () => srv.close() })));
}
