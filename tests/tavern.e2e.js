'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const shots = path.join(__dirname, '..', 'rebuild', 'previews', 'game');
const index = pathToFileURL(path.resolve(__dirname, '..', 'index.html'));
const url = (params) => `${index}?${new URLSearchParams(params)}`;
const shot = (page, name) => page.screenshot({ path: path.join(shots, `supplement-${name}.png`), animations: 'allow' });

async function open(browser, view, params) {
  const page = await browser.newPage({ viewport: view });
  await page.addInitScript(() => {
    let seed = 31;
    Math.random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296);
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url(params));
  try {
    await page.waitForFunction(() => (window.PK?.game?.lounge && document.body.dataset.session &&
      document.querySelector('#loading').classList.contains('hidden')) || document.title === 'PK_TEST_DONE', null, { timeout: 18000 });
    assert(await page.evaluate(() => !!document.body.dataset.session));
  } catch (error) {
    const status = await page.locator('#load-status').textContent();
    const boot = await page.evaluate(() => window.PK?.getErrors?.());
    throw new Error(`启动失败 ${status} ${JSON.stringify(boot || errors)}`, { cause: error });
  }
  return { page, errors };
}

async function begin(page, count, mode = 'regular', coach = 'review', room = 'standard') {
  await page.locator('#btn-table').click();
  await page.getByLabel('总人数').selectOption(String(count));
  await page.getByLabel('桌型').selectOption(mode);
  await page.locator('#lounge select[name="room"]').selectOption(room);
  await page.locator('#lounge select[name="coach"]').selectOption(coach);
  await page.getByRole('button', { name: '开始对局', exact: true }).click();
  await page.waitForFunction((seats) => PK.game.sessionActive && PK.game.engine?.n === seats, count);
  assert.equal(await page.evaluate(() => PK.game.options.room), room);
}

async function leave(page) {
  await page.locator('#btn-leave').click();
  await page.getByRole('button', { name: '结束并回吧台' }).click();
  await page.waitForFunction(() => !PK.game.sessionActive && !PK.game.engine && !PK.game.stage.fly);
}

async function playToResult(page) {
  for (let i = 0; i < 20; i++) {
    await page.waitForSelector('#actions:not(.hidden), #result:not(.hidden)');
    if (await page.locator('#result').isVisible()) return;
    for (const id of ['#act-check', '#act-call', '#act-fold']) {
      const action = page.locator(id);
      if (await action.isVisible() && await action.isEnabled()) { await action.click(); break; }
    }
  }
  throw new Error('结算未出现');
}

async function forceHeadsUpWinner(page) {
  await page.evaluate(() => {
    const game = PK.game;
    const startEngine = game.newEngine.bind(game);
    game.newEngine = () => {
      startEngine();
      if (game.engine.n === 2) game.engine.button = 1;
    };
    const original = PK.PokerEngine.prototype.startHand;
    PK.PokerEngine.prototype.startHand = function (seed, providedDeck) {
      if (this.n !== 2 || providedDeck) return original.call(this, seed, providedDeck);
      const heroSmallBlind = this.nextActiveFrom(this.button) === 0;
      const prefix = (heroSmallBlind ? [48, 44, 49, 45] : [44, 48, 45, 49]).concat([0, 5, 10, 19, 24]);
      return original.call(this, seed, prefix.concat(Array.from(PK.makeDeck()).filter((c) => !prefix.includes(c))));
    };
    PK.aiDecide = (engine, seat) => ({ type: engine.legalActions(seat).call ? 'call' : 'check' });
  });
}

async function run() {
  fs.mkdirSync(shots, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const { page, errors } = await open(browser, { width: 1600, height: 900 }, { speed: 3 });
    assert.equal(await page.evaluate(() => PK.game.stage.location), 'bar');
    assert(await page.evaluate(() => {
      const { view, stage } = PK.game;
      const materials = new Set();
      stage.scene.traverse((o) => { if (o.isMesh && o.material.map) materials.add(o.material.name); });
      return view.env.bar.visible && view.assets.chairItems.some((part) => part.material.name === 'Charcoal leather') &&
        ['Bottle-green worsted', 'Smoked walnut veneer', 'Oil-finished plank floor', 'VIP bottle-green worsted'].every((name) => materials.has(name));
    }));
    for (const spot of ['entry', 'overview', 'guests', 'service', 'vip', 'standard', 'bar']) {
      await page.locator('#camera-menu summary').click();
      await page.locator(`#gallery-cameras [data-view="${spot}"]`).click();
      await page.waitForFunction((id) => PK.game.stage.location === id && !PK.game.stage.fly, spot);
      if (spot !== 'bar') await shot(page, 'room-' + spot);
    }
    const barPoint = await page.evaluate(() => {
      const { stage } = PK.game;
      const projected = stage.controls.target.clone().set(5.06, 1.123, -5.58).project(stage.renderCamera);
      return [(projected.x + 1) * stage.width / 2, (1 - projected.y) * stage.height / 2];
    });
    await page.mouse.click(...barPoint);
    await page.waitForSelector('#lounge[open]');
    assert.equal(await page.locator('.drink-caption').count(), 7);
    await page.waitForFunction(() => PK.game.lounge.audio.track.currentTime > .10);
    await shot(page, 'menu');
    await page.getByRole('button', { name: '点单 黑莓红葡萄酒' }).click();
    assert(await page.evaluate(() => {
      const glass = PK.game.stage.scene.getObjectByName('Wine');
      let transmission = false;
      glass.traverse((mesh) => { if (mesh.isMesh && mesh.material.transmission > .8) transmission = true; });
      return glass.visible && transmission && !PK.game.sessionActive;
    }));
    await shot(page, 'bar-wine');
    await begin(page, 6, 'regular', 'live');
    for (let i = 0; i < 5; i++) {
      await page.waitForSelector('#actions:not(.hidden), #result:not(.hidden)');
      if (await page.locator('#actions').isVisible()) break;
      await page.locator('#res-next').click();
    }
    assert(await page.locator('#actions').isVisible());
    assert(await page.evaluate(() => {
      const stage = PK.game.stage;
      const initial = stage.defaultView();
      stage.applyView({ ...initial, azimuth: Math.PI, distance: 4.85 });
      const staysInPublicRoom = stage.camera.position.z >= -2.991 && stage.scene.getObjectByName('Backdrop').visible;
      stage.applyView(initial);
      return staysInPublicRoom;
    }));
    assert.match(await page.locator('#coach-inline strong').textContent(), /[♠♥♦♣]/);
    assert.match(await page.locator('#coach-inline .coach-odds').textContent(), /摊牌权益/);
    await page.getByText('教练为什么这么选', { exact: true }).click();
    assert(await page.locator('#coach-inline details[open] p').first().isVisible());
    await page.getByText('教练为什么这么选', { exact: true }).click();
    await shot(page, 'coach-live');
    const tableState = () => page.evaluate(() => {
      const { engine, record } = PK.game;
      return [engine.handNo, engine.street, engine.toAct, engine.pot(), record.actions.length];
    });
    const before = await tableState();
    await page.locator('#btn-bar').click();
    await page.getByRole('button', { name: '点单 橙皮威士忌' }).click();
    assert.deepEqual(await tableState(), before);
    assert(await page.evaluate(() => PK.game.stage.scene.getObjectByName('Whisky').visible && !PK.game.lounge.audio.track.paused));
    await shot(page, 'table-whisky');
    await playToResult(page);
    const snapshot = await page.evaluate(() => JSON.stringify(PK.game.engine.result));
    await page.locator('#res-review').click();
    assert(await page.getByRole('combobox', { name: '复盘选择决定' }).isVisible());
    await page.getByRole('button', { name: '从这个决定重打' }).click();
    assert(await page.getByRole('heading', { name: '重打练习' }).isVisible());
    await page.locator('#lounge-close').click();
    assert.equal(await page.evaluate(() => JSON.stringify(PK.game.engine.result)), snapshot);
    await leave(page);

    await forceHeadsUpWinner(page);
    await page.evaluate(() => { PK.aiDecide = () => ({ type: 'fold' }); });
    await begin(page, 2);
    await page.waitForSelector('#actions:not(.hidden)');
    await page.evaluate(() => PK.game.setSpeed(1));
    await page.locator('#act-raise').click();
    await page.waitForSelector('#table-banner[data-kind="handwin"]:not(.hidden)');
    assert.equal(await page.locator('#table-banner b').textContent(), '你赢下这一手');
    assert.match(await page.locator('#table-banner small').textContent(), /对手弃牌/);
    assert.equal(await page.evaluate(() => PK.game.engine.active().length), 2);
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#table-banner')).opacity) > .90);
    await shot(page, 'handwin');
    await page.waitForSelector('#result:not(.hidden)');
    await leave(page);

    await forceHeadsUpWinner(page);
    await begin(page, 2, 'strangers');
    await page.waitForSelector('#actions:not(.hidden)');
    await page.evaluate(() => {
      window.effectsSeen = [];
      window.shoveStages = [];
      const lounge = PK.game.lounge;
      const flash = lounge.flash.bind(lounge);
      lounge.flash = (kind, ...details) => { window.effectsSeen.push(kind); flash(kind, ...details); };
      const view = PK.game.view;
      for (const [hook, phase] of [['onShoveStart', 'ready'], ['onShovePush', 'push'], ['onShoveImpact', 'impact']]) {
        const trigger = view.hooks[hook];
        view.hooks[hook] = (...args) => { trigger(...args); window.shoveStages.push(phase); };
      }
      PK.game.setSpeed(1);
      window.ordinaryView = view.stage.readView();
      const wait = view.wait.bind(view);
      view.wait = (duration) => {
        if (duration === 1.11) return new Promise((resolve) => {
          clearTimeout(lounge.bannerTimer);
          window.releaseVictory = () => { document.querySelector('#table-banner').classList.add('hidden'); resolve(); };
        });
        return wait(duration);
      };
    });
    await page.locator('button[data-size="allin"]').click();
    await page.locator('#act-raise').click();
    await page.waitForFunction(() => {
      const { view, stage } = PK.game;
      return view.shove?.following && stage.camera.zoom >= 1.23 && stage.controls.getDistance() < 1.2 &&
        view.shove.chips.some((chip) => chip.flight?.shove && chip.flight.t > .19);
    });
    assert(await page.locator('body[data-shot="shove"] #table-banner[data-kind="allin"]').isVisible());
    await shot(page, 'all-in');
    await page.waitForSelector('body[data-shove-phase="impact"]');
    assert.equal(await page.locator('#info-pot').textContent(), '10,200');
    await shot(page, 'all-in-impact');
    await page.waitForFunction(() => document.querySelector('#table-banner[data-kind="street"]:not(.hidden) b')?.textContent === '河牌');
    await shot(page, 'river');
    await page.waitForSelector('#table-banner[data-kind="award"]:not(.hidden)');
    assert.equal(await page.locator('#info-street').textContent(), '结算');
    assert.equal(await page.locator('#info-pot').textContent(), '20,000');
    assert.deepEqual(await page.evaluate(() => PK.getErrors()), []);
    assert(await page.evaluate(() => {
      const view = PK.game.stage.readView();
      return !document.body.dataset.shot && Math.abs(view.zoom - window.ordinaryView.zoom) < .01 &&
        Math.abs(view.distance - window.ordinaryView.distance) < .02 && view.target.distanceTo(window.ordinaryView.target) < .02 &&
        Math.abs(view.polar - window.ordinaryView.polar) < .01 && Math.cos(view.azimuth - window.ordinaryView.azimuth) > .9999;
    }));
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#table-banner[data-kind="award"]')).opacity) > .88);
    await shot(page, 'settlement');
    await page.waitForFunction(() => !!window.releaseVictory);
    assert(await page.locator('#table-banner[data-kind="victory"]:not(.hidden)').isVisible());
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('#table-banner[data-kind="victory"]')).opacity) > .95);
    await shot(page, 'victory');
    await page.evaluate(() => window.releaseVictory());
    await page.waitForSelector('#result:not(.hidden)');
    assert(await page.evaluate(() => PK.game.engine.players[0].stack === 20000));
    assert.deepEqual(await page.evaluate(() => window.shoveStages), ['ready', 'push', 'impact']);
    assert.deepEqual(await page.evaluate(() => [...new Set(window.effectsSeen)]), ['allin', 'street', 'showdown', 'award', 'handwin', 'victory']);
    await leave(page);

    await page.locator('#btn-settings').click();
    await page.getByLabel('背景音乐').uncheck();
    await page.getByLabel('操作音效').uncheck();
    await page.getByLabel('动画', { exact: true }).selectOption('off');
    assert(await page.evaluate(() => PK.game.lounge.audio.track.paused));
    await page.locator('#lounge-close').click();
    await page.reload();
    await page.waitForFunction(() => !!window.PK?.game?.lounge);
    assert(await page.evaluate(() => !PK.game.lounge.state.audio.music && !PK.game.lounge.state.audio.effects && PK.game.view.reduceMotion));
    await forceHeadsUpWinner(page);
    await begin(page, 2);
    await page.waitForSelector('#actions:not(.hidden)');
    await page.locator('button[data-size="allin"]').click();
    await page.locator('#act-raise').click();
    await page.waitForSelector('#result:not(.hidden)');
    assert(await page.evaluate(() => !PK.game.view.shove && !document.body.dataset.shot && PK.game.engine.players[0].stack === 20000));
    assert.deepEqual(errors, []);
    await page.close();

    const full = await open(browser, { width: 1440, height: 900 }, { speed: 3 });
    await begin(full.page, 8, 'regular', 'review', 'vip');
    await full.page.waitForSelector('#actions:not(.hidden), #result:not(.hidden)');
    assert.equal(await full.page.locator('#seats .seat:visible').count(), 8);
    assert(await full.page.evaluate(() => {
      const { game } = PK;
      const { vip, standard } = game.view.assets.rooms;
      return vip.table.getWorldPosition(game.stage.controls.target.clone()).length() < .01 &&
        standard.table.getWorldPosition(game.stage.controls.target.clone()).length() > 5 &&
        !vip.settledSeats.visible && !standard.table.visible &&
        Math.abs(game.view.assets.tavern.getObjectByName('VipDoor').rotation.y - Math.PI / 2) < .01;
    }));
    await shot(full.page, 'eight-seats');
    for (let n = 0; n < 12; n++) {
      assert(await full.page.evaluate((i) => {
        const stage = PK.game.stage;
        const view = stage.defaultView();
        stage.applyView({ ...view, azimuth: i * Math.PI / 6, distance: 4.75 });
        const p = stage.camera.position;
        return stage.scene.getObjectByName('Backdrop').visible && stage.scene.getObjectByName('VipTable').visible &&
          p.x >= -2.691 && p.x <= 2.851 && p.z >= -2.081 && p.z <= 2.271 && p.y <= 3.221;
      }, n));
      if (n === 4 || n === 6) await shot(full.page, n === 4 ? 'orbit-side' : 'orbit-back');
    }
    await full.page.evaluate(() => PK.game.stage.applyView(PK.game.stage.defaultView()));
    await playToResult(full.page);
    const check = await full.page.evaluate(() => ({
      stacks: PK.game.engine.players.map((p) => p.stack),
      chips: PK.game.engine.players.map((_, i) => PK.game.view.chips.totalOf('seat' + i)),
      errors: PK.getErrors(),
    }));
    assert.deepEqual(check.stacks, check.chips);
    assert.equal(check.stacks.reduce((sum, stack) => sum + stack), 80000);
    if (await full.page.locator('#res-next').isVisible()) await full.page.locator('#res-next').click();
    else await full.page.locator('#res-restart').click();
    await full.page.waitForFunction(() => PK.game.engine.phase === 'betting');
    await leave(full.page);
    assert.deepEqual(check.errors.concat(full.errors), []);
    console.log('PASS  七个酒馆机位、普通与 VIP 开桌、点单、教练与重打、全下三段节拍、河牌、派奖、单手和整桌胜利、八人 VIP 环绕与结算');
  } finally { await browser.close(); }
}

run().catch((err) => { console.error(err); process.exitCode = 1; });
