'use strict';
// tests/stress.js —— 压力测试：AI 连续自动对局多手，每手结束时暂停并校验不变量
//   * 全场筹码守恒
//   * 桌上各家的实物筹码 = 引擎里的筹码栈，底池筹码 = 0
//   * 无脚本错误
//   并统计：摊牌手数、全下动作、边池数、平分底池、出局、对局重开
// 用法：NODE_PATH=<全局 node_modules> node tests/stress.js [--hands=60] [--verbose]
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const HANDS = Number((argv.find((a) => a.startsWith('--hands=')) || '').split('=')[1] || 60);
const SEATS = Number((argv.find((a) => a.startsWith('--seats=')) || '').split('=')[1] || 4);
const ROOM = argv.includes('--room=vip') ? 'vip' : 'standard';
const TOTAL = 10000 * SEATS;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(m.text()); });
  page.on('crash', () => { pageErrors.push('PAGE CRASH（渲染进程崩溃）'); console.log('  !! 页面渲染进程崩溃'); });
  await page.goto('file:///' + path.join(ROOT, 'index.html').replace(/\\/g, '/') + `?debug=1&speed=8&auto=100000&seats=${SEATS}&room=${ROOM}`);
  const readyBy = Date.now() + 90000;
  while (Date.now() < readyBy) {
    if (await page.evaluate(() => !!(window.PK && PK.game && PK.step))) break;
    await page.waitForTimeout(150);
  }
  if (!(await page.evaluate(() => !!(window.PK && PK.game && PK.step)))) throw new Error('页面没有加载完成');

  // 在每一手的 handEnd 事件处停住，等测试脚本校验后再放行。
  // 视图在 reached() 之后才读取 hold.promise，所以每次 reached 都换一个新的待定 Promise，
  // 测试脚本通过 window.__release() 放行当前这一手。
  await page.evaluate(() => {
    const v = PK.game.view;
    window.__handsEnded = 0;
    window.__release = null;
    v.hold = {
      type: 'handEnd',
      reached: () => {
        window.__handsEnded += 1;
        v.hold.promise = new Promise((res) => { window.__release = res; });
      },
      promise: Promise.resolve(),
    };
  });

  const stats = { hands: 0, showdowns: 0, allinActions: 0, sidePotHands: 0, maxPots: 1, splits: 0, eliminations: 0, shortHanded: 0, gameEnds: 0, bustHero: 0 };
  const failures = [];
  let gameNo = 1;
  let lastHandNo = 0;
  let lastProgress = Date.now();
  const t0 = Date.now();
  while (stats.hands < HANDS && Date.now() - t0 < 1000 * 60 * 25) {
    // 用快进钩子推进游戏时钟（AI 决策瞬时完成，所以能跑得比真实时间快很多）
    const { ended, errors } = await page.evaluate(async () => {
      await PK.step(2.5);
      return { ended: window.__handsEnded, errors: PK.getErrors() };
    });
    if (errors.length) throw new Error(`第 ${ended + 1} 手之前运行出错：${errors.join(' | ')}`);
    if (ended <= stats.hands) {
      // 一手在快进下不到一秒就结束。长时间没有新的 handEnd，说明脚本自己卡住了（例如停住后没有放行）——
      // 报错退出，而不是空转到被外部超时杀掉
      if (Date.now() - lastProgress > 1000 * 30) throw new Error(`脚本已 30 秒没有进展（停在第 ${stats.hands} 手后），主动停止`);
      continue;
    }
    lastProgress = Date.now();
    const s = await page.evaluate(() => {
      const g = PK.game; const e = g.engine; const r = e.result;
      if (!r) {
        return {
          unexpected: true, handNo: e.handNo, phase: e.phase, street: e.street, active: e.active().length,
          stacks: e.players.map((p) => p.stack), pot: e.pot(), records: g.records.length, handsPlayed: g.handsPlayed,
          replaying: g.replaying, suspended: g.view.suspended, errors: PK.getErrors(),
        };
      }
      return {
        handNo: e.handNo, players: e.players.length, active: e.active().length,
        stacks: e.players.map((p) => p.stack), pot: e.pot(),
        chips: e.players.map((_, seat) => g.view.chips.totalOf('seat' + seat)), potChips: g.view.chips.totalOf('pot'),
        chipCount: PK.DENOMS.reduce((n, d) => n + g.view.chips.lists[d].length, 0),
        showdown: r.showdown, awards: r.awards.length, pots: r.awards.map((a) => ({ amount: a.amount, winners: a.winners.length })),
        eliminated: r.eliminated.length, heroOut: e.players[0].out,
        log: g.record.log,
        errors: PK.getErrors(),
        cardsOnTable: g.view.cards.tableCards().length, deckTop: g.view.cards.deckTop,
      };
    });
    // 去重按"第几次 handEnd"（stats.hands 与之一一对应）。对局结束并重开后 handNo 会从 1 重新计数，
    // 不能拿"局号:手号"当唯一键——否则新一局的第一手会被当成已经校验过而永远不放行
    stats.hands += 1;
    if (s.unexpected) {
      failures.push(`第 ${stats.hands} 次 handEnd 时结算结果为空：` + JSON.stringify(s));
    } else {
      if (s.handNo < lastHandNo) { gameNo += 1; stats.gameEnds += 1; }      // 手号回退 = 对局结束并重开
      lastHandNo = s.handNo;
      const where = `第 ${gameNo} 场第 ${s.handNo} 手`;
      if (process.argv.includes('--verbose')) {
        console.log(`  ${where}：${s.players} 人 ${s.showdown ? '摊牌' : '无人跟注'} 底池 ${s.pots.map((p) => p.amount).join('+')} 筹码 ${s.stacks.join('/')}`);
      }
      if (s.showdown) stats.showdowns += 1;
      if (s.awards > 1) { stats.sidePotHands += 1; stats.maxPots = Math.max(stats.maxPots, s.awards); }
      if (s.pots.some((p) => p.winners > 1)) stats.splits += 1;
      stats.eliminations += s.eliminated;
      stats.allinActions += s.log.filter((l) => /全下/.test(l.text)).length;
      if (s.active < SEATS) stats.shortHanded += 1;
      if (s.heroOut) stats.bustHero += 1;
      // ---- 不变量
      const total = s.stacks.reduce((a, b) => a + b, 0) + s.pot;
      if (total !== TOTAL) failures.push(`${where}：筹码总额 ${total} ≠ ${TOTAL}`);
      if (s.pot !== 0) failures.push(`${where}：结算后底池仍有 ${s.pot}`);
      s.chips.forEach((v, i) => {
        if (v !== s.stacks[i]) failures.push(`${where}：座位 ${i} 桌上筹码 ${v} ≠ 筹码栈 ${s.stacks[i]}`);
      });
      if (s.potChips !== 0) failures.push(`${where}：结算后桌面上底池区还有 ${s.potChips} 的筹码`);
      if (s.errors.length) failures.push('脚本错误: ' + s.errors.slice(0, 2).join(' | '));
    }
    if (failures.length > 8) break;
    await page.evaluate(() => { const r = window.__release; window.__release = null; if (r) r(); });
  }
  await browser.close();
  const secs = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`  ${stats.hands} 手 / ${secs} 秒；摊牌 ${stats.showdowns}，全下动作 ${stats.allinActions}，出现边池 ${stats.sidePotHands} 手（单手最多 ${stats.maxPots} 个池），` +
    `平分底池 ${stats.splits} 次，出局 ${stats.eliminations} 人次，少人局 ${stats.shortHanded} 手，玩家出局 ${stats.bustHero} 次，对局结束并重开 ${stats.gameEnds} 次`);
  console.log(pageErrors.length ? '  页面错误: ' + pageErrors.slice(0, 3).join(' | ') : '  页面错误: 无');
  if (failures.length) {
    console.log(`  ${failures.length} 项不变量被破坏:`);
    failures.forEach((f) => console.log('   - ' + f));
    process.exit(1);
  }
  if (stats.hands < HANDS) {
    console.log(`  未能完成目标手数（${stats.hands}/${HANDS}）`);
    process.exit(2);
  }
  console.log(`  全部 ${stats.hands} 手的不变量校验通过`);
  process.exit(0);
})().catch((err) => {
  console.error('stress 运行失败:', err && err.message ? err.message : err);
  process.exit(2);
});
