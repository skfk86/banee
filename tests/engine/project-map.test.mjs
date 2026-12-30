// ذكاء المشروع: الخريطة المحسوبة من كود الشاشات (المرحلة ٢ من الخطة الهندسية)
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine } from './load.mjs';

const E = await loadEngine(['projectMap', 'projectMapText']);
const app = {
  ck: {
    plan: { auth: false, collections: [{ name: 'products' }, { name: 'orders' }, { name: 'reviews' }, { name: 'members' }],
      screens: [{ id: 'home', route: '/', nav: true }, { id: 'product', route: '/product/:id' }, { id: 'cart', route: '/cart', nav: true }, { id: 'secret', route: '/secret' }] },
    screens: {
      home: "App.screen({ route: '/', async mount(el){ const xs = await DB.list('products'); App.on(el, 'open', (b) => App.go('/product/' + b.dataset.id)); } });",
      product: "App.screen({ route: '/product/:id', async mount(el, p){ const x = await DB.get('products', p.id); App.on(el, 'buy', async () => { await DB.add('orders', { p: x.id }); await DB.inc('stats', 'all', 'n', 1); App.go('/cart'); }); App.on(el, 'help', () => App.go('/help')); } });",
      cart: "App.screen({ route: '/cart', render(){ return `<a href=\"#/\">رجوع</a>`; }, async mount(){ await DB.list('orders'); } });",
      secret: "App.screen({ route: '/secret', render(){ return ''; } });"
    }
  }
};

test('projectMap: links, reads and writes per screen come from the code itself', () => {
  const m = E.projectMap(app);
  assert.deepEqual(m.screens.home, { go: ['product'], reads: ['products'], writes: [] });
  assert.deepEqual(m.screens.product.writes.sort(), ['orders', 'stats']);
  assert.deepEqual(m.screens.product.go, ['cart']);
  assert.deepEqual(m.screens.cart.go, ['home']);
});
test('projectMap: broken links, unreachable screens, unknown and unused collections', () => {
  const m = E.projectMap(app);
  assert.deepEqual(m.broken, ['product → /help']);
  assert.deepEqual(m.orphans, ['secret']);
  assert.deepEqual(m.unknownCols, ['stats']);
  assert.deepEqual(m.unusedCols, ['reviews']);
});
test('projectMapText: short summary with the warnings, empty for an app with nothing to say', () => {
  const t = E.projectMapText(app);
  assert.match(t, /خريطة المشروع/); assert.match(t, /\/help/); assert.match(t, /secret/); assert.match(t, /stats/); assert.match(t, /reviews/);
  assert.ok(t.length < 2400);
  assert.equal(E.projectMapText({ ck: { plan: { screens: [{ id: 'home', route: '/', nav: true }], collections: [] }, screens: { home: "App.screen({ route: '/' })" } } }), '');
});
test('projectMap: login and register routes count as real when sign-in is on', () => {
  const a = { ck: { plan: { auth: true, collections: [], screens: [{ id: 'home', route: '/', nav: true }] }, screens: { home: "App.go('/login'); App.go('/register')" } } };
  assert.deepEqual(E.projectMap(a).broken, []);
});
