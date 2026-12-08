'use strict';
// 00_core.js —— 命名空间 / 常量 / 工具 / 随机数（纯逻辑，无 DOM 依赖，可在 Node 中测试）
const PK = globalThis.PK || (globalThis.PK = {});

PK.START_STACK = 10000;
PK.BLINDS = { sb: 100, bb: 200 };
PK.DENOMS = [25, 100, 500, 1000];                     // 面值从小到大
PK.DENOM_COLORS = { 25: '#e5484d', 100: '#3d6fe0', 500: '#2b2b33', 1000: '#e2a52b' };
// 10000 起始筹码的实物构成：16×25 + 16×100 + 8×500 + 4×1000 = 400 + 1600 + 4000 + 4000
PK.STACK_BREAKDOWN = [[25, 16], [100, 16], [500, 8], [1000, 4]];

PK.RANK_CHARS = '23456789TJQKA';
PK.SUIT_CHARS = 'shdc';                               // 花色编码 0..3
PK.SUIT_NAMES = ['黑桃', '红心', '方块', '梅花'];
PK.SUIT_SYMBOLS = ['♠', '♥', '♦', '♣'];

PK.cardRank = (c) => c >> 2;
PK.cardSuit = (c) => c & 3;
PK.cardStr = (c) => PK.RANK_CHARS[c >> 2] + PK.SUIT_CHARS[c & 3];
PK.cardsStr = (cards) => Array.from(cards, PK.cardStr).join(' ');
PK.makeDeck = () => {
  const d = new Uint8Array(52);
  for (let i = 0; i < 52; i++) d[i] = i;
  return d;
};

PK.clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** 把一个金额按面值从大到小分解成 [[面值, 枚数], ...]（金额必须是 25 的整数倍）。 */
PK.breakdown = (amount) => {
  if (amount % 25 !== 0 || amount < 0) throw new Error('金额不是 25 的整数倍: ' + amount);
  let rem = amount;
  const out = [];
  for (let i = PK.DENOMS.length - 1; i >= 0 && rem > 0; i--) {
    const d = PK.DENOMS[i];
    const n = Math.floor(rem / d);
    if (n > 0) out.push([d, n]);
    rem -= n * d;
  }
  return out;
};
PK.lerp = (a, b, t) => a + (b - a) * t;
PK.easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
PK.shoveProgress = (t) => t * t * t * (t * (6 * t - 15) + 10);
PK.easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
PK.easeOutBack = (t) => {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
PK.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
PK.formatNum = (n) => Math.round(n).toLocaleString('en-US');

// mulberry32：可复现的种子随机数（回放时用同一副牌）
PK.mulberry32 = function (seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

PK.RNG = class {
  constructor(seed) {
    this.next = PK.mulberry32(seed >>> 0);
  }
  float() { return this.next(); }
  int(n) { return Math.floor(this.next() * n); }
  pick(arr) { return arr[this.int(arr.length)]; }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
    return arr;
  }
};
PK.randomSeed = () => (Math.random() * 4294967296) >>> 0;
