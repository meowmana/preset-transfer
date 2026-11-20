// 跑法：node tests/baibai-move.check.mjs —— 移动条目到别的组时，柏宝箱的登记跟着改，不然面板还把它画在原来的组末尾
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/operations/copy-move.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('async function applyMoveToPosition('), src.indexOf('async function executeMoveToPosition('));
assert.match(src, /import \{ tagBaibaiGroup \} from '..\/transfer\/adapters\/preset-adapter.js'/);
const tagAt = body.indexOf('tagBaibaiGroup(presetData');
assert.ok(tagAt > 0, '移动没登记柏宝箱组');
assert.ok(tagAt < body.indexOf('savePreset('), '登记要在存盘之前');
assert.match(body.slice(tagAt, tagAt + 200), /targetGroupId: options\?\.targetGroupId/);

const adapter = readFileSync(new URL('../src/transfer/adapters/preset-adapter.js', import.meta.url), 'utf8');
const tStart = adapter.indexOf('export function tagBaibaiGroup(');
assert.ok(tStart >= 0);
const tag = new Function(`${adapter.slice(tStart + 7, adapter.indexOf('\n}\n', tStart) + 2)} return tagBaibaiGroup;`)();
const pd = { extensions: { baibaiToolkit: { presetPromptGroups: {
  groups: [{ id: 'A', name: '思考' }, { id: 'B', name: '万象' }],
  prompts: { copy1: { groupId: 'A' }, copy2: { groupId: 'A' }, b1: { groupId: 'B' } } } } } };
assert.equal(tag(pd, ['copy1', 'copy2'], { targetGroupId: 'baibai:B', targetIdentifier: 'b1' }), 'B');
const p = pd.extensions.baibaiToolkit.presetPromptGroups.prompts;
assert.equal(p.copy1.groupId, 'B');
assert.equal(p.copy2.groupId, 'B');
console.log('baibai-move: 全过');
