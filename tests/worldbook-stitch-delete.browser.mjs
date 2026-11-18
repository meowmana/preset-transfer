// 跑法：node tests/worldbook-stitch-delete.browser.mjs —— 要本机测试酒馆(8123)、预设“缝好测试”、世界书 Eldoria；会往预设里缝三条再删掉，跑前自己备份。全程真手指点：面板开着时勾预设条目、删除按钮跟到眼前、删完面板还在还能接着缝。SHOT 给了就把“勾好准备删”的截图存那儿
import { createRequire } from 'module';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const puppeteer = createRequire('/home/admin/scripts/paper-anim/web/')('puppeteer-core');
const browser = await puppeteer.launch({ executablePath: '/usr/local/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 412, height: 900, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:8123/', { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction(() => window.PresetTransfer, { timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(3000);
await page.evaluate(() => [...document.querySelectorAll('dialog.popup .menu_button')].find((b) => b.textContent.trim() === '取消')?.click());
await sleep(800);
await page.evaluate(() => (window.PresetTransfer.MainUI?.createTransferUI || window.PresetTransfer.createTransferUI)?.());
await sleep(3000);
await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const s = document.querySelector('#left-preset');
  $(s).val([...s.options].find((o) => o.textContent.trim() === '缝好测试').value).trigger('change');
  $('#right-preset').val('').trigger('change');
  await sleep(1500);
  [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '加载条目')?.click();
  await sleep(4000);
  document.querySelector('#pt-stitch-from-worldbook').click();
  await sleep(2000);
  $('#pt-wb-stitch-dialog .pt-wb-stitch-book').val('Eldoria').trigger('change');
  await sleep(2000);
});

const brief = (extra) => JSON.stringify(extra, (key, value) => (['saved', 'shown'].includes(key) ? value.length : value));
const fail = (why, extra) => { console.error(why, extra === undefined ? '' : brief(extra)); process.exit(1); };
const tap = async (selector, what) => {
  const at = await page.evaluate(async (selector) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    if (!el.closest('.side-actions, #confirm-dialog-modal')) el.scrollIntoView({ block: 'center' });
    await new Promise((r) => setTimeout(r, 400));
    const b = el.getBoundingClientRect();
    const x = b.left + b.width / 2, y = b.top + b.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: !!hit && (hit === el || el.contains(hit)), under: hit ? hit.id || String(hit.className) : null };
  }, selector);
  if (!at?.hit) fail(`手指点不到：${what}`, at);
  await page.touchscreen.tap(at.x, at.y);
  await sleep(500);
};
const state = () => page.evaluate(() => {
  const api = window.PresetTransfer.Utils.getCurrentApiInfo();
  const saved = window.PresetTransfer.PresetManager.getPresetDataFromManager(api, '缝好测试').prompts.map((p) => p.identifier);
  if (!document.querySelector('#preset-transfer-modal')) return { saved, shown: [], ticked: [], wbTicked: [], modal: false, panel: false, confirm: null };
  const side = document.querySelector('#single-container .entries-side');
  const bar = side.querySelector('.side-actions');
  const del = document.querySelector('#single-delete').getBoundingClientRect();
  const content = document.querySelector('#preset-transfer-modal .transfer-modal-content');
  const box = content.getBoundingClientRect();
  const panel = document.querySelector('#pt-wb-stitch-dialog .pt-wb-stitch-panel');
  return {
    saved,
    shown: [...document.querySelectorAll('#single-entries-list .entry-item:not(.position-item)')].map((e) => e.dataset.identifier),
    ticked: [...document.querySelectorAll('#single-entries-list .entry-checkbox:checked')].map((c) => c.closest('.entry-item').dataset.identifier),
    barSticky: getComputedStyle(bar).position === 'sticky',
    delInView: del.height > 0 && del.top >= Math.max(box.top, panel ? panel.getBoundingClientRect().bottom : 0) && del.bottom <= Math.min(box.bottom, innerHeight),
    delDisabled: document.querySelector('#single-delete').disabled,
    listScroll: document.querySelector('#single-entries-list').scrollTop,
    modal: !!document.querySelector('#preset-transfer-modal'),
    panel: !!panel && panel.getBoundingClientRect().height > 0,
    armed: window.transferMode?.fromSide === 'worldbook',
    wbTicked: [...document.querySelectorAll('#pt-wb-stitch-dialog .pt-wb-stitch-pick:checked')].map((c) => Number(c.dataset.index)),
    confirm: document.querySelector('#confirm-dialog-modal')?.textContent.replace(/\s+/g, ' ').trim() ?? null,
    wide: Math.max(document.documentElement.scrollWidth - innerWidth, content.scrollWidth - content.clientWidth, bar.scrollWidth - bar.clientWidth),
  };
});
const until = async (what, check, ms = 15000) => {
  let s;
  for (const end = Date.now() + ms; Date.now() < end; await sleep(300)) { s = await state(); if (check(s)) return s; }
  fail(`等不到：${what}`, s);
};
const row = (id) => `#single-entries-list .entry-item[data-identifier="${id}"]`;
const added = (s, before) => s.saved.filter((id) => !before.saved.includes(id));
const stitchAfterFirstRow = async (wbIndex, before) => {
  await tap(`#pt-wb-stitch-dialog .pt-wb-stitch-pick[data-index="${wbIndex}"]`, `世界书第 ${wbIndex + 1} 条的勾选框`);
  const target = await page.evaluate(() => [...document.querySelectorAll('#single-entries-list .entry-item:not(.position-item)')].find((e) => e.offsetParent).dataset.identifier);
  await tap(`${row(target)} .entry-name`, '预设里的一条（上面勾着世界书条目，应当缝到它后面）');
  const s = await until('缝进去', (s) => added(s, before).length === 1 && s.shown.includes(added(s, before)[0]) && !s.wbTicked.includes(wbIndex));
  if (s.ticked.includes(target)) fail('上面勾着世界书条目时点预设条目，被当成勾选了', s.ticked);
  return added(s, before)[0];
};
const deleteTicked = async (count) => {
  await tap('#single-delete', '删除按钮');
  const asked = await until('删除确认框', (s) => s.confirm);
  if (!asked.confirm.includes(`删除 ${count} 个条目`)) fail('删除没走原来的确认框', asked.confirm);
  await tap('#confirm-dialog-ok', '确认');
};

const start = await state();
if (start.barSticky || start.ticked.length) fail('一条都没勾，操作按钮不该跟着走', start);

const first = await stitchAfterFirstRow(0, start);
const stitched1 = await state();
const second = await stitchAfterFirstRow(1, stitched1);
const stitched2 = await state();

await tap(`${row(first)} .entry-name`, '刚缝进去的那条（上面没勾，点一下应当勾上）');
const picked = await until('勾上', (s) => s.ticked.length === 1);
if (picked.ticked[0] !== first || !picked.barSticky || !picked.delInView || picked.delDisabled || picked.wide > 0 || picked.saved.length !== stitched2.saved.length) fail('勾了预设条目，删除按钮没跟到眼前，或者被当成缝入了', picked);
const shot = process.env.SHOT || '/tmp/pt-shots/wb-stitch-delete.png';
mkdirSync(dirname(shot), { recursive: true });
await page.screenshot({ path: shot });
await deleteTicked(1);
const gone1 = await until('删掉第一条', (s) => !s.saved.includes(first) && !s.shown.includes(first) && !s.confirm);
if (!gone1.modal || !gone1.panel || !gone1.saved.includes(second) || gone1.saved.length !== stitched1.saved.length) fail('删完面板关了，或者删多了', gone1);

await tap('#pt-wb-stitch-dialog .pt-wb-stitch-pick[data-index="2"]', '世界书第 3 条的勾选框');
await tap(`${row(second)} .entry-checkbox`, '预设条目前面的小方框（上面勾着世界书条目）');
const armedPick = await until('上面勾着世界书条目时勾预设条目', (s) => s.ticked.length === 1);
if (armedPick.ticked[0] !== second || !armedPick.armed || !armedPick.delInView || armedPick.saved.length !== gone1.saved.length) fail('上面勾着世界书条目时，勾预设条目的小方框不管用', armedPick);
await page.evaluate(() => $('#auto-close-modal').prop('checked', true));
await deleteTicked(1);
const gone2 = await until('删掉第二条', (s) => !s.saved.includes(second) && !s.confirm);
await page.evaluate(() => $('#auto-close-modal').prop('checked', false));
if (!gone2.modal || !gone2.panel || !gone2.armed || !gone2.wbTicked.includes(2) || gone2.saved.length !== start.saved.length) fail('勾着“完成后自动关闭”时删完把面板关了，或者世界书那边的勾没保住', gone2);

const target = await page.evaluate(() => [...document.querySelectorAll('#single-entries-list .entry-item:not(.position-item)')].find((e) => e.offsetParent).dataset.identifier);
await tap(`${row(target)} .entry-name`, '预设里的一条（删完接着缝）');
const again = await until('删完接着缝', (s) => added(s, gone2).length === 1 && s.shown.includes(added(s, gone2)[0]) && !s.wbTicked.includes(2));
const third = added(again, gone2)[0];
await tap(`${row(third)} .entry-name`, '最后缝进去的那条');
await until('勾上最后一条', (s) => s.ticked.length === 1 && s.ticked[0] === third);
await deleteTicked(1);
const end = await until('删掉最后一条', (s) => !s.saved.includes(third) && !s.confirm);
console.log(JSON.stringify({ before: start.saved.length, stitched: stitched2.saved.length, afterDelete1: gone1.saved.length, afterDelete2: gone2.saved.length, restitched: again.saved.length, end: end.saved.length, panel: end.panel, barStickyAtEnd: end.barSticky, sameAsStart: JSON.stringify(end.saved) === JSON.stringify(start.saved) }));
await browser.close();
if (!end.modal || !end.panel || end.barSticky || JSON.stringify(end.saved) !== JSON.stringify(start.saved)) fail('收尾不对：面板没了、按钮还粘着，或者预设跟开始时不一样', end);
console.log('worldbook-stitch-delete: 面板开着勾预设条目、删除跟到眼前、删完面板还在还能接着缝，过');
