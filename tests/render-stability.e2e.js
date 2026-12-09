'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function sample(page, milliseconds, rotate = false) {
  return page.evaluate(async ({ duration, rotate }) => {
    const { stage, view } = PK.game;
    const read = () => ({
      frames: window.framesSubmitted,
      shadows: window.shadowPasses,
      chipUploads: Object.values(view.chips.meshes).reduce((sum, mesh) => sum + mesh.instanceMatrix.version, 0),
      cardUploads: view.cards.body.instanceMatrix.version,
    });
    const before = read();
    let moving = rotate;
    if (rotate) {
      const start = performance.now();
      const from = stage.readView();
      const move = (now) => {
        if (!moving) return;
        stage.applyView({ ...from, azimuth: from.azimuth + .55 * Math.sin((now - start) / 280) });
        requestAnimationFrame(move);
      };
      requestAnimationFrame(move);
    }
    await new Promise((resolve) => setTimeout(resolve, duration));
    moving = false;
    const after = read();
    return Object.fromEntries(Object.keys(before).map((key) => [key, after[key] - before[key]]));
  }, { duration: milliseconds, rotate });
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    await page.addInitScript(() => {
      let seed = 31;
      Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
    });
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('crash', () => errors.push('浏览器渲染进程崩溃'));
    await page.goto(String(pathToFileURL(path.resolve(__dirname, '..', 'index.html'))));
    await page.waitForFunction(() => window.PK?.step);
    const gpu = await page.evaluate(() => {
      const { renderer } = PK.game.stage;
      const gl = renderer.getContext();
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      window.framesSubmitted = 0;
      window.shadowPasses = 0;
      const render = renderer.render.bind(renderer);
      renderer.render = (...args) => {
        window.framesSubmitted++;
        if (renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate) window.shadowPasses++;
        return render(...args);
      };
      return debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    });
    console.log('WebGL', gpu);
    const bar = await sample(page, 1000);
    await page.locator('#camera-menu summary').click();
    await page.getByRole('button', { name: '酒瓶与酒具特写' }).click();
    await page.waitForTimeout(350);
    const bottles = await sample(page, 1000);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const hidden = await sample(page, 1000);
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('#btn-table').click();
    await page.getByRole('button', { name: '开始对局', exact: true }).click();
    await page.locator('#actions:not(.hidden)').waitFor();
    const snapshot = () => page.evaluate(() => {
      const { engine } = PK.game;
      return [engine.handNo, engine.street, engine.toAct, engine.pot(), engine.players.map((p) => p.stack)];
    });
    const hand = await snapshot();
    await page.waitForTimeout(500);
    const table = await sample(page, 1000);
    const orbit = await sample(page, 1000, true);
    await page.evaluate(() => {
      const { stage } = PK.game;
      const { renderer, scene } = stage;
      window.oldReflection = scene.environment;
      void PK.game.showTableCamera('opposite');
      renderer.forceContextLoss();
    });
    await page.waitForFunction(() => PK.game.stage.renderer.getContext().isContextLost());
    await page.waitForTimeout(150);
    const recoveryShown = await page.locator('#graphics-status').isVisible();
    const clocks = () => page.evaluate(() => [PK.game.view.clock, PK.game.stage.fly?.t]);
    const beforeLossSample = await clocks();
    const lost = await sample(page, 500);
    const paused = JSON.stringify(beforeLossSample) === JSON.stringify(await clocks());
    await page.evaluate(() => PK.game.stage.renderer.forceContextRestore());
    await page.waitForFunction(() => !PK.game.stage.renderer.getContext().isContextLost());
    const reflectionRebuilt = await page.waitForFunction(() => PK.game.stage.scene.environment !== window.oldReflection,
      null, { timeout: 2000 }).then(() => true, () => false);
    console.log(JSON.stringify({ bar, bottles, hidden, table, orbit, lost, recoveryShown, paused, reflectionRebuilt }));
    if (process.argv.includes('--measure')) return;
    for (const [name, stats] of Object.entries({ bar, bottles, table })) {
      assert(stats.frames <= 2 && stats.shadows <= 1, `${name} 静止时应停止重绘 ${JSON.stringify(stats)}`);
    }
    assert(orbit.frames > 4 && orbit.frames <= 62 && orbit.shadows === 0, '环绕仍重绘，但应受帧率限制并复用阴影');
    assert.equal(hidden.frames, 0, '后台不提交 WebGL 帧');
    assert.equal(table.chipUploads + table.cardUploads, 0, '静止筹码和牌不上传矩阵');
    assert.equal(lost.frames, 0, '上下文丢失期间不提交帧');
    assert(recoveryShown && paused && reflectionRebuilt, '恢复时应暂停牌局并重建反射');
    await page.waitForFunction(() => !document.querySelector('#graphics-status').open);
    await page.waitForFunction(() => {
      const { stage } = PK.game;
      return !stage.fly && Math.abs(stage.readView().azimuth) > 3;
    });
    assert.deepEqual(await snapshot(), hand, '图形上下文恢复后仍在同一手');
    const actions = await page.evaluate(() => PK.game.engine.publicActions.length);
    await page.locator('#act-fold').click();
    await page.waitForFunction((count) => PK.game.engine.publicActions.length > count, actions);
    assert.deepEqual(errors, []);
    console.log('PASS  停止静止与后台重绘、保留牌局并恢复 WebGL');
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
