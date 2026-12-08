'use strict';
// 30_ai.js —— AI 决策模型：蒙特卡洛手牌强度 + 位置权重 + 性格参数 + 受控诈唬
//
// 决策是"手牌胜率 / 底池赔率 / 位置 / 性格"的确定性函数，随机数只用于混合策略的频率与下注量的微调，
// 因此不是随机下注：同一局面、同一手牌，强牌永远更激进，弱牌永远更保守。
(function (PK) {
  // aggression 越高越爱下注/加注；looseness 越高入池范围越宽；bluff 为诈唬基础概率；trap 为强牌慢打概率
  PK.AI_PROFILES = [
    { name: '老周', title: '紧凶', note: '入池挑牌，价值牌愿意打大。', aggression: 0.72, looseness: 0.35, bluff: 0.16, trap: 0.22, think: [550, 950] },
    { name: '露娜', title: '松凶', note: '入池范围宽，喜欢用位置施压。', aggression: 0.78, looseness: 0.76, bluff: 0.36, trap: 0.08, think: [400, 750] },
    { name: '石头', title: '稳健', note: '控制底池，面对多家时尤其谨慎。', aggression: 0.30, looseness: 0.45, bluff: 0.06, trap: 0.35, think: [550, 1000] },
    { name: '阿雨', title: '看牌谨慎', note: '便宜时愿意看牌，压力大时更常弃牌。', aggression: 0.25, looseness: 0.81, bluff: 0.09, trap: 0.14, pressure: 0.13, think: [450, 900] },
    { name: '钟表匠', title: '小注施压', note: '早期下注较小，河牌愿意突然放大。', aggression: 0.63, looseness: 0.54, bluff: 0.26, trap: 0.17, size: 0.63, riverSize: 1.24, think: [600, 1000] },
    { name: '小满', title: '松跟', note: '常跟着看下一张牌，主动加注较少。', aggression: 0.12, looseness: 0.93, bluff: 0.04, trap: 0.26, pressure: -0.07, think: [420, 800] },
    { name: '许灯', title: '擅长诱导', note: '多数时候控池，拿强牌时常留给别人下注。', aggression: 0.39, looseness: 0.40, bluff: 0.14, trap: 0.69, think: [560, 1050] },
  ];

  const used = new Uint8Array(52);
  const rest = new Uint8Array(52);
  const seven = new Int16Array(7);

  /**
   * 蒙特卡洛胜率：以 hole + board 为已知，随机补全 nOpp 个对手的底牌与剩余公共牌，
   * 返回（赢的概率 + 平分底池的折算），取值 0..1。
   */
  PK.estimateEquity = function (hole, board, nOpp, sims, rand) {
    used.fill(0);
    used[hole[0]] = 1;
    used[hole[1]] = 1;
    for (let i = 0; i < board.length; i++) used[board[i]] = 1;
    let m = 0;
    for (let c = 0; c < 52; c++) if (!used[c]) rest[m++] = c;
    const nb = board.length;
    const need = 5 - nb;
    const k = nOpp * 2 + need;
    const rnd = typeof rand === 'function' ? rand : Math.random;
    let win = 0;
    for (let s = 0; s < sims; s++) {
      for (let i = 0; i < k; i++) {                     // 部分 Fisher-Yates：只洗前 k 张
        const j = i + Math.floor(rnd() * (m - i));
        const t = rest[i];
        rest[i] = rest[j];
        rest[j] = t;
      }
      seven[0] = hole[0];
      seven[1] = hole[1];
      for (let i = 0; i < nb; i++) seven[2 + i] = board[i];
      for (let i = 0; i < need; i++) seven[2 + nb + i] = rest[nOpp * 2 + i];
      const hs = PK.score7(seven);
      let best = true;
      let ties = 1;
      for (let o = 0; o < nOpp; o++) {
        seven[0] = rest[o * 2];
        seven[1] = rest[o * 2 + 1];
        const os = PK.score7(seven);
        if (os > hs) {
          best = false;
          break;
        }
        if (os === hs) ties++;
      }
      if (best) win += 1 / ties;
    }
    return win / sims;
  };

  /**
   * AI 决策。返回 { type: 'fold'|'check'|'call'|'raise'|'allin', raiseTo?, reason, equity }。
   * rng 可传函数或带 next() 的对象；opts: { profile, sims }。
   */
  PK.aiDecide = function (engine, seat, rng, opts) {
    opts = opts || {};
    const p = engine.players[seat];
    const legal = engine.legalActions(seat);
    if (!legal.canAct) throw new Error('座位 ' + seat + ' 还没轮到行动');
    const profile = opts.profile || PK.AI_PROFILES[seat % PK.AI_PROFILES.length];
    const sims = opts.sims || 240;
    const rand = typeof rng === 'function' ? rng : rng.next.bind(rng);
    const toCall = legal.toCall;
    const pot = engine.pot();
    const bb = engine.blinds.bb;
    const inHand = engine.inHand();
    const opponents = Math.max(1, inHand.length - 1);
    const preflop = engine.street === 'preflop';
    // 位置权重：按"本轮真实行动顺序"数出在自己之前还能行动的玩家数。
    // 翻牌前第一个行动的是大盲下家，翻牌后是按钮下家；0 = 最先行动，1 = 最后行动。
    let ableCount = 0;
    let myIdx = -1;
    for (let k = engine.nextSeat(preflop ? engine.bbSeat : engine.button), steps = 0; steps < engine.n; k = engine.nextSeat(k), steps++) {
      const q = engine.players[k];
      if (q.out || q.folded || q.allIn) continue;
      if (k === seat) myIdx = ableCount;
      ableCount++;
    }
    const posW = ableCount > 1 ? myIdx / (ableCount - 1) : 0.5;
    const aggr = profile.aggression;
    const loose = profile.looseness;
    const commit = toCall / (p.stack + toCall);                         // 跟注要投入的手中筹码比例
    const r = rand();
    const r2 = rand();
    const round100 = (v) => Math.round(v / 100) * 100;
    const clampRaise = (to) => {
      let v = Math.max(round100(to), legal.minRaiseTo);
      if (v > legal.maxRaiseTo) v = legal.maxRaiseTo;
      return v;
    };
    const finish = (type, raiseTo, reason, equity) => (type === 'raise' || type === 'allin'
      ? { type: raiseTo >= legal.maxRaiseTo ? 'allin' : 'raise', raiseTo, reason, equity }
      : { type, reason, equity });

    // 对 N 个对手的胜率（多人底池用）
    const eq = PK.estimateEquity(p.hole, engine.board, opponents, sims, rand);

    if (preflop) {
      // 单挑胜率：衡量起手牌档次的稳定尺子，不随人数稀释
      const pf = PK.estimateEquity(p.hole, [], 1, sims >> 1, rand);
      const potOdds = toCall > 0 ? toCall / (pot + toCall) : 0;
      if (engine.currentBet <= bb) {
        // 还没人加注：按位置决定开局范围，位置越靠后、性格越松，范围越宽
        const openThresh = 0.565 - posW * 0.075 - loose * 0.05;
        if (pf >= openThresh && legal.raise) {
          const to = clampRaise(bb * (2.4 + 1.4 * aggr + 0.5 * r2));
          return finish('raise', to, 'open', pf);
        }
        if (toCall === 0) {
          // 大盲位面对别人的跟注：好牌加注隔离，差牌免费看翻牌
          if (pf >= openThresh + 0.02 && legal.raise && r < 0.5 + aggr * 0.5) {
            return finish('raise', clampRaise(bb * (3 + aggr + r2)), 'isolate', pf);
          }
          return finish('check', undefined, 'check', pf);
        }
        const limpThresh = openThresh - 0.05 - loose * 0.05;
        if (pf >= limpThresh && eq >= potOdds - 0.10 && (pf >= limpThresh + 0.04 || r < 0.45 + loose * 0.4)) {
          return finish('call', undefined, 'call', pf);
        }
        return finish('fold', undefined, 'fold', pf);
      }
      // 面对加注
      const raiseBB = engine.currentBet / bb;
      const threeBet = 0.665 - aggr * 0.03 - (posW > 0.5 ? 0.015 : 0) + (raiseBB - 3) * 0.006;
      if (pf >= threeBet && legal.raise) {
        const to = clampRaise(engine.currentBet * (2.6 + 0.7 * r2));
        return finish('raise', to, '3bet', pf);
      }
      let callNeed = 0.50 + (raiseBB - 3) * 0.012 - loose * 0.035 + commit * (0.30 + (profile.pressure || 0));
      if (commit > 0.35) callNeed = Math.max(callNeed, 0.60);
      if (pf >= callNeed && eq >= potOdds - 0.10) return finish('call', undefined, 'call', pf);
      return finish('fold', undefined, 'fold', pf);
    }

    // ---- 翻牌后 ----
    if (toCall <= 0) {
      const river = engine.street === 'river';
      const size = (river ? profile.riverSize : profile.size) || 1;
      const valueThresh = 0.60 - aggr * 0.06 + (opponents - 1) * 0.05;
      if (eq >= valueThresh && legal.raise) {
        if (eq > 0.87 && r < profile.trap && opponents === 1) return finish('check', undefined, 'trap', eq);
        const to = clampRaise(pot * size * (0.50 + 0.40 * aggr + 0.25 * (r2 - 0.5)));
        return finish('raise', to, 'value', eq);
      }
      // 诈唬：弱牌、对手少、位置靠后时以小概率主动下注
      const bluffChance = profile.bluff * (river ? 1.25 : 0.75)
        * (opponents === 1 ? 1 : opponents === 2 ? 0.45 : 0.1) * (0.5 + posW);
      if (eq < 0.42 && legal.raise && r < bluffChance) {
        return finish('raise', clampRaise(pot * size * (0.55 + 0.25 * r2)), 'bluff', eq);
      }
      if (eq >= 0.42 && eq < valueThresh && legal.raise && opponents === 1 && r < 0.12 + 0.18 * aggr) {
        return finish('raise', clampRaise(pot * 0.33), 'probe', eq);
      }
      return finish('check', undefined, 'check', eq);
    }
    const potOdds = toCall / (pot + toCall);
    const raiseThresh = 0.71 - aggr * 0.07 + (opponents - 1) * 0.05;
    if (eq >= raiseThresh && legal.raise) {
      if (eq > 0.90 && r < profile.trap && commit < 0.25) return finish('call', undefined, 'trap', eq);
      const to = clampRaise(engine.currentBet + (pot + toCall) * (0.55 + 0.45 * aggr * (0.7 + 0.6 * r2)));
      return finish('raise', to, 'raise', eq);
    }
    const margin = 0.02 + (1 - loose) * 0.06 + commit * (0.25 + (profile.pressure || 0)) + (opponents - 1) * 0.02;
    if (eq >= potOdds + margin) {
      if (legal.raise && eq >= 0.60 && commit < 0.2 && r < 0.10 + 0.15 * aggr) {
        return finish('raise', clampRaise(engine.currentBet + (pot + toCall) * 0.7), 'thin-raise', eq);
      }
      return finish('call', undefined, 'call', eq);
    }
    // 诈唬加注：单挑、位置靠后、投入不大
    if (legal.raise && opponents === 1 && posW >= 0.5 && commit < 0.12 && potOdds < 0.2 && r < profile.bluff * 0.6) {
      return finish('raise', clampRaise(engine.currentBet + (pot + toCall) * 0.85), 'bluff-raise', eq);
    }
    if (potOdds < 0.11 && eq > 0.25) return finish('call', undefined, 'cheap', eq);
    return finish('fold', undefined, 'fold', eq);
  };
})(globalThis.PK);
