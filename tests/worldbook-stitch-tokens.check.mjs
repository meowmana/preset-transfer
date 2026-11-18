// 跑法：node tests/worldbook-stitch-tokens.check.mjs —— 世界书缝入面板的 token 数：列表不等它、按条补上、换了书就停、数不出来不炸
import assert from 'node:assert/strict';
import { countEntryTokens } from '../src/worldbook/entry-token-counts.js';

const entries = [{ content: '一二三' }, { content: '' }, { content: null }, { content: 'abcdef' }];
const asked = [];
const got = [];
const counter = async (text) => { asked.push(text); return text.length; };

const pending = countEntryTokens(entries, counter, (i, n) => got.push([i, n]));
assert.deepEqual(got, [], '还没数完就该先返回，列表不等 token');
await pending;
assert.deepEqual(asked, ['一二三', '', '', 'abcdef']);
assert.deepEqual(got, [[0, 3], [1, 0], [2, 0], [3, 6]]);

const stale = [];
let current = true;
await countEntryTokens(entries, counter, (i, n) => { stale.push([i, n]); current = false; }, () => current);
assert.deepEqual(stale, [[0, 3]], '换了书以后，旧书剩下的数不许再往新列表上写');

const broken = [];
await countEntryTokens(entries, async (text) => { if (!text) throw new Error('数不了'); return 1; }, (i, n) => broken.push([i, n]));
assert.deepEqual(broken, [[0, 1]], '数到一半出错就停，不往外抛');

const none = [];
await countEntryTokens(entries, undefined, (i, n) => none.push([i, n]));
await countEntryTokens(entries, async () => NaN, (i, n) => none.push([i, n]));
assert.deepEqual(none, [], '酒馆没给数法、或数出来不是数，就什么都不显示');

console.log('worldbook-stitch-tokens: 全过');
