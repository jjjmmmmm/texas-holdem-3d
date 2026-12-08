'use strict';
// tests/shots.js —— 视觉检查：在真实 Chrome 里以 file:// 方式加载 index.html，拍摄近景 / 摊牌 / 竖屏等画面
// 用法：NODE_PATH=<全局 node_modules> node tests/shots.js [--headed]
// 输出：tests/shots/qa-*.png
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'shots');
const HEADED = process.argv.includes('--headed');
const url = (query) => 'file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + query;

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: !HEADED, args: ['--enable-unsafe-swiftshader'] });
  const errors = [];
  const open = async (width, height, query) => {
    const page = await browser.newPage({ viewport: { width, height } });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url(query));
    await until(page, () => !!(window.PK && PK.game && PK.step), 90000);
    return page;
  };
  const shot = async (page, name, clip) => {
    await page.screenshot({ path: path.join(SHOTS, name + '.png'), clip });
    console.log('  截图 ' + name + '.png');
  };

  // 用定时轮询等待条件成立（不依赖页面的 requestAnimationFrame）
  const until = async (page, fn, timeoutMs) => {
    const end = Date.now() + timeoutMs;
    let last = null;
    while (Date.now() < end) {
      last = await page.evaluate(fn);
      if (last) return last;
      await page.waitForTimeout(200);
    }
    throw new Error('等待超时：' + fn.toString().slice(0, 80) + '，最后状态 ' + JSON.stringify(await page.evaluate(() => (PK.game ? {
      clock: PK.game.view.clock, phase: PK.game.engine.phase, street: PK.game.engine.street, hands: PK.game.handsPlayed,
      highlights: PK.game.view.highlightGeoms.length, errors: PK.getErrors(),
    } : null))));
  };

  // ---- 1. 近景：玩家的底牌与筹码
  {
    const page = await open(1600, 900, '?debug=1&speed=8');
    await until(page, () => PK.game && PK.game.view.clock > 0.2, 30000);
    await page.evaluate(() => PK.step(2.5));                      // 发完底牌
    await page.evaluate(() => {
      const st = PK.game.stage;
      const rec = PK.game.view.cards.recs.find((r) => r.active && r.slot === 'h0a');
      const target = rec.cur.clone();
      target.y -= 0.01;
      const pos = rec.cur.clone();
      pos.z += 0.34; pos.y += 0.22; pos.x += 0.05;
      st.camera.position.copy(pos);
      st.controls.target.copy(target);
      st.controls.update();
      return PK.step(0.1);
    });
    await shot(page, 'qa-closeup-cards');
    await page.close();
  }

  // ---- 2. 摊牌高亮（正常视角）：AI 连打若干手，用视图的"停帧钩子"停在第一次摊牌的瞬间
  //         （单手牌有相当概率无人跟注而走不到摊牌，所以要多打几手）
  {
    const page = await open(1600, 900, '?debug=1&speed=6&auto=40');
    await page.evaluate(() => {
      const v = PK.game.view;
      v.__hit = false;
      v.hold = { type: 'showdown', reached: () => { v.__hit = true; }, promise: new Promise(() => {}) };   // 一直停在这里
    });
    await until(page, () => PK.game.view.__hit, 300000);
    await page.evaluate(() => PK.step(1.2));                      // 让高亮淡入、被选中的牌抬起
    await shot(page, 'qa-showdown');
    await page.close();
  }

  // ---- 3. 竖屏（手机 390×844）
  {
    const page = await open(390, 844, '?debug=1&speed=8');
    await until(page, () => PK.game && PK.game.view.clock > 0.2, 30000);
    await page.evaluate(() => PK.step(3.5));
    await until(page, () => !document.getElementById('actions').classList.contains('hidden'), 60000).catch(() => {});
    await shot(page, 'qa-portrait');
    await page.close();
  }

  // ---- 4. 小尺寸横屏笔记本（1366×768）
  {
    const page = await open(1366, 768, '?debug=1&speed=8');
    await until(page, () => PK.game && PK.game.view.clock > 0.2, 30000);
    await page.evaluate(() => PK.step(3.5));
    await until(page, () => !document.getElementById('actions').classList.contains('hidden'), 60000).catch(() => {});
    await shot(page, 'qa-laptop');
    await page.close();
  }
  await browser.close();
  console.log(errors.length ? '脚本错误: ' + errors.slice(0, 5).join(' | ') : '无脚本错误');
})().catch((err) => {
  console.error('shots 运行失败:', err);
  process.exit(2);
});
