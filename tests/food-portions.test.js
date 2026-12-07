const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

for (const file of ['New/app.js', 'public/app.js']) {
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const names = ['parseOrderFoodItems', 'foodUsesAddonForSummary', 'parseFoodSummaryPart',
    'parseAddonSummarySegments', 'matchingAddonSegmentsForFood', 'segmentBelongsToFoodChoice',
    'inferAddonSegmentForFood', 'stripFoodPrefixFromAddon', 'compactSummaryPrefix', 'foodLabelsMatch',
    'splitOrderFoodParts', 'isRiceFoodName', 'splitAddonParts', 'canonicalAddonPart',
    'normalizeAddonForSummary', 'displayOrderTableFood', 'displayOrderTableAddon', 'displayOrderAddon',
    'summaryOrderExtraNote', 'summarySystemOptionKeys', 'summaryExtraNote', 'addFoodSummaryEntry',
    'formatFoodSummaryLine', 'renderStaffFoodSummary', 'orderMemberNames'];
  const functions = names.map(name => {
    const start = source.indexOf(`function ${name}(`);
    assert.ok(start >= 0, name);
    const end = source.indexOf('\nfunction ', start + 1);
    return source.slice(start, end);
  }).join('\n');
  const food = '牛肉腸粉';
  const foods = [{ name: food, optionGroups: [{ choices: [{ label: '蛋' }, { label: '蔥' }] }] }];
  const identity = value => value;
  const context = vm.createContext({
    state: { lang: 'tc', foodLookup: { [food]: foods[0] } }, allFoods: () => foods, localFood: item => item.name,
    summaryFoodMatch: (raw, display) => foods.find(item => item.name === display) || null,
    stripAddonPriceText: identity, displayOrderFood: identity, displayFood: identity,
    displayAddon: identity, toTc: identity, addonChineseName: () => '',
    normalizeOptionChoice: identity, orderOptionLabel: identity, localOptionLabel: identity,
    formatOptionLabel: identity, storedOptionChineseLabel: identity, extractEnglishOptionLabel: identity,
    orderDeliveryDept: order => order.dept, escapeHtml: identity,
    t: key => key === 'addon' ? 'NOTE' : 'x'
  });
  vm.runInContext(functions, context);

  for (const [qty, addon, expected] of [
    [2, '蛋', [[`${food}（蛋）`, 1], [food, 1]]],
    [3, '蛋 x2', [[`${food}（蛋）`, 2], [food, 1]]],
    [2, '蛋 x2', [[`${food}（蛋）`, 2]]],
    [2, '', [[food, 2]]],
    [2, '蛋;蔥', [[`${food}（蛋）`, 1], [`${food}（蔥）`, 1]]],
    [2, '蛋+蔥', [[`${food}（蛋+蔥）`, 1], [food, 1]]],
    [1, '蛋', [[`${food}（蛋）`, 1]]]
  ]) {
    test(`${file}: ${qty} portions with ${addon || 'no options'} retain every portion`, () => {
      const order = { food: `${food} x${qty}`, addon, dept: 'Lady Ruby', name: 'Will Mo' };
      const items = context.parseOrderFoodItems(order);
      assert.deepEqual(JSON.parse(JSON.stringify(items.map(item => [item.label, item.qty]))), expected);
      assert.equal(items.reduce((sum, item) => sum + item.qty, 0), qty);
      const table = context.displayOrderTableFood(order);
      const tableParts = table.split(' + ').map(part => context.parseFoodSummaryPart(part, part));
      assert.equal(tableParts.reduce((sum, part) => sum + part.qty, 0), qty);
      if (addon === '蛋' && qty === 2) assert.equal(table, `${food}（蛋） + ${food}`);
      const counts = {};
      items.forEach(item => context.addFoodSummaryEntry(counts, item.key, item.label, item.qty, 9, ''));
      assert.equal(Object.values(counts).reduce((sum, entry) => sum + entry.count, 0), qty);
      const staff = context.renderStaffFoodSummary([order]);
      assert.match(staff, /Total: <span[^>]*>1<\/span>/);
      if (qty === 2 && addon === '蛋') {
        assert.match(context.formatFoodSummaryLine(food, counts[food]), /\(9\).*x 1/);
        assert.match(staff, /牛肉腸粉（蛋）.*\+ 牛肉腸粉/);
      }
    });
  }

  test(`${file}: another dish and a typed note survive partial options`, () => {
    const order = { food: `${food} x2 + 白粥`, addon: `${food}: 蛋;少鹽` };
    const items = context.parseOrderFoodItems(order);
    assert.equal(items.reduce((sum, item) => sum + item.qty, 0), 3);
    assert.ok(items.some(item => item.label === food && item.qty === 1));
    assert.ok(items.some(item => item.label === '白粥' && item.qty === 1));
    assert.equal(context.displayOrderTableFood(order), `${food}（蛋） + ${food} + 白粥`);
    assert.equal(context.displayOrderTableAddon(order), '少鹽');
  });
}
