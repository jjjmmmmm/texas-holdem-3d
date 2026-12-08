'use strict';
// 牌型判定测试：穷举 2598960 种五张牌核对频数 + 与独立参考实现逐手对比 + 七张牌最佳五张
const { PK, assert, finish } = require('./harness');

// 独立参考实现：与被测代码完全不同的写法（分组计数 + 模式匹配），返回 [类别, 决胜点数...]
function refEval5(cards) {
  const ranks = cards.map((c) => c >> 2).sort((a, b) => b - a);
  const suits = cards.map((c) => c & 3);
  const counts = {};
  for (const r of ranks) counts[r] = (counts[r] || 0) + 1;
  const groups = Object.keys(counts).map((r) => [counts[r], +r]).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  const flush = suits.every((s) => s === suits[0]);
  const uniq = [...new Set(ranks)];
  let straight = 0;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straight = uniq[0];
    else if (uniq.join() === '12,3,2,1,0') straight = 3;
  }
  if (flush && straight) return [8, straight];
  if (groups[0][0] === 4) return [7, groups[0][1], groups[1][1]];
  if (groups[0][0] === 3 && groups[1][0] === 2) return [6, groups[0][1], groups[1][1]];
  if (flush) return [5, ...ranks];
  if (straight) return [4, straight];
  if (groups[0][0] === 3) return [3, groups[0][1], groups[1][1], groups[2][1]];
  if (groups[0][0] === 2 && groups[1][0] === 2) return [2, groups[0][1], groups[1][1], groups[2][1]];
  if (groups[0][0] === 2) return [1, groups[0][1], groups[1][1], groups[2][1], groups[3][1]];
  return [0, ...ranks];
}

function mine(score, len) {
  const out = [score >>> 20, ...PK.handRanks(score)];
  return out.slice(0, len);
}

// ---- 1. 穷举全部 C(52,5)，统计类别 ----
const EXPECT = [1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40];   // 高牌..同花顺
const counts = new Array(9).fill(0);
let royal = 0;
const t0 = Date.now();
for (let a = 0; a < 48; a++)
  for (let b = a + 1; b < 49; b++)
    for (let c = b + 1; c < 50; c++)
      for (let d = c + 1; d < 51; d++)
        for (let e = d + 1; e < 52; e++) {
          const s = PK.evaluate5(a, b, c, d, e);
          counts[s >>> 20]++;
          if (PK.handKindIndex(s) === 9) royal++;
        }
const total = counts.reduce((x, y) => x + y, 0);
console.log('  穷举 %d 种五张牌，用时 %d ms', total, Date.now() - t0);
assert(total === 2598960, '五张牌组合数应为 2598960');
for (let cat = 0; cat < 9; cat++) assert(counts[cat] === EXPECT[cat], `类别 ${cat} 频数 ${counts[cat]} ≠ ${EXPECT[cat]}`);
assert(royal === 4, `皇家同花顺应为 4 种，实测 ${royal}`);
assert(PK.HAND_KINDS.length === 10, '牌型种类应为 10 种');

// ---- 2. 与参考实现逐手对比（随机 40 万手）----
const rng = new PK.RNG(20261128);
let mismatch = 0;
for (let i = 0; i < 400000; i++) {
  const cs = [rng.int(52), rng.int(52), rng.int(52), rng.int(52), rng.int(52)];
  if (new Set(cs).size !== 5) continue;
  const ref = refEval5(cs);
  const got = mine(PK.evaluate5(cs[0], cs[1], cs[2], cs[3], cs[4]), ref.length);
  if (got.join() !== ref.join()) {
    mismatch++;
    if (mismatch <= 3) console.error('  不一致:', PK.cardsStr(cs), '参考', ref, '实测', got);
  }
}
assert(mismatch === 0, `与参考实现不一致 ${mismatch} 手`);

// ---- 3. 指定牌型 ----
{
  const c = (rank, suit) => rank * 4 + suit;                     // rank 0..12 = 2..A，suit 0..3 = ♠♥♦♣
  const royal = [c(12, 0), c(11, 0), c(10, 0), c(9, 0), c(8, 0)];  // A♠ K♠ Q♠ J♠ T♠
  const base = PK.evaluate5(...royal);
  for (let i = 0; i < 200; i++) {
    const h = new PK.RNG(i).shuffle(royal.slice());
    assert(PK.evaluate5(...h) === base, '同一手牌不同顺序评分应相同');
  }
  assert(PK.handName(base) === '皇家同花顺' && PK.handKindIndex(base) === 9, '皇家同花顺名称与种类编号');
  const wheel = PK.evaluate5(c(12, 0), c(0, 1), c(1, 2), c(2, 3), c(3, 0));      // A♠ 2♥ 3♦ 4♣ 5♠
  assert((wheel >>> 20) === 4 && PK.handName(wheel) === '顺子', 'A2345 应为顺子（5 高）');
  assert(PK.evaluate5(c(4, 0), c(5, 0), c(6, 0), c(7, 0), c(8, 0)) > wheel, '6 高同花顺应高于 5 高顺子');
  assert(PK.evaluate5(c(4, 0), c(5, 1), c(6, 2), c(7, 3), c(8, 0)) > wheel, '6 高顺子应高于 5 高顺子');
  const trips = PK.evaluate5(c(3, 0), c(3, 1), c(3, 2), c(4, 3), c(8, 0));      // 5 5 5 6 T：点数跨度为 4 但不是顺子
  assert((trips >>> 20) === 3, '5 5 5 6 T 跨度为 4 也只是三条');
}

// ---- 4. 七张牌：与"21 种组合取最大"的参考对比，并验证最佳五张 ----
const buf = new Array(7);
let bad7 = 0;
for (let i = 0; i < 60000; i++) {
  const deck = rng.shuffle(Array.from(PK.makeDeck()));
  const cards = deck.slice(0, 7);
  const ev = PK.evaluate7(cards);
  let best = null;
  for (let x = 0; x < 7; x++) for (let y = x + 1; y < 7; y++) {
    const five = cards.filter((_, k) => k !== x && k !== y);
    const key = refEval5(five).join();
    if (best === null || key > best) best = key;   // 字符串比较不可靠，仅用于存在性；下面用数值比较
  }
  // 数值比较：把参考结果编码成与被测相同的整数
  let refBest = -1;
  for (let x = 0; x < 7; x++) for (let y = x + 1; y < 7; y++) {
    const five = cards.filter((_, k) => k !== x && k !== y);
    refBest = Math.max(refBest, PK.evaluate5(five[0], five[1], five[2], five[3], five[4]));
  }
  if (ev.score !== refBest) bad7++;
  const again = PK.evaluate5(ev.best[0], ev.best[1], ev.best[2], ev.best[3], ev.best[4]);
  if (again !== ev.score) bad7++;
  if (ev.bestIdx.some((k) => k < 0 || k > 6) || new Set(ev.bestIdx).size !== 5) bad7++;
  if (PK.score7(cards) !== ev.score) bad7++;
  if (PK.evaluateScore && false) bad7++;
  void best;
}
assert(bad7 === 0, `七张评估异常 ${bad7} 次`);

// ---- 5. 性能 ----
{
  const deck = rng.shuffle(Array.from(PK.makeDeck()));
  for (let k = 0; k < 7; k++) buf[k] = deck[k];
  const N = 200000;
  const t = Date.now();
  let acc = 0;
  for (let i = 0; i < N; i++) { buf[0] = i & 51; acc += PK.score7(buf); }
  const us = (Date.now() - t) * 1000 / N;
  console.log('  score7 平均 ' + us.toFixed(2) + ' 微秒/次');
  assert(us < 40, 'score7 过慢');
  void acc;
}

finish('牌型判定 evaluate5 / evaluate7');
