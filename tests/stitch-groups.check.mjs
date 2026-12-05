// 跑法：node tests/stitch-groups.check.mjs —— 验自动缝合把缝进来的条目登记进柏宝箱的组
import assert from 'node:assert/strict';
const { extractStitchPatch, applyStitchPatch } = await import('../src/preset/stitch-patch.js');

const stitch = (identifier, name) => ({ identifier, name, role: 'system', content: name, pt_meta: { presetTransfer: { kind: 'stitch', stitchId: `sid-${identifier}` } } });
const author = (identifier, name) => ({ identifier, name, role: 'system', content: name });
const preset = (prompts, order, groups, members) => ({
  prompts,
  prompt_order: [{ character_id: 100001, order: order.map(identifier => ({ identifier, enabled: true })) }],
  extensions: { baibaiToolkit: { presetPromptGroups: { groups, prompts: Object.fromEntries(Object.entries(members).map(([k, v]) => [k, { groupId: v }])) } } },
});

const source = preset(
  [author('a1', '起笔'), author('a2', '文风甲'), stitch('s1', '🌷语言净化'), author('a3', '文风乙'), stitch('s2', '我的私货'), author('b1', '收尾'), stitch('s3', '顶头'), stitch('s4', '收尾补丁')],
  ['s3', 'a1', 'a2', 's1', 'a3', 's2', 'b1', 's4'],
  [{ id: 'g-open', name: '开头' }, { id: 'g-style', name: '文风' }, { id: 'g-mine', name: '只在旧版有的组' }, { id: 'g-oldend', name: '作者改名前的组' }],
  { a1: 'g-open', a2: 'g-style', s1: 'g-style', a3: 'g-style', s2: 'g-mine', b1: 'g-oldend', s3: 'g-open', s4: 'g-oldend' },
);
const target = preset(
  [author('a1', '起笔'), author('a2', '文风甲'), author('a3', '文风乙'), author('b1', '收尾')],
  ['a1', 'a2', 'a3', 'b1'],
  [{ id: 'n-open', name: '开头' }, { id: 'n-style', name: '文风' }, { id: 'n-end', name: '结尾' }],
  { a1: 'n-open', a2: 'n-style', a3: 'n-style', b1: 'n-end' },
);

const patch = extractStitchPatch(source);
assert.equal(patch.runs.flatMap(r => r.stitches).find(s => s.stitchId === 'sid-s1').groupName, '文风');
const applied = applyStitchPatch(target, JSON.parse(JSON.stringify(patch)));
const tag = target.extensions.baibaiToolkit.presetPromptGroups.prompts;
const order = target.prompt_order[0].order.map(o => o.identifier);
const idOf = name => target.prompts.find(p => p.name === name).identifier;
assert.equal(tag[idOf('🌷语言净化')]?.groupId, 'n-style', '同名组');
const groups = target.extensions.baibaiToolkit.presetPromptGroups.groups;
const mineGroup = groups.find(g => g.name === '只在旧版有的组');
assert.ok(mineGroup, '整组都是缝合条目的组要照原样建出来');
assert.equal(tag[idOf('我的私货')]?.groupId, mineGroup.id);
assert.equal(tag[idOf('收尾补丁')]?.groupId, 'n-end', '组里还有作者条目（作者改了组名）就跟正上方那条');
assert.ok(!groups.some(g => g.name === '作者改名前的组'));
assert.equal(tag[idOf('顶头')]?.groupId, 'n-open', '同名组（顶头那条）');
assert.equal(applied.groupedStitches, 4);
assert.equal(target.prompts.length, 8);
assert.deepEqual(order.slice(0, 1), [idOf('顶头')]);

// 旧快照没有组名：跟正上方那条；排在最顶上就跟正下方那条
const old = JSON.parse(JSON.stringify(patch));
old.runs.forEach(r => r.stitches.forEach(s => delete s.groupName));
const t2 = preset(
  [author('a1', '起笔'), author('a2', '文风甲'), author('a3', '文风乙'), author('b1', '收尾')],
  ['a1', 'a2', 'a3', 'b1'],
  [{ id: 'n-open', name: '开头' }, { id: 'n-style', name: '文风' }, { id: 'n-end', name: '结尾' }],
  { a1: 'n-open', a2: 'n-style', a3: 'n-style', b1: 'n-end' },
);
applyStitchPatch(t2, old);
const tag2 = t2.extensions.baibaiToolkit.presetPromptGroups.prompts;
const id2 = name => t2.prompts.find(p => p.name === name).identifier;
assert.equal(tag2[id2('🌷语言净化')]?.groupId, 'n-style');
assert.equal(tag2[id2('我的私货')]?.groupId, 'n-style');
assert.equal(tag2[id2('顶头')]?.groupId, 'n-open');

// 目标没用柏宝箱：不加任何东西
const t3 = { prompts: [author('a1', '起笔')], prompt_order: [{ character_id: 100001, order: [{ identifier: 'a1', enabled: true }] }] };
applyStitchPatch(t3, JSON.parse(JSON.stringify(patch)));
assert.equal(t3.extensions, undefined);
// 目标只有本工具分组（成员表，Raindrop 这种）：缝的条目进成员表，柏宝箱头回载入照它搭组
const eg = (prompts, order, groups) => ({
  prompts,
  prompt_order: [{ character_id: 100001, order: order.map(identifier => ({ identifier, enabled: true })) }],
  extensions: { entryGrouping: groups.map(([id, name, members]) => ({ id, name, memberIdentifiers: members, mode: 'inclusive' })) },
});
const t4 = eg(
  [author('a1', '起笔'), author('a2', '文风甲'), author('a3', '文风乙'), author('b1', '收尾'), author('x1', '写在前面')],
  ['x1', 'a1', 'a2', 'a3', 'b1'],
  [['e-open', '开头', ['a1']], ['e-style', '文风', ['a2', 'a3']], ['e-end', '结尾', ['b1']]],
);
const a4 = applyStitchPatch(t4, JSON.parse(JSON.stringify(patch)));
const id4 = name => t4.prompts.find(p => p.name === name).identifier;
const members4 = gid => t4.extensions.entryGrouping.find(g => g.id === gid)?.memberIdentifiers ?? [];
assert.ok(members4('e-style').includes(id4('🌷语言净化')), '成员表：同名组');
assert.ok(members4('e-end').includes(id4('收尾补丁')), '成员表：跟正上方那条');
assert.ok(members4('e-open').includes(id4('顶头')), '成员表：顶头那条进同名组');
const mine4 = t4.extensions.entryGrouping.find(g => g.name === '只在旧版有的组');
assert.ok(mine4?.memberIdentifiers.includes(id4('我的私货')), '成员表：整组缝合条目照原样建组');
assert.equal(a4.groupedStitches, 4);
assert.equal(t4.extensions.baibaiToolkit, undefined, '没有柏宝箱登记就不凭空造一份');
assert.ok(!t4.extensions.entryGrouping.some(g => g.memberIdentifiers.includes('x1')), '作者本来在组外的条目不动');
const seen4 = t4.extensions.entryGrouping.flatMap(g => g.memberIdentifiers);
assert.equal(seen4.length, new Set(seen4).size, '一条只进一个组');

// 源预设也只有成员表：组名照样带过去
const src5 = eg(
  [author('a2', '文风甲'), stitch('s9', '源里缝的')],
  ['a2', 's9'],
  [['q-style', '文风', ['a2', 's9']]],
);
const p5 = extractStitchPatch(src5);
assert.equal(p5.runs.flatMap(r => r.stitches)[0].groupName, '文风');

console.log('stitch-groups: 过');
