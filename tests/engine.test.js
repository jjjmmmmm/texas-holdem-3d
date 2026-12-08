'use strict';
// 规则引擎测试：盲注 / 行动顺序 / 大盲选择权 / 边池 / 平分底池 / 单挑 / 最小加注 / 全下盲注 + 随机模糊测试
const { PK, assert, finish } = require('./harness');

const c = (rank, suit) => rank * 4 + suit;                       // rank 0..12 = 2..A，suit 0..3 = ♠♥♦♣
const NAME = ['甲', '乙', '丙', '丁'];
// prevButton：上一手的按钮位（引擎在 startHand 里会先把按钮顺时针轮转一位）
const mk = (stacks, prevButton) => {
  const eng = new PK.PokerEngine(stacks.map((s, i) => ({ name: NAME[i], stack: s })));
  eng.button = prevButton === undefined ? stacks.length - 1 : prevButton;
  return eng;
};
const sum = (arr) => arr.reduce((x, y) => x + y, 0);
const stacksOf = (eng) => eng.players.map((p) => p.stack);

/** 按发牌顺序摆牌：轮转后按钮的下家为小盲，从小盲位开始顺时针两轮发底牌，随后是公共牌。 */
function riggedDeck(eng, holeBySeat, board) {
  const active = eng.active();
  const btn = eng.nextActiveFrom(eng.button);
  const sb = active.length === 2 ? btn : eng.nextActiveFrom(btn);
  const seq = [];
  let k = sb;
  for (let i = 0; i < active.length; i++) {
    seq.push(k);
    k = eng.nextActiveFrom(k);
  }
  const deck = new Array(52).fill(-1);
  let pos = 0;
  for (let round = 0; round < 2; round++) for (const s of seq) deck[pos++] = holeBySeat[s][round];
  for (const b of board) deck[pos++] = b;
  const used = new Set(deck.filter((v) => v >= 0));
  assert(used.size === pos, '摆牌里有重复的牌');
  let next = 0;
  for (let i = 0; i < 52; i++) {
    if (deck[i] < 0) {
      while (used.has(next)) next++;
      deck[i] = next++;
    }
  }
  return deck;
}
const holeMap = (assign) => {
  const m = [[c(7, 3), c(8, 3)], [c(7, 1), c(8, 1)], [c(7, 2), c(8, 2)], [c(6, 0), c(9, 0)]];
  for (const k of Object.keys(assign)) m[k] = assign[k];
  return m;
};
const card = (s) => {
  const rank = '23456789TJQKA'.indexOf(s[0]);
  const suit = 'shdc'.indexOf(s[1]);
  return rank * 4 + suit;
};
const cards = (list) => list.split(' ').map(card);

// ---------------------------------------------------------------- S1 全员弃牌到大盲
{
  const eng = mk([10000, 10000, 10000, 10000], 3);
  const ev = eng.startHand(1);
  assert(eng.sbSeat === 1 && eng.bbSeat === 2 && eng.button === 0, '按钮 0 时小盲 1 大盲 2');
  assert(eng.toAct === 3, '四人局翻牌前由大盲下家(3)先行动');
  assert(eng.pot() === 300, '盲注后底池 300');
  eng.act(3, { type: 'fold' });
  eng.act(0, { type: 'fold' });
  const last = eng.act(1, { type: 'fold' });
  assert(eng.phase === 'done', '只剩一人时本手结束');
  assert(stacksOf(eng).join() === '10000,9900,10100,10000', '大盲净赢小盲 100: ' + stacksOf(eng));
  const awards = last.filter((e) => e.type === 'award');
  assert(awards.length === 1 && awards[0].amount === 300 && awards[0].winners[0] === 2, '唯一的玩家拿走整个底池 300');
  assert(!last.some((e) => e.type === 'refund'), '无人应战时不应拆出退还事件');
  assert(!last.some((e) => e.type === 'showdown'), '无人应战时没有摊牌');
  assert(sum(eng.result.payouts) === 0, '盈亏合计为 0');
  void ev;
}

// ---------------------------------------------------------------- S2 大盲选择权 + 翻牌后行动顺序
{
  const eng = mk([10000, 10000, 10000, 10000]);
  eng.startHand(2);
  eng.act(3, { type: 'call' });
  eng.act(0, { type: 'call' });
  eng.act(1, { type: 'call' });
  assert(eng.toAct === 2, '所有人跟注后回到大盲（选择权）');
  let legal = eng.legalActions(2);
  assert(legal.check && legal.raise && legal.toCall === 0, '大盲可以过牌或加注');
  const ev = eng.act(2, { type: 'check' });
  assert(eng.street === 'flop' && eng.board.length === 3, '过牌后进入翻牌圈');
  assert(eng.toAct === 1, '翻牌后由小盲(1)先行动');
  legal = eng.legalActions(1);
  assert(legal.check && !legal.call && !legal.fold, '无人下注时只能过牌或下注');
  assert(legal.minRaiseTo === 200, '无人下注时最小下注为大盲 200');
  assert(ev.some((e) => e.type === 'street' && e.cards.length === 3), '翻牌事件含 3 张公共牌');
}

// ---------------------------------------------------------------- S3 边池
{
  const eng = mk([5000, 300, 10000, 1000], 3);
  const board = cards('7c 8d Jc 2d Qh');
  eng.startHand(3, riggedDeck(eng, holeMap({ 1: [c(12, 0), c(12, 1)], 0: [c(11, 0), c(11, 1)], 3: [c(0, 0), c(1, 1)] }), board));
  let ev = eng.act(3, { type: 'allin' });
  assert(eng.players[3].allIn && eng.players[3].totalBet === 1000 && eng.currentBet === 1000, '3 号全下 1000');
  assert(ev[0].kind === 'raise' && ev[0].raiseTo === 1000 && ev[0].allIn, '全下加注事件');
  eng.act(0, { type: 'call' });
  ev = eng.act(1, { type: 'call' });
  assert(eng.players[1].allIn && eng.players[1].totalBet === 300 && ev[0].short === true, '小盲不足额全下跟注 300');
  ev = eng.act(2, { type: 'fold' });
  assert(eng.phase === 'done', '只剩一名可行动玩家时自动发完公共牌并结算');
  assert(ev.filter((e) => e.type === 'street' && e.runout).length === 3, '自动发出翻牌/转牌/河牌');
  const res = eng.result;
  assert(res.awards.length === 2, '应划分出主池 + 边池共 2 个池');
  assert(ev.filter((e) => e.type === 'award').length === 2 && ev.some((e) => e.type === 'showdown'), '发出摊牌与两个派彩事件');
  const a0 = res.awards[0], a1 = res.awards[1];
  assert(a0.label === '主池' && a0.amount === 1100 && a0.eligible.join() === '0,1,3', '主池 1100（含大盲死钱 200），三家都有资格');
  assert(a0.winners.join() === '1' && a0.bestHand === '一对', '短码 AA 赢主池');
  assert(a1.label === '边池 1' && a1.amount === 1400 && a1.eligible.join() === '0,3', '边池 1400 只有 0 和 3 有资格');
  assert(a1.winners.join() === '0', 'KK 赢边池');
  assert(stacksOf(eng).join() === '5400,1100,9800,0', '结算后筹码: ' + stacksOf(eng));
  assert(sum(stacksOf(eng)) === 16300 && res.eliminated.join() === '3', '筹码守恒，3 号出局');
}

// ---------------------------------------------------------------- S4 三人平分 + 零头筹码
{
  const eng = mk([300, 10000, 300, 300], 3);
  const board = cards('As Ks Qs Js Ts');
  eng.startHand(4, riggedDeck(eng, holeMap({ 0: [c(2, 1), c(3, 2)], 2: [c(4, 1), c(5, 2)], 3: [c(6, 2), c(7, 3)] }), board));
  eng.act(3, { type: 'allin' });
  eng.act(0, { type: 'call' });
  eng.act(1, { type: 'fold' });
  eng.act(2, { type: 'call' });
  assert(eng.phase === 'done' && eng.result.showdown, '进入摊牌');
  assert(eng.result.hands.every((h) => h.name === '皇家同花顺'), '公共牌皇家同花顺，三家平分');
  const a = eng.result.awards;
  assert(a.length === 1 && a[0].amount === 1000, '只有一个池 1000');
  assert(a[0].winners.join() === '2,3,0', '赢家按离按钮顺时针远近排序');
  assert(a[0].shares[2] === 350 && a[0].shares[3] === 325 && a[0].shares[0] === 325, '零头 25 给按钮下家');
  assert(stacksOf(eng).join() === '325,9900,350,325', '平分后筹码');
}

// ---------------------------------------------------------------- S5 单挑规则
{
  const eng = new PK.PokerEngine([{ name: 'A', stack: 1000 }, { name: 'B', stack: 1000 }]);
  eng.button = 1;
  eng.startHand(5);
  assert(eng.sbSeat === 0 && eng.bbSeat === 1, '单挑时按钮位是小盲');
  assert(eng.players[0].hole[0] === eng.deck[0] && eng.players[1].hole[0] === eng.deck[1], '单挑时按钮先拿第一张牌');
  assert(eng.toAct === 0, '单挑翻牌前按钮(小盲)先行动');
  eng.act(0, { type: 'call' });
  assert(eng.toAct === 1, '大盲获得选择权');
  eng.act(1, { type: 'check' });
  assert(eng.street === 'flop' && eng.toAct === 1, '单挑翻牌后大盲先行动');
  eng.act(1, { type: 'raise', raiseTo: 200 });
  eng.act(0, { type: 'call' });
  assert(eng.street === 'turn' && eng.toAct === 1, '转牌仍由大盲先行动');
  eng.act(1, { type: 'check' });
  eng.act(0, { type: 'check' });
  assert(eng.street === 'river' && eng.toAct === 1, '河牌');
  eng.act(1, { type: 'check' });
  eng.act(0, { type: 'check' });
  assert(eng.phase === 'done' && sum(stacksOf(eng)) === 2000, '摊牌后筹码守恒');
  eng.startHand(6);
  assert(eng.button === 1 && eng.sbSeat === 1 && eng.bbSeat === 0, '下一手按钮轮转');
}

// ---------------------------------------------------------------- S6 最小加注 / 不足额全下不重开下注
{
  const eng = mk([10000, 650, 10000], 2);
  eng.startHand(7, riggedDeck(eng, holeMap({}), cards('2c 4d 6h 8c Jd')));
  assert(eng.toAct === 0, '三人局按钮位翻牌前先行动');
  let threw = false;
  try { eng.act(0, { type: 'raise', raiseTo: 300 }); } catch (e) { threw = true; }
  assert(threw, '首个加注低于 400 应被拒绝');
  eng.act(0, { type: 'raise', raiseTo: 600 });
  assert(eng.minRaise === 400, '加注增量 400 成为新的最小加注');
  threw = false;
  try { eng.act(1, { type: 'raise', raiseTo: 900 }); } catch (e) { threw = true; }
  assert(threw, '再加注到 900 低于最小值 1000 应被拒绝');
  const ev = eng.act(1, { type: 'allin' });
  assert(ev[0].shortRaise === true && ev[0].raiseTo === 650 && eng.players[1].allIn, '小盲不足额全下到 650');
  assert(eng.legalActions(2).raise === true, '尚未行动的大盲仍可以加注');
  eng.act(2, { type: 'fold' });
  let legal = eng.legalActions(0);
  assert(legal.toCall === 50 && legal.raise === false && legal.raiseLocked === true, '已行动过的按钮位不能对不足额全下再加注');
  legal = eng.legalActions(5);
  assert(legal.canAct === false, '未轮到的座位没有合法动作');
  eng.act(0, { type: 'call' });
  assert(eng.phase === 'done', '跟注后本手结束');
}
{
  // 足额的全下会重新开注
  const eng = mk([10000, 1500, 10000], 2);
  eng.startHand(8, riggedDeck(eng, holeMap({}), cards('2c 4d 6h 8c Jd')));
  eng.act(0, { type: 'raise', raiseTo: 600 });
  const ev = eng.act(1, { type: 'allin' });
  assert(ev[0].shortRaise === false && ev[0].raiseTo === 1500, '小盲足额全下到 1500');
  eng.act(2, { type: 'fold' });
  assert(eng.legalActions(0).raise === true, '面对足额全下，按钮位可以再加注（全下）');
  eng.act(0, { type: 'call' });
  assert(eng.phase === 'done' && eng.players[0].totalBet === 0 && sum(stacksOf(eng)) === 21500, '结算完成且筹码守恒');
}

// ---------------------------------------------------------------- S7 盲注不足全下
{
  const eng = mk([10000, 10000, 150, 10000]);
  eng.startHand(9);
  assert(eng.players[2].allIn && eng.players[2].totalBet === 150, '大盲只有 150，全下盲注');
  assert(eng.currentBet === 200 && eng.legalActions(3).toCall === 200, '其他人仍需跟到 200');
  assert(eng.toAct === 3, '全下的大盲被跳过');
  eng.act(3, { type: 'call' });
  eng.act(0, { type: 'call' });
  eng.act(1, { type: 'call' });
  assert(eng.street === 'flop' && eng.toAct === 1, '进入翻牌，小盲先行动');
}

// ---------------------------------------------------------------- S8 无人跟注的下注在摊牌前退还
{
  const eng = mk([1000, 1000, 100000, 1000]);
  eng.startHand(10, riggedDeck(eng, holeMap({ 2: [c(12, 0), c(12, 1)], 0: [c(0, 1), c(1, 2)], 1: [c(3, 1), c(5, 3)] }), cards('2c 4d 6h 8c Tc')));
  eng.act(3, { type: 'call' });      // 200
  eng.act(0, { type: 'call' });      // 200
  eng.act(1, { type: 'fold' });
  const ev = eng.act(2, { type: 'raise', raiseTo: 1000 });   // 大盲加注到 1000（3、0 各剩 800）
  assert(eng.toAct === 3, '加注后回到 3 号');
  eng.act(3, { type: 'call' });      // 全下 800
  const ev0 = eng.act(0, { type: 'call' });      // 全下 800
  // 三人投入相同（各 1000），只剩大盲一人能行动 → 自动发完公共牌直接结算，无需退还
  assert(eng.phase === 'done' && eng.result.showdown, '自动发完并进入摊牌');
  assert(!ev.concat(ev0).some((e) => e.type === 'refund'), '三人投入相同，无需退还');
  assert(eng.result.awards.length === 1 && eng.result.awards[0].amount === 3100, '只有一个池 3100（含弃牌小盲的死钱 100）');
  assert(eng.result.awards[0].winners.join() === '2', 'AA 赢下整个底池');
  assert(stacksOf(eng).join() === '0,900,102100,0', '结算后筹码: ' + stacksOf(eng));
}
{
  const eng = mk([5000, 150, 300, 100]);
  eng.startHand(11, riggedDeck(eng, holeMap({ 0: [c(12, 0), c(12, 1)] }), cards('2c 4d 6h 8c Tc')));
  const e1 = eng.act(3, { type: 'allin' });     // 只有 100，不足大盲：全下 = 不足额跟注
  assert(e1[0].kind === 'call' && e1[0].short === true && e1[0].amount === 100, '短码全下被处理为不足额跟注');
  eng.act(0, { type: 'allin' });     // 5000
  eng.act(1, { type: 'fold' });
  const ev = eng.act(2, { type: 'fold' });
  assert(eng.phase === 'done', '其他人都弃牌/全下后结算');
  assert(ev.some((e) => e.type === 'refund' && e.seat === 0 && e.amount === 4800), '未被跟注的 4800 退还给 0 号');
  const awards = ev.filter((e) => e.type === 'award');
  assert(awards.length === 2 && awards[0].winners[0] === 0 && awards[1].winners[0] === 0, 'AA 赢下主池与边池');
  assert(stacksOf(eng).join() === '5400,50,100,0', '0 号净赢其他人共 400: ' + stacksOf(eng));
}

// ---------------------------------------------------------------- 动作描述
{
  assert(PK.describeAction({ type: 'action', kind: 'call', amount: 200 }) === '跟注 200', '描述：跟注');
  assert(PK.describeAction({ type: 'action', kind: 'raise', raiseTo: 1200 }) === '加注到 1,200', '描述：加注');
  assert(PK.describeAction({ type: 'blind', blind: 'sb', amount: 100 }) === '小盲 100', '描述：小盲');
}

// ---------------------------------------------------------------- 模糊测试：随机合法动作
{
  const rng = new PK.RNG(987654321);
  let hands = 0, showdowns = 0, sidePotHands = 0, allinActions = 0, refunds = 0, eliminations = 0;
  let sessions = 0, maxPots = 1;
  const t0 = Date.now();
  while (hands < 60000) {
    sessions++;
    const n = 2 + rng.int(3);
    const stacks = [];
    for (let i = 0; i < n; i++) stacks.push(25 * (4 + rng.int(120)));       // 100 .. 3000：大量短码 → 频繁全下
    const total = sum(stacks);
    const eng = new PK.PokerEngine(stacks.map((s, i) => ({ name: 'P' + i, stack: s })));
    eng.button = rng.int(n);
    let guard = 0;
    while (eng.active().length >= 2 && guard++ < 400) {
      const before = stacksOf(eng);
      let ev = eng.startHand(rng.int(4294967296));
      let steps = 0;
      while (eng.phase === 'betting') {
        const seat = eng.toAct;
        const legal = eng.legalActions(seat);
        const choices = [];
        if (legal.check) choices.push({ type: 'check' }, { type: 'check' });
        if (legal.call) choices.push({ type: 'call' }, { type: 'call' }, { type: 'call' }, { type: 'fold' }, { type: 'fold' });
        if (legal.raise) {
          const span = Math.floor((legal.maxRaiseTo - legal.minRaiseTo) / 25);
          choices.push({ type: 'raise', raiseTo: legal.minRaiseTo + 25 * rng.int(span + 1) });
          choices.push({ type: 'allin' });
        }
        const act = choices[rng.int(choices.length)];
        ev = ev.concat(eng.act(seat, act));
        if (act.type === 'allin' || (act.type === 'raise' && eng.players[seat].allIn)) allinActions++;
        assert(++steps < 400, '一手牌的行动数异常');
        for (const p of eng.players) assert(p.stack >= 0 && p.stack % 25 === 0, '筹码始终非负且是 25 的倍数');
      }
      assert(eng.phase === 'done', '一手牌必须以 done 结束');
      const res = eng.result;
      const after = stacksOf(eng);
      assert(sum(after) === total, '筹码守恒');
      assert(after.every((v, i) => v - before[i] === res.payouts[i]), '盈亏与筹码变化一致');
      assert(sum(res.payouts) === 0, '盈亏合计 0');
      assert(sum(res.awards.map((a) => a.amount)) === res.pot, '各池之和 = 底池');
      assert(eng.pot() === 0, '结算后底池清零');
      for (const a of res.awards) {
        assert(sum(Object.values(a.shares)) === a.amount, '每个池都分完');
        assert(a.winners.length >= 1 && a.winners.every((w) => a.eligible.includes(w)), '赢家必须在有资格的名单里');
      }
      if (res.showdown) {
        showdowns++;
        const inHand = eng.players.filter((p) => res.hands.some((h) => h.seat === p.id));
        assert(res.hands.length >= 2, '摊牌至少两人');
        // 主池赢家必须是全场最大的牌
        const main = res.awards[0];
        const best = Math.max(...res.hands.map((h) => h.score));
        assert(res.hands.filter((h) => h.score === best).every((h) => main.winners.includes(h.seat)), '最大牌一定在主池赢家里');
        assert(main.winners.every((w) => res.hands.find((h) => h.seat === w).score === best), '主池赢家的牌一定是最大的');
        void inHand;
      }
      if (res.awards.length > 2) sidePotHands++;        // 主池 + 至少 2 个边池
      maxPots = Math.max(maxPots, res.awards.length);
      eliminations += res.eliminated.length;
      hands++;
    }
  }
  assert(allinActions > 20000, '模糊测试应覆盖大量全下: ' + allinActions);
  assert(sidePotHands > 500, '模糊测试应覆盖多层边池: ' + sidePotHands);
  assert(eliminations > 3000, '模糊测试应覆盖出局: ' + eliminations);
  console.log('  %d 手 / %d 个对局，%d ms；摊牌 %d，多层边池 %d，全下动作 %d，出局 %d，单手最多 %d 个池',
    hands, sessions, Date.now() - t0, showdowns, sidePotHands, allinActions, eliminations, maxPots);
  void refunds;
}

finish('规则引擎 PokerEngine');
