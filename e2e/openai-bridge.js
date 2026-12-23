// قياس بانِي بمزوّد متوافق مع OpenAI (DeepSeek افتراضياً): يحوّل طلبات Gemini التي يرسلها بانِي إلى المزوّد ويعيد الرد بصيغة Gemini
// المتغيرات: ALT_KEY (إلزامي)، ALT_URL، ALT_MODEL، ALT_MAX_TOKENS
const URL_ = process.env.ALT_URL || 'https://api.deepseek.com/chat/completions';
const MODEL = process.env.ALT_MODEL || 'deepseek-chat';
const MAX = +(process.env.ALT_MAX_TOKENS || 8192);
// سلّم المزوّدين: الأول هو المطلوب، والبقية بدائل عند 429 أو تعطّل (FB_URL/FB_KEY/FB_MODEL)
// ALT_MODELS: قائمة نماذج بديلة على نفس المزوّد مفصولة بفاصلة (مثل نماذج OpenRouter المجانية)
const LADDER = [MODEL].concat((process.env.ALT_MODELS || '').split(',').map(x => x.trim()).filter(Boolean))
  .map(m => ({ url: URL_, key: process.env.ALT_KEY, model: m }))
  .concat(process.env.FB_KEY ? [{ url: process.env.FB_URL || URL_, key: process.env.FB_KEY, model: process.env.FB_MODEL || MODEL, fb: true }] : []);
const HDR = process.env.ALT_REFERER ? { 'HTTP-Referer': process.env.ALT_REFERER, 'X-Title': 'banee-lab' } : {};
let usage = { in: 0, out: 0, calls: 0, fallback: 0, r429: 0, byModel: {} };
global.__altUsage = usage;
process.on('exit', () => console.log('ALT usage', JSON.stringify(usage)));
module.exports = async (ctx) => {
  await ctx.route(/generativelanguage\.googleapis\.com/, async (route) => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fulfill({ json: { models: [{ name: 'models/' + MODEL }] } });
    const b = JSON.parse(req.postData() || '{}');
    const text = c => ((c && c.parts) || []).map(p => p.text || '').join('');
    const json = (b.generationConfig || {}).responseMimeType === 'application/json';
    let messages = [{ role: 'system', content: text(b.systemInstruction) + (json ? '\n\nأعد JSON صالحاً فقط.' : '') }]
      .concat((b.contents || []).map(c => ({ role: c.role === 'model' ? 'assistant' : 'user', content: text(c) })));
    // نماذج لا تقبل رسالة النظام (مثل Gemma): نضمّها لأول رسالة من المستخدم
    if (process.env.ALT_NO_SYS && messages.length > 1) { const sys = messages.shift().content; messages[0] = { ...messages[0], content: sys + '\n\n' + messages[0].content }; }
    let r, d, used;
    outer: for (const p of LADDER) {
      for (let t = 0; t < 3; t++) {
        try {
          r = await fetch(p.url, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + p.key, ...HDR },
            body: JSON.stringify({ model: p.model, messages, max_tokens: MAX, ...(json && !process.env.ALT_NO_JSON ? { response_format: { type: 'json_object' } } : {}) }) });
          d = await r.json();
          if (r.ok && (d.choices || []).length) { used = p; break outer; }
          const k = p.model + ' ' + r.status; usage.errs = usage.errs || {};
          if (!usage.errs[k]) { usage.errs[k] = 0; console.log('[bridge] ' + k + ' ' + JSON.stringify(d).slice(0, 400)); }
          usage.errs[k]++;
          if (r.status === 429) { usage.r429++; if (t >= 1) break; } // حد مجاني: انتقل للبديل بعد محاولتين
        } catch (e) { d = { error: { message: String(e) } }; }
        await new Promise(s => setTimeout(s, 5000 * (t + 1)));
      }
    }
    if (!used) return route.fulfill({ status: 503, json: { error: { code: 503, message: 'alt provider error ' + (r ? r.status : '') + ' ' + JSON.stringify(d).slice(0, 300) } } });
    if (used.fb) usage.fallback++;
    usage.byModel[used.model] = (usage.byModel[used.model] || 0) + 1;
    const ch = (d.choices || [])[0] || {}, u = d.usage || {};
    usage.in += u.prompt_tokens || 0; usage.out += u.completion_tokens || 0; usage.calls++;
    route.fulfill({ json: { candidates: [{ content: { role: 'model', parts: [{ text: (ch.message && ch.message.content) || '' }] }, finishReason: ch.finish_reason === 'length' ? 'MAX_TOKENS' : 'STOP' }],
      usageMetadata: { promptTokenCount: u.prompt_tokens || 0, candidatesTokenCount: u.completion_tokens || 0 } } });
  });
};
