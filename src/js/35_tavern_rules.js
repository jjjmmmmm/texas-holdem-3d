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

  const percent = n => Math.round(n * 100) + '%';
  const num = PK.formatNum;

  PK.coachAdvice = function (d) {
    const { hole, board, legal, opponents, toCall: cost, bet } = d;
    if (!legal.canAct || !opponents || hole.length !== 2) return { title: '轮到你时再看建议。', details: [] };
    const move = PK.planDecision(d);
    const {type: action, equity, threshold, raiseTo, reason} = move;
    const tags = PK.describeHolding(hole, board);
    const pre = !board.length, river = board.length === 5;
    const cards = hole.map(c => PK.RANK_CHARS[c >> 2].replace('T','10') + PK.SUIT_SYMBOLS[c & 3]).join(' ');
    const label = action === 'allin' ? '全下 ' + num(raiseTo) :
      action === 'raise' ? (d.currentBet || pre || cost ? '加注到 ' : '下注 ') + num(raiseTo) :
      action === 'call' ? (d.stack === cost ? '全下跟注 ' : '跟注 ') + num(cost) :
      action === 'check' ? '过牌' : '弃牌';
    const basis = bet && !bet.own ? bet.name + (bet.allIn ? '全下 ' : bet.kind === 'bet' ? '下注 ' : '加注到 ') +
      num(bet.raiseTo || bet.amount) + '，这次投入是原底池的 ' + percent(bet.amount/Math.max(1,bet.potBefore)) + '。' :
      pre ? (d.limpers ? d.limpers+' 人平跟进池。' : '还没有人加注。') :
      d.checked ? '前面有人过牌，轮到你。' : '本轮还没人下注。';
    const prompt = pre && !bet;
    const oddsText = (prompt ? '假设全员跟到底' : river && opponents === 1 ? '按对手范围枚举' : '按公开行动估算') +
      '，摊牌权益约 ' + percent(equity) + '。' + (!prompt && cost ? '跟注门槛 ' + percent(threshold) + '。' : '');
    const next = d.behind ? '身后还有 '+d.behind+' 人要行动。' :
      cost ? '跟注就能结束这一轮。' : '过牌就能结束这一轮。';
    const where = d.position ? '你在'+d.position+'，'+next : '';
    const danger = bet?.raises > 1 ? '本轮已经出现再加注，继续的范围要收紧。' :
      bet?.barrels >= 2 ? bet.name+' 已在翻牌后打了 '+bet.barrels+' 轮，别只看最后一注。' : '';
    const price = cost && !prompt ? '再投 '+num(cost)+'，你能争取的底池合计 '+num(d.contestable+cost)+'。' +
      (d.layers?.length ? '已按各池的可争夺金额分别计算。' : '') : '';
    const drawPrice = tags.outs ? tags.draws.join('和')+'共 '+tags.outs+' 张补牌，下一张命中约 '+
      percent(tags.outs/(50-board.length))+'。补成后仍可能落后。' : '';
    const suit = board.find(c => board.filter(x => (x&3)===(c&3)).length >= 3);
    const warning = suit !== undefined && tags.kind < 5 ? '桌面已有三张或更多'+PK.SUIT_NAMES[suit&3]+'，对方可能已经成花。' :
      tags.kicker ? '你的踢脚是 '+tags.kicker+'，对方若也拿到同一对，还要比剩余三张。' : '';
    let why;
    if (reason === 'open') why = '主动开局能拿下盲注，也能减少一起看翻牌的人。遇到再加注要重新评估。';
    else if (reason === 'isolate') why = '有人平跟，用较大尺度争取单挑，避免多人便宜看翻牌。';
    else if (reason === '3bet' || reason === 'commit') why = '这手在对方加注范围前仍有优势，向较弱的大牌和对子收取筹码。';
    else if (reason === 'blocker') why = '手里的 A 减少了对手拿 AA 和 AK 的组合。同花还有后劲，可以偶尔反加，被大幅再加就收手。';
    else if (reason === 'flush-risk') why = '公共牌已有四张同花，对方还在河牌反加。有多张更大的同花牌能压住你。';
    else if (reason === 'limp') why = '已有筹码垫底，便宜看翻牌。若后面大幅加注，别把已经投入的筹码算进下次成本。';
    else if (reason === 'semi') why = '听牌有改善机会，主动施压还可能直接拿下底池。若被加注，按新价格重算。';
    else if (reason === 'continuation') why = '你上一轮主动加注，对方过牌，牌面也不容易连成顺子或同花。小注尝试直接拿池。';
    else if (reason === 'steal') why = '只剩一名对手，他已经过牌。小注可以逼走没击中的高牌，被反加就停手。';
    else if (reason === 'bluff') why = '摊牌很难赢，尝试逼退落空的高牌。若对方反加，放弃这次诈唬。';
    else if (reason === 'value' || reason === 'raise' || reason === 'probe')
      why = river ? '没有下一张牌了。趁较弱成牌还会跟注，主动收取价值。' :
        '你领先对方范围中的不少牌，让较弱的成牌和听牌付费看下一张。';
    else if (action === 'check') why = pre ? '大盲已经付过，免费去看翻牌。' : river ?
      '直接摊牌或控池，下注容易赶走弱牌，留下更强的牌。' :
      d.last ? '过牌就能免费看下一张，保留摊牌机会。' : '先让身后的人表态，若有人下注再比较价格。';
    else if (action === 'fold') why = prompt ? '这手不适合从当前位置入池。身后若加注，容易被更好的起手牌压制。' :
      pre ? '对方已经加注，这手很难在翻牌后稳稳领先。' :
      tags.draws.length ? '即使补成也可能输，当前价格不值得继续追。' :
      river && tags.kind <= 1 ? '这手主要赢诈唬，对方需要有更多落空的听牌才值得接。' :
      equity < threshold ? '按现在的价格，预计分回的筹码比跟注成本少。' : '优势太薄，还要承担后续下注的压力。';
    else why = pre ? '这笔跟注价格合适，保留对方较弱的牌。翻牌后没改善就别硬追。' :
      tags.draws.length ? '按这个价格可以继续听牌，留意公共牌成对后对方可能做成葫芦。' :
      '跟注能留下对方较弱的牌和诈唬，再加注反而容易只被强牌跟。';
    const estimate = river && cost && !d.behind ?
      '如果跟注后直接摊牌，按这个范围估算，跟注比弃牌约' +
      (equity >= threshold ? '多得 ' : '少得 ') + num(Math.round(Math.abs(equity*(d.contestable+cost)-cost))) + ' 筹码。' : '';
    const details = [basis, oddsText, why, where, danger, drawPrice, warning,
      price,estimate, prompt ? '实战有人会弃牌，开局按位置和起手牌范围决定。' : '',
      opponents > 1 ? '还有 '+opponents+' 名对手，按多人底池估计。' : '',
      raiseTo ? '本轮累计到 '+num(raiseTo)+'，还需投入 '+num(raiseTo-(d.streetBet||0))+'。' : ''].filter(Boolean);
    return {action,raiseTo,reason,equity,threshold,label,why,basis,oddsText,details,
      title:label+' · '+cards+' '+tags.made, holding:cards+' '+tags.made, risk:danger, drawPrice};
  };

  PK.coachText = (decision) => {
    const advice = PK.coachAdvice(decision);
    return [advice.title, ...advice.details].join(' ');
  };

  PK.rebuildHand = function (record, step, deck) {
    const engine = new PK.PokerEngine(record.stacks.map((stack, id) => ({ name: record.seats[id].name, stack })), record.blinds);
    engine.button = record.button;
    engine.handNo = record.handNo - 1;
    engine.publicReads = record.reads;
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
