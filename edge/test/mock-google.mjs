// خادم وهمي يحاكي Firebase identitytoolkit و Gemini، للاختبار المحلي فقط
import http from 'node:http';

export function startMock(port) {
  const state = { mode: 'ok', dsMode: 'ok', ds: [], calls: [], oai: [], legacy: [], tokens: new Set(), fs: [], gh: [], subs: {}, playCalls: 0 };
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.url.startsWith('/v1/accounts:lookup')) {
        const t = (JSON.parse(body || '{}').idToken || '');
        const m = /^tok-([a-z0-9]+)-/.exec(t);
        return m ? send(200, { users: [/^anon/.test(m[1]) ? { localId: m[1] } : /^unv/.test(m[1]) ? { localId: m[1], email: m[1] + '@test.dev', emailVerified: false, providerUserInfo: [{ providerId: 'password' }] } : { localId: m[1], email: m[1] + '@test.dev' }] }) : send(400, { error: { message: 'INVALID_ID_TOKEN' } });
      }
      if (req.url.startsWith('/token')) return send(200, { access_token: 'sa-test-token', expires_in: 3600 });
      if (req.url.startsWith('/ssvkeys')) return send(200, { keys: state.ssvKeys || [] });
      // Google Play: الاشتراكات حسب الرمز (state.subs[token] = كائن subscriptionsv2)
      // حزم النقاط: state.products[token] = 1 يعني مدفوعة، وstate.voided قائمة المستردّة
      const pp = /\/purchases\/products\/[\w.]+\/tokens\/([^/?]+)/.exec(req.url);
      if (req.url.startsWith('/androidpublisher/') && pp) return state.products && state.products[decodeURIComponent(pp[1])] ? send(200, { purchaseState: 0, purchaseTimeMillis: String(Date.now()) }) : send(404, {});
      if (req.url.startsWith('/androidpublisher/') && /\/purchases\/voidedpurchases/.test(req.url)) return send(200, { voidedPurchases: state.voided || [] });
      const ps = /\/purchases\/subscriptionsv2\/tokens\/([^/?]+)/.exec(req.url);
      if (req.url.startsWith('/androidpublisher/') && ps) {
        state.playCalls++;
        if (state.playDown) return send(503, { error: { message: 'backend error' } });
        const sub = state.subs[decodeURIComponent(ps[1])];
        return sub ? send(200, sub) : send(404, { error: { message: 'not found' } });
      }
      if (req.url.startsWith('/legacy')) {
        const b = JSON.parse(body || '{}');
        const uid = (/^tok-([a-z0-9]+)-/.exec(b.idToken || '') || [])[1] || '';
        state.legacy.push(b.op);
        if (b.op === 'balance') {
          const old = uid.startsWith('old');
          return send(200, { ok: true, credits: { plan: uid === 'oldpro' || uid.startsWith('pro') ? 'pro' : 'free', planWhy: 'ok', no: old ? 7 : 0, used: old ? 100 : 0, bonus: old ? 50 : 0, blocked: false } });
        }
        if (b.op === 'topup') { if (state.tokens.has(b.purchaseToken)) return send(200, { ok: true, already: true }); state.tokens.add(b.purchaseToken); return send(200, { ok: true, added: 1360 }); }
        if (b.op === 'adReward') return send(200, { ok: true, added: 15 });
        if (b.op === 'playStatus') return send(200, { ok: true, email: 'legacy@sa.iam.gserviceaccount.com' });
        return send(200, { ok: true, forwarded: b.op });
      }
      const fsm = /\/documents\/(apk|apps)\/([\w-]+)/.exec(req.url);
      if (req.url.startsWith('/v1/projects/') && fsm) {
        state.fs.push(req.url);
        // own-<uid>-...: تطبيق صاحبه <uid>، ولو فيه host استضافته سارية
        const ow = /^own-([a-z0-9]+)-/.exec(fsm[2]);
        if (ow) return send(200, { fields: { owner: { stringValue: ow[1] }, name: { stringValue: 'تطبيق' }, hostUntil: { integerValue: String(/host/.test(fsm[2]) ? Date.now() + 864e5 : 0) } } });
        return fsm[2].startsWith('x') ? send(404, {}) : send(200, { fields: { owner: { stringValue: fsm[2].startsWith('bgbg') ? 'dispfail' : 'alice' }, name: { stringValue: 'تطبيق' } } });
      }
      if (req.url.startsWith('/repos/skfk86/banee/dispatches')) { if (state.ghFail) { state.ghFail--; return send(502, { message: 'bad gateway' }); } state.gh.push(JSON.parse(body)); res.writeHead(204); return res.end(); }
      if (req.url.startsWith('/repos/skfk86/banee/releases/tags/')) {
        const rid = req.url.split('/releases/tags/apk-')[1];
        const assets = state.releases && state.releases[rid];
        return assets ? send(200, { assets: assets.map(n => ({ name: n, state: 'uploaded', browser_download_url: 'https://dl.test/' + rid + '/' + n })) }) : send(404, { message: 'Not Found' });
      }
      if (req.url.startsWith('/repos/skfk86/banee/actions/runs')) return send(200, { workflow_runs: [{ display_title: 'apk aaaaaaaaaaaaaaaaaaab', status: 'in_progress' }].concat(state.runs || []) });
      // مزوّد متوافق مع OpenAI (Groq في الاختبار)
      if (req.url === '/oai/models') return send(200, { data: [{ id: 'llama-3.1-8b' }, { id: 'openai/gpt-oss-120b' }, { id: 'qwen/qwen3.8-27b' }] });
      if (req.url === '/oai/chat/completions') {
        const b = JSON.parse(body || '{}');
        state.oai.push({ auth: req.headers.authorization, body: b });
        const mode = typeof state.mode === 'function' ? state.mode(b.model) : state.mode;
        if (mode === 'dayquota') return send(429, { error: { message: 'Tokens per day (TPD) limit reached' } });
        if (mode === 'minute') return send(429, { error: { message: 'Rate limit reached: requests per minute (RPM)' } });
        if (mode === 'busy') return send(503, { error: { message: 'overloaded' } });
        return send(200, { choices: [{ message: { role: 'assistant', content: '<think>خطة</think>مرحبا من ' + b.model }, finish_reason: 'stop' }], usage: { prompt_tokens: 1000, completion_tokens: 500 } });
      }
      // DeepSeek (المحرك المدفوع للمشتركين)
      if (req.url === '/ds/chat/completions') {
        const b = JSON.parse(body || '{}');
        state.ds.push({ auth: req.headers.authorization, body: b });
        if (state.dsMode === 'empty') return send(402, { error: { message: 'Insufficient Balance' } });
        if (state.dsMode === 'busy') return send(503, { error: { message: 'Server overloaded' } });
        return send(200, { choices: [{ message: { role: 'assistant', content: 'مرحبا من ' + b.model, reasoning_content: 'تفكير' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 200000, prompt_cache_hit_tokens: 100000, prompt_cache_miss_tokens: 100000, completion_tokens: 80000 } });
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
