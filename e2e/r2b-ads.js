// اختبار دفعة ب (مكافأة الإعلان بالتحقق من الخادم): رمز لمرة واحدة من الخادم يمر مع الإعلان لـ AdMob،
// والتطبيق يسأل كم مرة لحد ما النداء يوصل، والأخيرة «نهائية»
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2b-ads';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const BLOCK = /gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/;
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(BLOCK, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const run = async (pendingTimes) => p.evaluate(async (pend) => {
    const calls = [], opts = {}, L = {};
    const A = {
      addListener: (n, cb) => { L[n] = cb; return Promise.resolve({ remove() {} }); },
      prepareRewardVideoAd: o => { Object.assign(opts, o); return Promise.resolve(); },
      showRewardVideoAd: () => { L.onRewardedVideoAdReward && L.onRewardedVideoAdReward({}); return Promise.resolve({ type: 'points', amount: 1 }); }
    };
    Ads.plugin = () => A; Ads.eligible = () => true; Ads.init = () => Promise.resolve(); Ads.busy = false;
    S.user = S.user || { uid: 'shot' }; S.credits = Object.assign({}, S.credits || {}, { anon: false, needVerify: false, adsLeft: 5 });
    let n = 0;
    window.proxyCall = (req) => { calls.push(req); if (req.op === 'adNonce') return Promise.resolve({ ok: true, nonce: 'a'.repeat(24) });
      if (req.op === 'adReward') { n++; return Promise.resolve(n <= pend && !req.final ? { ok: false, error: { code: 'ad_pending', message: '' } } : { ok: true, added: 15 }); }
      return Promise.resolve({ ok: true }); };
    document.querySelectorAll('.toast').forEach(t => t.remove()); _toastQ = []; _toastErrUntil = 0;
    Ads.reward(null);
    await new Promise(r => setTimeout(r, 1500 * Math.min(pend + 1, 6) + 1200));
    return { calls: calls.map(c => c.op + (c.nonce ? ':' + c.nonce.slice(0, 4) : '') + (c.final ? ':final' : '')), ssv: opts.ssv || null, toast: (document.querySelector('.toast') || {}).textContent || '' };
  }, pendingTimes);

  const a = await run(2);
  ok('the ad carries a one-time server code to AdMob (server-side verification)', a.ssv && a.ssv.customData === 'a'.repeat(24) && !!a.ssv.userId, JSON.stringify(a));
  ok('the app waits for AdMob\'s confirmation, then shows the points', a.calls[0] === 'adNonce' && a.calls.filter(c => c.startsWith('adReward:aaaa')).length === 3 && /15|١٥/.test(a.toast), JSON.stringify(a));
  const c = await run(99);
  ok('the last check is marked final so points are never lost before AdMob is set up', c.calls.filter(x => x.startsWith('adReward')).length === 6 && c.calls[c.calls.length - 1] === 'adReward:aaaa:final', JSON.stringify(c));

  const own = errors.filter(e => !/firebase|Firebase|gstatic|fetch|network|Failed to fetch|ERR_/.test(e));
  ok('no page errors', own.length === 0, own.slice(0, 3).join(' | '));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  process.exit(R.some(x => x.startsWith('FAIL')) ? 1 : 0);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
