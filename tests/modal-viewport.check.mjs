// 跑法：node tests/modal-viewport.check.mjs —— 不经主面板就会弹的框，弹之前得先量屏幕高，不然手机上底部按钮被浏览器工具栏盖住
import fs from 'fs';
const files = ['src/ui/version-move-modal.js', 'src/ui/extension-update-modal.js'];
let fail = 0;
for (const f of files) {
  const raw = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const called = /\n\s*ensureViewportCssVars\(\);/.test(raw);
  console.log(called ? 'ok  ' : 'FAIL', f, '弹框前量屏幕高');
  if (!called) fail++;
}
process.exit(fail ? 1 : 0);
