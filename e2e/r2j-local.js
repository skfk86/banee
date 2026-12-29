// اختبار الخيار المحلي في المخطط: بجانب «سحابة بانِي» و«Firebase خاص بك» يوجد «على الجهاز فقط»،
// واختياره يعيد ترتيب المخطط (دور واحد، بلا تسجيل دخول)، والرجوع للسحابة يعيد ترتيبه كمان
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const SRC = path.resolve('www/sim.html'), OUT = 'preview/r2j-local';
fs.mkdirSync(OUT, { recursive: true });
const R = [], ok = (n, c, x) => R.push((c ? 'PASS ' : 'FAIL ') + n + (x ? ' :: ' + x : ''));
(async () => {
  const b = await chromium.launch(), errors = [];
  const ctx = await b.newContext({ viewport: { width: 360, height: 780 }, locale: 'ar', isMobile: true, hasTouch: true });
  await ctx.route(/gstatic\.com\/firebasejs|\/vendor\/firebase\/|googleapis|google-analytics|googlesyndication|doubleclick|workers\.dev|sarrapay\.com|script\.google\.com/, r => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem('buser', JSON.stringify({ uid: 'shot', name: 'علوش', email: 'a@banee.app' })); localStorage.setItem('bonb', '1'); localStorage.setItem('btheme', 'light'); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto('file://' + SRC); await p.waitForTimeout(2500);

  const r = await p.evaluate(async () => {
    const wait = ms => new Promise(x => setTimeout(x, ms));
    const mk = () => ({ name: 'مصروفاتي', summary: 'مصروفات', auth: true, roles: [{ id: 'user', name: 'المستخدم', icon: 'user' }, { id: 'admin', name: 'المدير', icon: 'shield' }],
      collections: [{ name: 'expenses', fields: { userId: 'string', title: 'string', amount: 'number' } }],
      screens: [{ id: 'home', route: '/', title: 'الرئيسية', nav: true, roles: ['user'] }, { id: 'add', route: '/add', title: 'إضافة', nav: false, roles: ['user'] }, { id: 'adm', route: '/adm', title: 'الإدارة', nav: true, roles: ['admin'] }] });
    const app = { id: 'loc1', name: 'مصروفاتي', desc: 'تطبيق مصروفات شخصية', color: 'teal', status: 'plan', chat: [], ck: { plan: mk(), screens: {} } };
    S.apps = S.apps.filter(a => a.id !== 'loc1'); S.apps.unshift(app);
    const html0 = fbSetupHTML(app);
    const oa = window.ask, ok0 = window.getKey, oj = window.renderJob; const reqs = [];
    window.getKey = () => 'k'; window.renderJob = () => {};
    window.ask = (k, role, input) => { reqs.push(String(input)); return Promise.resolve(JSON.stringify(mk())); };
    const ta = document.createElement('textarea'); ta.id = 'bp-fb'; ta.hidden = true; document.body.appendChild(ta);
    dbMode('loc1', 'local'); await wait(400);
    const a1 = findApp('loc1'), p1 = a1.ck.plan;
    const out = { opts: (html0.match(/name="bp-db"/g) || []).length, hasLocal: /على الجهاز فقط/.test(html0),
      local: !!p1.local, auth: !!p1.auth, roles: (p1.roles || []).length, pf: a1.profile && a1.profile.storage, req: /على الجهاز فقط/.test(reqs[0] || ''),
      html1: /رتّب بانِي المخطط ليعمل على الجهاز فقط/.test(fbSetupHTML(a1)) && /value="local" checked/.test(fbSetupHTML(a1)) };
    dbMode('loc1', 'banee'); await wait(400);
    const p2 = findApp('loc1').ck.plan;
    Object.assign(out, { back: !p2.local, pf2: findApp('loc1').profile.storage, calls: reqs.length, req2: /السحابة/.test(reqs[1] || '') });
    window.ask = oa; window.getKey = ok0; window.renderJob = oj; ta.remove(); S.apps = S.apps.filter(a => a.id !== 'loc1');
    return out;
  });
  ok('the database choice in the plan offers «on the device only» beside the two clouds', r.opts === 3 && r.hasLocal, JSON.stringify(r));
  ok('choosing it re-plans the app for the device: one role, no sign-in', r.local && !r.auth && r.roles === 1 && r.pf === 'local' && r.req && r.html1, JSON.stringify(r));
  ok('switching back to the cloud re-plans it again', r.back && r.pf2 === 'cloud' && r.calls === 2 && r.req2, JSON.stringify(r));

  ok('no page errors', !errors.length, errors.join(' | ').slice(0, 300));
  fs.writeFileSync(OUT + '/result.txt', R.join('\n') + '\n');
  console.log(R.join('\n'));
  await b.close();
  if (R.some(x => x.startsWith('FAIL'))) process.exit(1);
})().catch(e => { fs.writeFileSync(OUT + '/result.txt', 'CRASH ' + e.stack); console.log('CRASH', e); process.exit(1); });
