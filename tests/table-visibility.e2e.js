'use strict';
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function drinkClearance(page, id) {
  return page.evaluate(async (id) => {
    const { Box3, Matrix4, Raycaster, Vector3 } = await import('three');
    const { stage, view } = PK.game;
    const drink = stage.scene.getObjectByName(id);
    const box = new Box3().setFromObject(drink, true).union(new Box3().setFromObject(drink.parent.parent.getObjectByName('Coaster'), true));
    const distance = (other) => Math.hypot(
      Math.max(0, other.min.x - box.max.x, box.min.x - other.max.x),
      Math.max(0, other.min.z - box.max.z, box.min.z - other.max.z),
    );
    const geometry = view.assets.card.bodyGeom;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const ray = new Raycaster();
    let cards = Infinity, chips = Infinity, coveredStacks = 0;
    for (const card of view.cards.tableCards()) {
      const transform = new Matrix4().compose(card.cur, card.quat, new Vector3(1, 1, 1));
      cards = Math.min(cards, distance(geometry.boundingBox.clone().applyMatrix4(transform)));
    }
    for (const list of Object.values(view.chips.lists)) for (const chip of list) {
      const radius = new Vector3(.020, 0, .020);
      chips = Math.min(chips, distance(new Box3(chip.cur.clone().sub(radius), chip.cur.clone().add(radius))));
      if (chip.stack?.chips.at(-1) !== chip) continue;
      const top = chip.cur.clone().add(new Vector3(0, .003, 0));
      ray.setFromCamera(top.clone().project(stage.camera), stage.camera);
      const [hit] = ray.intersectObject(drink, true);
      if (hit && hit.distance < top.distanceTo(ray.ray.origin)) coveredStacks++;
    }
    return { cards, chips, coveredStacks };
  }, id);
}

async function faceContrast(page) {
  return page.evaluate(async () => {
    const { Vector3 } = await import('three');
    const { stage, view } = PK.game;
    const { width, height, thickness } = view.assets.card;
    await PK.step(0);
    const gl = stage.renderer.getContext();
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    const pixels = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    const median = (values) => values.sort((a, b) => a - b)[values.length >> 1];
    const nameplates = [...document.querySelectorAll('#seats .seat:not(.hero) .plate')]
      .filter((node) => Number(getComputedStyle(node.closest('.seat')).opacity) > .1)
      .map((node) => node.getBoundingClientRect());
    return view.cards.tableCards().filter((rec) => rec.f === 1 && rec.mesh.visible).map((rec) => {
      const img = rec.mesh.material.map.image;
      const source = img.getContext('2d').getImageData(0, 0, img.width, img.height).data;
      const paper = [], ink = [];
      for (let ui = 3; ui < 37; ui++) for (let vi = 3; vi < 37; vi++) {
        const u = ui / 40, v = vi / 40;
        const src = 4 * (Math.floor(u * img.width) + Math.floor(v * img.height) * img.width);
        const kind = source[src + 1] > 222 ? paper : source[src + 1] < 45 ? ink : null;
        if (!kind) continue;
        const point = new Vector3((u - .5) * width, thickness, (v - .5) * height);
        point.applyMatrix4(rec.mesh.matrixWorld).project(stage.camera);
        const x = Math.floor((point.x + 1) * w / 2), y = Math.floor((point.y + 1) * h / 2);
        if (x < 0 || x >= w || y < 0 || y >= h) continue;
        const p = 4 * (x + y * w);
        kind.push(.2126 * pixels[p] + .7152 * pixels[p + 1] + .0722 * pixels[p + 2]);
      }
      const center = new Vector3(0, thickness, 0).applyMatrix4(rec.mesh.matrixWorld).project(stage.camera);
      const cssX = (center.x + 1) * stage.width / 2, cssY = (1 - center.y) * stage.height / 2;
      return { slot: rec.slot, separation: Math.round(median(paper) - median(ink)),
        covered: nameplates.some((box) => cssX >= box.left && cssX <= box.right && cssY >= box.top && cssY <= box.bottom) };
    });
  });
}

async function checkRoom(browser, room) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    let seed = 31;
    Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  });
  try {
    await page.goto(String(pathToFileURL(path.resolve(__dirname, '..', 'index.html'))) + '?speed=6');
    await page.waitForFunction(() => window.PK?.step);
    await page.evaluate(() => {
      const game = PK.game;
      const newEngine = game.newEngine.bind(game);
      game.newEngine = () => { newEngine(); game.engine.button = 5; };
      PK.aiDecide = (engine, seat) => ({ type: engine.legalActions(seat).call ? 'call' : 'check' });
      game.view.hold = {
        type: 'showdown',
        reached() { window.finishedFlipping = true; },
        promise: new Promise(() => {}),
      };
    });
    await page.locator('#btn-table').click();
    await page.getByLabel('总人数').selectOption('8');
    await page.locator('#lounge select[name="room"]').selectOption(room);
    await page.getByRole('button', { name: '开始对局', exact: true }).click();
    await page.locator('#actions:not(.hidden)').waitFor();
    const drinks = await page.evaluate(() => Object.entries(PK.DRINKS).map(([id, drink]) =>
      [id[0].toUpperCase() + id.slice(1), drink.name]));
    const gaps = [];
    for (const [id, name] of drinks) {
      await page.locator('#btn-bar').click();
      await page.getByRole('button', { name: '点单 ' + name, exact: true }).click();
      gaps.push([id, await drinkClearance(page, id)]);
    }
    for (let turn = 0; turn < 4; turn++) {
      const act = page.locator('#actions:not(.hidden) :is(#act-check,#act-call):visible').first();
      await act.click();
      if (turn < 3) await page.waitForFunction((street) => PK.game.engine.street === street, ['flop', 'turn', 'river'][turn]);
    }
    await page.waitForFunction(() => window.finishedFlipping);
    await page.locator('#btn-bar').click();
    await page.getByRole('button', { name: '点单 黑莓红葡萄酒', exact: true }).click();
    const faces = await faceContrast(page);
    await page.screenshot({ path: path.join(os.tmpdir(), `late-lamp-${room}-showdown.png`) });
    console.log(room, JSON.stringify({ gaps, faces }));
    assert.deepEqual(errors, []);
    return { gaps, faces };
  } finally {
    await page.close();
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const results = [];
    for (const room of ['standard', 'vip']) results.push(await checkRoom(browser, room));
    for (const { gaps, faces } of results) {
      assert(gaps.every(([, gap]) => gap.cards >= .012 && gap.chips >= .012), '杯具和杯垫应留出至少 12mm 的水平净距');
      assert(gaps.every(([, gap]) => !gap.coveredStacks), '高杯也应避开默认机位中各摞筹码的顶部');
      assert.equal(faces.length, 21, '五张公共牌及八家底牌都已亮出');
      assert(faces.every(({ covered }) => !covered), '默认机位的名牌必须避开摊开的牌面');
      const ranked = faces.map(({ separation }) => separation).sort((a, b) => a - b);
      assert(ranked[0] >= 40 && ranked[10] >= 72, '玩家与对手的牌面印刷都应有足够的对比度');
    }
    console.log('PASS  普通和 VIP 八人桌全部饮品及 21 张翻开的牌面');
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
