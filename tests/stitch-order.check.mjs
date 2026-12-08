// 跑法：node tests/stitch-order.check.mjs —— 验作者改了组里的条目名以后，缝的条目在组里的先后还对
import assert from 'node:assert/strict';
const { extractStitchPatch, applyStitchPatch } = await import('../src/preset/stitch-patch.js');

const build = (rows, reg = 'baibai') => {
  const members = {};
  const prompts = rows.map(([identifier, name, group]) => {
    if (group) members[identifier] = group;
    const base = { identifier, name, role: 'system', content: name };
    return identifier.startsWith('s') ? { ...base, pt_meta: { presetTransfer: { kind: 'stitch', stitchId: `sid-${identifier}` } } } : base;
  });
  const names = [...new Set(Object.values(members))];
  const extensions = reg === 'baibai'
    ? { baibaiToolkit: { presetPromptGroups: { groups: names.map(name => ({ id: `g-${name}`, name })), prompts: Object.fromEntries(Object.entries(members).map(([k, v]) => [k, { groupId: `g-${v}` }])) } } }
    : { entryGrouping: names.map(name => ({ id: `g-${name}`, name, memberIdentifiers: Object.keys(members).filter(k => members[k] === name) })) };
  return { prompts, prompt_order: [{ character_id: 100001, order: rows.map(([identifier]) => ({ identifier, enabled: true })) }], extensions };
};
const run = (from, to, reg) => {
  const target = build(to, reg);
  applyStitchPatch(target, JSON.parse(JSON.stringify(extractStitchPatch(build(from, reg)))));
  const nameOf = new Map(target.prompts.map(p => [p.identifier, p.name]));
  return target.prompt_order[0].order.map(o => nameOf.get(o.identifier)).join(' ');
};

const T = '思维链';
for (const reg of ['baibai', 'entryGrouping']) {
  assert.equal(
    run(
      [['x', '隔壁尾', '隔壁'], ['a', '旧一', T], ['b', '旧二', T], ['s1', '缝一', T], ['s2', '缝二', T], ['z', '后面', '后组']],
      [['x', '隔壁尾', '隔壁'], ['n1', '新一', T], ['n2', '新二', T], ['z', '后面', '后组']], reg),
    '隔壁尾 新一 新二 缝一 缝二 后面', '组里作者条目全改名，原来在组尾的不能跑到组顶');

  assert.equal(
    run(
      [['x', '隔壁尾', '隔壁'], ['s0', '缝零', T], ['a', '开始', T], ['b', '旧二', T], ['s1', '缝一', T], ['c', '旧三', T], ['s2', '缝二', T], ['d', '结束', T], ['s3', '缝三', T]],
      [['x', '隔壁尾', '隔壁'], ['a', '开始', T], ['n1', '新二', T], ['n2', '新三', T], ['d', '结束', T]], reg),
    '隔壁尾 缝零 开始 缝一 新二 新三 缝二 结束 缝三', '认得出的邻居贴着站，缝的先后不倒');

  assert.equal(
    run(
      [['a', '一', T], ['b', '二', T], ['s1', '缝一', T], ['c', '三', T]],
      [['a', '一', T], ['b', '二', T], ['n', '新', T], ['c', '三', T]], reg),
    '一 二 缝一 新 三', '没改名的照旧贴着上一条');
}

assert.equal(
  run(
    [['a', '一'], ['s1', '缝一'], ['b', '旧二'], ['s2', '缝二'], ['c', '旧三'], ['s3', '缝三']],
    [['a', '一'], ['n', '新']]),
  '一 缝一 缝二 缝三 新', '不在组里的，几批贴着同一条时不倒着排');

assert.equal(
  run(
    [['a', '一', '甲'], ['s1', '缝甲', '甲'], ['s2', '缝乙', '乙'], ['b', '二', '乙'], ['s3', '缝散'], ['c', '三']],
    [['a', '一', '甲'], ['m', '新甲', '甲'], ['b', '二', '乙'], ['c', '三']]),
  '一 缝甲 新甲 缝乙 二 缝散 三', '一串缝合跨两个组时各进各的');

console.log('stitch-order: 过');
