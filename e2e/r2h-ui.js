// اختبار دفعة ز (الواجهة والفصحى): نصوص الاشتراك والدفع والنشر بالفصحى، Enter في كيبورد الجوال سطر جديد لا إرسال،
// زر الإيقاف والإلغاء بحجم يسهل لمسه، ومسار حفظ الملف على أندرويد (دفعات، نسخة في المستندات، رسالة عند الفشل)
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2h-ui';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  // النص الظاهر فقط: بلا سطور التعليقات
  const src = fs.readFileSync('www/index.html', 'utf8').split('\n').filter(l => !/^\s*(\/\/|<!--)/.test(l)).join('\n').replace(/أرسلنا/g, '');
  const OLD = ['بيتحمّل ملف', 'احتفظ بيه', 'طلعت ليك', 'بتلقاه في ملف', 'اختار ملف المفتاح', 'ملف AAB ده', 'بيترسل لمراجعة', 'التاريخ ده بترجع', 'خلصت حصته', 'نقاطك خلصت', 'حيبني', 'بيصرف', 'تعديلات أكتر', 'وتاخد ٥٠٠', 'لكم الاتنين', 'ولما تشترك تاخد', 'رسلنا', 'طوالي', 'ما لقينا اشتراك', 'رصيدك المجاني خلص', 'الجوال ده', 'نقاطك خلصت', 'بيبني بـ', 'يرجع بكرة', 'ما محتاج أي مفتاح'];
  const left = OLD.filter(w => src.includes(w));
  ok('subscription, payment and publish texts are in standard Arabic', !left.length, left.join('، '));

  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const k = await p.evaluate(() => {
    const ta = document.getElementById('chat-in'), os = window.stSend; let sent = 0; window.stSend = () => { sent++; };
    const ev = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); ta.dispatchEvent(ev);
    window.stSend = os;
    const btn = document.createElement('button'); btn.className = 'st-stop'; btn.textContent = 'إيقاف'; document.body.appendChild(btn);
    const a = document.createElement('a'); a.className = 'q-drop'; a.textContent = 'إلغاء'; document.body.appendChild(a);
    const r = { coarse: matchMedia('(pointer: coarse)').matches, sent, prevented: ev.defaultPrevented, stopH: btn.getBoundingClientRect().height, dropH: a.getBoundingClientRect().height };
    btn.remove(); a.remove(); return r;
  });
  ok('on a phone keyboard Enter adds a new line instead of sending', k.coarse && k.sent === 0 && !k.prevented, JSON.stringify(k));
  ok('the stop and cancel buttons are big enough to tap', k.stopH >= 36 && k.dropH >= 32, JSON.stringify(k));

  const sv = await p.evaluate(async () => {
    const calls = []; const oc = window.Capacitor, ot = window.toast, ofs = window.fileSaved; const toasts = [];
    window.toast = (m, t) => toasts.push([t, m]); window.fileSaved = () => {};
    const FS = { writeFile: (o) => { calls.push(['w', o.path, o.directory, o.data.length]); return Promise.resolve(); }, appendFile: (o) => { calls.push(['a', o.data.length]); return Promise.resolve(); },
      getUri: () => Promise.resolve({ uri: 'file:///cache/exports/x.zip' }), copy: (o) => { calls.push(['c', o.toDirectory, o.to]); return Promise.resolve(); } };
    window.Capacitor = { isNativePlatform: () => true, Plugins: { Filesystem: FS } };
    const blob = new Blob([new Uint8Array(1000000)]);
    let r1; try { r1 = await saveFile('app.zip', blob); } catch (e) { r1 = { err: e.message }; }
    FS.writeFile = () => Promise.reject(new Error('No space left'));
    let r2, e2; try { r2 = await saveFile('app.zip', blob); } catch (e) { e2 = e.message; }
    window.Capacitor = oc; window.toast = ot; window.fileSaved = ofs;
    return { r1, calls, r2: r2 || null, e2: e2 || '', toasts };
  });
  const w = sv.calls.filter(c => c[0] === 'w'), a = sv.calls.filter(c => c[0] === 'a'), c = sv.calls.filter(c => c[0] === 'c');
  ok('saving on Android writes the file in chunks', w.length === 1 && w[0][2] === 'CACHE' && a.length === 2, JSON.stringify(sv.calls.slice(0, 5)));
  ok('a copy is placed in Documents/Banee and reported to the user', c.length === 1 && c[0][1] === 'DOCUMENTS' && /^Banee\//.test(c[0][2]) && sv.r1 && sv.r1.where === 'المستندات/Banee', JSON.stringify(sv.r1));
  ok('a failed save shows a clear message', sv.toasts.some(t => t[0] === 'err' && /تعذّر حفظ الملف/.test(t[1])), JSON.stringify(sv.toasts));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
