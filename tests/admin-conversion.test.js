const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'public/admin.js'), 'utf8');
const conversion = source.slice(source.indexOf('let chineseConverters ='), source.indexOf('\nfunction tag('));
const bundle = fs.readFileSync(path.join(root, 'public/vendor/opencc-js/full-1.0.5.min.js'), 'utf8');

function setup(loadTool = true) {
  const field = () => {
    const listeners = {};
    return {
      value: '', addEventListener: (name, handler) => { listeners[name] = handler; },
      emit: (name, event = {}) => listeners[name](event)
    };
  };
  const el = Object.fromEntries(['menuTc', 'menuSc', 'drinkTc', 'drinkSc',
    'announcementMessageTc', 'announcementMessageSc'].map(name => [name, field()]));
  const messages = [];
  const context = vm.createContext({ el, setStatus: (text, error) => messages.push({ text, error }) });
  context.window = context;
  if (loadTool) vm.runInContext(bundle, context);
  vm.runInContext(conversion + '\nattachAutoConvert();', context);
  return { context, el, messages };
}

test('admin converts actual traditional and simplified input in both directions for every field pair', () => {
  const { el } = setup();
  for (const [tc, sc] of [[el.menuTc, el.menuSc], [el.drinkTc, el.drinkSc],
    [el.announcementMessageTc, el.announcementMessageSc]]) {
    tc.value = '牛肉腸粉與雞蛋';
    tc.emit('input');
    assert.equal(sc.value, '牛肉肠粉与鸡蛋');
    sc.value = '鲜虾肠粉';
    sc.emit('input');
    assert.equal(tc.value, '鮮蝦腸粉');
    sc.value = '';
    sc.emit('input');
    assert.equal(tc.value, '');
  }
});

test('admin waits for IME composition to finish before converting', () => {
  const { el } = setup();
  el.menuTc.value = '腸';
  el.menuTc.emit('input', { isComposing: true });
  assert.equal(el.menuSc.value, '');
  el.menuTc.value = '腸粉';
  el.menuTc.emit('compositionend');
  assert.equal(el.menuSc.value, '肠粉');
});

test('missing conversion tool shows an error and can recover after the tool becomes available', () => {
  const { context, el, messages } = setup(false);
  el.menuTc.value = '腸粉';
  el.menuTc.emit('input');
  assert.equal(el.menuSc.value, '');
  assert.equal(el.menuTc.value, '腸粉');
  assert.equal(messages.at(-1).error, true);
  assert.throws(() => context.toSc('腸粉'));
  vm.runInContext(bundle, context);
  el.menuTc.emit('input');
  assert.equal(el.menuSc.value, '肠粉');
});

test('both admin entry pages load the local converter before the same updated admin script', () => {
  for (const file of ['public/admin.html', 'public/admin/index.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const local = html.indexOf('/vendor/opencc-js/full-1.0.5.min.js?v=20261208-1');
    assert.ok(local >= 0);
    assert.ok(html.indexOf('/admin.js?v=20261208-2') > local);
    assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/opencc-js/);
  }
});

test('batch menu conversion button is inside the menu section in both admin pages', () => {
  for (const file of ['public/admin.html', 'public/admin/index.html']) {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    const menus = html.match(/<section\b[^>]*id="sectionMenus"[^>]*>[\s\S]*?<\/section>/)[0];
    const drinks = html.match(/<section\b[^>]*id="sectionDrinks"[^>]*>[\s\S]*?<\/section>/)[0];
    assert.match(menus, /id="convertMenuScBtn"/);
    assert.doesNotMatch(drinks, /id="convertMenuScBtn"/);
    assert.equal((html.match(/id="convertMenuScBtn"/g) || []).length, 1);
  }
});

function bulkSetup() {
  const setupResult = setup();
  const { context } = setupResult;
  const menus = {
    '德記': {
      '小菜': [
        { nameTc: '廣式牛雜', nameSc: '廣式牛雜', nameEn: 'Beef Offal', price: 28,
          paused: true, optionGroups: [{ choices: [{ label: '大份' }] }] },
        { nameTc: '雞蛋腸粉', nameSc: '', price: 8 },
        { nameTc: '鮮蝦腸粉', nameSc: '自訂簡體名稱', price: 10 }
      ],
      '飯類': [{ nameTc: '雞飯', nameSc: '雞飯', price: 18 }]
    },
    '其他餐廳': { '飯類': [{ nameTc: '雞飯', nameSc: '雞飯', price: 20 }] }
  };
  context.state = { seed: { menus }, menuEdit: null };
  context.requireAuth = () => true;
  context.hasPermission = () => true;
  context.currentMenuRestaurant = () => '德記';
  let dirty = 0;
  let renders = 0;
  context.markDirty = () => { dirty += 1; };
  context.renderMenuItems = () => { renders += 1; };
  const start = source.indexOf('function convertCurrentRestaurantMenuSc(');
  vm.runInContext(source.slice(start, source.indexOf('\nfunction ', start + 1)), context);
  return { ...setupResult, menus, dirty: () => dirty, renders: () => renders };
}

test('batch conversion changes only eligible simplified names across the selected restaurant categories', () => {
  const { context, menus, dirty, renders } = bulkSetup();
  const expected = JSON.parse(JSON.stringify(menus));
  expected['德記']['小菜'][0].nameSc = '广式牛杂';
  expected['德記']['小菜'][1].nameSc = '鸡蛋肠粉';
  expected['德記']['飯類'][0].nameSc = '鸡饭';
  context.convertCurrentRestaurantMenuSc();
  assert.deepEqual(menus, expected);
  assert.equal(dirty(), 1);
  assert.equal(renders(), 1);
  context.convertCurrentRestaurantMenuSc();
  assert.deepEqual(menus, expected);
  assert.equal(dirty(), 1);
});

test('batch conversion applies nothing when conversion fails partway', () => {
  const { context, menus, dirty } = bulkSetup();
  const original = JSON.parse(JSON.stringify(menus));
  let calls = 0;
  context.toSc = value => {
    if (++calls > 1) throw new Error('Tool failed');
    return 'converted';
  };
  context.convertCurrentRestaurantMenuSc();
  assert.deepEqual(menus, original);
  assert.equal(dirty(), 0);
});

test('batch conversion respects authentication, menu permissions, restaurant selection and pending edits', () => {
  for (const blocked of ['auth', 'permission', 'restaurant', 'edit']) {
    const { context, menus, dirty } = bulkSetup();
    const original = JSON.parse(JSON.stringify(menus));
    if (blocked === 'auth') context.requireAuth = () => false;
    if (blocked === 'permission') context.hasPermission = () => false;
    if (blocked === 'restaurant') context.currentMenuRestaurant = () => '';
    if (blocked === 'edit') context.state.menuEdit = { index: 0 };
    context.convertCurrentRestaurantMenuSc();
    assert.deepEqual(menus, original);
    assert.equal(dirty(), 0);
  }
});
