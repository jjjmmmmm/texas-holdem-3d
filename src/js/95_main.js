'use strict';
// 95_main.js —— 启动加载、对局流程、回放控制、渲染循环、自动化测试钩子
(function (PK) {
  const HERO = 0;
  const params = new URLSearchParams(location.search);
  const DEBUG = params.has('debug');
  const AUTO = params.has('auto') ? (Number(params.get('auto')) || 3) : 0;      // ?auto=局数：AI 代打玩家
  const STOP_AT = params.get('stopAt') || '';                                    // ?stopAt=flop|turn|river|showdown：自动测试定格
  const $ = (id) => document.getElementById(id);

  const tableOptions = PK.readTableSettings(params);
  const seats = PK.makeSeats(tableOptions, new PK.RNG(PK.randomSeed()));
  // 移动端减少蒙特卡洛采样次数，保证决策在几十毫秒内完成
  const IS_MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 500;
  PK.SIM_COUNT = IS_MOBILE ? 140 : 260;

  const errors = [];
  PK.getErrors = () => errors.slice();
  window.addEventListener('error', (e) => errors.push(String(e.message || e)));
  window.addEventListener('unhandledrejection', (e) => errors.push('unhandledrejection: ' + String(e.reason)));

  class Game {
    constructor(stage, view, hud, sfx) {
      this.stage = stage;
      this.view = view;
      this.hud = hud;
      this.sfx = sfx;
      this.options = tableOptions;
      this.seats = seats;
      this.speed = Number(params.get('speed')) || (this.options.motion === 'fast' ? 2 : 1);
      this.view.speed = this.speed;
      this.view.reduceMotion = this.options.motion === 'off';
      this.aiRng = new PK.RNG(PK.randomSeed());
      this.records = [];
      this.replaying = false;
      this.replayWaiters = [];
      this.stopped = false;
      this.sessionActive = false;
      this.ending = false;
      this.autoHands = AUTO;
      this.handsPlayed = 0;
      this.stats = { hands: 0, showdowns: 0, awards: 0, flights: 0 };
    }

    newEngine() {
      this.engine = new PK.PokerEngine(seats.map((s) => ({ name: s.name, stack: PK.START_STACK })));
      this.engine.button = this.aiRng.int(seats.length);
      this.view.engine = this.engine;
      this.view.chips.reset(seats.length);
      this.live = { stacks: this.engine.players.map((p) => p.stack), events: [], done: false };
    }

    start(options = this.options) {
      if (this.sessionActive || this.ending) return;
      this.options = options;
      seats.splice(0, seats.length, ...PK.makeSeats(options, this.aiRng));
      this.hud.buildSeats();
      document.body.dataset.seats = String(seats.length);
      this.view.layout.seats = seats.length;
      this.view.cards.resetDeck();
      this.view.reduceMotion = options.motion === 'off';
      this.stage.location = 'table';
      this.tableCamera = 'player';
      this.stage.selectTavernCamera('table');
      this.view.env.setTableActive(true, options.room);
      const { feltTopY, feltRadius, feltHalfLen } = this.view.assets;
      Object.assign(this.view.layout, { feltY: feltTopY, radius: feltRadius, halfLen: feltHalfLen });
      this.stage.updateProjection();
      this.view.applyLayout(false);
      this.stopped = false;
      this.sessionActive = true;
      this.lounge.updateSessionUi();
      this.newEngine();
      this.refresh();
      this.tableLoop = this.handLoop().catch((err) => {
        errors.push('game: ' + String(err && err.stack || err));
        console.error(err);
        if (this.autoHands) this.finishAuto();
      });
    }

    async leaveTable() {
      if (!this.sessionActive || this.ending) return;
      this.ending = true;
      this.stopped = true;
      if (this.replaying) await this.exitReplay();
      this.hud.hideActions(true);
      this.hud.finishResult('leave');
      await this.tableLoop;
      this.view.flush();
      this.view.clearHighlights();
      this.view.chips.reset([]);
      for (const button of Object.keys(this.view.buttons)) this.view.placeButton(button, -1, false);
      this.hud.setBoard([]);
      this.hud.setHole([], 0);
      this.hud.setReplayAvailable(false);
      this.hud.setInfo({ pot: 0, street: 'idle', hand: 0, actor: -1 });
      this.lounge.clearLiveHint();
      $('table-equity').textContent = '';
      $('table-banner').classList.add('hidden');
      this.records = [];
      this.engine = this.record = this.lastResult = this.live = null;
      this.view.engine = null;
      this.resultOpen = false;
      this.sessionActive = false;
      this.ending = false;
      this.showBar();
    }

    showBar() {
      this.showRoom('bar');
    }

    showRoom(location) {
      if (this.sessionActive) return;
      if (location !== 'free' && !this.stage.lobbyViews[location]) return;
      if (location !== 'free') this.lastRoomCamera = location;
      this.stage.location = location;
      this.view.env.setTableActive(false);
      this.stage.selectTavernCamera(location);
      this.lounge.updateSessionUi();
    }

    showTableCamera(name) {
      if (!this.sessionActive || this.ending) return;
      if (this.replaying || this.view.shove) {
        this.hud.toast('回放或特写结束后可切换机位');
        return;
      }
      this.tableCamera = name;
      this.lounge.updateCameraUi();
      return this.stage.flyTo(this.stage.tableView(name), this.view.reduceMotion ? 0 : .58);
    }

    waitReplay() {
      if (!this.replaying) return Promise.resolve();
      return new Promise((resolve) => this.replayWaiters.push(resolve));
    }

    /** 从事件生成回放列表的条目。step = 看到这条记录时已执行了多少个动作。 */
    pushLog(events, step) {
      const log = this.record.log;
      for (const ev of events) {
        if (ev.type === 'blind' || ev.type === 'refund') log.push({ step, seat: ev.seat, text: PK.describeAction(ev) });
        else if (ev.type === 'action') log.push({ step, seat: ev.seat, text: PK.describeAction(ev) });
        else if (ev.type === 'street') log.push({ step, type: 'street', text: PK.STREET_NAMES[ev.street] + (ev.cards.length ? '：' + PK.cardsStr(ev.cards) : '') });
        else if (ev.type === 'showdown') for (const h of ev.hands) log.push({ step, seat: h.seat, text: `亮牌 ${PK.cardsStr(h.hole)}（${h.name}）` });
        else if (ev.type === 'award') log.push({ step, type: 'award', text: `${ev.label} ${PK.formatNum(ev.amount)} → ${ev.winners.map((w) => seats[w].name).join('、')}` });
      }
    }

    /** AI "思考"时间：走游戏时钟（而不是 setTimeout），节奏越快思考越短。 */
    async think(seat) {
      if (this.view.reduceMotion) return;
      const profile = PK.AI_PROFILES[seat === HERO ? 1 : seats[seat].profile];
      const ms = profile.think[0] + this.aiRng.next() * (profile.think[1] - profile.think[0]);
      this.hud.updateSeat(seat, this.seatData(seat, { thinking: true }));
      await this.view.wait((Math.max(160, ms) / 1000) * Math.sqrt(this.speed));
    }

    seatData(seat, extra, eng = this.engine) {
      const p = eng.players[seat];
      const res = eng.phase === 'done' ? eng.result : null;
      const hand = res && res.hands.find((h) => h.seat === seat);
      const roles = [];
      if (eng.phase !== 'idle' && eng.handNo > 0 && !p.out) {
        if (eng.button === seat) roles.push('D');
        if (eng.bbSeat === seat) roles.push('BB');
        if (eng.sbSeat === seat && eng.sbSeat !== eng.button) roles.push('SB');
      }
      return Object.assign({
        stack: p.stack,
        streetBet: eng.phase === 'betting' ? p.streetBet : 0,
        folded: p.folded && !p.out,
        allIn: p.allIn,
        out: p.out,
        active: eng.phase === 'betting' && eng.toAct === seat,
        winner: !!(res && res.winners.indexOf(seat) >= 0),
        roles,
        handName: hand ? hand.name : '',
        thinking: false,
      }, extra || {});
    }

    refresh(engine) {
      const eng = engine || this.engine;
      const hud = this.hud;
      this.stage.invalidate();
      hud.setInfo({ pot: eng.pot(), street: eng.street, hand: eng.handNo, actor: eng.phase === 'betting' ? eng.toAct : -1, blinds: eng.blinds });
      this.view.env.updateDisplay(eng.handNo, eng.blinds, eng.pot());
      for (let i = 0; i < eng.players.length; i++) hud.updateSeat(i, this.seatData(i, null, eng));
      hud.setBoard(eng.board);
      const hero = eng.players[HERO];
      hud.setHole(hero.hole, 0);
      hud.setHandName(hero.hole.length && eng.board.length >= 3 ? PK.handLabel(hero.hole.concat(eng.board)) : '');
      this.view.engine = eng;
    }

    async handLoop() {
      const view = this.view;
      const hud = this.hud;
      while (!this.stopped) {
        await this.waitReplay();
        if (this.stopped) return;
        if (this.engine.active().length < 2) {
          const over = this.engine.players[HERO].out ? 'lose' : 'win';
          if (!this.autoHands) await hud.showResult({ result: this.lastResult, over, canReplay: true, heroHole: [], played: seats.map(() => true) });
          if (this.stopped) return;
          this.newEngine();
          hud.setReplayAvailable(false);
          continue;
        }
        // ---- 回放记录：同一副牌 + 同一串动作 = 可完整重放的一手
        this.engine.blinds = PK.handBlinds(this.options.mode, this.engine.handNo);
        const record = {
          handNo: this.engine.handNo + 1, seed: PK.randomSeed(), button: this.engine.button,
          seats, blinds: this.engine.blinds, decisions: [],
          reads: this.engine.publicReads?.map(r => ({...r})),
          stacks: this.engine.players.map((p) => p.stack), actions: [], log: [], result: null,
        };
        this.record = record;
        this.live = { stacks: record.stacks, events: [], done: false };
        let ev = this.engine.startHand(record.seed);
        this.pushLog(ev, 0);
        this.live.events.push(...ev);
        await view.play(ev);
        this.refresh();
        while (this.engine.phase === 'betting') {
          await this.waitReplay();
          if (this.stopped) return;
          const seat = this.engine.toAct;
          let action;
          const before = { pot: this.engine.pot(), toCall: this.engine.toCall(seat) };
          if (seat === HERO) record.decisions.push({ step: record.actions.length, hasBet: before.toCall > 0 });
          if (seat === HERO && !this.autoHands) {
            for (;;) {
              this.lounge.showLiveHint();
              action = await hud.waitForAction(this.heroLegal(), this.heroCtx());
              if (this.stopped) return;
              if (action.type !== '__replay__') break;
              await this.waitReplay();
              if (this.stopped) return;
              this.refresh();
            }
            this.lounge.clearLiveHint();
            this.sfx.play('click');
          } else {
            await this.think(seat);
            await this.waitReplay();
            if (this.stopped) return;
            const profile = PK.AI_PROFILES[seat === HERO ? 1 : seats[seat].profile];
            action = PK.aiDecide(this.engine, seat, this.aiRng.next, { profile, sims: PK.SIM_COUNT });
          }
          if (this.stopped) return;
          record.actions.push({ seat, type: action.type, raiseTo: action.raiseTo });
          ev = this.engine.act(seat, action);
          if (seat !== HERO && this.options.mode !== 'strangers') {
            this.lounge.observe(seats[seat].profile, ev[0], before);
          }
          this.pushLog(ev, record.actions.length);
          this.live.events.push(...ev);
          await view.play(ev);
          this.refresh();
          if (this.autoHands && STOP_AT && this.handsPlayed + 1 >= this.autoHands && this.engine.street === STOP_AT) {
            await this.freeze();
          }
        }
        if (this.stopped) return;
        // ---- 本手结束
        record.result = this.engine.result;
        PK.updateReads(this.engine);
        this.lastResult = this.engine.result;
        this.records.push(record);
        if (this.records.length > 60) this.records.shift();
        this.handsPlayed += 1;
        this.stats.hands += 1;
        if (this.engine.result.showdown) this.stats.showdowns += 1;
        this.stats.awards += this.engine.result.awards.length;
        hud.setReplayAvailable(true);
        this.refresh();
        const over = this.engine.players[HERO].out ? 'lose' : this.engine.active().length < 2 ? 'win' : '';
        await this.lounge.onResult(record, over);
        if (this.stopped) return;
        let choice = 'next';
        if (!this.autoHands) {
          const show = () => hud.showResult({
            result: this.engine.result, over, canReplay: true, heroHole: this.engine.players[HERO].hole,
            played: this.engine.startStacks.map((s) => s > 0), tournament: this.options.mode === 'tournament',
          });
          this.resultOpen = true;
          choice = await show();
          while (!this.stopped && choice === 'replay') {
            await this.enterReplay();
            if (this.stopped) return;
            choice = await show();
          }
          this.resultOpen = false;
        } else {
          await this.view.wait(0.26);
        }
        if (this.stopped) return;
        if (this.autoHands && this.handsPlayed >= this.autoHands) {
          this.finishAuto();
          return;
        }
        if (choice === 'restart' || over) {
          await view.prepareNextHand();              // 先把上一手的牌收回牌靴、清掉高亮，否则新一局会无牌可发
          this.newEngine();
          this.records = [];
          hud.setReplayAvailable(false);
          this.refresh();
          continue;
        }
        await view.prepareNextHand();
        this.live.done = true;
      }
    }

    heroLegal() { return this.engine.legalActions(HERO); }

    heroCtx() {
      return {
        pot: this.engine.pot(), currentBet: this.engine.currentBet,
        toCall: this.engine.toCall(HERO), stack: this.engine.players[HERO].stack,
      };
    }

    // ------------------------------------------------------------ 回放
    /**
     * 进入回放（可从结算面板或工具栏触发）。返回的 Promise 在"这次回放结束"时 resolve，
     * 所以主循环可以写成：await enterReplay(); 然后再把结算面板显示回来。
     */
    enterReplay() {
      if (this.replaying) return this.replayDone || Promise.resolve();
      if (!this.records.length) {
        this.hud.toast('完成一局后才能回放');
        return Promise.resolve();
      }
      this.replaying = true;
      this.replayDone = new Promise((resolve) => { this.finishReplaySession = resolve; });
      this.startReplay(this.records[this.records.length - 1]);      // 不等待：回放期间由用户控制步进
      return this.replayDone;
    }

    /** 回放会话令牌：退出时自增，使"进入过程中"的异步步骤自行中止，避免与现场重建打架。 */
    newReplayToken() {
      this.replayToken = (this.replayToken || 0) + 1;
      return this.replayToken;
    }

    async startReplay(record) {
      const token = this.newReplayToken();
      this.hud.hideResult();
      this.hud.hideActions(true);
      this.lounge.clearLiveHint();
      const view = this.view;
      view.suspended = true;
      view.flush();
      await view.enterOverhead();
      if (token !== this.replayToken) return;
      view.suspended = false;
      this.replayState = { record, engine: null, applied: 0, playing: false, queue: Promise.resolve() };
      this.hud.h.replayLog = record.log;
      this.hud.h.replayTotal = () => record.actions.length;
      await this.replayBuild(0);
      if (token !== this.replayToken) return;
      this.hud.openReplay(record);
      if (this.autoHands) {
        await this.replayGoto(record.actions.length);
        await this.view.wait(0.6);
        if (token !== this.replayToken) return;
        await this.exitReplay();
      }
    }

    /** 从头瞬间重建到"已执行 k 个动作"的状态。 */
    async replayBuild(k) {
      const st = this.replayState;
      const view = this.view;
      view.flush();
      view.clearHighlights();
      view.chips.reset(st.record.stacks);                // 按这一手开局时各家的实际筹码摆放
      const { engine, events } = PK.rebuildHand(st.record, k);
      st.engine = engine;
      await view.play(events, { instant: true });
      st.applied = k;
      this.refresh(st.engine);
      this.hud.setReplayStep(k);
      this.lounge.updateReplayPractice();
    }

    replayGoto(k) {
      const st = this.replayState;
      if (!st) return Promise.resolve();
      st.queue = st.queue.then(() => {
        if (this.replayState === st && !st.exiting) return this.moveReplay(st, k);
      });
      return st.queue;
    }

    async moveReplay(st, k) {
      const total = st.record.actions.length;
      k = PK.clamp(k, 0, total);
      if (k < st.applied || st.engine === null) return this.replayBuild(k);
      for (let i = st.applied; i < k; i++) {
        const ev = st.engine.act(st.record.actions[i].seat, st.record.actions[i]);
        await this.view.play(ev);
      }
      st.applied = k;
      this.refresh(st.engine);
      this.hud.setReplayStep(k);
      this.lounge.updateReplayPractice();
      return undefined;
    }

    async replayCommand(cmd) {
      const st = this.replayState;
      if (!st) return;
      const total = st.record.actions.length;
      if (cmd === 'play') {
        st.playing = !st.playing;
        this.hud.setReplayPlaying(st.playing);
        this.lounge.updateReplayPractice();
        while (st.playing && st.applied < total && this.replayState === st) {
          await this.replayGoto(st.applied + 1);
          await this.view.wait(0.65);
        }
        st.playing = false;
        this.hud.setReplayPlaying(false);
        this.lounge.updateReplayPractice();
        return;
      }
      if (cmd === 'first') await this.replayGoto(0);
      else if (cmd === 'prev') await this.replayGoto(st.applied - 1);
      else if (cmd === 'next') await this.replayGoto(st.applied + 1);
      else if (cmd === 'last') await this.replayGoto(total);
    }

    /** 退出回放：相机飞回、按已发生的事件瞬间重建实时现场，然后放行被回放阻塞的主循环。 */
    async exitReplay() {
      const st = this.replayState;
      if (st && st.exiting) return;
      const token = this.newReplayToken();                  // 让仍在进行的"进入"步骤中止
      if (st) {
        st.playing = false;
        st.exiting = true;
        await st.queue;
      }
      this.replayState = null;
      this.lounge.updateReplayPractice();
      this.hud.closeReplay();
      this.hud.setReplayPlaying(false);
      const view = this.view;
      view.suspended = true;
      if (view.stage.overhead) await view.exitOverhead();
      if (token !== this.replayToken) return;
      await this.rebuildLive();
      if (token !== this.replayToken) return;
      view.suspended = false;
      this.replaying = false;
      const waiters = this.replayWaiters.splice(0);
      for (const w of waiters) w();
      this.hud.showResultAgain();                           // 回放前如果结算面板开着，原样显示回来
      this.refresh();
      if (this.finishReplaySession) {
        const done = this.finishReplaySession;
        this.finishReplaySession = null;
        done();
      }
    }

    /** 用本手（或上一手）的全部事件瞬间重建实时现场。 */
    async rebuildLive() {
      const view = this.view;
      view.flush();
      view.clearHighlights();
      view.chips.reset(this.live.stacks);                // 按本手开局时各家的实际筹码摆放
      view.suspended = false;                              // 重建期间必须让事件真正播放（瞬间模式）
      view.instant = true;
      view.chips.instant = true;
      view.cards.instant = true;
      for (const ev of this.live.events) await view.play([ev], { instant: true });
      if (this.live.done) await view.prepareNextHand();
      view.instant = false;
      view.chips.instant = false;
      view.cards.instant = false;
      view.suspended = true;
    }

    // ------------------------------------------------------------ 其它
    setSpeed(v) {
      this.speed = v;
      this.view.speed = v;
    }

    /** 自动测试：定格在某个阶段，供无头浏览器截图。 */
    async freeze() {
      this.frozen = true;
      document.title = 'PK_FROZEN';
      await new Promise(() => {});                 // 不再推进
      return undefined;
    }

    finishAuto() {
      const total = this.engine.players.reduce((s, p) => s + p.stack, 0);
      const out = {
        ok: errors.length === 0,
        errors: errors.slice(0, 10),
        hands: this.stats.hands,
        showdowns: this.stats.showdowns,
        firstFrameMs: Math.round(PK.firstFrameMs || 0),
        totalChips: total,
        stacks: this.engine.players.map((p) => p.stack),
        potChips: this.view.chips.totalOf('pot'),
        seatChips: seats.map((_, i) => this.view.chips.totalOf('seat' + i)),
        records: this.records.length,
        drawCalls: this.stage.renderer.info.render.calls,
        triangles: this.stage.renderer.info.render.triangles,
      };
      const el = $('testout');
      if (el) el.textContent = JSON.stringify(out);
      window.__PK_TEST = out;
      document.title = 'PK_TEST_DONE';
    }
  }

  // ---------------------------------------------------------------- 启动
  PK.boot = async function () {
    const bar = $('load-bar');
    const status = $('load-status');
    const setStatus = (text, frac) => {
      if (status) status.textContent = text;
      if (bar) bar.style.width = Math.round(frac * 100) + '%';
    };
    try {
      const t0 = performance.now();
      PK.timing = { moduleStartMs: MODULE_START_MS, assetsMs: 0, sceneMs: 0, shaderMs: 0, firstFrameMs: 0, ownMs: 0 };
      setStatus('解码内嵌的 3D 资产…', 0.04);
      const assets = await PK.loadAssets(THREE, GLTFLoader, GLB_B64, (f, name) =>
        setStatus(`加载模型 ${Math.max(1, Math.round(f * PK.ASSET_COUNT))}/${PK.ASSET_COUNT}`, 0.04 + f * 0.62));
      PK.timing.assetsMs = performance.now() - t0;
      setStatus('搭建牌桌与灯光…', 0.7);
      const stage = PK.createStage($('gl'));
      stage.resize();
      window.addEventListener('resize', () => {
        if (stage.width !== innerWidth || stage.height !== innerHeight) stage.resize();
      });
      const sfx = new PK.Sfx();
      let game = null;
      const handlers = {
        onReplay: () => { if (game) game.enterReplay(); },
        onReplayExit: () => { if (game) game.exitReplay(); },
        onReplayStep: (cmd) => { if (game) game.replayCommand(cmd); },
        onReplayGoto: (k) => { if (game) game.replayGoto(k); },
        replayLog: [],
        replayTotal: () => 0,
      };
      const hud = new PK.Hud({ handlers, seats });
      hud.setPortrait(stage.portrait);
      hud.setReplayAvailable(false);
      const hooks = {
        onHandStart: () => { $('table-equity').textContent = ''; game.turnEquity = null; },
        onDeal: () => { if (!view.rebuilding) sfx.play('card'); },
        onBlind: (ev) => { if (!view.rebuilding) { sfx.play('chip'); hud.bubble(ev.seat, PK.describeAction(ev), 'blind'); } },
        shouldFeatureShove: () => !game.autoHands && !game.replaying,
        onShoveStart: (ev) => {
          document.body.dataset.shot = 'shove';
          document.body.dataset.shovePhase = 'ready';
          game.lounge.flash('allin', '全下', seats[ev.seat].name + ' · ' + PK.formatNum(ev.raiseTo || ev.amount));
          sfx.play('shoveReady');
        },
        onShovePush: () => {
          document.body.dataset.shovePhase = 'push';
          sfx.play('shovePush');
        },
        onShoveImpact: () => {
          document.body.dataset.shovePhase = 'impact';
          hud.setInfo({ pot: view.chips.totalOf('pot'), street: game.engine.publicActions.at(-1).street,
            hand: game.engine.handNo, actor: -1 });
          sfx.play('shoveImpact');
        },
        onShoveEnd: () => {
          delete document.body.dataset.shot;
          delete document.body.dataset.shovePhase;
          game.lounge.clearFlash('allin');
        },
        onActionStart: (ev, closeup) => {
          if (closeup || !ev.allIn || game.replaying || view.instant || game.autoHands) return;
          game.lounge.flash('allin', '全下', seats[ev.seat].name + ' · ' + PK.formatNum(ev.raiseTo || ev.amount), 1150);
          view.ring(view.layout.seatFrame(ev.seat).cards, 0xff9f3d, .092, .83);
          view.ring(view.layout.potSlot(0), 0xf4ba6a, .115, .95);
        },
        onAction: (ev, closeup) => {
          if (!view.rebuilding) {
            if (!closeup) sfx.play(ev.kind === 'fold' ? 'fold' : ev.kind === 'check' ? 'click' : ev.allIn ? 'allin' : 'chip');
            hud.bubble(ev.seat, PK.describeAction(ev), ev.kind + (ev.allIn ? ' allin' : ''));
          }
        },
        onStreetStart: (ev) => {
          if (!ev.cards.length || game.replaying || view.instant || game.autoHands) return;
          const dramatic = ev.runout && ev.street === 'river';
          game.lounge.flash('street', PK.STREET_NAMES[ev.street], dramatic ? '最后一张公共牌' : '', dramatic ? 1850 : 720);
          if (dramatic) sfx.play('shoveReady');
        },
        onStreet: (ev) => {
          hud.setBoard(view.publicBoard);
          if (!game.replaying && !game.autoHands && !view.instant) sfx.play(ev.street === 'river' && ev.runout ? 'reveal' : 'card');
        },
        onRunout: (hands, board) => {
          const shares = PK.runoutEquities(hands, board);
          const hero = hands.findIndex((hand) => hand.seat === HERO);
          if (!game.replaying && board.length === 4 && hero >= 0) game.turnEquity = shares[hero];
          $('table-equity').textContent = '摊牌权益 · ' + hands.map((h, i) => seats[h.seat].name + ' ' + shares[i] + '%').join(' / ');
        },
        onShowdown: () => {
          $('table-equity').textContent = '';
          if (game.replaying || view.instant || game.autoHands) return;
          game.lounge.flash('showdown', '摊牌', '高亮标出获胜的五张牌', 760);
          sfx.play('reveal');
        },
        onRefund: (ev) => { if (!view.rebuilding) hud.toast(`${seats[ev.seat].name} 收回未被跟注的 ${PK.formatNum(ev.amount)}`); },
        onAwardStart: (ev) => {
          if (game.replaying || view.instant || game.autoHands) return;
          hud.setInfo({ pot: view.chips.totalOf('pot'), street: 'settling', hand: game.engine.handNo, actor: -1 });
          const comeback = ev.label === '主池' && ev.winners.length === 1 && ev.winners[0] === HERO &&
            game.turnEquity !== null && game.turnEquity <= 30;
          game.lounge.flash('award', comeback ? '河牌逆转' : ev.label + '结算',
            ev.winners.map((seat) => seats[seat].name).join('、') + ' · ' + PK.formatNum(ev.amount));
          for (const seat of ev.winners) view.ring(view.layout.seatFrame(seat).cards, 0xffcf86, .075, .70);
        },
        onAward: (ev) => {
          if (view.rebuilding) return;
          sfx.play('chip');
          if (view.instant || game.replaying) hud.toast(`${ev.winners.map((w) => seats[w].name).join('、')} 赢得${ev.label} ${PK.formatNum(ev.amount)}`, 1600);
        },
        onAwardEnd: () => game.lounge.clearFlash('award'),
      };
      const view = new PK.TableView(stage, assets, { hooks, seats: seats.length });
      stage.onOrientation = (portrait) => {
        hud.setPortrait(portrait);
        view.setLayout(portrait);
      };
      view.speed = Number(params.get('speed')) || 1;
      game = new Game(stage, view, hud, sfx);
      game.lounge = new PK.Lounge(game);
      PK.game = game;
      document.body.dataset.seats = String(seats.length);
      const autoStart = DEBUG || AUTO || STOP_AT;
      if (autoStart) {
        view.env.setTableActive(true, game.options.room);
        stage.updateProjection();
        stage.applyView(stage.defaultView());
        view.env.update(0);
      } else game.showBar();
      const graphics = $('graphics-status');
      const glCanvas = stage.renderer.domElement;
      let graphicsLost = false;
      let restorePending = false;
      let interruptCompile;
      graphics.addEventListener('cancel', (event) => event.preventDefault());
      glCanvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        graphicsLost = true;
        restorePending = false;
        interruptCompile?.();
        $('graphics-message').textContent = '正在等待图形恢复。当前牌局已暂停。';
        if (!graphics.open) graphics.showModal();
      });
      glCanvas.addEventListener('webglcontextrestored', () => {
        graphicsLost = false;
        restorePending = true;
        stage.invalidate(true);
      });
      PK.timing.sceneMs = performance.now() - t0 - PK.timing.assetsMs;
      setStatus('预编译着色器…', 0.9);
      const tShader = performance.now();
      try {
        if (stage.renderer.compileAsync) {
          const interrupted = new Promise((resolve) => { interruptCompile = resolve; });
          await Promise.race([stage.renderer.compileAsync(stage.scene, stage.renderCamera), interrupted]);
        }
      } catch (err) {
        errors.push('compileAsync: ' + String(err));
      } finally {
        interruptCompile = null;
      }
      PK.timing.shaderMs = performance.now() - tShader;
      // 首帧
      if (!graphicsLost && !restorePending) {
        view.env.prepareFrame();
        stage.renderer.render(stage.scene, stage.renderCamera);
        stage.needsFrame = false;
      }
      PK.firstFrameMs = performance.now();                       // 自页面导航开始的全程耗时（含 CDN 下载 three.js）
      PK.timing.firstFrameMs = PK.firstFrameMs;
      PK.timing.ownMs = PK.firstFrameMs - MODULE_START_MS;       // 页面自身耗时（模块开始执行 → 首帧）
      setStatus('完成', 1);
      const loading = $('loading');
      loading.classList.add('hidden');
      if (DEBUG) console.log('[poker] 首帧渲染耗时', Math.round(PK.firstFrameMs), 'ms');

      // 高刷新率屏幕仍按最多 60 Hz 推进。后台保留游戏时钟，GPU 只在前台画面变化时工作。
      const frameInterval = 1000 / 60;
      let last = performance.now();
      let nextTick = last;
      let perfStart = last;
      let perfFrames = 0;
      const anchor = new THREE.Vector3();
      const tick = (dt) => {
        if (stage.renderCamera === stage.camera) {
          stage.controls.update();
          stage.keepCameraInside();
        } else stage.updateWalkCamera(dt);
        view.update(dt);
      };

      const render = (force = false) => {
        if (document.hidden || graphicsLost || restorePending || (!force && !stage.needsFrame)) return;
        view.env.prepareFrame();
        stage.camera.updateMatrixWorld();
        for (let i = 0; i < seats.length; i++) {
          const el = hud.seatEls[i];
          if (i === HERO) continue;                   // 玩家自己的名牌固定在界面角落，不随 3D 投影
          const mode = view.layout.labelMode(i,stage.controls.getAzimuthalAngle());
          anchor.copy(view.layout.labelAnchor(i,mode)).project(stage.camera);
          const vis = anchor.z < 1 && Math.abs(anchor.x) < 1.15 && Math.abs(anchor.y) < 1.15;
          if (vis) hud.placeSeat(i, ((anchor.x + 1) / 2) * stage.width, ((1 - anchor.y) / 2) * stage.height, mode);
          el.style.opacity = vis ? '1' : '0';
        }
        stage.renderer.render(stage.scene, stage.renderCamera);
        stage.needsFrame = false;
        perfFrames++;
      };

      const frame = (now) => {
        requestAnimationFrame(frame);
        if (document.hidden || graphicsLost || now + .35 < nextTick) return;
        if (now - nextTick >= frameInterval) nextTick = now;
        nextTick += frameInterval;
        if (restorePending) {
          restorePending = false;
          try {
            stage.rebuildReflection();
            render(true);
            graphics.close();
            hud.toast('3D 画面已恢复', 2000);
          } catch (err) {
            graphicsLost = true;
            errors.push('graphics restore: ' + String(err));
            $('graphics-message').textContent = '3D 画面恢复失败。可重新打开游戏页面。';
          }
          last = now;
          return;
        }
        const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
        last = now;
        tick(dt);
        render();
        if (DEBUG && now - perfStart >= 500) {
          const info = stage.renderer.info.render;
          const fps = Math.round(perfFrames * 1000 / (now - perfStart));
          hud.setPerf(`${fps} fps · draw calls ${info.calls} · 三角面 ${info.triangles.toLocaleString('en-US')} · 首帧 ${Math.round(PK.firstFrameMs)} ms`);
          perfStart = now;
          perfFrames = 0;
        }
      };
      requestAnimationFrame(frame);
      document.addEventListener('visibilitychange', () => {
        last = nextTick = performance.now();
        stage.invalidate();
      });
      setInterval(() => {
        const now = performance.now();
        if (document.hidden && game.sessionActive && !graphicsLost && !restorePending && now - last > 250) {
          tick(Math.min(1.0, (now - last) / 1000));
          last = now;
        }
      }, 100);

      /** 测试钩子：按 60Hz 步进游戏时钟 seconds 秒，然后渲染一帧。返回游戏时钟。 */
      PK.step = async (seconds) => {
        if (graphicsLost || restorePending) return view.clock;
        const n = Math.max(1, Math.round(seconds * 60));
        const dt = seconds / n;
        for (let i = 0; i < n; i++) {
          tick(dt);
          if (i % 3 === 0) await null;              // 让出微任务队列，使游戏循环里的 await 得以继续
        }
        render(true);
        return view.clock;
      };

      if (params.has('noreplay')) $('btn-replay').classList.add('hidden');
      if (autoStart) game.start();
    } catch (err) {
      console.error(err);
      errors.push('boot: ' + String(err && err.stack || err));
      if (status) status.textContent = '加载失败：' + (err && err.message ? err.message : err) + '（需要联网从 CDN 加载 three.js）';
      const testout = $('testout');
      if (testout) testout.textContent = JSON.stringify({ ok: false, errors: errors.slice(0, 10) });
      document.title = 'PK_TEST_DONE';
    }
  };

  // ready 在首帧渲染完成后 resolve；页面模块用顶层 await 等它，使 load 事件在首帧之后触发
  PK.ready = PK.boot();
})(globalThis.PK);
