'use strict';
// 10_eval.js —— 牌型判定：5 张评分（压成可直接比较的整数）+ 7 张取最佳 5 张
(function (PK) {
  // 牌的编码：rank * 4 + suit，rank 0..12 对应 2..A。
  // 评分布局：[类别 4 bit][决胜点数 ×5，各 4 bit]，整数越大牌越大。
  const CAT = { HIGH: 0, PAIR: 1, TWO_PAIR: 2, TRIPS: 3, STRAIGHT: 4, FLUSH: 5, FULL: 6, QUADS: 7, SF: 8 };

  // 从 7 张里去掉 2 张的 21 种组合，每组保留的 5 个下标
  const KEEP5 = new Uint8Array(21 * 5);
  (function () {
    let k = 0;
    for (let i = 0; i < 7; i++) {
      for (let j = i + 1; j < 7; j++) {
        let t = 0;
        for (let c = 0; c < 7; c++) if (c !== i && c !== j) KEEP5[k * 5 + t++] = c;
        k++;
      }
    }
  })();

  const cnt = new Int8Array(13);
  const rs = new Int8Array(5);     // 降序点数
  const ks = new Int8Array(3);     // 踢脚

  PK.evaluate5 = function (a, b, c, d, e) {
    cnt.fill(0);
    let r0 = a >> 2, r1 = b >> 2, r2 = c >> 2, r3 = d >> 2, r4 = e >> 2;
    cnt[r0]++; cnt[r1]++; cnt[r2]++; cnt[r3]++; cnt[r4]++;
    const flush = (((a ^ b) | (a ^ c) | (a ^ d) | (a ^ e)) & 3) === 0;
    // 5 个点数降序（插入排序）
    let t;
    if (r1 > r0) { t = r0; r0 = r1; r1 = t; }
    if (r2 > r1) { t = r1; r1 = r2; r2 = t; if (r1 > r0) { t = r0; r0 = r1; r1 = t; } }
    if (r3 > r2) { t = r2; r2 = r3; r3 = t; if (r2 > r1) { t = r1; r1 = r2; r2 = t; if (r1 > r0) { t = r0; r0 = r1; r1 = t; } } }
    if (r4 > r3) {
      t = r3; r3 = r4; r4 = t;
      if (r3 > r2) { t = r2; r2 = r3; r3 = t; if (r2 > r1) { t = r1; r1 = r2; r2 = t; if (r1 > r0) { t = r0; r0 = r1; r1 = t; } } }
    }
    rs[0] = r0; rs[1] = r1; rs[2] = r2; rs[3] = r3; rs[4] = r4;
    let trips = -1, pairHi = -1, pairLo = -1, quad = -1;
    for (let r = 12; r >= 0; r--) {
      const n = cnt[r];
      if (n === 4) quad = r;
      else if (n === 3) trips = r;
      else if (n === 2) { if (pairHi < 0) pairHi = r; else pairLo = r; }
    }
    if (quad >= 0) {
      let kicker = -1;
      for (let k = 0; k < 5; k++) {
        if (rs[k] !== quad) {
          kicker = rs[k];
          break;
        }
      }
      return (CAT.QUADS << 20) | (quad << 16) | (kicker << 12);
    }
    if (trips >= 0 && pairHi >= 0) return (CAT.FULL << 20) | (trips << 16) | (pairHi << 12);

    let straightHigh = -1;
    if (trips < 0 && pairHi < 0) {                      // 五张点数互不相同才可能是顺子
      if (r0 - r4 === 4) straightHigh = r0;
      else if (r0 === 12 && r1 === 3 && r2 === 2 && r3 === 1 && r4 === 0) straightHigh = 3;   // A-2-3-4-5
    }
    if (flush && straightHigh >= 0) return (CAT.SF << 20) | (straightHigh << 16);
    if (flush) return (CAT.FLUSH << 20) | (r0 << 16) | (r1 << 12) | (r2 << 8) | (r3 << 4) | r4;
    if (straightHigh >= 0) return (CAT.STRAIGHT << 20) | (straightHigh << 16);
    // 取跳过 exclude 点数后的前 need 个踢脚（已降序）
    let need = 0, ex1 = -1, ex2 = -1;
    if (trips >= 0) { need = 2; ex1 = trips; }
    else if (pairLo >= 0) { need = 1; ex1 = pairHi; ex2 = pairLo; }
    else if (pairHi >= 0) { need = 3; ex1 = pairHi; }
    else return (CAT.HIGH << 20) | (r0 << 16) | (r1 << 12) | (r2 << 8) | (r3 << 4) | r4;
    let found = 0;
    for (let k = 0; k < 5 && found < need; k++) {
      const rk = rs[k];
      if (rk !== ex1 && rk !== ex2) ks[found++] = rk;
    }
    if (trips >= 0) return (CAT.TRIPS << 20) | (trips << 16) | (ks[0] << 12) | (ks[1] << 8);
    if (pairLo >= 0) return (CAT.TWO_PAIR << 20) | (pairHi << 16) | (pairLo << 12) | (ks[0] << 8);
    return (CAT.PAIR << 20) | (pairHi << 16) | (ks[0] << 12) | (ks[1] << 8) | (ks[2] << 4);
  };

  // 7 张的最佳评分（只要分数，供蒙特卡洛快速调用；cards 为长度 7 的类数组）
  PK.score7 = function (cards) {
    let best = -1;
    for (let k = 0; k < 21; k++) {
      const o = k * 5;
      const s = PK.evaluate5(cards[KEEP5[o]], cards[KEEP5[o + 1]], cards[KEEP5[o + 2]], cards[KEEP5[o + 3]], cards[KEEP5[o + 4]]);
      if (s > best) best = s;
    }
    return best;
  };

  // 10 种牌型名称（下标即种类编号）：皇家同花顺单列
  PK.HAND_KINDS = ['高牌', '一对', '两对', '三条', '顺子', '同花', '葫芦', '四条', '同花顺', '皇家同花顺'];
  PK.handKindIndex = (score) => {
    const cat = score >>> 20;
    return cat === CAT.SF && ((score >> 16) & 15) === 12 ? 9 : cat;
  };
  PK.handName = (score) => PK.HAND_KINDS[PK.handKindIndex(score)];
  PK.handRanks = (score) => [(score >> 16) & 15, (score >> 12) & 15, (score >> 8) & 15, (score >> 4) & 15, score & 15];

  /**
   * 7 张牌（2 张底牌 + 5 张公共牌）的完整评估。
   * 返回 { score, kind, name, best: 最佳 5 张（来自传入的牌）, bestIdx: 这 5 张在传入数组中的下标 }
   */
  PK.evaluate7 = function (cards) {
    let best = -1, bestK = 0;
    for (let k = 0; k < 21; k++) {
      const o = k * 5;
      const s = PK.evaluate5(cards[KEEP5[o]], cards[KEEP5[o + 1]], cards[KEEP5[o + 2]], cards[KEEP5[o + 3]], cards[KEEP5[o + 4]]);
      if (s > best) { best = s; bestK = k; }
    }
    const bestIdx = [KEEP5[bestK * 5], KEEP5[bestK * 5 + 1], KEEP5[bestK * 5 + 2], KEEP5[bestK * 5 + 3], KEEP5[bestK * 5 + 4]];
    return { score: best, kind: PK.handKindIndex(best), name: PK.handName(best), best: bestIdx.map((i) => cards[i]), bestIdx };
  };

  PK.evaluateScore = CAT;

  /** 5~7 张牌里的最佳牌型名称（用于 HUD 显示"当前成牌"）；不足 5 张返回空串。 */
  PK.handLabel = function (cards) {
    const n = cards.length;
    if (n === 5) return PK.handName(PK.evaluate5(cards[0], cards[1], cards[2], cards[3], cards[4]));
    if (n === 6) {
      let best = -1;
      for (let drop = 0; drop < 6; drop++) {
        const five = [];
        for (let k = 0; k < 6; k++) if (k !== drop) five.push(cards[k]);
        const s = PK.evaluate5(five[0], five[1], five[2], five[3], five[4]);
        if (s > best) best = s;
      }
      return PK.handName(best);
    }
    if (n === 7) return PK.handName(PK.score7(cards));
    return '';
  };
})(globalThis.PK);
