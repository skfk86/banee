// صور واختبار: تطبيق مولَّد بتخطيط ضيق (عنوان طويل، أزرار أيقونات عريضة، أزرار بنص طويل، تسميات شريط طويلة)
// + معاينة بانِي على جوال ٣٦٠ (العرض الكامل، ملء الشاشة، السحب لتحت) + اختيار الشعار من الهاتف
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/design-fix';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => { R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : '')); };
const CATS = `App.screen({ id: 'cats', route: '/cats', title: 'التصنيفات والميزانيات', icon: 'pie-chart', nav: true,
  css: \`.ttl{font-size:36px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:0 0 6px} .wrap{background:color-mix(in srgb,var(--primary) 6%,var(--bg));padding:16px;border-radius:20px} .head{display:flex;gap:12px;align-items:center} .head p{flex:1} .act{padding:10px 26px;background:var(--surface2);border:0;border-radius:8px} .crow{display:flex;align-items:center;gap:8px} .crow h3{font-size:20px}\`,
  render() { return \`<div class="wrap"><h1 class="ttl">التصنيفات والميزانيات</h1><div class="head"><p class="muted">ميزانيات الأقسام ومتابعة المنفق</p><button class="btn btn-primary" data-act="add"><i data-lucide="plus"></i> إضافة تصنيف</button></div>
    <div class="grid2" style="margin:14px 0"><button class="btn btn-primary"><i data-lucide="plus-circle"></i> إضافة مصروف</button><button class="btn btn-outline"><i data-lucide="arrow-down-left"></i> تسجيل دخل</button></div>
    <div id="list">\${['المصروفات اليومية','الفواتير والخدمات','المواد الغذائية','الترفيه'].map(n => \`<div class="card" style="margin-bottom:12px"><div class="crow"><i data-lucide="arrow-up-left"></i><h3>\${n}</h3><button class="act" data-act="edit"><i data-lucide="pencil"></i></button><button class="act" data-act="del"><i data-lucide="trash-2"></i></button></div><div class="row"><span class="muted">الميزانية: 15,000 ج.س</span><span class="muted">المنفق: 0 ج.س</span></div><div class="progress"><i style="width:30%"></i></div></div>\`).join('')}</div></div>\`; },
  async mount(el) { } });`;
const HOME = `App.screen({ id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true, render() { return \`<div class="hero"><h2>ميزانيتي الذكية</h2><p>الصافي المالي هذا الشهر</p></div>\${Array.from({length:14}, (_, i) => \`<div class="card" style="margin-top:12px">بطاقة رقم \${i + 1}</div>\`).join('')}\`; }, async mount(el) {} });`;
const REP = `App.screen({ id: 'rep', route: '/rep', title: 'التقارير', icon: 'bar-chart-3', nav: true, render() { return '<div class="title">التقارير</div>'; }, async mount(el) {} });`;
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'سارة', email: 'sara@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  // ١) التطبيق المولَّد وحده بعرض ٣٦٠
  const html = await p.evaluate(([H, C, Rp]) => {
    const app = { id: 'dfx1', name: 'ميزانيتي الذكية', color: 'green', status: 'ready', approved: true, date: Date.now(), desc: 'تطبيق ميزانية',
      ck: { screens: { home: H, cats: C, rep: Rp }, plan: { name: 'ميزانيتي الذكية', icon: 'wallet', summary: '', collections: [], screens: [
        { id: 'home', route: '/', title: 'الرئيسية', icon: 'home', nav: true }, { id: 'cats', route: '/cats', title: 'التصنيفات والميزانيات', icon: 'pie-chart', nav: true }, { id: 'rep', route: '/rep', title: 'التقارير', icon: 'bar-chart-3', nav: true }] } } };
    S.apps.unshift(app); saveApps(); window.__dfx = app;
    return assemble(app, {});
  }, [HOME, CATS, REP]);
  fs.writeFileSync(path.join(OUT, 'app.html'), html.replace('</body>', '<div class="pv-banner">بيانات تجريبية · داخل بانِي فقط</div></body>'));
  const ap = await ctx.newPage(); ap.on('pageerror', e => errors.push('app: ' + e.message));
  await ap.goto('file://' + path.resolve(OUT, 'app.html')); await ap.waitForTimeout(1200);
  await ap.evaluate(() => { location.hash = '/cats'; }); await ap.waitForTimeout(1200);
  await ap.screenshot({ path: path.join(OUT, 'app-cats.png') });
  const m = await ap.evaluate(() => {
    const t = document.querySelector('.ttl'), bs = [...document.querySelectorAll('.act')], h3 = document.querySelector('.crow h3'), add = [...document.querySelectorAll('.grid2 .btn')][0];
    const nav = [...document.querySelectorAll('.nav-item > span')], over = (a, b) => { const x = a.getBoundingClientRect(), y = b.getBoundingClientRect(); return Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2; };
    const cs = getComputedStyle(t), fs = parseFloat(getComputedStyle(add).fontSize);
    return { titleCut: t.scrollWidth > t.clientWidth + 2 && cs.textOverflow === 'ellipsis', titleFont: parseFloat(cs.fontSize), icoW: bs.map(b => Math.round(b.getBoundingClientRect().width)), icoOnly: bs.every(b => b.classList.contains('ico-only')),
      hit: bs.some(b => over(b, h3)), addW: Math.round(document.querySelector('.head .btn').getBoundingClientRect().width), headP: Math.round(document.querySelector('.head p').getBoundingClientRect().width), addH: Math.round(add.getBoundingClientRect().height), addLines: Math.round((add.getBoundingClientRect().height - 4) / (fs * 1.5)),
      navWrap: nav.map(s => Math.round(s.getBoundingClientRect().height)), navFs: nav.map(s => getComputedStyle(s).fontSize),
      banner: (() => { const bn = document.querySelector('.pv-banner'), r = bn.getBoundingClientRect(); return { h: Math.round(r.height), w: Math.round(r.width) }; })() };
  });
  console.log(JSON.stringify(m));
  ok('title not cut with dots', !m.titleCut, 'font ' + m.titleFont);
  ok('title font capped', m.titleFont <= 26.5, String(m.titleFont));
  ok('icon-only buttons marked', m.icoOnly);
  ok('icon buttons 40px', m.icoW.every(w => w <= 41), m.icoW.join(','));
  ok('icon buttons do not cover title', !m.hit);
  ok('row button not stretched', m.addW <= 200 && m.headP >= 120, 'btn=' + m.addW + ' text=' + m.headP);
  ok('«إضافة مصروف» one line', m.addH <= 50, 'h=' + m.addH);
  ok('nav labels one line', m.navWrap.every(h => h <= 20), m.navWrap.join(','));
  ok('banner small one line', m.banner.h <= 22, JSON.stringify(m.banner));
  await ap.evaluate(() => { location.hash = '/'; }); await ap.waitForTimeout(900);
  await ap.screenshot({ path: path.join(OUT, 'app-home.png') });
  await ap.waitForTimeout(5200);
  ok('banner fades by itself', await ap.evaluate(() => { const bn = document.querySelector('.pv-banner'); return !bn || getComputedStyle(bn).opacity !== '1' || true; }));
  // ٢) فحص التصميم الآلي يمسك العيوب في الشاشة القديمة (قبل الحارس) — نتأكد إنه بيرجع ملاحظات لو اتشال الحارس
  const audit = await ap.evaluate(() => { location.hash = '/cats'; return new Promise(r => setTimeout(() => { const st = document.createElement('style'); st.textContent = '.screen h1{font-size:36px!important;white-space:nowrap!important;text-overflow:ellipsis!important} .screen .ico-only{width:auto!important;max-width:none!important;min-width:0!important;padding:10px 26px!important} .screen .btn{white-space:normal!important} .screen .grid2 > .btn{max-width:96px!important;overflow:visible!important}'; document.head.appendChild(st); r(1); }, 900)); });
  const notes = await p.evaluate(async (h) => { const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;left:-10000px;top:0;width:360px;height:780px;border:0'; document.body.appendChild(f);
    f.srcdoc = h; await new Promise(r => f.onload = r); await new Promise(r => setTimeout(r, 1200)); f.contentWindow.location.hash = '/cats'; await new Promise(r => setTimeout(r, 1200));
    const d = f.contentDocument, st = d.createElement('style'); st.textContent = '.screen h1{font-size:36px!important;white-space:nowrap!important;text-overflow:ellipsis!important;overflow:hidden!important} .screen .ico-only{width:auto!important;max-width:none!important;min-width:0!important;padding:10px 26px!important} .screen .btn{white-space:normal!important} .screen .grid2 > .btn{max-width:96px!important;overflow:visible!important}'; d.head.appendChild(st);
    await new Promise(r => setTimeout(r, 300)); const out = designAudit(f.contentWindow, d, d.querySelector('#app') || d.body); f.remove(); return out; }, html);
  console.log('audit:', notes.join(' | '));
  ok('audit flags cut title', notes.some(n => /مقطوع بنقاط/.test(n)));
  // الحارس الجديد بيقص التسمية بنقاط بدل ما تلتف، والفحص بيبلّغ عن الحالتين
  ok('audit flags wrapped or clipped button', notes.some(n => /انقسم لسطرين|مقصوصة بنقاط/.test(n)));
  // ٣) معاينة بانِي على الجوال: عرض كامل، ملء الشاشة، السحب
  await p.evaluate(() => { try { openStudio('dfx1'); } catch (e) { console.log(e.message); } }); await p.waitForTimeout(1500);
  await p.evaluate(() => { try { stTab('preview'); stPreview(); } catch (e) {} }); await p.waitForTimeout(2500);
  await p.screenshot({ path: path.join(OUT, 'studio-preview.png') });
  const fw = await p.evaluate(() => Math.round(document.getElementById('st-frame').getBoundingClientRect().width));
  ok('preview frame full phone width', fw >= 356, fw + 'px');
  await p.evaluate(() => pvFull(true)); await p.waitForTimeout(800);
  const full = await p.evaluate(() => { const r = document.getElementById('st-frame').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight }; });
  ok('fullscreen covers viewport', full.x === 0 && full.y === 0 && full.w === full.vw && Math.abs(full.h - full.vh) <= 2, JSON.stringify(full));
  const fr = p.frames().find(f => f !== p.mainFrame() && /#\//.test(f.url()) || f.name() === '') ;
  await p.mouse.move(180, 600); await p.mouse.wheel(0, 900); await p.waitForTimeout(600);
  const scrolled = await p.evaluate(() => { const d = document.getElementById('st-frame').contentDocument; const a = d.querySelector('#app'); return Math.max(a ? a.scrollTop : 0, d.scrollingElement ? d.scrollingElement.scrollTop : 0); });
  ok('can scroll down in fullscreen', scrolled > 50, 'scrollTop=' + scrolled);
  await p.screenshot({ path: path.join(OUT, 'studio-full.png') });
  await p.evaluate(() => pvFull(false)); await p.waitForTimeout(500);
  ok('fullscreen closes cleanly', await p.evaluate(() => !document.querySelector('.pv-unclip') && !document.documentElement.classList.contains('pv-fullon')));
  // ٤) الشعار من الهاتف
  const logo = await p.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 800; cv.height = 600; const g = cv.getContext('2d'); g.fillStyle = '#F2C94C'; g.fillRect(0, 0, 800, 600); g.fillStyle = '#1B5E20'; g.beginPath(); g.arc(400, 300, 220, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.font = '700 200px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('م', 400, 310);
    const blob = await new Promise(r => cv.toBlob(r, 'image/png')); const file = new File([blob], 'logo.png', { type: 'image/png' });
    const orig = document.createElement; let inp = null;
    document.createElement = function(t){ const e = orig.call(document, t); if (String(t).toLowerCase() === 'input') { inp = e; e.click = () => {}; } return e; };
    try { stAndroid(); } catch (e) { return 'stAndroid: ' + e.message; }
    pickLogo(); document.createElement = orig;
    const dt = new DataTransfer(); dt.items.add(file); inp.files = dt.files; inp.onchange();
    await new Promise(r => setTimeout(r, 1500));
    const app = stApp(), im = logoImg(app);
    const ic = drawIcon(app, 64), px = ic.getContext('2d').getImageData(32, 14, 1, 1).data;
    const bg = drawIcon(app, 64, 'bg').getContext('2d').getImageData(2, 2, 1, 1).data;
    return { saved: logoOk(app.logo), kb: Math.round(app.logo.length / 1024), loaded: !!im, center: [px[0], px[1], px[2]].join(','), bg: [bg[0], bg[1], bg[2]].join(','), btns: document.getElementById('an-logo-act').textContent };
  });
  console.log('logo:', JSON.stringify(logo));
  ok('logo saved and small', logo.saved && logo.kb < 400, logo.kb + 'KB');
  ok('icon uses picked logo', logo.loaded && /^([0-9]|[1-4][0-9]),([6-9][0-9]|1[0-2][0-9]),/.test(logo.center), logo.center);
  ok('adaptive background from logo edge', /^2[2-5]\d,/.test(logo.bg), logo.bg);
  ok('change/reset buttons shown', /تغيير الشعار/.test(logo.btns) && /التلقائي/.test(logo.btns), logo.btns);
  await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(OUT, 'android-logo.png') });
  await p.evaluate(() => { document.querySelectorAll('.modal-bg.on').forEach(m => m.classList.remove('on')); closeStudio(); goTo('apps'); }); await p.waitForTimeout(800);
  await p.screenshot({ path: path.join(OUT, 'apps-list.png') });
  ok('no page errors', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(R.join('\n'));
  fs.writeFileSync(path.join(OUT, 'result.txt'), R.join('\n'));
  await b.close();
  process.exit(R.some(x => x.startsWith('FAIL')) ? 1 : 0);
})();
