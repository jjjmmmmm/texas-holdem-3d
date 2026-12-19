'use strict';
// 90_hud.js —— 界面：信息栏 / 座位标签 / 操作面板 / 结算面板 / 回放面板 / 音效
(function (PK) {
  const $ = (id) => document.getElementById(id);
  const STREET_NAMES = { idle: '—', preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', showdown: '摊牌', settling: '结算' };

  function cardEl(card, extra) {
    const rank = card >> 2;
    const suit = card & 3;
    const el = document.createElement('span');
    el.className = 'pcard ' + ((suit === 1 || suit === 2) ? 'red' : 'black') + (extra ? ' ' + extra : '');
    el.innerHTML = `<b>${rank === 8 ? '10' : PK.RANK_CHARS[rank]}</b><i>${PK.SUIT_SYMBOLS[suit]}</i><i class="big">${PK.SUIT_SYMBOLS[suit]}</i>`;
    return el;
  }

  function fillCards(container, cards, slots, hiddenCount) {
    const key = cards.join(',') + '|' + slots + '|' + (hiddenCount || 0);
    if (container.dataset.key === key) return;
    container.dataset.key = key;
    container.textContent = '';
    for (let k = 0; k < slots; k++) {
      if (k < (hiddenCount || 0)) {
        const back = document.createElement('span');
        back.className = 'pcard back';
        back.innerHTML = '<i class="big">♠</i>';
        container.appendChild(back);
      } else if (k < cards.length) {
        container.appendChild(cardEl(cards[k]));
      } else {
        const ph = document.createElement('span');
        ph.className = 'pcard slot';
        container.appendChild(ph);
      }
    }
  }

  PK.Hud = class Hud {
    constructor(opts) {
      this.h = opts.handlers;
      this.seats = opts.seats;
      this.portrait = false;
      this.cache = [];
      this.bubbleTimers = [];
      this.toastTimer = null;
      this.actionResolve = null;
      this.resultResolve = null;
      this.range = { min: 0, max: 0, value: 0, pot: 0, currentBet: 0, allIn: false };
      this.buildSeats();
      this.bind();
      this.setBoard([]);
      this.setHole([], 0);
      this.setInfo({ pot: 0, street: 'idle', hand: 0, actor: -1 });
    }

    buildSeats() {
      this.bubbleTimers.forEach(clearTimeout);
      this.bubbleTimers = [];
      this.cache = [];
      const wrap = $('seats');
      wrap.textContent = '';
      this.seatEls = this.seats.map((s, i) => {
        const el = document.createElement('div');
        el.className = 'seat' + (s.hero ? ' hero' : '');
        el.id = 'seat-' + i;
        el.innerHTML = `<div class="bubble"></div><div class="plate"><div class="avatar">${s.hero ? '♠' : String(i+1).padStart(2,'0')}</div>` +
          `<div class="meta"><div class="name">${s.name}<span class="tag">${s.title}</span>` +
          `<span class="role d">D</span><span class="role sb">SB</span><span class="role bb">BB</span></div>` +
          `<div class="stack"></div><div class="hand"></div></div><div class="bet"></div></div>`;
        wrap.appendChild(el);
        return el;
      });
    }

    bind() {
      const on = (id, ev, fn) => {
        const el = $(id);
        if (el) el.addEventListener(ev, fn);
      };
      on('btn-replay', 'click', () => this.h.onReplay());
      on('help-close', 'click', () => $('help').classList.add('hidden'));
      on('act-fold', 'click', () => this.answer({ type: 'fold' }));
      on('act-check', 'click', () => this.answer({ type: 'check' }));
      on('act-call', 'click', () => this.answer({ type: 'call' }));
      on('act-raise', 'click', () => this.answer({ type: 'raise', raiseTo: this.range.value }));
      document.querySelectorAll('#actions .quick button').forEach((b) => {
        b.addEventListener('click', () => this.quickSize(b.dataset.size));
      });
      const slider = $('slider');
      const fromPointer = (e) => {
        const rect = slider.getBoundingClientRect();
        const frac = PK.clamp((e.clientX - rect.left) / rect.width, 0, 1);
        const r = this.range;
        if (frac > 0.965) return this.setRaise(r.max);
        if (frac < 0.035) return this.setRaise(r.min);
        return this.setRaise(r.min + frac * (r.max - r.min));
      };
      let dragging = false;
      slider.addEventListener('pointerdown', (e) => {
        dragging = true;
        slider.setPointerCapture(e.pointerId);
        fromPointer(e);
      });
      slider.addEventListener('pointermove', (e) => { if (dragging) fromPointer(e); });
      slider.addEventListener('pointerup', (e) => {
        dragging = false;
        try { slider.releasePointerCapture(e.pointerId); } catch (err) { /* 已释放 */ }
      });
      slider.addEventListener('keydown', (e) => {
        const r = this.range;
        const step = e.shiftKey ? 1000 : PK.CHIP_UNIT;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') this.setRaise(r.value - step);
        else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') this.setRaise(r.value + step);
        else if (e.key === 'Home') this.setRaise(r.min);
        else if (e.key === 'End') this.setRaise(r.max);
        else return;
        e.preventDefault();
      });
      on('res-next', 'click', () => this.finishResult('next'));
      on('res-restart', 'click', () => this.finishResult('restart'));
      on('res-replay', 'click', () => this.finishResult('replay'));
      on('replay-close', 'click', () => this.h.onReplayExit());
      document.querySelectorAll('#replay .replay-ctl button').forEach((b) => {
        b.addEventListener('click', () => this.h.onReplayStep(b.dataset.step));
      });
    }

    setPortrait(p) {
      this.portrait = !!p;
      document.body.classList.toggle('portrait', this.portrait);
    }

    // ------------------------------------------------------------ 座位标签
    /**
     * 摆放座位标签。mode 决定标签相对锚点的方向：
     *   above  在锚点上方（对家）      below  在锚点下方（玩家自己）
     *   left   在锚点左侧（左手边座位） right  在锚点右侧（右手边座位）
     * 侧座位的筹码堆在牌位"上方"，所以标签要朝屏幕外侧放，避免压住筹码。
     */
    placeSeat(i, x, y, mode) {
      const el = this.seatEls[i];
      if (!el) return;
      const off = {
        above: 'translate(-50%, calc(-100% - 6px))',
        below: 'translate(-50%, 14px)',
        left: 'translate(calc(-100% - 10px), -50%)',
        right: 'translate(10px, -50%)',
      }[mode || 'above'];
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) ${off}`;
    }

    updateSeat(i, d) {
      const key = JSON.stringify(d);
      if (this.cache[i] === key) return;
      this.cache[i] = key;
      const el = this.seatEls[i];
      if (!el) return;
      el.classList.toggle('active', !!d.active);
      el.classList.toggle('folded', !!d.folded);
      el.classList.toggle('allin', !!d.allIn);
      el.classList.toggle('out', !!d.out);
      el.classList.toggle('winner', !!d.winner);
      el.classList.toggle('thinking', !!d.thinking);
      el.querySelector('.stack').textContent = d.out ? '出局' : PK.formatNum(d.stack);
      el.querySelector('.bet').textContent = d.streetBet > 0 ? PK.formatNum(d.streetBet) : '';
      el.querySelector('.hand').textContent = d.handName || '';
      el.querySelector('.role.d').classList.toggle('on', d.roles.indexOf('D') >= 0);
      el.querySelector('.role.sb').classList.toggle('on', d.roles.indexOf('SB') >= 0);
      el.querySelector('.role.bb').classList.toggle('on', d.roles.indexOf('BB') >= 0);
    }

    bubble(i, text, kind) {
      const el = this.seatEls[i];
      if (!el || !text) return;
      const b = el.querySelector('.bubble');
      b.textContent = text;
      b.className = 'bubble show ' + (kind || '');
      clearTimeout(this.bubbleTimers[i]);
      this.bubbleTimers[i] = setTimeout(() => b.classList.remove('show'), 1900);
    }

    // ------------------------------------------------------------ 信息栏 / 牌
    setInfo(d) {
      if (d.blinds) $('info-blinds').textContent = `${d.blinds.sb} / ${d.blinds.bb}`;
      $('info-pot').textContent = PK.formatNum(d.pot);
      $('info-street').textContent = STREET_NAMES[d.street] || d.street;
      $('info-hand').textContent = d.hand || 0;
      $('info-actor').textContent = d.actor >= 0 && this.seats[d.actor] ? this.seats[d.actor].name : '—';
      $('info-actor-wrap').classList.toggle('on', d.actor >= 0);
    }

    /** 公共牌：只显示已经发出的牌，没有牌时不画占位框。 */
    setBoard(cards) { fillCards($('board'), cards, cards.length, 0); }

    /** 玩家底牌：cards 为空时显示 hiddenCount 张牌背；两者都没有时收起托盘。 */
    setHole(cards, hiddenCount) {
      fillCards($('hole'), cards, 2, hiddenCount || 0);
      $('tray').classList.toggle('idle', !cards.length && !(hiddenCount > 0));
    }

    setHandName(text) {
      const el = $('hand-name');
      if (el.textContent !== text) el.textContent = text;
    }

    toast(text, ms) {
      const el = $('toast');
      el.textContent = text;
      el.classList.add('show');
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => el.classList.remove('show'), ms || 2200);
    }

    setReplayAvailable(ok) {
      $('btn-replay').classList.toggle('disabled', !ok);
      $('btn-replay').title = ok ? '牌局回放' : '完成一局后可回放';
    }

    setPerf(text) {
      const el = $('perf');
      if (text === null) { el.classList.add('hidden'); return; }
      el.classList.remove('hidden');
      el.textContent = text;
    }

    // ------------------------------------------------------------ 操作面板
    /** 等玩家操作。ctx: { pot, currentBet, toCall, stack }。返回 Promise<action>。 */
    waitForAction(legal, ctx) {
      const r = this.range;
      r.min = legal.minRaiseTo;
      r.max = legal.maxRaiseTo;
      r.pot = ctx.pot;
      r.currentBet = ctx.currentBet;
      r.toCall = ctx.toCall;
      r.stack = ctx.stack;
      r.value = legal.raise ? legal.minRaiseTo : 0;
      this.renderActions(legal);
      $('actions').classList.remove('hidden');
      return new Promise((resolve) => { this.actionResolve = resolve; });
    }

    /** 隐藏操作面板。cancel=true 时（进入回放）用 '__replay__' 结束等待，主循环会在回放结束后重新弹出。 */
    hideActions(cancel) {
      $('actions').classList.add('hidden');
      const r = this.actionResolve;
      this.actionResolve = null;
      if (r && cancel) r({ type: '__replay__' });
    }

    answer(action) {
      const resolve = this.actionResolve;
      if (!resolve) return;
      $('actions').classList.add('hidden');
      this.actionResolve = null;
      if (action.type === 'raise' && !this.range.value) return;
      resolve(action);
    }

    setRaise(v) {
      const r = this.range;
      let x = v;
      if (x < r.max) x = Math.max(r.min, Math.round(x / PK.CHIP_UNIT) * PK.CHIP_UNIT);
      r.value = PK.clamp(x, r.min, r.max);
      this.renderSlider();
    }

    /** 快捷额度：按"跟注后底池"的比例加注。 */
    quickSize(kind) {
      const r = this.range;
      if (kind === 'min') this.setRaise(r.min);
      else if (kind === 'allin') this.setRaise(r.max);
      else this.setRaise(r.currentBet + (r.pot + r.toCall) * (kind === 'half' ? 0.5 : 1));
    }

    renderSlider() {
      const r = this.range;
      const span = Math.max(1, r.max - r.min);
      const frac = PK.clamp((r.value - r.min) / span, 0, 1);
      $('slider').querySelector('.fill').style.width = (frac * 100).toFixed(2) + '%';
      $('slider').querySelector('.thumb').style.left = (frac * 100).toFixed(2) + '%';
      $('slider').setAttribute('aria-valuenow', String(r.value));
      $('slider').setAttribute('aria-valuemin', String(r.min));
      $('slider').setAttribute('aria-valuemax', String(r.max));
      $('raise-value').textContent = PK.formatNum(r.value);
      $('raise-label').textContent = r.value >= r.max ? '全下' : r.currentBet > 0 ? '加注到' : '下注';
      $('act-raise').innerHTML = r.value >= r.max ? `全下 <b>${PK.formatNum(r.value)}</b>`
        : `${r.currentBet > 0 ? '加注到' : '下注'} <b>${PK.formatNum(r.value)}</b>`;
    }

    renderActions(legal) {
      const fold = $('act-fold');
      const check = $('act-check');
      const call = $('act-call');
      const raise = $('act-raise');
      const r = this.range;
      fold.disabled = !legal.fold;
      check.classList.toggle('hidden', !legal.check);
      check.disabled = !legal.check;
      call.classList.toggle('hidden', !legal.call);
      call.disabled = !legal.call;
      call.innerHTML = legal.call
        ? (legal.callAmount >= r.stack ? `全下跟注 <b>${PK.formatNum(legal.callAmount)}</b>` : `跟注 <b>${PK.formatNum(legal.callAmount)}</b>`)
        : '跟注';
      raise.disabled = !legal.raise;
      $('actions').querySelector('.raise-row').classList.toggle('hidden', !legal.raise);
      this.renderSlider();
      if (!legal.raise) raise.innerHTML = legal.raiseLocked ? '不能再加注 <small>对方不足额全下</small>' : '无法加注';
    }

    // ------------------------------------------------------------ 结算面板
    /**
     * data: { result, over: '' | 'win' | 'lose', canReplay, heroHole }
     * 返回 Promise，resolve 为 'next' | 'restart' | 'replay'。
     */
    showResult(data) {
      const res = data.result;
      const over = data.over;
      $('res-title').textContent = over === 'win' ? (data.tournament ? '酒馆赛冠军' : '你赢下了整场对局') : over === 'lose' ? '本场已结束' : `第 ${res.handNo} 局结算`;
      $('res-sub').textContent = over === 'win' ? `${this.seats.length - 1} 位对手全部出局。` : over === 'lose' ? '你的筹码已用完。'
        : (res.showdown ? '摊牌' : '其余玩家全部弃牌');
      const board = $('res-board');
      board.textContent = '';
      (res.board || []).forEach((c) => board.appendChild(cardEl(c, 'small')));
      const table = $('res-table').querySelector('tbody');
      table.textContent = '';
      this.seats.forEach((s, i) => {
        const hand = res.hands.find((h) => h.seat === i);        // 摊牌时亮了牌的玩家
        const played = !data.played || data.played[i];           // 本手是否参与（已出局的座位没有参与）
        const tr = document.createElement('tr');
        if (res.winners.indexOf(i) >= 0) tr.className = 'win';
        let fate = '';
        if (hand) fate = hand.name;
        else if (!played) fate = '';
        else if (res.winners.indexOf(i) >= 0) fate = '未亮牌';     // 其他人都弃牌，赢家无需亮牌
        else fate = '弃牌';
        tr.innerHTML = `<td>${s.name}</td><td class="cards"></td><td>${fate}</td>` +
          `<td class="${res.payouts[i] > 0 ? 'plus' : res.payouts[i] < 0 ? 'minus' : ''}">${res.payouts[i] > 0 ? '+' : ''}${PK.formatNum(res.payouts[i])}</td>`;
        const cards = tr.querySelector('.cards');
        if (hand) hand.hole.forEach((c) => cards.appendChild(cardEl(c, 'small')));
        else if (data.heroHole && i === 0 && data.heroHole.length && played) data.heroHole.forEach((c) => cards.appendChild(cardEl(c, 'small')));
        else if (played) {
          const back = document.createElement('span');
          back.className = 'pcard back small';
          back.innerHTML = '<i class="big">♠</i>';
          cards.appendChild(back);
        }
        table.appendChild(tr);
      });
      $('res-pots').textContent = res.awards.map((a) =>
        `${a.label} ${PK.formatNum(a.amount)} → ${a.winners.map((w) => this.seats[w].name).join('、')}${a.bestHand ? '（' + a.bestHand + '）' : ''}`).join('　');
      $('res-replay').classList.toggle('hidden', !data.canReplay);
      $('res-next').classList.toggle('hidden', !!over);
      $('result').classList.remove('hidden');
      return new Promise((resolve) => { this.resultResolve = resolve; });
    }

    finishResult(choice) {
      $('result').classList.add('hidden');
      const r = this.resultResolve;
      this.resultResolve = null;
      if (r) r(choice);
    }

    hideResult() {
      $('result').classList.add('hidden');
    }

    /** 回放结束后把之前打开的结算面板原样显示回来（对应的 Promise 仍在等待）。 */
    showResultAgain() {
      if (this.resultResolve) $('result').classList.remove('hidden');
    }

    // ------------------------------------------------------------ 回放面板
    openReplay(record) {
      $('replay-title').textContent = `第 ${record.handNo} 局`;
      const list = $('replay-list');
      list.textContent = '';
      record.log.forEach((entry, idx) => {
        const li = document.createElement('li');
        li.dataset.index = String(idx);
        if (entry.type === 'street') {
          li.className = 'street';
          li.textContent = entry.text;
        } else if (entry.type === 'award') {
          li.className = 'award';                       // 派彩：没有座位号，只展示结果
          li.textContent = entry.text;
        } else {
          if (entry.seat === 0) li.className = 'me';
          li.innerHTML = `<span>${this.seats[entry.seat].name}</span><b>${entry.text}</b>`;
          li.addEventListener('click', () => this.h.onReplayGoto(entry.step));
        }
        list.appendChild(li);
      });
      $('replay').classList.remove('hidden');
      this.setReplayStep(0);
    }

    setReplayStep(k) {
      const items = $('replay-list').children;
      let last = null;
      Array.from(items).forEach((li, idx) => {
        const entry = this.h.replayLog[idx];
        const on = !!entry && entry.step <= k;
        li.classList.toggle('past', on);
        li.classList.toggle('current', !!entry && entry.step === k);
        if (on) last = li;
      });
      $('replay-pos').textContent = `${k} / ${this.h.replayTotal()}`;
      if (last && last.scrollIntoView) last.scrollIntoView({ block: 'nearest' });
    }
    closeReplay() {
      $('replay').classList.add('hidden');
    }

    setReplayPlaying(on) {
      const b = document.querySelector('#replay .replay-ctl button[data-step="play"]');
      if (b) b.textContent = on ? '❚❚ 暂停' : '▶ 播放';
    }
  };

  /** 极简 WebAudio 音效合成（无外部音频文件）。 */
  PK.Sfx = class {
    constructor() {
      this.ctx = null;
      this.on = true;
    }
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.45;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    tone(t, freq, dur, gain, type, output = this.master) {
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.value = freq;
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g);
      g.connect(output);
      o.start(t);
      o.stop(t + dur + 0.02);
    }
    noise(t, dur, cutoff, gain, output = this.master) {
      const rate = this.ctx.sampleRate;
      const n = Math.floor(rate * dur);
      const buf = this.ctx.createBuffer(1, n, rate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = cutoff;
      f.Q.value = 0.8;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(f);
      f.connect(g);
      g.connect(output);
      src.start(t);
    }
    play(name) {
      const ctx = this.ctx;
      if (!this.on || !ctx || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      if (name === 'card') this.noise(t, 0.05, 2600, 0.16);
      else if (name === 'chip') [0, 0.035, 0.07].forEach((d, i) => this.tone(t + d, 2500 + i * 380, 0.05, 0.05));
      else if (name === 'win') [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(t + i * 0.09, f, 0.32, 0.11, 'triangle'));
      else if (name === 'victory') [261.63, 392, 523.25, 659.25, 783.99].forEach((f, i) => this.tone(t + i * 0.065, f, 0.64, 0.08, 'triangle'));
      else if (name === 'shoveReady') {
        this.tone(t, 68, .26, .18, 'triangle');
        this.tone(t + .16, 53, .19, .11, 'sine');
      }
      else if (name === 'shovePush') {
        this.noise(t, .22, 870, .09);
        [880, 1430, 1880].forEach((f, i) => this.tone(t + i * .044, f, .06, .043, 'triangle'));
      }
      else if (name === 'shoveImpact') {
        this.tone(t, 62, .30, .26, 'triangle');
        this.noise(t, .14, 980, .19);
        [2850, 2110, 3050].forEach((f, i) => this.tone(t + i * .028, f, .12, .075, 'triangle'));
      }
      else if (name === 'reveal') {
        this.noise(t, .09, 1850, .14);
        this.tone(t + .035, 494, .19, .08, 'triangle');
      }
      else if (name === 'fold') this.noise(t, 0.12, 520, 0.07);
      else if (name === 'click') this.tone(t, 1200, 0.04, 0.05);
      else if (name === 'cup') {
        this.tone(t, 1340, 0.18, 0.045, 'sine');
        this.tone(t + 0.08, 2250, 0.13, 0.026, 'sine');
        this.noise(t, 0.09, 790, 0.02);
      }
      else if (name === 'allin') {
        this.tone(t, 88, 0.32, 0.15, 'triangle');
        this.noise(t, 0.18, 330, 0.13);
      }
    }
  };
})(globalThis.PK);
