'use strict';
// 20_engine.js —— 无限注德州扑克规则引擎（纯状态机，不依赖渲染，可在 Node 中测试）
//
// 牌的编码见 10_eval.js。座位 0..n-1 按顺时针排列（座位 i 的下家是 (i+1)%n）。
// 引擎只负责规则与金额，每次调用返回一组"事件"，由视图层按顺序播放动画。
(function (PK) {
  const STREETS = ['preflop', 'flop', 'turn', 'river'];
  PK.STREET_NAMES = { preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌' };
  PK.CHIP_UNIT = 25;                                   // 最小筹码面值，所有金额都是它的整数倍

  class PokerEngine {
    constructor(players, blinds = PK.BLINDS) {
      this.blinds = { ...blinds };
      this.players = players.map((p, id) => ({
        id, name: p.name, stack: p.stack,
        hole: [], folded: false, allIn: false, streetBet: 0, totalBet: 0,
        acted: false,          // 自上次"完整加注"以来是否已行动
        locked: false,         // 面对他人不足额的全下加注且自己已行动过 → 不能再加注
        out: p.stack <= 0,     // 已出局
        last: null,            // 本轮最后一次动作（供界面显示）
      }));
      this.button = 0;
      this.phase = 'idle';     // idle | betting | showdown | done | over
      this.street = 'preflop';
      this.board = [];
      this.handNo = 0;
      this.currentBet = 0;
      this.minRaise = this.blinds.bb;
      this.toAct = null;
      this.result = null;
      this.startStacks = [];
      this.order = [];         // 本手按顺时针排列的在局座位（order[0] 是按钮下家）
      this.publicActions = [];
    }

    get n() { return this.players.length; }
    active() { return this.players.filter((p) => !p.out); }
    inHand() { return this.players.filter((p) => !p.out && !p.folded); }
    able() { return this.players.filter((p) => !p.out && !p.folded && !p.allIn); }
    pot() {
      let s = 0;
      for (const p of this.players) s += p.totalBet;
      return s;
    }
    nextSeat(i) { return (i + 1) % this.n; }
    nextActiveFrom(i) {
      let k = this.nextSeat(i);
      while (this.players[k].out) k = this.nextSeat(k);
      return k;
    }
    toCall(seat) { return this.currentBet - this.players[seat].streetBet; }

    commit(seat, amount) {
      const p = this.players[seat];
      if (!(amount > 0) || amount > p.stack) throw new Error(`座位 ${seat} 投入 ${amount} 非法（剩余 ${p.stack}）`);
      if (amount % PK.CHIP_UNIT !== 0) throw new Error(`投入金额 ${amount} 不是 ${PK.CHIP_UNIT} 的整数倍`);
      p.stack -= amount;
      p.streetBet += amount;
      p.totalBet += amount;
      if (p.stack === 0) p.allIn = true;
    }

    /** 从 from 的下家开始顺时针找下一个需要行动的玩家；没有则返回 null（本轮下注结束）。 */
    findNextToAct(from) {
      for (let k = this.nextSeat(from), steps = 0; steps < this.n; k = this.nextSeat(k), steps++) {
        const p = this.players[k];
        if (!p.out && !p.folded && !p.allIn && (!p.acted || p.streetBet < this.currentBet)) return k;
      }
      return null;
    }

    legalActions(seat) {
      const p = this.players[seat];
      if (this.phase !== 'betting' || this.toAct !== seat) return { canAct: false, toCall: 0 };
      const toCall = this.toCall(seat);
      const maxTo = p.streetBet + p.stack;
      const minTo = this.currentBet + this.minRaise;
      const canRaise = !p.locked && p.stack > toCall;
      return {
        canAct: true,
        toCall,
        callAmount: Math.min(toCall, p.stack),
        fold: toCall > 0,
        check: toCall === 0,
        call: toCall > 0,
        raise: canRaise,
        raiseLocked: p.locked && p.stack > toCall,
        minRaiseTo: Math.min(minTo, maxTo),
        maxRaiseTo: maxTo,
        allInOnly: canRaise && maxTo < minTo,
      };
    }

    postBlind(seat, amount, kind) {
      const p = this.players[seat];
      const pay = Math.min(amount, p.stack);
      this.commit(seat, pay);
      p.last = { kind: 'blind', blind: kind, amount: pay };
      return [{ type: 'blind', seat, blind: kind, amount: pay, allIn: p.allIn }];
    }

    /**
     * 开始一手。seed 决定洗牌（回放时用同一个 seed）。deck 可选，供测试注入固定牌序。
     */
    startHand(seed, deck) {
      const ev = [];
      const active = this.active();
      if (active.length < 2) {
        this.phase = 'over';
        this.result = null;                 // 对局已结束，不留上一手的陈旧结果
        return ev;
      }
      this.handNo += 1;
      this.seed = seed >>> 0;
      this.button = this.nextActiveFrom(this.button);      // 按钮顺时针移到下一个在局座位
      const n = active.length;
      for (const p of this.players) {
        p.hole = [];
        p.folded = p.out;
        p.allIn = false;
        p.streetBet = 0;
        p.totalBet = 0;
        p.acted = false;
        p.locked = false;
        p.last = null;
      }
      this.startStacks = this.players.map((p) => p.stack);
      this.board = [];
      this.publicActions = [];
      this.result = null;
      this.phase = 'dealing';
      this.order = [];
      let s = this.button;
      for (let k = 0; k < n; k++) {
        s = this.nextActiveFrom(s);
        this.order.push(s);
      }
      const headsUp = n === 2;
      const sbSeat = headsUp ? this.button : this.order[0];   // 单挑时按钮位是小盲
      const bbSeat = headsUp ? this.order[0] : this.order[1];
      this.sbSeat = sbSeat;
      this.bbSeat = bbSeat;
      ev.push({ type: 'handStart', handNo: this.handNo, button: this.button, sb: sbSeat, bb: bbSeat, stacks: this.startStacks.slice() });
      ev.push(...this.postBlind(sbSeat, this.blinds.sb, 'sb'));
      ev.push(...this.postBlind(bbSeat, this.blinds.bb, 'bb'));

      this.deck = Array.isArray(deck) ? deck.slice() : new PK.RNG(this.seed).shuffle(Array.from(PK.makeDeck()));
      this.deckPos = 0;
      for (let round = 0; round < 2; round++) {
        let k = sbSeat;
        for (let i = 0; i < n; i++) {
          const card = this.deck[this.deckPos++];
          this.players[k].hole.push(card);
          ev.push({ type: 'deal', seat: k, round, card });
          k = this.nextActiveFrom(k);
        }
      }

      this.currentBet = this.blinds.bb;
      this.minRaise = this.blinds.bb;
      this.street = 'preflop';
      this.phase = 'betting';
      ev.push({ type: 'street', street: 'preflop', cards: [] });
      this.toAct = this.findNextToAct(bbSeat);
      if (this.toAct === null) this.endBettingRound(ev);
      return ev;
    }

    /**
     * 执行一个动作。action = { type: 'fold' | 'check' | 'call' | 'raise' | 'allin', raiseTo? }
     * raise / allin 的 raiseTo 是"本轮累计下注到多少"。返回由此产生的全部事件。
     */
    act(seat, action) {
      const p = this.players[seat];
      if (this.phase !== 'betting' || this.toAct !== seat) {
        throw new Error(`现在轮到座位 ${this.toAct} 行动，而不是 ${seat}`);
      }
      const legal = this.legalActions(seat);
      const toCall = legal.toCall;
      const potBefore = this.pot();
      const ev = [];
      let kind = action.type;
      // 筹码不够跟注时，"全下"就是一次不足额的全下跟注
      if (kind === 'allin' && !legal.raise && legal.call) kind = 'call';
      if (kind === 'fold') {
        if (!legal.fold) throw new Error('无人下注，不能弃牌');
        p.folded = true;
        p.last = { kind: 'fold' };
        ev.push({ type: 'action', seat, kind: 'fold' });
      } else if (kind === 'check') {
        if (!legal.check) throw new Error('面对下注，不能过牌');
        p.last = { kind: 'check' };
        ev.push({ type: 'action', seat, kind: 'check' });
      } else if (kind === 'call') {
        if (!legal.call) throw new Error('无人下注，无需跟注');
        const pay = legal.callAmount;
        this.commit(seat, pay);
        const short = p.allIn && pay < toCall;
        p.last = { kind: 'call', amount: pay, allIn: p.allIn };
        ev.push({ type: 'action', seat, kind: 'call', amount: pay, allIn: p.allIn, short });
      } else if (kind === 'raise' || kind === 'allin') {
        if (!legal.raise) throw new Error('当前不能加注');
        const maxTo = legal.maxRaiseTo;
        let raiseTo = kind === 'allin' ? maxTo : action.raiseTo;
        if (!Number.isFinite(raiseTo)) throw new Error('加注额度非法');
        raiseTo = Math.round(raiseTo / PK.CHIP_UNIT) * PK.CHIP_UNIT;
        // 严格校验：额度必须落在 [最小加注到位, 全部筹码] 内；筹码不足以做完整加注时只能是全下
        if (raiseTo > maxTo) throw new Error(`加注到 ${raiseTo} 超过手中筹码 ${maxTo}`);
        if (raiseTo <= this.currentBet) throw new Error('加注额度必须高于当前下注');
        if (raiseTo < legal.minRaiseTo && raiseTo !== maxTo) {
          throw new Error(`加注到 ${raiseTo} 低于最小加注到位 ${legal.minRaiseTo}`);
        }
        const wasBet = this.currentBet === 0;
        const inc = raiseTo - this.currentBet;
        const full = inc >= this.minRaise;
        const pay = raiseTo - p.streetBet;
        this.commit(seat, pay);
        if (full) {
          this.minRaise = inc;
          for (const q of this.players) {
            if (q !== p) {
              q.acted = false;
              q.locked = false;
            }
          }
        } else {
          // 短全下累计达到完整加注时，对该玩家重新开放加注。
          for (const q of this.players) if (q !== p && q.acted) q.locked = raiseTo - q.streetBet < this.minRaise;
        }
        this.currentBet = raiseTo;
        kind = wasBet ? 'bet' : 'raise';
        p.last = { kind, amount: pay, raiseTo, allIn: p.allIn };
        ev.push({ type: 'action', seat, kind, amount: pay, raiseTo, allIn: p.allIn, shortRaise: !full });
      } else {
        throw new Error('未知动作: ' + kind);
      }
      const { amount, raiseTo, allIn } = ev[0];
      this.publicActions.push({ seat, kind, amount, raiseTo, allIn, potBefore, street: this.street, boardCount: this.board.length });
      p.acted = true;
      if (this.inHand().length === 1) {
        this.closeHand(ev);
        return ev;
      }
      this.toAct = this.findNextToAct(seat);
      if (this.toAct === null) this.endBettingRound(ev);
      return ev;
    }

    dealStreet() {
      const count = this.street === 'flop' ? 3 : 1;
      const cards = [];
      for (let i = 0; i < count; i++) {
        const c = this.deck[this.deckPos++];
        cards.push(c);
        this.board.push(c);
      }
      return cards;
    }

    endBettingRound(ev) {
      this.toAct = null;
      const able = this.able();
      if (this.street === 'river' || able.length <= 1) {
        // 没有更多下注轮了：把公共牌发完，然后结算
        if (this.board.length < 5) {
          ev.push({ type: 'runout', hands: this.inHand().map((p) => ({ seat: p.id, hole: p.hole.slice() })) });
        }
        while (this.board.length < 5) {
          this.street = this.board.length === 0 ? 'flop' : this.board.length === 3 ? 'turn' : 'river';
          ev.push({ type: 'street', street: this.street, cards: this.dealStreet(), runout: true });
        }
        this.closeHand(ev);
        return;
      }
      this.street = STREETS[STREETS.indexOf(this.street) + 1];
      for (const p of this.players) {
        p.streetBet = 0;
        p.acted = false;
        p.locked = false;
        p.last = null;
      }
      this.currentBet = 0;
      this.minRaise = this.blinds.bb;
      ev.push({ type: 'street', street: this.street, cards: this.dealStreet() });
      this.toAct = this.findNextToAct(this.button);
      if (this.toAct === null) this.endBettingRound(ev);
    }

    /** 退还未被任何人跟注的那部分下注（包括已弃牌者的贡献在内比较）。 */
    refundUncalled() {
      let topSeat = -1, top = 0, second = 0;
      this.players.forEach((p, i) => {
        if (p.totalBet > top) {
          second = top;
          top = p.totalBet;
          topSeat = i;
        } else if (p.totalBet > second) {
          second = p.totalBet;
        }
      });
      const excess = top - second;
      if (excess <= 0 || this.players[topSeat].folded) return [];
      const p = this.players[topSeat];
      p.totalBet -= excess;
      p.stack += excess;
      p.allIn = p.stack === 0;
      return [{ type: 'refund', seat: topSeat, amount: excess }];
    }

    /**
     * 边池划分：按每人本手总投入分层；已弃牌者的死钱按其投入层级并入对应池，
     * 但只有未弃牌且投入达到该层的玩家有资格赢得该池。
     */
    computePots() {
      const live = this.inHand();
      const levels = [...new Set(live.map((p) => p.totalBet))].sort((a, b) => a - b);
      const pots = [];
      let prev = 0;
      for (const lvl of levels) {
        let amount = 0;
        const eligible = [];
        for (const p of this.players) {
          if (p.totalBet <= 0) continue;
          amount += Math.max(0, Math.min(p.totalBet, lvl) - Math.min(p.totalBet, prev));
          if (!p.out && !p.folded && p.totalBet >= lvl) eligible.push(p.id);
        }
        if (amount > 0) pots.push({ amount, eligible });
        prev = lvl;
      }
      return pots;
    }

    closeHand(ev) {
      const inHand = this.inHand();
      this.phase = 'showdown';
      const awards = [];
      let hands = [];
      if (inHand.length === 1) {
        // 无人应战：唯一的玩家直接拿走整个底池（其中含他自己的下注），不做退还拆分
        const w = inHand[0];
        const amount = this.pot();
        awards.push({ amount, eligible: [w.id], winners: [w.id], shares: { [w.id]: amount }, uncontested: true, label: '底池' });
      } else {
        ev.push(...this.refundUncalled());      // 摊牌前先退还未被跟注的部分，保证边池金额正确
        hands = inHand.map((p) => {
          const e = PK.evaluate7(p.hole.concat(this.board));
          return { seat: p.id, hole: p.hole.slice(), score: e.score, kind: e.kind, name: e.name, bestIdx: e.bestIdx };
        });
        const pots = this.computePots();
        pots.forEach((pot, idx) => {
          const elig = hands.filter((h) => pot.eligible.includes(h.seat));
          const best = Math.max(...elig.map((h) => h.score));
          const winners = elig.filter((h) => h.score === best).map((h) => h.seat);
          winners.sort((a, b) => this.order.indexOf(a) - this.order.indexOf(b));   // 零头筹码给按钮下家
          const units = pot.amount / PK.CHIP_UNIT;
          if (!Number.isInteger(units)) throw new Error('底池金额不是最小筹码的整数倍: ' + pot.amount);
          const base = Math.floor(units / winners.length) * PK.CHIP_UNIT;
          let rem = pot.amount - base * winners.length;
          const shares = {};
          for (const w of winners) {
            const extra = rem > 0 ? PK.CHIP_UNIT : 0;
            rem -= extra;
            shares[w] = base + extra;
          }
          awards.push({
            amount: pot.amount, eligible: pot.eligible.slice(), winners, shares,
            label: idx === 0 ? '主池' : '边池 ' + idx, bestHand: PK.handName(best),
          });
        });
        ev.push({ type: 'showdown', board: this.board.slice(), hands });
      }
      for (const a of awards) {
        for (const id of Object.keys(a.shares)) this.players[id].stack += a.shares[id];
      }
      for (const p of this.players) p.totalBet = 0;
      const eliminated = [];
      for (const p of this.players) {
        if (p.stack <= 0 && !p.out) {
          p.out = true;
          eliminated.push(p.id);
        }
      }
      this.phase = 'done';
      this.street = 'showdown';
      this.result = {
        handNo: this.handNo,
        board: this.board.slice(),
        showdown: inHand.length > 1,
        hands,
        awards,
        payouts: this.players.map((p, i) => p.stack - this.startStacks[i]),
        winners: [...new Set(awards.flatMap((a) => a.winners))],
        eliminated,
        pot: awards.reduce((sum, a) => sum + a.amount, 0),
      };
      for (const a of awards) ev.push(Object.assign({ type: 'award' }, a));
      ev.push({ type: 'handEnd', result: this.result });
    }
  }

  PK.PokerEngine = PokerEngine;

  /** 动作的中文描述（日志 / 结算面板用）。 */
  PK.describeAction = function (ev) {
    if (ev.type === 'blind') return (ev.blind === 'sb' ? '小盲 ' : '大盲 ') + PK.formatNum(ev.amount);
    if (ev.type === 'refund') return '收回未被跟注的 ' + PK.formatNum(ev.amount);
    if (ev.type !== 'action') return '';
    switch (ev.kind) {
      case 'fold': return '弃牌';
      case 'check': return '过牌';
      case 'call': return ev.allIn ? '全下跟注 ' + PK.formatNum(ev.amount) : '跟注 ' + PK.formatNum(ev.amount);
      case 'bet': return (ev.allIn ? '全下 ' : '下注 ') + PK.formatNum(ev.raiseTo);
      case 'raise': return (ev.allIn ? '全下加注到 ' : '加注到 ') + PK.formatNum(ev.raiseTo);
      default: return ev.kind;
    }
  };
})(globalThis.PK);
