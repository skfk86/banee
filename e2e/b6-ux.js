// اختبار الدفعة ٦ (واجهة بانِي): الوضع الليلي «حسب النظام» فعلي ويدور للنظام، النوافذ فوق الاستوديو والرجوع يقفل اللي فوق،
// المساعد مشغول في تطبيقه بس، الإشعارات (مدة، خطأ ما يتمسح، قارئ الشاشة)، أول تشغيل، وقائمة المزيد
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/b6-ux';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
const BLOCK = /gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/;
(async () => {
  const b = await chromium.launch(), errors = [];
  // ١) جهاز ليلي والمستخدم على «حسب النظام»
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true, colorScheme: 'dark' });
  await ctx.route(BLOCK, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'system'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);
  const th = await p.evaluate(() => { const seq = [document.documentElement.getAttribute('data-theme')]; for (let i = 0; i < 3; i++) { toggleTheme(); seq.push(S.theme + ':' + document.documentElement.getAttribute('data-theme')); } return seq; });
  ok('system dark mode sets the real dark theme', th[0] === 'dark', JSON.stringify(th));
  ok('theme button flips between the device mode and its opposite', th[1] === 'light:light' && th[2] === 'system:dark' && th[3] === 'light:light', JSON.stringify(th));

  // ٢) النوافذ: فوق الاستوديو، والرجوع يقفل اللي فوق
  const md = await p.evaluate(() => {
    const st = document.getElementById('studio'); st.hidden = false;
    openModal('help-modal'); openModal('upg-modal');
    const z = id => +getComputedStyle(document.getElementById(id)).zIndex, zs = +getComputedStyle(st).zIndex;
    const r = { help: z('help-modal'), upg: z('upg-modal'), studio: zs, top: topModal() && topModal().id };
    closeModal('upg-modal'); r.after = topModal() && topModal().id; closeModal('help-modal'); r.none = !topModal(); r.zBack = document.getElementById('upg-modal').style.zIndex;
    st.hidden = true; return r;
  });
  ok('modals open above the studio, newest on top', md.upg > md.help && md.help > md.studio && md.top === 'upg-modal', JSON.stringify(md));
  ok('closing goes back to the one under it', md.after === 'help-modal' && md.none, JSON.stringify(md));

  // ٣) المساعد مشغول في تطبيقه بس
  const bz = await p.evaluate(() => {
    S.apps.push({ id: 'pa', name: 'أ', chat: [], ck: { plan: { name: 'أ', screens: [] }, screens: {} } }, { id: 'pb', name: 'ب', chat: [], ck: { plan: { name: 'ب', screens: [] }, screens: {} } });
    ST.id = 'pa'; ST.busy = true; ST.id = 'pb';
    const here = stBusyHere(), who = ST.busyId;
    const inp = document.getElementById('chat-in'); inp.value = 'رسالة لتطبيق ب'; ST.queued = []; stSend();
    const r = { here, who, kept: inp.value, queued: stQueue().length };
    ST.busy = false; ST.id = null; return r;
  });
  ok('busy shows only in the app the assistant is working on', bz.here === false && bz.who === 'pa', JSON.stringify(bz));
  ok('a message for another app stays in the box instead of joining the wrong queue', bz.kept === 'رسالة لتطبيق ب' && bz.queued === 0, JSON.stringify(bz));

  // ٤) الإشعارات
  const ts = await p.evaluate(async () => {
    document.querySelectorAll('.toast').forEach(t => t.remove()); _toastQ = []; _toastErrUntil = 0; // أخطاء خطوات سابقة بقت تنتظر دورها بدل ما تتمسح
    toast('تعذّر حفظ التطبيق لأن مساحة الجوال ممتلئة، احذف بعض الملفات ثم حاول مرة أخرى', 'err');
    const e = document.querySelector('.toast'); const role = e.getAttribute('role');
    toast('تم', 'suc'); const still = document.querySelector('.toast').classList.contains('err');
    await new Promise(r => setTimeout(r, 3500)); const longOk = !!document.querySelector('.toast.err');
    document.querySelector('.toast').click(); await new Promise(r => setTimeout(r, 400));
    const next = document.querySelector('.toast'); return { role, still, longOk, next: next && next.textContent, nextRole: next && next.getAttribute('role') };
  });
  ok('an error toast is not wiped by a success toast and stays long enough to read', ts.still && ts.longOk && /تم/.test(ts.next || ''), JSON.stringify(ts));
  ok('toasts are announced to screen readers', ts.role === 'alert' && ts.nextRole === 'status', JSON.stringify(ts));

  // ٥) قائمة المزيد: مجمّعة والحذف آخر حاجة
  const mm = await p.evaluate(() => { const its = [...document.querySelectorAll('#more-modal .slist > *')]; return { last: its[its.length - 1].textContent.trim(), groups: document.querySelectorAll('#more-modal .sgrp').length }; });
  ok('More menu is grouped and delete is last', /حذف التطبيق/.test(mm.last) && mm.groups >= 3, JSON.stringify(mm));
  await ctx.close();

  // ٦) أول تشغيل على الجهاز: إنشاء حساب بدل «أهلاً بعودتك»، والرجوع في التعريف ما يقفل
  const c2 = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await c2.route(BLOCK, r => r.abort());
  const p2 = await c2.newPage(); p2.on('pageerror', e => errors.push(e.message));
  await p2.goto('file://' + SRC); await p2.waitForTimeout(2500);
  const fr = await p2.evaluate(() => ({ reg: getComputedStyle(document.getElementById('rcard')).display !== 'none', login: getComputedStyle(document.getElementById('lcard')).display !== 'none', onb: !document.getElementById('onb').hidden, prev: onbPrev() }));
  ok('first run opens on create account, not welcome back', fr.reg && !fr.login, JSON.stringify(fr));
  ok('back on the first intro slide does not leave', fr.onb && fr.prev === false, JSON.stringify(fr));
  await p2.screenshot({ path: path.join(OUT, 'first-run.png') });

  const own = errors.filter(e => !/firebase|Firebase|gstatic|fetch|network|Failed to fetch|ERR_/.test(e));
  ok('no page errors', own.length === 0, own.slice(0, 3).join(' | '));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); });
