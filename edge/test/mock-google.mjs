// خادم وهمي يحاكي Firebase identitytoolkit و Gemini، للاختبار المحلي فقط
import http from 'node:http';

export function startMock(port) {
  const state = { mode: 'ok', calls: [], legacy: [], tokens: new Set() };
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
      if (req.url.startsWith('/legacy')) {
        const b = JSON.parse(body || '{}');
        const uid = (/^tok-([a-z0-9]+)-/.exec(b.idToken || '') || [])[1] || '';
        state.legacy.push(b.op);
        if (b.op === 'balance') {
          const old = uid.startsWith('old');
          return send(200, { ok: true, credits: { plan: uid === 'oldpro' ? 'pro' : 'free', planWhy: 'ok', no: old ? 7 : 0, used: old ? 100 : 0, bonus: old ? 50 : 0, blocked: false } });
        }
        if (b.op === 'topup') { if (state.tokens.has(b.purchaseToken)) return send(200, { ok: true, already: true }); state.tokens.add(b.purchaseToken); return send(200, { ok: true, added: 1360 }); }
        if (b.op === 'adReward') return send(200, { ok: true, added: 15 });
        return send(200, { ok: true });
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
