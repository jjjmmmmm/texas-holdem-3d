'use strict';
// tests/e2e.js —— 端到端验证：用 Playwright 驱动本机 Chrome，以 file:// 方式（等同"双击打开"）加载 index.html
//
// 前提：本机装有 Google Chrome，且已全局安装 playwright（npm i -g playwright）。
// 用法：NODE_PATH=<全局 node_modules> node tests/e2e.js [--headed] [--hands=2] [--width=1600] [--height=900]
//   --headed  显示浏览器窗口（默认无头）
//   --hands   自动打完的手数（玩家的动作由脚本用真实鼠标点击完成：能过牌就过牌，否则跟注）
// 输出：tests/shots/*.png 关键时刻截图，以及终端里的校验摘要；任何一项校验失败则以非零码退出。
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'rebuild', 'previews', 'game');
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const hit = argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.split('=')[1] : def;
};
const HEADED = argv.includes('--headed');
const HANDS = Number(opt('hands', 1));
const WIDTH = Number(opt('width', 1600));
const HEIGHT = Number(opt('height', 900));
const PAGE_URL = 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + '?debug=1&speed=2&seats=4';

const checks = [];
function check(cond, msg) {
  checks.push({ ok: !!cond, msg });
  console.log((cond ? '  ok   ' : '  FAIL ') + msg);
}
const visible = (id) => `!document.getElementById('${id}').classList.contains('hidden')`;

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: !HEADED, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  const t0 = Date.now();
  await page.goto(PAGE_URL);
  await page.waitForFunction(() => window.PK && PK.game && PK.firstFrameMs, null, { timeout: 90000 });
  const boot = await page.evaluate(() => {
    const gl = PK.game.stage.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      timing: PK.timing,
      renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown',
      assetCount: PK.ASSET_COUNT,
      drawCalls: PK.game.stage.renderer.info.render.calls,
    };
  });
  const ms = (v) => Math.round(v) + ' ms';
  const brief = (t) => `${ms(t.firstFrameMs)}（页面自身 ${ms(t.ownMs)}：资产 ${Math.round(t.assetsMs)} / 场景 ${Math.round(t.sceneMs)} / 着色器 ${Math.round(t.shaderMs)}）`;
  console.log(`  WebGL：${boot.renderer}`);
  // 测试每次都用全新的浏览器配置，所以这一次加载要等 three.js 从 CDN 下载完，耗时取决于网络，只报告不设门槛
  console.log(`  首次打开（three.js 需从 CDN 下载）：${brief(boot.timing)}`);
  check(boot.timing.ownMs < 2000, `页面自身首帧 < 2000 ms（模块开始执行 → 首帧，实测 ${ms(boot.timing.ownMs)}）`);
  // three.js 已被浏览器缓存时的首帧：同一页面重新加载后再测一次，这才是页面自己能保证的数字
  await page.reload();
  await page.waitForFunction(() => window.PK && PK.game && PK.firstFrameMs, null, { timeout: 90000 });
  const warm = await page.evaluate(() => PK.timing);
  console.log(`  three.js 已缓存时重新加载：${brief(warm)}`);
  check(warm.firstFrameMs < 2000, `three.js 已缓存时首帧 < 2000 ms（实测 ${ms(warm.firstFrameMs)}）`);

  const shot = async (name) => {
    await page.screenshot({ path: path.join(SHOTS, name + '.png') });
    console.log('  截图 ' + name + '.png');
  };
  const state = () => page.evaluate(() => {
    const g = PK.game;
    const e = g.engine;
    return {
      handNo: e.handNo, phase: e.phase, street: e.street, pot: e.pot(), toAct: e.toAct,
      board: PK.cardsStr(e.board), stacks: e.players.map((p) => p.stack),
      chips: ['seat0', 'seat1', 'seat2', 'seat3', 'pot'].map((z) => g.view.chips.totalOf(z)),
      actions: !document.getElementById('actions').classList.contains('hidden'),
      result: !document.getElementById('result').classList.contains('hidden'),
      canCheck: !document.getElementById('act-check').classList.contains('hidden'),
      canCall: e.legalActions(0).callAmount < e.players[0].stack,
      highlights: g.view.highlightGeoms.length,
      polar: g.stage.controls.getPolarAngle(),
      calls: g.stage.renderer.info.render.calls,
      tris: g.stage.renderer.info.render.triangles,
      errors: PK.getErrors(),
    };
  });

  let shotTurn = false;
  let shotShowdown = false;
  let maxCalls = 0;
  let maxTris = 0;
  const deadline = Date.now() + 1000 * 60 * 12;
  while (Date.now() < deadline) {
    const s = await state();
    maxCalls = Math.max(maxCalls, s.calls);
    maxTris = Math.max(maxTris, s.tris);
    if (s.result) break;                       // 结算面板出现 = 本手的全部动画已播完
    if (s.actions && !shotTurn) {
      shotTurn = true;
      await shot('01-hero-turn');
    }
    if (s.highlights > 0 && !shotShowdown) {   // 出现"最佳五张"高亮 = 正在摊牌
      shotShowdown = true;
      await page.waitForTimeout(700);
      await shot('02-showdown');
    }
    if (s.actions) {
      // 这项用例还要点「继续下一局」，留少量筹码给第二手。
      const target = s.canCheck ? '#act-check' : s.canCall ? '#act-call' : '#act-fold';
      if (await page.locator(target).isEnabled()) await page.click(target, { timeout: 5000 });
      else await page.click('#act-fold', { timeout: 5000 });
    }
    await page.waitForTimeout(120);
  }
  const end = await state();
  console.log('  本局结束：' + JSON.stringify(end));
  check(end.phase === 'done', '第一手打完并进入结算');
  const totalChips = end.stacks.reduce((a, b) => a + b, 0) + end.pot;
  check(totalChips === 40000, `全场筹码守恒 = 40000（实测 ${totalChips}）`);
  check(end.chips.slice(0, 4).every((v, i) => v === end.stacks[i]), `桌上各家筹码与引擎一致（${end.chips.slice(0, 4)} vs ${end.stacks}）`);
  check(end.errors.length === 0 && errors.length === 0, '运行期无脚本错误（' + (end.errors.concat(errors).slice(0, 3).join(' | ') || '无') + '）');
  check(end.result, '结算面板已显示');
  await shot('03-result');

  // 回放：进入 → 跳到最后 → 退出
  await page.click('#res-replay');
  await page.waitForFunction(visible('replay'), null, { timeout: 15000 });
  await page.waitForTimeout(1600);
  const over = await page.evaluate(() => ({ polar: PK.game.stage.controls.getPolarAngle(), replaying: PK.game.replaying }));
  check(over.replaying && over.polar < 0.2, `回放模式相机切到上帝视角（俯仰角 ${over.polar.toFixed(3)} rad）`);
  await shot('04-replay-overhead');
  await page.click('#replay .replay-ctl button[data-step="last"]');
  await page.waitForFunction(() => PK.game.replayState && PK.game.replayState.applied === PK.game.replayState.record.actions.length, null, { timeout: 60000 });
  await page.waitForTimeout(900);
  await shot('05-replay-last');
  await page.click('#replay-close');
  await page.waitForFunction(() => !PK.game.replaying, null, { timeout: 20000 });
  await page.waitForTimeout(600);
  const back = await state();
  console.log('  退出回放后：' + JSON.stringify(back));
  check(back.polar > 0.5, '退出回放后相机回到玩家视角');
  check(back.chips.slice(0, 4).every((v, i) => v === back.stacks[i]), `退出回放后现场已重建（桌上筹码 ${back.chips.slice(0, 4)} vs 引擎 ${back.stacks}）`);
  check(back.result, '结算面板重新显示');

  // 继续下一局
  await page.click('#res-next');
  await page.waitForFunction(() => PK.game.engine.handNo >= 2 && PK.game.engine.phase === 'betting', null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  const next = await state();
  console.log('  第二局开始：' + JSON.stringify(next));
  check(next.handNo === 2, '进入第二局');
  // 下注中的筹码已从筹码栈扣掉、进了底池：筹码栈 + 底池 = 全场总额
  const sum2 = next.stacks.reduce((a, b) => a + b, 0) + next.pot;
  check(sum2 === 40000, `第二局筹码守恒：筹码栈 ${next.stacks} + 底池 ${next.pot} = ${sum2}`);
  check(next.chips[4] === next.pot && next.chips.slice(0, 4).every((v, i) => v === next.stacks[i]), `第二局桌上筹码 ${next.chips.slice(0, 4)} + 底池 ${next.chips[4]} 与引擎一致`);
  check(next.errors.length === 0, '第二局开始时无脚本错误');
  // Rebuilt tavern includes the adjoining furnished bar and real architecture in the ordinary-table frame.
  const roomDrawBudget = 112;
  check(maxCalls <= roomDrawBudget, `新版酒馆 draw call 峰值 ${maxCalls} ≤ ${roomDrawBudget}`);
  console.log(`  渲染：draw call 峰值 ${maxCalls}，三角面峰值 ${maxTris.toLocaleString('en-US')}`);
  await shot('06-second-hand');

  await browser.close();
  const failed = checks.filter((c) => !c.ok);
  console.log(failed.length ? `\n${failed.length} 项未通过 / 共 ${checks.length} 项` : `\n全部 ${checks.length} 项检查通过`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('e2e 运行失败:', err);
  process.exit(2);
});
