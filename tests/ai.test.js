'use strict';
// AI 决策模型测试：蒙特卡洛胜率精度 / 确定性 / 强弱手敏感度 / 位置权重 / 受控诈唬 / AI 对 AI 仿真
const { PK, assert, finish } = require('./harness');

const c = (rank, suit) => rank * 4 + suit;
const card = (s) => '23456789TJQKA'.indexOf(s[0]) * 4 + 'shdc'.indexOf(s[1]);
const cards = (list) => list.split(' ').map(card);
const rand = (seed) => PK.mulberry32(seed);
const sum = (arr) => arr.reduce((x, y) => x + y, 0);

/** 按发牌顺序摆牌（同 engine.test.js 的约定）。 */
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
  let next = 0;
  for (let i = 0; i < 52; i++) {
    if (deck[i] < 0) {
      while (used.has(next)) next++;
      deck[i] = next++;
    }
  }
  return deck;
}

// ---------------------------------------------------------------- 1. 蒙特卡洛胜率精度
{
  const N = 40000;
  const r = rand(1);
  const cases = [
    ['AA', [c(12, 0), c(12, 1)], 0.852],
    ['KK', [c(11, 0), c(11, 1)], 0.823],
    ['AKs', [c(12, 0), c(11, 0)], 0.670],
    ['JTs', [c(9, 1), c(8, 1)], 0.565],
    ['72o', [c(5, 2), c(0, 3)], 0.346],
  ];
  for (const [name, hole, expect] of cases) {
    const eq = PK.estimateEquity(hole, [], 1, N, r);
    assert(Math.abs(eq - expect) < 0.02, `${name} 单挑胜率 ${eq.toFixed(3)} 应接近 ${expect}`);
  }
  // 翻牌后（对手为随机牌）：坚果同花听牌胜率不错，但明显低于已成顶对顶踢脚
  const draw = PK.estimateEquity(cards('Ah 5h'), cards('Kh 7h 2c'), 1, N, r);
  const made = PK.estimateEquity(cards('As Kd'), cards('Kh 7h 2c'), 1, N, r);
  assert(draw > 0.55 && draw < 0.78, `坚果同花听牌对随机牌胜率 ${draw.toFixed(3)} 应在 0.55~0.78`);
  assert(made > 0.78, `顶对顶踢脚对随机牌胜率 ${made.toFixed(3)} 应高于 0.78`);
  assert(draw < made - 0.08, '听牌胜率应明显低于已成牌');
  // 对手越多胜率越低
  const one = PK.estimateEquity(cards('As Kd'), cards('Kh 7h 2c'), 1, N, r);
  const three = PK.estimateEquity(cards('As Kd'), cards('Kh 7h 2c'), 3, N, r);
  assert(three < one - 0.15, '对手从 1 个变 3 个，胜率应明显下降');
}

// ---------------------------------------------------------------- 2. 确定性
{
  // 公共牌 2c 7d Th Jc Qs：无对子、最多两张同花色 → 不可能出现同花/葫芦，AK 组成的 A-K-Q-J-T 是绝对坚果
  const NUTS_BOARD = cards('2c 7d Th Jc Qs');
  const mkState = () => {
    const eng = new PK.PokerEngine([{ name: '对手', stack: 8000 }, { name: 'AI', stack: 8000 }]);
    eng.button = 1;
    eng.startHand(77, riggedDeck(eng, [[c(4, 1), c(5, 2)], cards('As Kh')], NUTS_BOARD));
    eng.act(0, { type: 'call' });
    eng.act(1, { type: 'check' });
    eng.act(1, { type: 'check' });
    eng.act(0, { type: 'check' });
    eng.act(1, { type: 'check' });
    eng.act(0, { type: 'check' });
    eng.act(1, { type: 'check' });
    eng.act(0, { type: 'raise', raiseTo: 1500 });
    return eng;
  };
  const a = PK.aiDecide(mkState(), 1, rand(99), { sims: 200 });
  const b = PK.aiDecide(mkState(), 1, rand(99), { sims: 200 });
  assert(JSON.stringify(a) === JSON.stringify(b), '相同局面与随机种子 → 决策完全一致');
  assert(['raise', 'allin', 'call'].includes(a.type) && a.type !== 'fold', 'AK 在 2c 7d Th Jc Qs 面对下注绝不弃牌');
  void sum;
}

// ---------------------------------------------------------------- 3. 强弱手敏感度
{
  const faceRiverBet = (hole, seed) => {
    const eng = new PK.PokerEngine([{ name: '对手', stack: 8000 }, { name: 'AI', stack: 8000 }]);
    eng.button = 1;
    eng.startHand(seed, riggedDeck(eng, [[c(4, 1), c(5, 2)], hole], cards('2c 7d Th Jc Qs')));
    eng.act(0, { type: 'call' });
    eng.act(1, { type: 'check' });
    eng.act(1, { type: 'check' });
    eng.act(0, { type: 'check' });
    eng.act(1, { type: 'check' });
    eng.act(0, { type: 'check' });
    eng.act(1, { type: 'check' });
    eng.act(0, { type: 'raise', raiseTo: 1500 });
    assert(eng.toAct === 1 && eng.street === 'river', '测试局面：河牌轮到 AI 面对 1500 的下注');
    return PK.aiDecide(eng, 1, rand(seed * 7919 + 13), { sims: 300 });
  };
  const nuts = cards('As Ks');
  assert(faceRiverBet(cards('As Ah'), 77).type === 'fold', 'AA 在连张河面面对接近四倍底池的下注不能当成坚果顺子');
  const trash = cards('3h 4c');
  let nutFolds = 0, nutAggr = 0, trashFolds = 0;
  const N = 300;
  // AK 偶尔与对手的 AK 平分（约 1.3%），300 次采样下胜率均值约 0.993；最差的牌也能"打公共牌"与对手平分
  for (let s = 1; s <= N; s++) {
    const d = faceRiverBet(nuts, s);
    if (d.type === 'fold') nutFolds++;
    if (d.type === 'raise' || d.type === 'allin') nutAggr++;
    assert(d.equity > 0.97, `成牌 nuts 的胜率 ${d.equity.toFixed(3)} 应接近 1`);
    const t = faceRiverBet(trash, s);
    if (t.type === 'fold') trashFolds++;
    assert(t.equity < 0.25, `高牌 4 的胜率 ${t.equity.toFixed(3)} 应很低（至多与无对子的对手平分）`);
  }
  assert(nutFolds === 0, `nuts 面对下注从不弃牌（弃牌 ${nutFolds} 次）`);
  assert(nutAggr >= N * 0.6, `nuts 面对下注多数时候会加注（${nutAggr}/${N}）`);
  assert(trashFolds >= N * 0.90, `垃圾牌面对大注几乎总是弃牌（${trashFolds}/${N}）`);
  console.log(`  河牌面对 1500 下注：nuts 弃牌 ${nutFolds} 加注 ${nutAggr}/${N}；垃圾牌弃牌 ${trashFolds}/${N}`);
}

// ---------------------------------------------------------------- 4. 位置权重（翻牌前开局范围）
{
  // 四人局：按钮 0，小盲 1、大盲 2、UTG 3。同一手边缘牌 J8o（单挑胜率约 0.52），同一种性格：
  //   A) AI 坐 UTG：本轮最先行动，面对 200
  //   B) AI 坐大盲：三家都只是跟注后最后行动，无需补齐即可看翻牌
  const raiseFreq = (asBigBlind, seeds) => {
    let raises = 0;
    for (let s = 1; s <= seeds; s++) {
      const aiSeat = asBigBlind ? 2 : 3;
      const junk = [[c(2, 1), c(3, 2)], [c(4, 1), c(5, 2)], [c(6, 1), c(7, 2)], [c(8, 1), c(9, 2)]];
      junk[aiSeat] = cards('Jh 8d');
      const eng = new PK.PokerEngine([0, 1, 2, 3].map((i) => ({ name: 'P' + i, stack: 10000 })));
      eng.button = 3;
      eng.startHand(s, riggedDeck(eng, junk, cards('2c 4d 6h 8c Tc')));
      if (asBigBlind) {
        eng.act(3, { type: 'call' });
        eng.act(0, { type: 'call' });
        eng.act(1, { type: 'call' });
      }
      assert(eng.toAct === aiSeat && eng.currentBet === 200, '测试局面：无人加注时轮到 AI');
      const d = PK.aiDecide(eng, aiSeat, rand(s * 104729 + 7), { sims: 200, profile: PK.AI_PROFILES[0] });
      if (d.type === 'raise' || d.type === 'allin') raises++;
    }
    return raises / seeds;
  };
  const fBB = raiseFreq(true, 400);
  const fUtg = raiseFreq(false, 400);
  console.log(`  J8o 翻牌前加注频率：大盲位(最后行动) ${fBB.toFixed(2)}，UTG(最先行动) ${fUtg.toFixed(2)}`);
  assert(fBB > fUtg + 0.3, '同一手边缘牌，位置靠后时应明显更常加注（位置权重）');
}

// ---------------------------------------------------------------- 5. 受控诈唬
{
  let bluffs = 0;
  const N = 600;
  for (let s = 1; s <= N; s++) {
    // 单挑：AI 是按钮位（小盲），翻牌后最后行动；对手（大盲）过牌后 AI 只有 9 高
    const eng = new PK.PokerEngine([{ name: 'AI', stack: 8000 }, { name: '对手', stack: 8000 }]);
    eng.button = 1;                                     // 轮转后按钮 = 座位 0 = AI
    eng.startHand(s, riggedDeck(eng, [cards('9h 3d'), [c(4, 1), c(5, 2)]], cards('Ac 7c 2d')));
    eng.act(0, { type: 'call' });                       // 小盲补齐 100
    eng.act(1, { type: 'check' });                      // 大盲过牌 → 翻牌
    eng.act(1, { type: 'check' });                      // 翻牌后大盲先行动，过牌
    assert(eng.toAct === 0 && eng.currentBet === 0, '测试局面：翻牌圈对手过牌后轮到 AI');
    const d = PK.aiDecide(eng, 0, rand(s * 15485863 + 3), { sims: 200, profile: PK.AI_PROFILES[1] });
    if (d.reason === 'bluff') bluffs++;
  }
  const rate = bluffs / N;
  console.log(`  松凶型 AI 弱牌最后行动时的诈唬频率 ${rate.toFixed(3)}`);
  assert(rate > 0.04 && rate < 0.45, '诈唬应存在但只是小概率（不是随机乱下注）');
}

// ---------------------------------------------------------------- 6. AI 对 AI 仿真：动作必须始终合法、筹码守恒
{
  const TOTAL = 40000;
  const players = [0, 1, 2, 3].map((i) => ({ name: PK.AI_PROFILES[i % 3].name, stack: 10000 }));
  const eng = new PK.PokerEngine(players);
  eng.button = 3;
  const rng = new PK.RNG(424242);
  const stats = { hands: 0, showdown: 0, actions: 0, raises: 0, folds: 0, calls: 0, checks: 0, bluff: 0, sessions: 1, busts: 0 };
  const reasons = {};
  const winners = [0, 0, 0, 0];
  const t0 = Date.now();
  for (let h = 0; h < 1500; h++) {
    const before = eng.players.map((p) => p.stack);
    eng.startHand(rng.int(4294967296));
    assert(eng.phase !== 'over', '每手开始前应至少有两名在局玩家');
    let guard = 0;
    while (eng.phase === 'betting') {
      const seat = eng.toAct;
      const d = PK.aiDecide(eng, seat, rng.next, { sims: 90 });
      const legal = engineSafe(eng, seat, d);
      assert(legal, `AI 给出了非法动作 ${JSON.stringify(d)}`);
      eng.act(seat, d);
      reasons[d.reason] = (reasons[d.reason] || 0) + 1;
      stats.actions++;
      if (d.type === 'fold') stats.folds++;
      else if (d.type === 'call') stats.calls++;
      else if (d.type === 'check') stats.checks++;
      else {
        stats.raises++;
        if (/bluff/.test(d.reason)) stats.bluff++;
      }
      assert(++guard < 300, '行动数异常');
    }
    const after = eng.players.map((p) => p.stack);
    assert(sum(after) === TOTAL && after.every((v, i) => v - before[i] === eng.result.payouts[i]), '筹码守恒');
    if (eng.result.showdown) stats.showdown++;
    stats.busts += eng.result.eliminated.length;
    stats.hands++;
    if (eng.active().length < 2) {
      // 这一手打完了整个对局：记下赢家，重开新对局
      winners[eng.players.findIndex((p) => p.stack === TOTAL)]++;
      for (const p of eng.players) {
        p.stack = 10000;
        p.out = false;
      }
      eng.button = 3;
      eng.phase = 'idle';
      stats.sessions++;
    }
  }
  const s = stats;
  const pct = (a, b) => ((100 * a) / Math.max(1, b)).toFixed(0);
  console.log(`  ${s.hands} 手 AI 对 AI，${s.sessions} 个对局，出局 ${s.busts} 次（${Date.now() - t0} ms）：动作 ${s.actions}，` +
    `弃牌 ${pct(s.folds, s.actions)}%，跟注 ${pct(s.calls, s.actions)}%，过牌 ${pct(s.checks, s.actions)}%，` +
    `加注/下注 ${pct(s.raises, s.actions)}%（其中诈唬 ${pct(s.bluff, s.raises)}%），摊牌率 ${pct(s.showdown, s.hands)}%`);
  console.log(`  各座位赢得整个对局的次数: ${winners.join(' / ')}`);
  console.log('  决策依据分布: ' + Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
  assert(s.raises > s.actions * 0.08 && s.raises < s.actions * 0.45, '加注/下注占比应在合理区间（既不 passive 也不乱来）');
  assert(s.folds > s.actions * 0.25 && s.folds < s.actions * 0.65, '弃牌占比应在合理区间');
  assert(stats.showdown / stats.hands > 0.15, '摊牌率不应过低');
  for (const k of ['open', 'value', 'call', 'fold']) assert(reasons[k] > 0, '应出现决策依据 ' + k);
}

/** 在调用 engine.act 之前校验决策是否合法（给出比引擎更清楚的失败信息）。 */
function engineSafe(eng, seat, d) {
  const legal = eng.legalActions(seat);
  if (!legal.canAct) return false;
  if (d.type === 'fold') return legal.fold;
  if (d.type === 'check') return legal.check;
  if (d.type === 'call') return legal.call;
  if (d.type === 'raise' || d.type === 'allin') return legal.raise && d.raiseTo >= legal.minRaiseTo && d.raiseTo <= legal.maxRaiseTo;
  return false;
}

finish('AI 决策模型');
