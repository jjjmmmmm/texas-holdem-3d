'use strict';
// 桌型、训练重建与公开的观战数据。
(function (PK) {
  PK.DRINKS = {
    whisky: { name: '橙皮威士忌', kind: '烈酒', detail: '厚底杯 · 琥珀酒液 · 方冰和橙皮', message: '威士忌上桌，橙皮香刚散开。' },
    wine: { name: '黑莓红葡萄酒', kind: '葡萄酒', detail: '高脚杯 · 深红酒液', message: '吧台送来一杯红葡萄酒。' },
    ale: { name: '琥珀艾尔', kind: '啤酒', detail: '品脱杯 · 麦芽色酒液和绵密泡沫', message: '琥珀艾尔已倒好，杯口留着一层泡沫。' },
    negroni: { name: '内格罗尼', kind: '鸡尾酒', detail: '岩石杯 · 红橙酒液 · 橙轮', message: '内格罗尼搅好了，杯里是一片橙轮。' },
    gin: { name: '青柠金汤力', kind: '鸡尾酒', detail: '高球杯 · 清亮酒液 · 青柠和冰块', message: '金汤力已经上桌，气泡在冰块周围升起。' },
    tonic: { name: '蜂蜜柑橘苏打', kind: '无酒精', detail: '高球杯 · 淡金苏打 · 柑橘片', message: '一杯蜂蜜柑橘苏打，气泡还在冒。' },
    coffee: { name: '暖杯咖啡', kind: '咖啡', detail: '陶瓷杯 · 热咖啡和杯垫', message: '刚磨的豆子，杯垫给你垫好了。' },
  };

  PK.DEFAULT_TABLE = { count: 6, room: 'standard', visibility: 'observe', coach: 'review', mode: 'regular', regulars: [], motion: 'full' };
  const strangerNames = ['墨客', '旅人', '远客', '夜鸦', '船师', '银匠', '听雨人'];
  const choices = {
    room: ['standard', 'vip'], visibility: ['open', 'observe', 'hidden'], coach: ['off', 'live', 'review'],
    mode: ['regular', 'strangers', 'tournament'], motion: ['full', 'fast', 'off'],
  };

  PK.tableOptions = function (source = {}) {
    const options = { ...PK.DEFAULT_TABLE };
    const count = Number(source.count);
    if (Number.isInteger(count) && count >= 2 && count <= 8) options.count = count;
    for (const key of Object.keys(choices)) if (choices[key].includes(source[key])) options[key] = source[key];
    if (Array.isArray(source.regulars)) {
      options.regulars = [...new Set(source.regulars.filter((id) => Number.isInteger(id) && PK.AI_PROFILES[id]))].slice(0, options.count - 1);
    }
    if (options.mode === 'strangers') options.visibility = 'hidden';
    return options;
  };

  PK.makeSeats = function (options, rng) {
    const indices = PK.AI_PROFILES.map((_, id) => id);
    const strangers = options.mode === 'strangers';
    const fixed = strangers ? [] : options.regulars;
    const pool = rng.shuffle(indices.filter((id) => !fixed.includes(id)));
    const profiles = fixed.concat(pool).slice(0, options.count - 1);
    const names = strangers ? rng.shuffle(strangerNames.slice()) : null;
    return [{ name: '你', title: '', hero: true, initial: '你' }, ...profiles.map((id, seat) => {
      const profile = PK.AI_PROFILES[id];
      const name = strangers ? names[seat] : profile.name;
      return { name, initial: name[0], profile: id, title: options.visibility === 'open' ? profile.title : '' };
    })];
  };

  PK.handBlinds = function (mode, handsPlayed) {
    if (mode !== 'tournament') return PK.BLINDS;
    const factor = Math.min(16, 2 ** Math.floor(handsPlayed / 4));
    return { sb: PK.BLINDS.sb * factor, bb: PK.BLINDS.bb * factor };
  };

  PK.recordAction = function (observations, action, before) {
    const stats = observations || { actions: 0, bets: 0, facedPressure: 0, pressureFolds: 0 };
    stats.actions++;
    if (action.kind === 'bet' || action.kind === 'raise') stats.bets++;
    if (before.toCall > 0 && before.toCall >= before.pot * 0.30) {
      stats.facedPressure++;
      if (action.kind === 'fold') stats.pressureFolds++;
    }
    return stats;
  };

  PK.readDecision = function (engine, seat) {
    const player = engine.players[seat];
    const legal = engine.legalActions(seat);
    const cap = player.totalBet + (legal.callAmount || 0);
    const inHand = engine.inHand().filter((p) => p.id !== seat);
    const aggression = engine.publicActions.filter((a) => a.kind === 'bet' || a.kind === 'raise');
    const onStreet = aggression.filter((a) => a.street === engine.street);
    const bet = onStreet.at(-1);
    return {
      board: engine.board.slice(), hole: player.hole.slice(), street: engine.street,
      pot: engine.pot(), toCall: legal.callAmount || 0,
      contestable: engine.players.reduce((sum, p) => sum + Math.min(cap, p.totalBet), 0),
      opponents: inHand.length, legal, stack: player.stack, streetBet: player.streetBet, bb: engine.blinds.bb,
      bet: bet && { ...bet, name: engine.players[bet.seat].name, own: bet.seat === seat, raises: onStreet.length },
      ranges: inHand.map((p) => {
        const action = aggression.findLast((a) => a.seat === p.id);
        return action ? { ...action, current: action.street === engine.street } : null;
      }),
    };
  };

  function bestScore(cards) {
    if (cards.length === 7) return PK.score7(cards);
    if (cards.length === 5) return PK.evaluate5(...cards);
    let best = 0;
    for (let i = 0; i < cards.length; i++) best = Math.max(best, PK.evaluate5(...cards.filter((_, index) => index !== i)));
    return best;
  }

  function preflopStrength([a, b]) {
    const high = Math.max(PK.cardRank(a), PK.cardRank(b));
    const low = Math.min(PK.cardRank(a), PK.cardRank(b));
    if (high === low) return .55 + .038 * high;
    return .13 + .025 * high + .018 * low + (PK.cardSuit(a) === PK.cardSuit(b) ? .055 : 0) - .017 * Math.max(0, high - low - 1);
  }

  function draws(hole, board) {
    if (board.length < 3 || board.length === 5) return [];
    const cards = hole.concat(board);
    const suitCounts = [0, 0, 0, 0];
    for (const card of cards) suitCounts[PK.cardSuit(card)]++;
    const flush = hole.some((c) => suitCounts[PK.cardSuit(c)] === 4);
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
    const openEnded = outs.size >= 2 && [...outs].some((low) =>
      (low === 12 && outs.has(4) && [0, 1, 2, 3].every((rank) => ranks.has(rank))) ||
      (outs.has(low + 5) && [1, 2, 3, 4].every((k) => ranks.has(low + k))));
    return [flush && '同花听牌', outs.size >= 2 ? (openEnded ? '两头顺听牌' : '双卡顺听牌') : outs.size === 1 && '卡顺听牌'].filter(Boolean);
  }

  // 权重只随公开下注改变。任何合法组合仍可能出现。
  function rangeWeight(pair, board, action) {
    const size = (action.amount || 0) / Math.max(1, action.potBefore);
    const pressure = (action.current ? 1 : .48) * Math.min(1, .30 + size * .45 + (action.allIn ? .22 : 0));
    let strength = preflopStrength(pair);
    if (board.length) {
      const score = bestScore(pair.concat(board));
      const kind = score >>> 20;
      strength = [.12, .48, .73, .87, .93, .96, 1, 1, 1][kind];
      if (kind === 1 && PK.handRanks(score)[0] >= Math.max(...board.map(PK.cardRank))) strength = .65;
      if (kind <= 1 && draws(pair, board).length) strength += .25;
      if (board.length === 5 && score === bestScore(board)) strength = .15;
    }
    return 1 + 28 * pressure * strength ** (2 + 4 * pressure);
  }

  function weightedEquity(decision) {
    const { hole, board, opponents, ranges = [] } = decision;
    const rng = new PK.RNG(313);
    if (!ranges.some(Boolean)) return PK.estimateEquity(hole, board, opponents, 850, rng.next);
    const remaining = Array.from(PK.makeDeck()).filter((c) => !hole.includes(c) && !board.includes(c));
    const combos = ranges.map((action) => {
      if (!action) return null;
      const seenBoard = board.slice(0, action.boardCount);
      const list = [];
      let total = 0;
      for (let i = 0; i < remaining.length; i++) for (let j = i + 1; j < remaining.length; j++) {
        const pair = [remaining[i], remaining[j]];
        total += rangeWeight(pair, seenBoard, action);
        list.push({ pair, total });
      }
      return list;
    });
    let shares = 0;
    for (let sample = 0; sample < 850; sample++) {
      const pool = remaining.slice();
      const opponentsHoles = [];
      for (const list of combos) {
        let pair;
        if (list) {
          for (let attempt = 0; attempt < 24; attempt++) {
            const target = rng.next() * list.at(-1).total;
            let low = 0, high = list.length - 1;
            while (low < high) {
              const mid = (low + high) >>> 1;
              if (list[mid].total < target) low = mid + 1;
              else high = mid;
            }
            const candidate = list[low].pair;
            if (pool.includes(candidate[0]) && pool.includes(candidate[1])) { pair = candidate; break; }
          }
        }
        if (pair) pair.forEach((c) => pool.splice(pool.indexOf(c), 1));
        else pair = [pool.splice(rng.int(pool.length), 1)[0], pool.splice(rng.int(pool.length), 1)[0]];
        opponentsHoles.push(pair);
      }
      const river = board.slice();
      while (river.length < 5) river.push(pool.splice(rng.int(pool.length), 1)[0]);
      const hero = PK.score7(hole.concat(river));
      const scores = opponentsHoles.map((pair) => PK.score7(pair.concat(river)));
      if (scores.every((score) => score <= hero)) shares += 1 / (1 + scores.filter((score) => score === hero).length);
    }
    return shares / 850;
  }

  PK.coachAdvice = function (decision) {
    const { toCall, contestable, hole, board, opponents, legal, bet } = decision;
    if (!legal.canAct || !opponents || hole.length !== 2) return { title: '请在轮到你时查看建议。', details: [] };
    const rank = hole.map(PK.cardRank).sort((a, b) => b - a);
    const suits = hole.map(PK.cardSuit);
    const cards = hole.map((c) => PK.RANK_CHARS[PK.cardRank(c)] + PK.SUIT_SYMBOLS[PK.cardSuit(c)]).join(' ');
    const listening = draws(hole, board);
    const score = board.length ? bestScore(hole.concat(board)) : 0;
    let made = board.length ? PK.handName(score) : rank[0] === rank[1] ? '口袋对子' :
      suits[0] === suits[1] ? (rank[0] - rank[1] === 1 ? '同花连张' : '同花起手牌') : '不同花起手牌';
    if (board.length && (score >>> 20) === 1 && rank.includes(PK.handRanks(score)[0])) {
      made = rank[0] === rank[1] ? '口袋对子成对' : PK.handRanks(score)[0] === Math.max(...board.map(PK.cardRank)) ? '顶对' : '非顶对';
    }
    const equity = weightedEquity(decision);
    const threshold = toCall / Math.max(1, contestable + toCall);
    const pressure = bet && !bet.own ? bet.amount / Math.max(1, bet.potBefore) : 0;
    const gap = equity - threshold;
    const strong = board.length ? equity >= (toCall ? .76 : .65) : preflopStrength(hole) >= .74 || (rank[1] >= 9 && rank[0] === 12 && suits[0] === suits[1]);
    const canValueRaise = legal.raise && legal.maxRaiseTo > legal.minRaiseTo && strong && (!toCall || gap > .21);
    const caution = (board.length < 5 ? .055 : .015) + .022 * (opponents - 1);
    const action = canValueRaise ? 'raise' : toCall ? (gap >= caution && legal.call ? 'call' : 'fold') : 'check';
    const move = action === 'raise' ? (toCall ? '加注取价值' : bet ? '加注取价值' : board.length ? '主动价值下注' : '开局加注') :
      action === 'call' ? '跟注' : action === 'fold' ? '弃牌' : '过牌';
    const basis = bet && !bet.own ? `${bet.name}${bet.allIn ? '全下' : bet.kind === 'bet' ? '下注' : '加注到'} ${PK.formatNum(bet.raiseTo || bet.amount)}，本次投入约为动作前底池的 ${Math.round(pressure * 100)}%。` :
      toCall ? '当前需要补足盲注。' : '当前没有需要跟进的下注。';
    const method = decision.ranges?.some(Boolean) ? '按公开下注加权' : '按未知范围';
    const odds = toCall ? `跟注 ${PK.formatNum(toCall)} 约需 ${Math.round(threshold * 100)}% 权益。` : '';
    const sizing = !board.length && !bet ? (decision.bb || 200) * 2.5 : (decision.streetBet || 0) + toCall + Math.max(toCall, contestable * .55 || decision.pot * .55);
    const raiseTo = action === 'raise' ? PK.clamp(Math.round(sizing / PK.CHIP_UNIT) * PK.CHIP_UNIT,
      legal.minRaiseTo, legal.maxRaiseTo - PK.CHIP_UNIT) : null;
    const reason = action === 'raise' ? `可考虑下注到 ${PK.formatNum(raiseTo)}，让较弱的牌付费跟进。` :
      action === 'call' ? (board.length === 5 && (score >>> 20) <= 1 ? '这手主要赢对方的诈唬。若对方很少用错过的听牌下注，弃牌更稳。' :
        listening.length ? '当前价格可继续听牌。补牌后再判断是否真的领先。' : '当前价格下，跟注可保留对方较弱的牌。') :
      action === 'fold' ? (listening.length ? '这笔筹码给的价格偏高，听中也可能输给更大的成牌。' :
        pressure >= .75 ? '面对大注，这手常需要对方有足够多的诈唬才能跟。' : '当前牌力和跟注价格不够有利。') :
      (listening.length ? '有补牌机会，过牌可以免费继续看牌。' : '先过牌控池，再看下一步公开行动。');
    const multiway = opponents > 1 ? `还有 ${opponents} 名对手，后续跟注或再加注会改变判断。` : '';
    const oddsText = `${method}估算约 ${Math.round(equity * 100)}% 摊牌权益。${odds}`;
    return { action, equity, threshold, title: `${move} · ${cards} ${made}`, basis, oddsText, details: [
      listening.length ? `还有${listening.join('和')}。` : '', basis, oddsText, reason, multiway,
    ].filter(Boolean) };
  };

  PK.coachText = (decision) => {
    const advice = PK.coachAdvice(decision);
    return [advice.title, ...advice.details].join(' ');
  };

  PK.rebuildHand = function (record, step, deck) {
    const engine = new PK.PokerEngine(record.stacks.map((stack, id) => ({ name: record.seats[id].name, stack })), record.blinds);
    engine.button = record.button;
    engine.handNo = record.handNo - 1;
    const events = engine.startHand(record.seed, deck);
    for (const action of record.actions.slice(0, step)) events.push(...engine.act(action.seat, action));
    return { engine, events };
  };

  PK.practiceHand = function (record, step, rng) {
    const original = PK.rebuildHand(record, step).engine;
    if (original.phase !== 'betting' || original.toAct !== 0) return null;
    const n = original.order.length;
    const dealOffset = (original.order.indexOf(0) - original.order.indexOf(original.sbSeat) + n) % n;
    const fixed = new Map([[dealOffset, original.players[0].hole[0]], [n + dealOffset, original.players[0].hole[1]]]);
    original.board.forEach((card, index) => fixed.set(2 * n + index, card));
    const known = new Set(fixed.values());
    const unknown = rng.shuffle(Array.from(PK.makeDeck()).filter((card) => !known.has(card)));
    const deck = Array.from({ length: 52 }, (_, index) => fixed.has(index) ? fixed.get(index) : unknown.pop());
    return PK.rebuildHand(record, step, deck);
  };

  PK.runoutEquities = function (hands, board) {
    const visible = new Set(board.concat(hands.flatMap((h) => h.hole)));
    const rest = Array.from(PK.makeDeck()).filter((card) => !visible.has(card));
    const rng = new PK.RNG(76413);
    const needed = 5 - board.length;
    const samples = needed ? 360 : 1;
    const equity = hands.map(() => 0);
    for (let i = 0; i < samples; i++) {
      for (let k = 0; k < needed; k++) {
        const j = k + rng.int(rest.length - k);
        [rest[j], rest[k]] = [rest[k], rest[j]];
      }
      const common = board.concat(rest.slice(0, needed));
      const scores = hands.map((h) => PK.score7(h.hole.concat(common)));
      const best = Math.max(...scores);
      const tied = scores.filter((score) => score === best).length;
      scores.forEach((score, k) => { if (score === best) equity[k] += 1 / tied; });
    }
    return equity.map((value) => Math.round(value * 100 / samples));
  };

  PK.PUZZLES = [
    { title: '河牌跟注门槛', question: '河牌底池现在有 800，跟注还需要 400。没有后续行动时，跟注至少需要多少权益？', options: ['约 25%', '约 33%', '约 50%'], answer: 1, explain: '跟注后总底池为 1,200。盈亏平衡权益是 400 ÷ 1,200，约 33%。' },
    { title: '先看对手怎么做', question: '单挑翻牌后，对手先行动。这个位置给你哪项信息？', options: ['能先看见对手选择过牌还是下注', '能知道对手手里是什么牌', '能保证河牌摊牌获胜'], answer: 0, explain: '后行动者能观察对手的公开动作，再决定过牌、下注或回应。对手的底牌依然未知。' },
    { title: '两位常客的大注', question: '两位对手河牌都下注一个底池。其中谁的下注范围更值得你用边缘牌跟注？', options: ['几乎只用强牌下注的对手', '经常把错过的听牌拿来诈唬的对手', '下注所用的筹码面值最高的对手'], answer: 1, explain: '同样需要约 33% 的权益。边缘牌主要赢过诈唬，所以分析下注范围时，错过的听牌有多少更重要。' },
  ];
})(globalThis.PK);
