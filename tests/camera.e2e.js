'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const views = {
  overview: '酒馆全景', facade: '临街招牌', entry: '入口与接待', plan: '全馆俯视',
  standard: '普通牌桌', vip: 'VIP 包间', bar: '吧台正面', service: '吧台工作区',
  guests: '休闲社交区', chips: '纸牌与筹码特写', bottles: '酒瓶与酒具特写',
};

async function choose(page, label) {
  await page.locator('#camera-menu summary').click();
  await page.getByRole('button', { name: label, exact: true }).click();
}

const shots = path.resolve(__dirname, '..', 'rebuild', 'previews', 'game');
const shoot = (page, name) => page.screenshot({ path: path.join(shots, `camera-${name}.png`) });

async function walk(page, key, seconds) {
  await page.keyboard.down(key);
  await page.evaluate((time) => PK.step(time), seconds);
  await page.keyboard.up(key);
  return page.evaluate(() => PK.game.stage.renderCamera.position.toArray());
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(String(pathToFileURL(path.resolve(__dirname, '..', 'index.html'))));
    await page.waitForFunction(() => window.PK?.game && document.querySelector('#loading').classList.contains('hidden'));
    const available = await page.evaluate(() => Object.keys(PK.game.stage.lobbyViews).sort());
    assert.deepEqual(available, Object.keys(views).sort(), '电脑版应提供 Blender 的 11 个机位');
    assert(await page.locator('#camera-menu summary').isVisible(), '右上角应有独立机位入口');
    for (const [id, label] of Object.entries(views)) {
      await choose(page, label);
      assert(await page.evaluate((name) => {
        const { stage } = PK.game;
        const authored = stage.scene.getObjectByName('View_' + name);
        const live = stage.renderCamera;
        return stage.location === name && live.isOrthographicCamera === authored.isOrthographicCamera &&
          live.position.distanceTo(authored.position) < 1e-5 &&
          Math.abs(live.quaternion.dot(authored.quaternion)) > .99999 &&
          stage.scene.getObjectByName('Backdrop').visible &&
          stage.scene.getObjectByName('Ceiling').visible === (name !== 'plan');
      }, id), label);
      if (id === 'chips') assert(await page.evaluate(() => PK.game.stage.scene.getObjectByName('ShowroomPoker').visible));
      if (id === 'bottles') assert(await page.evaluate(() =>
        PK.game.stage.scene.getObjectByName('BottleDisplay').children
          .some(({ material }) => material?.transmission > .80)));
      if (['plan', 'facade', 'bottles', 'chips', 'service'].includes(id)) await shoot(page, id);
    }
    await choose(page, '全馆俯视');
    assert(await page.evaluate(() => {
      const lens = PK.game.stage.renderCamera;
      const point = lens.position.clone();
      return [[-3.3, 3.35], [8.7, -7.9]].every(([x, z]) => {
        point.set(x, 0, z).project(lens);
        return Math.abs(point.x) < .96 && Math.abs(point.y) < .96;
      });
    }), '俯视画幅应含南侧入口和北侧墙');
    await choose(page, '自由机位');
    assert(await page.locator('#camera-help').isVisible());
    let pos = await walk(page, 's', 1.0);
    assert(pos[2] > 3.0 && pos[2] < 3.11, '自由机位不可走出外墙');
    await page.locator('#walk-home').click();
    await walk(page, 'w', 1.92);
    pos = await walk(page, 'd', 1.13);
    assert(pos[0] > 6.00 && pos[2] < -1.45, `休闲区的椅间可步入 ${pos}`);
    await page.locator('#walk-home').click();
    await walk(page, 'w', 2.22);
    await walk(page, 'a', .92);
    pos = await walk(page, 'w', .96);
    assert(pos[0] > 1.80 && pos[0] < 2.16 && pos[2] < -3.6, `应当能沿通道穿过 VIP 门洞 ${pos}`);
    await shoot(page, 'free-vip');
    await page.locator('#walk-home').click();
    pos = await walk(page, 'w', 4.0);
    assert(pos[2] < -4.25 && pos[2] > -4.5, '吧凳应拦住正面穿越');
    await walk(page, 's', .30);
    await walk(page, 'd', 2.1);
    pos = await walk(page, 'w', 1.40);
    assert(pos[0] > 7.95 && pos[2] < -6.20, `应当能从吧台短端进入工作区 ${pos}`);
    pos = await walk(page, 'a', 1.0);
    assert(pos[0] < 6.50 && pos[2] < -6.20, `应当能沿工作通道移动 ${pos}`);
    const rotation = () => page.evaluate(() => PK.game.stage.renderCamera.quaternion.toArray());
    const initial = await rotation();
    await page.mouse.move(790, 450);
    await page.mouse.down();
    await page.mouse.move(952, 440, { steps: 4 });
    await page.mouse.up();
    assert.notDeepEqual(await rotation(), initial, '拖动应改变视线');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => PK.game.stage.location), 'plan');
    assert(!(await page.locator('#camera-help').isVisible()));

    for (const room of ['standard', 'vip']) {
      await page.locator('#btn-table').click();
      await page.locator('#lounge select[name="room"]').selectOption(room);
      await page.getByRole('button', { name: '开始对局', exact: true }).click();
      await page.waitForFunction(() => PK.game.sessionActive);
      const hand = await page.evaluate(() => PK.game.engine.handNo);
      for (const [name, label] of [['opposite', '对面座位'], ['side', '桌边侧视'], ['overhead', '桌面俯视'], ['player', '我的座位']]) {
        await choose(page, label);
        await page.waitForFunction((spot) => PK.game.tableCamera === spot && !PK.game.stage.fly, name);
        assert(await page.evaluate((spot) => {
          const { stage, engine } = PK.game;
          const { polar, azimuth } = stage.readView();
          return engine.handNo > 0 && stage.renderCamera === stage.camera &&
            (spot === 'overhead' ? polar < .13 :
              spot === 'opposite' ? Math.abs(azimuth) > 3 :
                spot === 'side' ? Math.abs(azimuth - Math.PI / 2) < .05 : Math.abs(azimuth) < .05);
        }, name), `${room} ${label}`);
      }
      assert.equal(await page.evaluate(() => PK.game.engine.handNo), hand);
      assert(await page.evaluate((currentRoom) => {
        const { scene } = PK.game.stage;
        const display = scene.getObjectByName('StandardLiveDisplay');
        const vipDisplay = scene.getObjectByName('VipLiveDisplay');
        return !scene.getObjectByName('ShowroomPoker').visible && display.material.map.version > 1 &&
          display.visible === (currentRoom === 'standard') && vipDisplay.visible === (currentRoom === 'vip');
      }, room), '入座后只显示当前桌的实体牌局信息牌');
      await page.locator('#btn-leave').click();
      await page.getByRole('button', { name: '结束并回吧台' }).click();
      await page.waitForFunction(() => !PK.game.sessionActive && PK.game.stage.location === 'bar');
    }
    assert.deepEqual(errors, []);
    console.log('PASS  11 个真实机位、全馆俯视、自由漫游碰撞、VIP 门洞和吧台短端，以及两张桌的 4 个局中机位');
  } finally {
    await browser.close();
  }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
