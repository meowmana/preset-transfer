// 跑法：node tests/worldbook-stitch-tokens.browser.mjs —— 要本机测试酒馆(8123)、预设“缝好测试”、世界书 Eldoria；只看不写盘。看缝入面板每条后面的 token 数是不是酒馆自己数的那个、列表是不是先出来。SHOT 给了就把截图存那儿
import { createRequire } from 'module';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const puppeteer = createRequire('/home/admin/scripts/paper-anim/web/')('puppeteer-core');
const browser = await puppeteer.launch({ executablePath: '/usr/local/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
page.on('dialog', (d) => d.accept());
await page.setViewport({ width: 412, height: 900, isMobile: true });
await page.goto('http://127.0.0.1:8123/', { waitUntil: 'networkidle2', timeout: 90000 });
await page.waitForFunction(() => window.PresetTransfer, { timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(3000);
await page.evaluate(() => [...document.querySelectorAll('dialog.popup .menu_button')].find((b) => b.textContent.trim() === '取消')?.click());
await page.evaluate(() => (window.PresetTransfer.MainUI?.createTransferUI || window.PresetTransfer.createTransferUI)?.());
await sleep(3000);
const firstPaint = await page.evaluate(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const s = document.querySelector('#left-preset');
  $(s).val([...s.options].find((o) => o.textContent.trim() === '缝好测试').value).trigger('change');
  $('#right-preset').val('').trigger('change');
  await sleep(1500);
  [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '加载条目')?.click();
  await sleep(4000);
  document.querySelector('#pt-stitch-from-worldbook').click();
  await sleep(2000);
  const list = document.querySelector('#pt-wb-stitch-dialog .pt-wb-stitch-list');
  const seen = new Promise((resolve) => {
    new MutationObserver((_, o) => {
      const labels = [...list.querySelectorAll('.pt-wb-stitch-tokens')];
      if (!labels.length) return;
      o.disconnect();
      resolve({ rows: list.querySelectorAll('.pt-wb-stitch-pick').length, labels: labels.length, filled: labels.filter((e) => e.textContent).length });
    }).observe(list, { childList: true });
  });
  $('#pt-wb-stitch-dialog .pt-wb-stitch-book').val('Eldoria').trigger('change');
  return await Promise.race([seen, sleep(10000).then(() => null)]);
});
await page.waitForFunction(() => { const l = [...document.querySelectorAll('#pt-wb-stitch-dialog .pt-wb-stitch-tokens')]; return l.length && l.every((e) => e.textContent); }, { timeout: 20000 }).catch(() => {});
const r = await page.evaluate(async () => {
  const { loadWorldInfo } = await import('/scripts/world-info.js');
  const book = await loadWorldInfo('Eldoria');
  const count = SillyTavern.getContext().getTokenCountAsync;
  const want = {};
  for (const e of Object.values(book.entries)) want[String(e.comment).trim()] = await count(String(e.content ?? ''));
  const list = document.querySelector('#pt-wb-stitch-dialog .pt-wb-stitch-list');
  const listRight = list.getBoundingClientRect().right;
  const rows = [...list.querySelectorAll('label')].map((label) => {
    const line = label.querySelector('span > span');
    const tokens = line.querySelector('.pt-wb-stitch-tokens');
    const tag = tokens.previousElementSibling;
    return {
      title: line.firstChild.textContent.trim(),
      text: tokens.textContent,
      afterTag: tag?.tagName === 'SMALL' && tag.parentElement === line,
      sameLook: getComputedStyle(tokens).color === getComputedStyle(tag).color && getComputedStyle(tokens).fontSize === getComputedStyle(tag).fontSize,
      inside: Math.ceil(label.getBoundingClientRect().right) <= Math.ceil(listRight) && Math.ceil(tokens.getBoundingClientRect().right) <= Math.ceil(listRight),
    };
  });
  return { want, rows, pageWide: document.documentElement.scrollWidth, listWide: list.scrollWidth - list.clientWidth, panelWide: (() => { const p = document.querySelector('#pt-wb-stitch-dialog .pt-wb-stitch-panel'); return p.scrollWidth - p.clientWidth; })() };
});
const shot = process.env.SHOT || '/tmp/pt-shots/wb-stitch-tokens.png';
mkdirSync(dirname(shot), { recursive: true });
await page.screenshot({ path: shot });
console.log(JSON.stringify({ firstPaint, ...r }, null, 1));
await browser.close();
const ok = firstPaint && firstPaint.rows === Object.keys(r.want).length && firstPaint.labels === firstPaint.rows && firstPaint.filled === 0
  && r.rows.length === firstPaint.rows
  && r.rows.every((row) => Number.isInteger(r.want[row.title]) && r.want[row.title] > 0 && row.text === ` · ${r.want[row.title]} token` && row.afterTag && row.sameLook && row.inside)
  && r.pageWide <= 412 && r.listWide <= 0 && r.panelWide <= 0;
if (!ok) { console.error('世界书缝入面板：token 数没显示、数得跟酒馆不一样、列表等了它，或把面板撑宽了'); process.exit(1); }
console.log('worldbook-stitch-tokens: 每条都带酒馆数的 token 数、列表先出来、没横向滚动，过');
