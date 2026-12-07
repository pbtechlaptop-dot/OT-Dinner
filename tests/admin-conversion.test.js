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
    assert.ok(html.indexOf('/admin.js?v=20261208-1') > local);
    assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/opencc-js/);
  }
});
