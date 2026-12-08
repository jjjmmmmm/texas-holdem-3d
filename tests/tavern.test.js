'use strict';
const { PK, assert, finish } = require('./harness');
require('../src/js/35_tavern_rules.js');

const rng = new PK.RNG(33223);
for (let count = 2; count <= 8; count++) {
  const options = PK.tableOptions({ count, regulars: [2, 2, 42], visibility: 'hidden' });
  const seats = PK.makeSeats(options, rng);
  assert(seats.length === count && seats[1].profile === 2, `${count} 人开桌与指定常客`);
  assert(new Set(seats.slice(1).map((s) => s.profile)).size === count - 1, '对手策略分配无重复');
  assert(seats.every((s) => !s.title), '隐藏档不生成风格标签');
  const engine = new PK.PokerEngine(seats.map((s) => ({ ...s, stack: PK.START_STACK })));
  for (let h = 0; h < 60; h++) {
    if (engine.active().length < 2) break;
    engine.blinds = PK.handBlinds('tournament', h);
    engine.startHand(rng.int(4294967296));
    if (engine.active().length === 2) assert(engine.button === engine.sbSeat, '单挑按钮位为小盲');
    while (engine.phase === 'betting') {
      const seat = engine.toAct;
      const action = PK.aiDecide(engine, seat, rng, { profile: PK.AI_PROFILES[seats[seat].profile || 0], sims: 32 });
      engine.act(seat, action);
    }
    assert(engine.players.reduce((sum, p) => sum + p.stack, 0) === PK.START_STACK * count && engine.pot() === 0, '升盲下筹码守恒');
  }
}

const seats = PK.makeSeats(PK.tableOptions({ count: 6, mode: 'strangers', visibility: 'open' }), rng);
assert(seats.slice(1).every((s) => !s.title && s.name !== PK.AI_PROFILES[s.profile].name), '陌生人不展示常客身份和风格');
const record = { seats, handNo: 8, stacks: seats.map(() => 10000), blinds: PK.handBlinds('tournament', 7), seed: 90, button: 3, actions: [] };
const live = PK.rebuildHand(record, 0).engine;
while (live.phase === 'betting' && (live.toAct !== 0 || live.street !== 'flop')) {
  const seat = live.toAct;
  const action = { seat, type: live.legalActions(seat).call ? 'call' : 'check' };
  record.actions.push(action);
  live.act(seat, action);
}
const practice = PK.practiceHand(record, record.actions.length, new PK.RNG(117));
assert(practice.engine.handNo === 8 && practice.engine.toAct === 0, '练习保留手号和行动位置');
assert(JSON.stringify(PK.readDecision(live, 0)) === JSON.stringify(PK.readDecision(practice.engine, 0)), '练习保留全部玩家可见信息');
assert(new Set(practice.engine.deck).size === 52 && String(practice.engine.deck) !== String(live.deck), '练习牌组唯一且重新抽取');
assert(practice.engine.players.some((p, i) => i && String(p.hole) !== String(live.players[i].hole)), '练习实际改变对手手牌');
practice.engine.act(0, { type: 'raise', raiseTo: practice.engine.legalActions(0).minRaiseTo });
assert(live.toAct === 0 && live.players[0].streetBet === 0, '练习不改变原对局');
const coach = PK.coachText({ hole: [20, 24], board: [1, 3, 36, 12, 13], toCall: 400, contestable: 800, opponents: 1, legal: { canAct: true } });
assert(coach.includes('33%'), '教练所需权益按跟注后底池计算');
function coachOnRiver(size) {
  const engine = new PK.PokerEngine([{ name: '你', stack: 10000 }, { name: '露娜', stack: 10000 }]);
  const first = [44, 13, 28, 18, 50, 29, 8, 39, 2];
  engine.button = 1;
  engine.startHand(1, first.concat(Array.from(PK.makeDeck()).filter((c) => !first.includes(c))));
  while (engine.street !== 'river') {
    const seat = engine.toAct;
    engine.act(seat, { type: engine.legalActions(seat).call ? 'call' : 'check' });
  }
  engine.act(1, { type: 'raise', raiseTo: size });
  return engine;
}
const cheap = coachOnRiver(200), pricey = coachOnRiver(1600);
const read = (engine) => PK.coachAdvice(PK.readDecision(engine, 0));
const call = read(cheap), refuse = read(pricey);
assert(call.action === 'call' && refuse.action === 'fold', '同样的河牌中对可跟小注，但面对超池大注应弃牌');
assert(call.equity > refuse.equity && call.threshold < refuse.threshold, '公开下注相对底池越大，范围估算与门槛共同变化');
assert(refuse.details.some((line) => line.includes('露娜下注 1,600') && line.includes('400%')), '说明下注者、金额与原底池比例');
pricey.players[1].hole.reverse();
pricey.players[1].hole = [0, 1];
pricey.deck.reverse();
assert(JSON.stringify(read(pricey)) === JSON.stringify(refuse), '教练不依赖未知底牌和未来牌序');
const flushDraw = PK.coachAdvice({ hole: [48, 32], board: [24, 0, 13], opponents: 1, legal: { canAct: true, check: true }, toCall: 0 });
assert(flushDraw.details.some((line) => line.includes('同花听牌')), '翻牌后识别具体听牌');
const spot = PK.readDecision(cheap, 0);
const multiway = PK.coachAdvice({ ...spot, ranges: [...spot.ranges, null], opponents: 2 });
assert(multiway.equity < call.equity && multiway.details.some((line) => line.includes('2 名对手')), '多人下注给出更谨慎的权益和说明');
const premium = PK.coachAdvice({ hole: [48, 49], board: [], opponents: 1, pot: 300, contestable: 300, bb: 200, toCall: 100,
  streetBet: 100, legal: { canAct: true, call: true, raise: true, minRaiseTo: 400, maxRaiseTo: 10000 } });
assert(premium.action === 'raise' && premium.title.includes('口袋对子') && premium.details.some((line) => line.includes('500')), '强起手牌给出合法的加注参考额');
const shorts = new PK.PokerEngine([2000, 500, 600, 2000].map((stack, id) => ({ name: String(id), stack })));
shorts.button = 3;
shorts.startHand(147);
shorts.act(3, { type: 'raise', raiseTo: 400 });
shorts.act(0, { type: 'call' });
shorts.act(1, { type: 'allin' });
assert(shorts.players[3].locked, '一次 100 的短全下不能重开加注');
shorts.act(2, { type: 'allin' });
assert(shorts.legalActions(3).raise && shorts.legalActions(3).minRaiseTo === 800, '两次短全下累计到 200 时重开加注');
const runout = new PK.PokerEngine([2000, 2000].map((stack, id) => ({ name: String(id), stack })));
runout.startHand(70);
runout.act(runout.toAct, { type: 'allin' });
const events = runout.act(runout.toAct, { type: 'call' });
assert(events.findIndex((ev) => ev.type === 'runout') < events.findIndex((ev) => ev.type === 'street'), '全下收益估算只在亮牌后和发公共牌前开始');
const odds = PK.runoutEquities(events.find((ev) => ev.type === 'runout').hands, []);
assert(Math.abs(odds.reduce((s, v) => s + v, 0) - 100) <= 1, '全下估算计入平分');
const push = PK.shoveProgress;
assert(push(0) === 0 && push(1) === 1, '筹码推送的开始和结束位置精确');
assert(push(.60) - push(.40) > 3 * (push(.23) - push(.03)), '筹码中段明显比起步快');
assert(push(.60) - push(.40) > 3 * (push(.97) - push(.77)), '筹码入池前减速');

require('../src/js/45_layout.js');
assert(PK.tableOptions({ room: 'vip' }).room === 'vip' && PK.tableOptions({ room: 'extra' }).room === 'standard',
  '实体牌桌只接受普通桌和 VIP 包间');
for (const [room, radius, span] of [['普通桌', .538, .65], ['VIP', .576, .70]]) {
  for (let count = 2; count <= 8; count++) {
    const table = new PK.Layout({ feltTopY: .762, feltRadius: radius, feltHalfLen: span }, count, false);
    for (let seat = 0; seat < count; seat++) {
      for (let i = 0; i < 20; i++) {
        const [x, y] = table.chipSlot(seat, i);
        assert(Math.hypot(Math.max(0, Math.abs(x) - span), y) + .0195 <= radius, `${room} ${count} 人第 ${seat + 1} 席筹码完整落在毛毡`);
      }
    }
  }
}
const layoutAssets = { feltTopY: .75, feltRadius: .72, feltHalfLen: .45 };
for (let count = 2; count <= 8; count++) {
  const layout = new PK.Layout(layoutAssets, count, false);
  for (let seat = 0; seat < count; seat++) {
    const f = layout.chairPlacement(seat, .13);
    const outline = [[-.231, -.225], [.231, -.225], [.231, .285], [-.231, .285]].map(([u, d]) =>
      [f.x + f.u[0] * u + f.dir[0] * d, f.y + f.u[1] * u + f.dir[1] * d]);
    for (const [name, x, y, w, d] of [['边桌', -4.16, -.24, .29, .265], ['靠窗卡座', -3.65, 2.4, .41, .33],
      ['候位', -1.33, -3.85, .41, .33], ['柜台', 3.02, .17, .355, 1.245], ['北桌客座', -3.66, 1.54, .455, .455],
      ['南桌客座', -3.66, -2.06, .455, .455]]) {
      const footprint = [[x - w, y - d], [x + w, y - d], [x + w, y + d], [x - w, y + d]];
      const clear = [[1, 0], [0, 1], f.u, f.dir].some(([u, v]) => {
        const a = outline.map(([p, q]) => p * u + q * v);
        const b = footprint.map(([p, q]) => p * u + q * v);
        return Math.max(...a) + .020 <= Math.min(...b) || Math.max(...b) + .020 <= Math.min(...a);
      });
      assert(clear, `${count} 人桌第 ${seat} 席与${name}留有间隙`);
    }
    for (const [x, y, radius] of [[2.45, -1.00, .19], [2.45, 1.10, .19], [-1.66, -1.17, .155]]) {
      const dx = x - f.x;
      const dy = y - f.y;
      const lateral = dx * f.u[0] + dy * f.u[1];
      const radial = dx * f.dir[0] + dy * f.dir[1];
      const distance = Math.hypot(Math.max(0, Math.abs(lateral) - .231), Math.max(0, -.225 - radial, radial - .285));
      assert(distance >= radius + .023, `${count} 人桌第 ${seat} 席与吧台凳或桌宠留有间隙`);
    }
    for (let stack = 0; stack < 12; stack++) {
      const [x, y] = layout.chipSlot(seat, stack);
      const dx = Math.max(0, Math.abs(x) - layout.halfLen);
      assert(Math.hypot(dx, y) <= layout.radius - .031, `${count} 人桌第 ${seat} 席的第 ${stack} 堆筹码底面位于毛毡内`);
    }
  }
}
finish('酒馆桌型、AI、升盲、独立练习和教练');
