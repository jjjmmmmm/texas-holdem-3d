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

  function bestScore(cards) {
    if (cards.length === 7) return PK.score7(cards);
    if (cards.length === 5) return PK.evaluate5(...cards);
    let best = 0;
    for (let i = 0; i < cards.length; i++) best = Math.max(best, PK.evaluate5(...cards.filter((_, index) => index !== i)));
    return best;
  }

  function draws(hole, board, outsSet) {
    if (board.length < 3 || board.length === 5) return [];
    const cards = hole.concat(board);
    const suitCounts = [0, 0, 0, 0];
    for (const card of cards) suitCounts[PK.cardSuit(card)]++;
    const flush = hole.some((c) => suitCounts[PK.cardSuit(c)] === 4);
    if (outsSet && flush) for (let c=0;c<52;c++) {
      if (suitCounts[PK.cardSuit(c)] === 4 && !cards.includes(c)) outsSet.add(c);
    }
    const ranks = new Set(cards.map(PK.cardRank));
    const boardRanks = new Set(board.map(PK.cardRank));
    if (ranks.has(12)) ranks.add(-1);
    if (boardRanks.has(12)) boardRanks.add(-1);
    const outs = new Set();
    for (let low = -1; low <= 8; low++) {
      const straight = [low, low + 1, low + 2, low + 3, low + 4];
      const missing = straight.filter((rank) => !ranks.has(rank));
      if (!missing.length) return flush ? ['同花听牌'] : [];
      if (missing.length === 1 && straight.some((rank) => ranks.has(rank) && !boardRanks.has(rank))) outs.add(missing[0] === -1 ? 12 : missing[0]);
    }
    if (outsSet) for (const rank of outs) for (let s=0;s<4;s++) outsSet.add(4*rank+s);
    const openEnded = outs.size >= 2 && [...outs].some((low) =>
      (low === 12 && outs.has(4) && [0, 1, 2, 3].every((rank) => ranks.has(rank))) ||
      (outs.has(low + 5) && [1, 2, 3, 4].every((k) => ranks.has(low + k))));
    return [flush && '同花听牌', outs.size >= 2 ? (openEnded ? '两头顺听牌' : '双卡顺听牌') : outs.size === 1 && '卡顺听牌'].filter(Boolean);
  }

  // 权重只随公开下注改变。任何合法组合仍可能出现。
  PK.describeHolding = function (hole, board) {
    const [a,b] = hole, pair = (a>>2) === (b>>2);
    const suited = (a&3) === (b&3);
    const score = board.length ? bestScore(hole.concat(board)) : 0;
    const kind = score >>> 20, rank = (score >> 16) & 15;
    let made = board.length ? PK.handName(score) : pair ? '口袋对子' :
      suited ? (Math.abs((a>>2)-(b>>2)) === 1 ? '同花连张' : '同花起手牌') : '不同花起手牌';
    if (kind === 1) {
      const ranks = [...new Set(board.map(PK.cardRank))].sort((a,b) => b-a);
      made = pair ? (rank > ranks[0] ? '超对' : '口袋对子') :
        !hole.some(c => (c>>2) === rank) ? '公对' :
        rank === ranks[0] ? '顶对' : rank === ranks[1] ? '第二对' : '小对';
    }
    if (board.length === 5 && score === PK.evaluate5(...board)) made = '公共牌成' + made;
    const outs = new Set();
    const listening = kind >= 5 ? [] : draws(hole,board,outs);
    const faces = rank => PK.RANK_CHARS[rank].replace('T','10');
    const kicker = kind === 1 && !pair && hole.some(c => (c >> 2) === rank)
      ? faces(hole.find(c => (c >> 2) !== rank) >> 2) : '';
    return { kind, made, draws:listening, outs:outs.size, kicker };
  };

  const aggressive = a => a.kind === 'bet' || a.kind === 'raise';

  // Only complete hands are counted. A fresh table has no player history.
  PK.updateReads = function (engine) {
    const reads = engine.publicReads ||= engine.players.map(() => ({hands:0,opens:0,voluntary:0,post:0,bets:0}));
    for (const seat of engine.order) {
      const row = reads[seat], actions = engine.publicActions.filter(a => a.seat === seat);
      row.hands++;
      row.opens += Number(actions.some(a => !a.boardCount && aggressive(a)));
      row.voluntary += Number(actions.some(a => !a.boardCount && (aggressive(a) || a.kind === 'call')));
      for (const a of actions) if (a.boardCount) {
        row.post++;
        if (aggressive(a)) row.bets++;
      }
    }
  };

  // Snapshot shared by coaching, replays and bots. Only our own cards and public information.
  PK.readDecision = function (engine, seat) {
    const p = engine.players[seat], legal = engine.legalActions(seat);
    const cap = p.totalBet + (legal.callAmount || 0);
    const others = engine.inHand().filter(q => q.id !== seat);
    const live = others.filter(q => !q.allIn);
    const history = engine.publicActions;
    const current = history.filter(a => a.street === engine.street);
    const raises = current.filter(aggressive);
    const bet = raises.at(-1);
    const order = engine.order;
    const position = seat === engine.button ? '按钮位' : seat === engine.bbSeat ? '大盲位' :
      seat === engine.sbSeat ? '小盲位' : order.indexOf(seat) === order.length - 2 ? '关煞位' :
        order.indexOf(seat) === 2 ? '枪口位' : '中位';
    const behind = live.filter(q => !q.acted || q.streetBet < engine.currentBet).length;
    const last = live.every(q => order.indexOf(seat) > order.indexOf(q.id));
    const previous = history.filter(a => a.street !== engine.street && aggressive(a)).at(-1);
    const depths = {};
    const bySeat = engine.players.map(() => []);
    for (const a of history) {
      if (aggressive(a)) depths[a.street] = (depths[a.street] || 0) + 1;
      const record = engine.publicReads?.[a.seat];
      // Shrink small samples towards neutral. No access to opponent profile IDs.
      const tendency = record && record.hands >= 6 ? PK.clamp(a.boardCount ?
        (record.bets+4)/(record.post+14)*3.5 :
        aggressive(a) ? (record.opens+3)/(record.hands+16)*5.3 :
          (record.voluntary+5)/(record.hands+16)*3.2, .65, 1.6) : 1;
      bySeat[a.seat].push({ ...a, tendency, depth: depths[a.street] || 0,
        steal: a.seat === engine.button || a.seat === engine.sbSeat });
    }
    const lines = others.map(q => bySeat[q.id]);
    const layers = [];
    // At an all-in, a short stack can only take the lower layer. Treat its share
    // separately from the remaining chips contested by deeper players.
    const investments = engine.players.map(q => Math.min(cap, q.id === seat ? cap : q.totalBet));
    if (others.some(q => q.allIn && q.totalBet < cap)) {
      let floor = 0;
      for (const level of [...new Set(investments)].sort((a,b) => a-b)) {
        if (!level) continue;
        const amount = (level-floor) * investments.filter(x => x>=level).length;
        layers.push({amount, eligible:others.map(q => q.totalBet>=level || !q.allIn)});
        floor = level;
      }
    }
    return {
      board: engine.board.slice(), hole: p.hole.slice(), street: engine.street,
      pot: engine.pot(), toCall: legal.callAmount || 0, bb: engine.blinds.bb,
      contestable: engine.players.reduce((sum, q) => sum + Math.min(cap, q.totalBet), 0),
      opponents: others.length, legal, stack: p.stack, streetBet: p.streetBet, currentBet: engine.currentBet,
      position, last, behind, dealt: order.length, responders: live.length,
      limpers: current.filter(a => a.kind === 'call' && !raises.length).length,
      initiative: previous?.seat === seat, checked: current.some(a => a.kind === 'check' && a.seat !== seat),
      bet: bet && { ...bet, name: engine.players[bet.seat].name, own: bet.seat === seat, raises: raises.length,
        barrels: new Set(history.filter(a => a.seat === bet.seat && aggressive(a) && a.boardCount).map(a => a.street)).size },
      layers, lines, ranges: lines.map(line => line.findLast(aggressive) || null),
    };
  };

  // Relative ordering of starting hands, expressed as approximate share of combos.
  // Position and the price of entry determine how far down the list to play.
  const tiers = new Map();
  for (const [cutoff, names] of [
    [1, 'AA KK'], [2, 'QQ AKs'], [3.5, 'JJ AKo'], [5, 'TT AQs AJs KQs'],
    [7, '99 AQo ATs KJs QJs'], [10, '88 AJo KQo KTs QTs JTs'],
    [13, '77 ATo A9s A8s KJo A5s T9s'], [16, '66 A7s A6s A4s K9s QJo J9s 98s'],
    [20, '55 A3s A2s KTo QTo Q9s T8s 87s 76s K8s'],
    [24, '44 33 22 K7s K6s A9o JTo 97s 65s 86s 54s'],
    [29, 'A8o A7o K5s K4s Q8s J8s 75s 64s T9o K9o'],
    [35, 'A6o A5o A4o K3s K2s Q7s Q6s T7s 96s 98o J9o Q9o'],
    [43, 'A3o A2o Q5s Q4s Q3s Q2s J7s 85s 74s 53s 43s K8o J8o 87o T8o'],
  ]) for (const name of names.split(' ')) tiers.set(name, cutoff / 100);
  function start(a,b) {
    const hi = Math.max(a >> 2,b >> 2), lo = Math.min(a >> 2,b >> 2);
    const suit = (a & 3) === (b & 3);
    const name = PK.RANK_CHARS[hi]+PK.RANK_CHARS[lo]+(hi === lo ? '' : suit ? 's' : 'o');
    return tiers.get(name) || Math.max(.45, 1.13-.043*hi-.026*lo-(suit ? .19 : 0));
  }
  const combos = [];
  for (let a=0; a<52; ++a) for (let b=0; b<a; ++b) combos.push({a,b,tier:start(a,b)});

  // Likelihood of each public action, using only the board exposed AT that point.
  // Temper old evidence so an early bet need not mean a strong hand on the river.
  function likelihood(pair, line, board, bb) {
    let weight = 1;
    for (const a of line) {
      if (a.kind === 'check') continue;
      const attacking = aggressive(a);
      const size = (a.amount || 0) / Math.max(1, a.potBefore);
      if (!a.boardCount) {
        const deep = (a.raiseTo || a.amount) / bb;
        const width = attacking ? (a.depth >= 3 ? .028 : a.depth === 2 ? .067 : a.steal ? .48 : .22) :
          (a.depth >= 2 ? .085 : a.depth ? .28 : .47);
        const range = Math.min(width*(a.tendency || 1), deep > 15 ? .047 : deep > 6 ? .125 : 1);
        const mass = 1 / (1 + (pair.tier / range) ** 3);
        weight *= .024 + mass * (!attacking && pair.tier <= .05 ? .28 : 1);
        continue;
      }
      const revealed = board.slice(0,a.boardCount);
      const cards = [pair.a,pair.b,...revealed];
      const score = bestScore(cards), kind = score >>> 20;
      const top = Math.max(...revealed.map(PK.cardRank));
      let value = [.04,.47,.78,.89,.95,.97,1,1,1][kind];
      const rank = (score >> 16) & 15;
      if (kind === 1) value = rank >= top ? .67 : .36;
      if (kind < 4 && revealed.filter(c => (c >> 2) === rank).length > 1) value *= .63;
      if (revealed.length === 5 && score === PK.evaluate5(...revealed)) value = .06;
      if (revealed.length < 5 && kind < 2) {
        const draw = draws([pair.a,pair.b],revealed);
        if (draw.length) value = Math.max(value, draw[0] === '卡顺听牌' ? .34 : .56);
      }
      const pressure = Math.min(1,size*.72 + (a.depth > 1 ? .32 : 0) + (a.allIn ? .2 : 0));
      const chance = attacking ? .065 + (1-pressure)*.16 + value ** (1.6+pressure*3.4) * (1+pressure*3) :
        .07 + value * (value > .85 ? .64 : 1);
      weight *= chance ** ((a.boardCount === board.length ? 1 : .52) / (a.tendency || 1));
    }
    return weight;
  }

  function rangeEquity(d, sims, rand) {
    const {hole, board, opponents} = d;
    const lines = Array.from({length:opponents}, (_,i) => d.lines?.[i] || (d.ranges?.[i] ? [d.ranges[i]] : []));
    const exact = board.length === 5 && opponents === 1;
    const layered = d.layers?.length && opponents > 1;
    if (!layered && !exact && lines.every(line => line.every(a => a.kind === 'check')))
      return PK.estimateEquity(hole,board,opponents,sims,rand);
    const dead = new Uint8Array(52);
    for (const c of hole.concat(board)) dead[c] = 1;
    const available = combos.filter(p => !dead[p.a] && !dead[p.b]);
    const hero = exact ? PK.score7(hole.concat(board)) : 0;
    let sum = 0;
    const distributions = lines.map(line => {
      let total = 0;
      const cumulative = new Float64Array(available.length);
      for (let i=0;i<available.length;i++) {
        const pair = available[i], w = likelihood(pair,line,board,d.bb || 200);
        cumulative[i] = total += w;
        if (exact) {
          const other = PK.score7([pair.a,pair.b,...board]);
          sum += w * (hero > other ? 1 : hero === other ? .5 : 0);
        }
      }
      return { total, cumulative };
    });
    if (exact) return sum/distributions[0].total;
    const hands = new Array(opponents);
    const scores = new Int32Array(opponents);
    const runout = [hole[0],hole[1],...board];
    for (let s=0; s<sims; ++s) {
      used.set(dead);
      for (let i=0; i<opponents; i++) {
        const { cumulative, total } = distributions[i];
        let pair;
        let attempts = 0;
        do {
          const t = rand()*total;
          let lo=0, hi=available.length-1;
          while (lo<hi) {
            const mid = (lo+hi) >>> 1;
            if (cumulative[mid] <= t) lo=mid+1;
            else hi=mid;
          }
          pair = available[lo];
          if (++attempts === 48) {
            pair = available.find(p => !used[p.a] && !used[p.b]);
            break;
          }
        } while (used[pair.a] || used[pair.b]);
        hands[i] = pair;
        used[pair.a] = used[pair.b] = 1;
      }
      for (let i=board.length+2;i<7;i++) {
        let c;
        let attempts = 0;
        do {
          c = Math.floor(rand()*52);
          if (++attempts === 48) { c = used.indexOf(0); break; }
        } while (used[c]);
        used[c] = 1;
        runout[i] = c;
      }
      runout[0] = hole[0]; runout[1] = hole[1];
      const ourScore = PK.score7(runout);
      if (layered) {
        hands.forEach((pair,i) => {
          runout[0] = pair.a; runout[1] = pair.b;
          scores[i] = PK.score7(runout);
        });
        for (const layer of d.layers) {
          let ties = 1;
          for (let i=0;i<opponents;i++) if (layer.eligible[i]) {
            if (scores[i] > ourScore) { ties = 0; break; }
            if (scores[i] === ourScore) ties++;
          }
          if (ties) sum += layer.amount / ties / (d.contestable + d.toCall);
        }
        continue;
      }
      let share = 1;
      for (const pair of hands) {
        runout[0] = pair.a; runout[1] = pair.b;
        const other = PK.score7(runout);
        if (other > ourScore) { share = 0; break; }
        if (other === ourScore) share++;
      }
      if (share) sum += 1/share;
    }
    return sum/sims;
  }
  const teacher = { open: .22, defend: .125, size: .56, three: .07, aggression: .68, bluff: .21, trap: 0, pressure: .05 };
  // Each seat has its own opening, defence and sizing policy. The coach uses the
  // same legal move generator but plays a reproducible, value-oriented line.
  const styles = [
    {open:.155, defend:.12, three:.061, size:.81, pressure:.045},
    {open:.31, defend:.245, three:.103, size:.71, pressure:.012},
    {open:.17, defend:.166, three:.033, size:.47, pressure:.052},
    {open:.205, defend:.23, three:.035, size:.48, pressure:.11, limp:.54},
    {open:.24, defend:.19, three:.069, size:.36, pressure:.032, river:1.13},
    {open:.143, defend:.31, three:.03, size:.55, pressure:-.012, limp:.78},
    {open:.18, defend:.176, three:.042, size:.61, pressure:.035, limp:.08},
  ];
  PK.AI_PROFILES.forEach((p,i) => Object.assign(p,styles[i]));

  PK.planDecision = function (d, profile, rand, sims = 900) {
    const p = profile || teacher;
    const {hole, board, opponents, legal, toCall: cost, position, bet} = d;
    // Stable on review, independent of seat names, deck seed and hidden cards.
    rand ||= PK.mulberry32([...hole].sort((a,b) => a-b).concat(board).reduce((s,c) => (s*53+c+1)>>>0,313));
    const bb = d.bb || 200, streetBet = d.streetBet || 0;
    const pot = d.contestable ?? d.pot ?? 0;
    const current = d.currentBet ?? (streetBet + cost);
    const threshold = cost / Math.max(1,pot+cost);
    const depth = (d.stack ?? legal.maxRaiseTo ?? 10000) / bb;
    const heads = opponents === 1, last = d.last ?? heads;
    const canBet = legal.raise && d.responders !== 0;
    const pre = !board.length;
    const river = board.length === 5;
    const tier = start(...hole);
    const r = rand(), mix = rand();
    const facing = (bet?.raises || 0) > 0;
    const equity = !profile || !pre || d.responders === 0 || (facing && (cost >= 5*bb || depth <= 12 || cost > .32*d.stack))
      ? rangeEquity(d,sims,rand) : null;
    const done = (type,reason,amount) => {
      if (type !== 'raise') return {type, reason, equity, threshold};
      const total = PK.clamp(Math.round(amount/PK.CHIP_UNIT)*PK.CHIP_UNIT, legal.minRaiseTo,legal.maxRaiseTo);
      const all = total >= legal.maxRaiseTo * .78;
      return {type:all ? 'allin' : 'raise', raiseTo:all ? legal.maxRaiseTo : total, reason, equity, threshold};
    };
    const pass = () => done(cost ? 'fold' : 'check', cost ? 'fold' : 'check');
    if (pre) {
      const bbSeat = position === '大盲位', sb = position === '小盲位';
      const duel = d.dealt === 2;
      const steal = duel ? .45 : heads ? .29 : position === '按钮位' ? .16 : position === '关煞位' ? .085 : sb ? .095 : 0;
      const limpers = d.limpers || 0;
      const open = p.open + steal - Math.max(0,(d.behind || 0)-3)*.016;
      const jitter = profile ? (mix-.5)*.045 : 0;
      if (!facing && current <= bb && canBet) {
        const iso = limpers ? Math.min(open,!profile && last ? .31 : .20) - .015*limpers : open;
        const squeeze = profile && bbSeat && limpers >= 2 && tier <= .43 && r < p.aggression*.52;
        const slow = tier > .065 && depth > 12 &&
          (mix < (p.limp || 0) || (duel && tier > .34 && mix > p.aggression));
        if ((tier <= Math.max(.07,iso+jitter) && !slow) || squeeze) {
          const size = profile ? (duel ? 1.93 + p.size*.5 : 2.02 + p.size*.92) : 2.5;
          return done('raise',limpers ? 'isolate' : 'open',depth <= 10 ? legal.maxRaiseTo : bb*(size + limpers*.9));
        }
        if (cost && ((slow && tier <= Math.min(.72,p.defend+.14+steal)) || (duel && tier < .69 && depth > 12) ||
            (limpers && tier <= p.defend + (sb ? .12 : 0) && cost <= bb && depth >= 15)))
          return done('call','limp');
        return pass();
      }
      const raises = bet?.raises || 1;
      const price = current/bb;
      const committed = cost / Math.max(1,d.stack || legal.maxRaiseTo);
      const strong = tier <= (raises > 1 ? .021 : p.three + (heads ? .034 : 0));
      const shove = depth <= 13 || committed > .24;
      if (cost && (d.responders === 0 || committed > .32 || price > 12 || depth <= 7)) {
        if (tier <= .01 || (equity !== null && equity >= threshold + (d.responders === 0 ? .005 : .044))) {
          if (canBet && strong) return done('raise','commit',legal.maxRaiseTo);
          return done('call','price');
        }
        return pass();
      }
      const light = profile && heads && raises === 1 && tier < .20 && price <= 3.5 &&
        (hole[0]&3) === (hole[1]&3) && r < p.bluff*.46;
      const lateOpen = d.lines?.some(line => line.some(a => a.steal && aggressive(a)));
      const suitedAce = hole.some(c => (c>>2) === 12) && (hole[0]&3) === (hole[1]&3);
      if (!profile && canBet && !strong && raises === 1 && price <= 3.5 && depth > 23 &&
          suitedAce && (lateOpen || last) && opponents <= 3 && r < .44)
        return done('raise','blocker',current*(last ? 3 : 3.6));
      if (canBet && (strong || light) && !(p.trap > .5 && heads && r < .38 && !shove))
        return done('raise',light ? 'bluff-raise' : '3bet',shove ? legal.maxRaiseTo : current*(last ? 2.85 : 3.4));
      const defend = (p.defend + (duel ? .20 : heads ? .125 : 0) + (bbSeat ? .12 : 0) + (last ? .022 : 0) +
        (heads && bbSeat && d.lines?.[0].some(a => a.steal) ? .14 : 0)) *
        (raises > 1 ? .4 : 1) * Math.min(1.15, 3.1/Math.max(price,1));
      const flat = !profile && !last && !duel && !lateOpen ? Math.min(defend,bbSeat ? .145 : .10) : defend;
      if (cost && (tier <= flat+jitter || tier <= .035 ||
          (threshold < .15 && tier < .39 && committed < .1))) return done('call','call');
      return pass();
    }

    const draw = draws(hole,board);
    const holding = bestScore(hole.concat(board));
    const playsBoard = river && holding === PK.evaluate5(...board);
    const texture = board.map(PK.cardRank);
    const wet = board.some(c => board.filter(x => (x&3)===(c&3)).length >= 3) ||
      texture.some(k => new Set(texture.filter(x => x>=k && x<=k+3)).size >= 3);
    const size = (river ? p.river || p.size : p.size) * (wet && !river ? 1.12 : 1);
    const trap = profile && heads && !river && !wet && equity > .78 && r < p.trap;
    const strongDraw = draw.length && (draw.length > 1 || draw[0] !== '卡顺听牌');
    const fourFlush = board.some(c => board.filter(x => (x&3)===(c&3)).length >= 4);
    const repeated = bet?.barrels >= 2;
    const cautious = !profile && (river || wet || repeated);
    if (!cost) {
      if (!canBet || playsBoard) return pass();
      // Some hands beat most of a checking range but very little of its calling range.
      const valueFloor = .705 - .09*p.aggression - Math.min(.19,(opponents-1)*.055);
      if (equity >= valueFloor + (cautious ? (fourFlush ? .20 : river ? .10 : .045) : 0)) {
        if (trap) return done('check','trap');
        return done('raise','value',pot*(!profile && equity > .86 ? .85 : size));
      }
      if (!profile && last && d.checked && heads && !river && !wet && equity < .5 && (d.initiative || r < .46))
        return done('raise',d.initiative ? 'continuation' : 'steal',pot*.36);
      if (cautious && (river || fourFlush) && equity >= .45) return pass();
      if (heads && (last || d.initiative) && equity > .51 && (holding >>> 20) >= 1 && r < p.aggression*.39)
        return done('raise','probe',pot*.36);
      if (strongDraw && equity > .26 && opponents <= 2 && r < .32 + p.aggression*.59)
        return done('raise','semi',pot*Math.min(size,.62));
      const drySteal = last && d.checked && !wet;
      if (heads && d.responders !== 0 && equity < .39 && r < p.bluff*(drySteal ? .81 : d.initiative ? .59 : .13))
        return done('raise','bluff',pot*(river ? size : .41));
      return pass();
    }
    const risk = cost / Math.max(1,pot-cost);
    const reRaised = bet?.raises > 1;
    if (!profile && river && fourFlush && reRaised && risk >= .4) {
      const flushSuit = board.find(c => board.filter(x => (x&3)===(c&3)).length >= 4) & 3;
      const best = Math.max(...hole.filter(c => (c&3) === flushSuit).map(PK.cardRank),-1);
      const higher = Array.from({length:13},(_,i)=>i).filter(rank =>
        rank > best && !board.includes(4*rank+flushSuit));
      if ((holding >>> 20) <= 5 && higher.length >= 2) return done('fold','flush-risk');
    }
    const target = .82 - .075*p.aggression + (reRaised ? .065 : 0);
    if (canBet && !playsBoard && equity >= target) {
      if (trap) return done('call','trap');
      return done('raise','raise',current+(pot+cost)*size);
    }
    if (canBet && heads && strongDraw && equity > .38 && risk <= .55 && !reRaised && r < p.bluff*.83)
      return done('raise','semi',current+(pot+cost)*.62);
    const extraRisk = !profile && (repeated || reRaised || fourFlush) ? (fourFlush && reRaised ? .17 : .062) : 0;
    const margin = extraRisk + (river ? 0 : p.pressure + (last ? -.015 : .012)) + .015*(opponents-1) +
      (reRaised ? .046 : 0) + Math.max(0,risk-.7)*.032;
    if (equity >= threshold + Math.min(.17,margin) || (river && equity >= 1/(opponents+1) && equity >= threshold))
      return done('call','call');
    return pass();
  };

  PK.aiDecide = function (engine, seat, rng, opts = {}) {
    const d = PK.readDecision(engine,seat);
    if (!d.legal.canAct) throw new Error('还没轮到该座位行动');
    return PK.planDecision(d,opts.profile || PK.AI_PROFILES[seat % PK.AI_PROFILES.length],
      typeof rng === 'function' ? rng : rng.next,opts.sims || 260);
  };
})(globalThis.PK);
