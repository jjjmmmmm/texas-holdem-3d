'use strict';
// Paired, fixed-stack duplicate deals. Each policy sees the same seat, cards,
// button and independent opponent RNG streams even when action sequences differ.
const { PK } = require('./harness');
require('../src/js/35_tavern_rules.js');
const { execFileSync } = require('node:child_process');
const old = { ...PK };
for (const file of ['30_ai', '35_tavern_rules']) {
  const code = execFileSync('rtk', ['proxy', 'git', 'show', '7327988:src/js/' + file + '.js'],
    { cwd: __dirname, encoding: 'utf8' });
  Function('globalThis', code)({ PK: old });
}
const batches = Number(process.argv[2] || 1);
const tests = process.argv.slice(3);
function advice(pk, engine) {
  const d = pk.readDecision(engine, 0);
  const a = pk.coachAdvice(d);
  const move = { type: a.action, raiseTo: a.raiseTo };
  if (pk === old && a.action === 'raise') {
    // In the original version the suggested total is only exposed in the text.
    move.raiseTo = Number(a.details.join('').match(/下注到 ([\d,]+)/)[1].replaceAll(',', ''));
  }
  return move;
}
function run(test, batch) {
  const opponents = test.endsWith('New') ? PK : old;
  const coach = test.startsWith('old') || test.startsWith('legacy') ? old : PK;
  const rng = new PK.RNG(Number(process.env.DEAL_SEED || 912731) + batch * 91);
  let net = 0, profitable = 0, losses = 0, won = 0, vpip = 0, pfr = 0;
  for (let h = 0; h < 200; h++) {
    const players = Array.from({ length: 8 }, (_, i) => ({ name: 'P' + i, stack: 10000 }));
    const eng = new PK.PokerEngine(players);
    eng.button = h % 8;
    eng.startHand(rng.int(4294967296));
    const streams = players.map(() => new PK.RNG(rng.int(4294967296)));
    const ids = rng.shuffle([0, 1, 2, 3, 4, 5, 6]);
    const playerId = h % 7;
    const history = [];
    while (eng.phase === 'betting') {
      const i = eng.toAct;
      const pk = i ? opponents : coach;
      const mv = !i && !/^(bot|legacy)/.test(test) ? advice(coach, eng) :
        pk.aiDecide(eng, i, streams[i].next, { profile: pk.AI_PROFILES[i ? ids[i - 1] : playerId], sims: 260 });
      if (!i && process.env.TRACE) {
        const a = PK.coachAdvice(PK.readDecision(eng,0));
        history.push(eng.street+' '+a.label+' '+a.reason+' '+Math.round(a.equity*100)+'%');
      }
      eng.act(i, mv);
    }
    const pre = eng.publicActions.filter(a => !a.seat && a.street === 'preflop');
    vpip += Number(pre.some(a => ['call', 'raise', 'bet'].includes(a.kind)));
    pfr += Number(pre.some(a => ['raise', 'bet'].includes(a.kind)));
    const profit = eng.players[0].stack - 10000;
    if (process.env.TRACE && Math.abs(profit)>=2200)
      console.log(profit,PK.cardsStr(eng.players[0].hole),PK.cardsStr(eng.board),history.join(' / '));
    net += profit;
    won += Number(eng.result.awards.some(p => p.winners.includes(0)));
    profitable += Number(profit > 0);
    losses += Number(profit < 0);
  }
  console.log(JSON.stringify({test, batch, won, profitable, losses, net, bb: net / 200, vpip, pfr}));
  return net;
}
for (const name of tests.length ? tests : ['oldOld', 'newOld', 'oldNew', 'newNew', 'botOld']) {
  let total = 0;
  for (let b = 0; b < batches; ++b) total += run(name, b);
  console.log(name, batches * 200, 'hands', total / 200, 'BB');
}
