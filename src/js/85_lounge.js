'use strict';
// 酒馆界面与持久化，练习保持独立引擎。
(function (PK) {
  const $ = (id) => document.getElementById(id);
  const storeKey = 'holdem-tavern-v1';
  const drinks = PK.DRINKS;
  const keepsakes = {
    drink: ['常客的第一杯', '点过一杯饮品', '软木杯垫'],
    rabbit: ['靠窗小客人', '查看桌边的垂耳兔', '垂耳兔摆件'],
    note: ['有据可查', '记下一位对手的公开打法', '手记书签'],
    practice: ['再想一步', '完成一次重打练习', '练习桌杯垫'],
    puzzles: ['河牌过后', '解完三道牌局谜题', '河牌唱片'],
    tournament: ['末局的灯', '完成一场短锦标赛', '锦标赛纪念杯垫'],
    champion: ['酒馆冠军', '赢下一场短锦标赛', '冠军餐牌'],
  };

  function load() {
    try {
      const value = JSON.parse(localStorage.getItem(storeKey));
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    }
    catch (_) { return {}; }
  }

  PK.readTableSettings = function (params) {
    let source = load().table || {};
    try { source = JSON.parse(params.get('table')) || source; } catch (_) { /* 使用本地设置 */ }
    if (params.has('seats')) source = { ...source, count: Number(params.get('seats')) };
    if (params.has('room')) source = { ...source, room: params.get('room') };
    return PK.tableOptions(source);
  };

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function button(text, onClick, className) {
    const node = element('button', text, className);
    node.type = 'button';
    node.addEventListener('click', onClick);
    return node;
  }

  PK.Lounge = class {
    constructor(game) {
      this.game = game;
      this.dialog = $('lounge');
      this.body = $('lounge-body');
      this.state = load();
      const savedAudio = this.state.audio || {};
      this.state.audio = {
        music: savedAudio.music !== false,
        effects: savedAudio.effects !== false,
        volume: Number.isFinite(savedAudio.volume) ? savedAudio.volume : .34,
        song: PK.TRACKS[savedAudio.song] ? savedAudio.song : 0,
      };
      this.state.stats = this.state.stats || {};
      this.state.notes = this.state.notes || {};
      this.state.badges = Array.isArray(this.state.badges) ? this.state.badges : [];
      this.state.solved = Array.isArray(this.state.solved) ? this.state.solved : [];
      this.audio = new PK.TavernAudio(game.sfx, this.state.audio);
      const player = this.audio.track;
      const musicUi = () => {
        $('song-title').textContent = PK.TRACKS[this.audio.song].name;
        $('music-toggle').setAttribute('aria-label',player.paused ? '播放音乐' : '暂停音乐');
        $('jukebox').classList.toggle('playing', !player.paused);
      };
      for (const event of ['play','pause','loadedmetadata']) player.addEventListener(event,musicUi);
      musicUi();
      $('music-toggle').onclick = () => {
        this.state.audio.music = player.paused;
        this.audio.start();
        this.audio.apply();
        this.save();
      };
      $('music-next').onclick = () => {
        this.audio.start();
        this.audio.selectSong((this.audio.song+1) % PK.TRACKS.length);
        musicUi();
        this.save();
      };
      for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, event => {
        if (!event.target.closest('#jukebox')) this.audio.start();
      }, { once: true });
      $('lounge-close').onclick = () => this.dialog.close();
      $('btn-table').onclick = () => this.openTable();
      $('btn-bar').onclick = () => this.openBar();
      this.bindCameraMenu();
      $('btn-leave').onclick = $('res-leave').onclick = () => this.openLeave();
      $('btn-notebook').onclick = () => this.openNotes();
      $('btn-puzzles').onclick = () => this.openPuzzles();
      $('btn-settings').onclick = () => this.openSettings();
      $('res-review').onclick = () => this.openReview(this.game.records.at(-1));
      $('res-ledger').onclick = () => this.openLedger();
      $('replay-practice').onclick = () => {
        const replay = this.game.replayState;
        if (!replay || replay.playing || this.game.options.coach === 'off') return;
        this.beginPractice(replay.record, replay.applied);
      };
      if (drinks[this.state.drink]) this.game.view.env.setDrink(this.state.drink);
      document.body.dataset.motion = game.options.motion;
      this.bindBarPicking();
    }

    save() {
      try { localStorage.setItem(storeKey, JSON.stringify(this.state)); } catch (_) { /* 可继续游玩 */ }
    }

    heading(title, panel = '') {
      $('camera-menu').open = false;
      $('lounge-title').textContent = title;
      this.dialog.dataset.panel = panel;
      this.body.replaceChildren();
      this.body.scrollTop = 0;
      if (!this.dialog.open) this.dialog.showModal();
    }

    bindBarPicking() {
      const { stage, view } = this.game;
      const canvas = stage.renderer.domElement;
      const ray = new THREE.Raycaster();
      const cursor = new THREE.Vector2();
      const walls = ['Backdrop', 'VipDoor'].map((name) => stage.scene.getObjectByName(name));
      let origin;
      canvas.addEventListener('pointerdown', (event) => { origin = [event.clientX, event.clientY]; });
      canvas.addEventListener('click', (event) => {
        if (this.game.sessionActive || this.dialog.open ||
          !origin || Math.hypot(event.clientX - origin[0], event.clientY - origin[1]) > 7) return;
        const r = canvas.getBoundingClientRect();
        cursor.set((event.clientX - r.left) / r.width * 2 - 1, 1 - (event.clientY - r.top) / r.height * 2);
        ray.setFromCamera(cursor, stage.renderCamera);
        const [hit] = ray.intersectObject(view.env.bar, true);
        if (!hit) return;
        const [wall] = ray.intersectObjects(walls, true);
        if (!wall || wall.distance >= hit.distance) this.openBar();
      });
    }

    bindCameraMenu() {
      const menu = $('camera-menu');
      const summary = menu.querySelector('summary');
      for (const button of menu.querySelectorAll('[data-view]')) {
        button.onclick = () => {
          menu.open = false;
          if (this.game.sessionActive) this.game.showTableCamera(button.dataset.view);
          else this.game.showRoom(button.dataset.view);
          if (this.game.stage.location === 'free') this.game.stage.renderer.domElement.focus({ preventScroll: true });
          else summary.focus();
        };
      }
      $('walk-home').onclick = () => this.game.stage.resetWalkCamera();
      document.addEventListener('pointerdown', (event) => { if (!menu.contains(event.target)) menu.open = false; });
      document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || this.dialog.open) return;
        if (menu.open) {
          menu.open = false;
          summary.focus();
        } else if (this.game.stage.location === 'free') {
          this.game.showRoom(this.game.lastRoomCamera);
          summary.focus();
        } else return;
        event.preventDefault();
      });
    }

    updateCameraUi() {
      const active = this.game.sessionActive;
      const group = $(active ? 'table-cameras' : 'gallery-cameras');
      const name = active ? this.game.tableCamera : this.game.stage.location;
      document.body.dataset.camera = name;
      const selected = group.querySelector(`[data-view="${name}"]`);
      for (const button of group.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button === selected));
      $('camera-selection').textContent = selected?.textContent || '';
      $('camera-help').classList.toggle('hidden', name !== 'free');
    }

    updateSessionUi() {
      const active = this.game.sessionActive;
      document.body.dataset.session = active ? 'table' : 'bar';
      $('btn-table').classList.toggle('hidden', active);
      $('btn-leave').classList.toggle('hidden', !active);
      $('btn-bar').querySelector('span').textContent = active ? '点单' : '吧台酒单';
      $('gallery-cameras').classList.toggle('hidden', active);
      $('table-cameras').classList.toggle('hidden', !active);
      this.updateCameraUi();
    }

    openLeave() {
      if (!this.game.sessionActive || this.game.ending) return;
      this.heading('结束本桌');
      this.body.append(element('p', '结束本桌后将回到吧台。当前筹码、手牌和本桌回放随本桌结束。'),
        button('结束并回吧台', () => {
          this.dialog.close();
          this.game.leaveTable();
        }, 'primary'));
    }

    openTable() {
      this.heading('开一桌','book');
      this.body.append($('table-settings').content.cloneNode(true));
      const form = this.body.querySelector('form');
      const fields = form.elements;
      const options = this.game.options;
      ['count', 'mode', 'visibility', 'coach'].forEach((key) => { fields[key].value = options[key]; });
      fields.room.value = ['standard', 'vip'].includes(this.game.stage.location) ? this.game.stage.location : options.room;
      const list = form.querySelector('.invite-list');
      PK.AI_PROFILES.forEach((profile, id) => {
        const label = element('label');
        const input = element('input');
        input.type = 'checkbox';
        input.name = 'regular';
        input.value = id;
        input.checked = options.regulars.includes(id);
        label.append(input, profile.name);
        list.append(label);
      });
      const inputs = Array.from(list.querySelectorAll('input'));
      const update = () => {
        const max = Number(fields.count.value) - 1;
        const selected = inputs.filter((input) => input.checked);
        selected.slice(max).forEach((input) => { input.checked = false; });
        const strangers = fields.mode.value === 'strangers';
        const full = inputs.filter((input) => input.checked).length === max;
        fields.visibility.disabled = strangers;
        for (const input of inputs) input.disabled = strangers || (full && !input.checked);
        form.querySelector('#invite-limit').textContent = `最多 ${max} 位`;
        form.querySelector('.form-note').textContent = strangers ? '每次开桌随机分配身份与策略。' : '剩余座位由酒馆安排。';
        if (fields.mode.value === 'tournament') form.querySelector('.form-note').textContent += '每 4 手升盲。';
      };
      form.onchange = update;
      update();
      form.onsubmit = (event) => {
        event.preventDefault();
        const table = PK.tableOptions({ ...options, count: fields.count.value, room: fields.room.value, mode: fields.mode.value,
          coach: fields.coach.value, visibility: fields.visibility.value, regulars: inputs.filter((input) => input.checked).map((input) => Number(input.value)) });
        this.state.table = table;
        this.save();
        this.dialog.close();
        this.game.start(table);
      };
    }

    openBar() {
      const active = this.game.sessionActive;
      if (!active) this.game.showBar();
      this.heading(active ? '桌边点单' : '吧台酒单', active ? '' : 'bar');
      const list = element('div', '', 'lounge-list');
      const vessels = {
        whisky: 'M6 9h22l-2 23H8zM7 18h20M11 20l7-2 2 7-7 2z',
        wine: 'M10 5h14c3 12 2 16-7 16S7 17 10 5M9 13h16M17 21v11m-6 0h12',
        ale: 'M8 6h17l-3 26H11zM8 12h16M12 17l1 10M10 6q1-5 6-2 5-3 7 2',
        negroni: 'M6 12h22l-2 20H8zM7 19h20M18 12a6 6 0 1 1 10 1M23 6v6',
        gin: 'M10 7h14l-1 25H11zM10 15h14M17 19l5-16h6M14 22h1m3 4h1',
        tonic: 'M10 8h14l-1 24H11zM10 14h14M11 18a6 6 0 0 0 10 5zM9 10a5 5 0 1 1 8-3',
        coffee: 'M5 14h20q0 14-10 14T5 14M25 16h3q5 6-5 7M3 31h27M11 10Q8 7 11 4m6 6q-3-3 0-6',
      };
      for (const [id, drink] of Object.entries(drinks)) {
        const row = element('div', '', 'lounge-row');
        const mark = element('span','','vessel');
        mark.innerHTML = '<svg viewBox="0 0 34 36" aria-hidden="true"><path d="'+vessels[id]+'"/></svg>';
        const caption = element('div', '', 'drink-caption');
        caption.append(element('strong', drink.name), element('small', drink.detail));
        row.append(mark,caption);
        const order = button('点单', () => {
          this.state.drink = id;
          this.game.view.env.setDrink?.(id);
          this.game.sfx.play('cup');
          this.unlock('drink');
          this.save();
          this.dialog.close();
          this.game.hud.toast(drink.message, 3800);
        });
        order.setAttribute('aria-label', `点单 ${drink.name}`);
        row.append(order);
        list.append(row);
      }
      const rabbit = element('div', '', 'lounge-row rabbit-row');
      rabbit.append(element('span', '垂耳兔'), element('small', '靠窗软垫'));
      rabbit.append(button('看看它', () => {
        this.unlock('rabbit');
        this.dialog.close();
        this.game.view.env.inspectPet?.();
        this.game.hud.toast('小垂耳在暖灯边。', 3200);
      }));
      list.append(rabbit);
      this.body.append(list);
    }

    observe(profile, action, before) {
      if (this.game.autoHands || action.type !== 'action') return;
      this.state.stats[profile] = PK.recordAction(this.state.stats[profile], action, before);
    }

    openNotes() {
      this.heading('常客手记');
      const { options, seats } = this.game;
      if (this.game.records.length) this.body.append(button('本桌账单', () => this.openLedger(), 'text-button'));
      if (options.visibility === 'hidden') {
        this.body.append(element('p', '此桌隐藏风格和观察记录。请根据实际行动判断。', 'form-note'));
      } else {
        for (const [i,seat] of seats.slice(1).entries()) {
          const p = PK.AI_PROFILES[seat.profile];
          const stats = this.state.stats[seat.profile];
          const row = element('section', '', 'note-row');
          row.append(element('h3', seat.name));
          if (options.visibility === 'open') row.append(element('p', p.title + ' · ' + p.note));
          const read = this.game.engine?.publicReads?.[i+1];
          if (read?.hands) row.append(element('p', '本桌 '+read.hands+' 手，主动入池 '+read.voluntary+
            ' 手，翻牌前加注 '+read.opens+' 手。','session-read'));
          row.append(element('p', stats ? `主动下注或加注 ${stats.bets} / ${stats.actions} 次。面对较大压力弃牌 ${stats.pressureFolds} / ${stats.facedPressure} 次。` : '还没有公开行动记录。'));
          const input = element('input');
          input.maxLength = 60;
          input.value = this.state.notes[seat.profile] || '';
          input.placeholder = '写下你的判断';
          input.setAttribute('aria-label', `${seat.name}的观察笔记`);
          input.onchange = () => {
            this.state.notes[seat.profile] = input.value.trim();
            if (this.state.notes[seat.profile] && stats?.actions) this.unlock('note');
            this.save();
          };
          row.append(input);
          this.body.append(row);
        }
      }
      this.body.append(button('查看成就陈列', () => this.openShelf(), 'text-button'));
    }

    openLedger() {
      const records = this.game.records;
      if (!records.length) return;
      this.heading('本桌账单','ledger');
      const signed = n => (n>0 ? '+' : '') + PK.formatNum(n);
      const values = [records[0].stacks[0],...records.map(r => r.stacks[0]+r.result.payouts[0])];
      const net = values.at(-1)-PK.START_STACK;
      const summary = element('div','','ledger-total');
      summary.append(element('span','第 '+records.at(-1).handNo+' 手后　·　本桌净额'),
        element('strong', signed(net),net>=0?'plus':'minus'));
      const low = Math.min(...values)-100, hi = Math.max(...values)+100;
      const y = n => (90-80*(n-low)/(hi-low)).toFixed(2);
      const path = values.map((n,i) => (i*440/records.length).toFixed(2)+','+y(n)).join(' ');
      const chart = element('figure','','ledger-chart');
      chart.innerHTML = '<svg viewBox="-4 0 448 100" role="img" aria-label="每手结算后筹码走势">'+
        '<path d="M0 '+y(values[0])+'h440" stroke="currentColor" stroke-dasharray="2 6" opacity=".45"/>'+
        '<polyline fill="none" stroke="currentColor" stroke-width="2" points="'+path+'"/>'+
        '<circle cx="440" cy="'+y(values.at(-1))+'" r="3.5" fill="currentColor"/></svg>';
      chart.append(element('figcaption','最近 '+records.length+' 手　 ·　 '+PK.formatNum(values[0])+' → '+PK.formatNum(values.at(-1))+' 筹码'));
      this.body.append(summary,chart);
      const coach = this.game.options.coach !== 'off';
      this.body.append(element('h3', coach ? '逐手复盘' : '每手盈亏'));
      for (const record of [...records].reverse()) {
        const row = element('div','','ledger-line');
        const delta = record.result.payouts[0];
        const hand = record.result.hands.find(h=>h.seat===0);
        row.append(element('span','第 '+record.handNo+' 手'),element('span',hand?.name ||
          (record.actions.some(a=>a.seat===0 && a.type==='fold') ? '弃牌' : '未摊牌')),
          element('b',signed(delta),delta>0?'plus':delta<0?'minus':''));
        if (coach && record.decisions.length) row.append(button('复盘',()=>this.openReview(record,true)));
        this.body.append(row);
      }
    }

    openShelf() {
      this.heading('成就陈列');
      for (const [id, [name, task, reward]] of Object.entries(keepsakes)) {
        const row = element('section', '', 'note-row shelf-row');
        const unlocked = this.state.badges.includes(id);
        row.append(element('h3', name), element('p', unlocked ? '已获得 · ' + reward : task));
        if (unlocked && id === 'puzzles') row.append(button('播放唱片', () => { this.audio.selectSong(1); this.save(); }));
        else if (unlocked && id === 'rabbit') row.append(button('移动摆件', () => {
          this.game.view.env.movePet();
          this.dialog.close();
        }));
        else if (unlocked) row.append(button('摆上桌', () => {
          this.game.view.env.setKeepsake?.(id);
          this.dialog.close();
          this.game.hud.toast(reward + '已摆在你的座位旁。');
        }));
        this.body.append(row);
      }
    }

    unlock(id) {
      if (this.state.badges.includes(id)) return;
      this.state.badges.push(id);
      this.save();
    }

    openPuzzles(index) {
      this.heading('牌局谜题');
      if (index === undefined) {
        PK.PUZZLES.forEach((puzzle, i) => {
          this.body.append(button(puzzle.title + (this.state.solved.includes(i) ? ' · 已解' : ''), () => this.openPuzzles(i), 'list-button'));
        });
        return;
      }
      const puzzle = PK.PUZZLES[index];
      this.body.append(element('h3', puzzle.title), element('p', puzzle.question));
      const feedback = element('p', '', 'form-note');
      feedback.setAttribute('role', 'status');
      puzzle.options.forEach((choice, i) => this.body.append(button(choice, () => {
        const correct = i === puzzle.answer;
        feedback.textContent = (correct ? '答对了。' : '再想想。') + puzzle.explain;
        if (correct && !this.state.solved.includes(index)) {
          this.state.solved.push(index);
          if (this.state.solved.length === PK.PUZZLES.length) this.unlock('puzzles');
          this.save();
        }
      }, 'list-button')));
      this.body.append(feedback, button('返回题目', () => this.openPuzzles(), 'text-button'));
    }

    openSettings() {
      this.heading('牌桌设置');
      for (const [id, label] of [['music', '背景音乐'], ['effects', '操作音效']]) {
        const row = element('label', label, 'setting-row');
        const input = element('input');
        input.type = 'checkbox';
        input.checked = this.state.audio[id];
        input.onchange = () => { this.state.audio[id] = input.checked; this.audio.apply(); this.save(); };
        row.append(input);
        this.body.append(row);
      }
      const volumeRow = element('label', '音乐音量', 'setting-row');
      const volume = element('input');
      volume.type = 'range';
      volume.min = 0;
      volume.max = 100;
      volume.value = Math.round(this.audio.volume * 100);
      volume.oninput = () => { this.state.audio.volume = Number(volume.value) / 100; this.audio.apply(); };
      volume.onchange = () => this.save();
      volumeRow.append(volume);
      this.body.append(volumeRow);
      const credit = element('details', '', 'credit');
      credit.append(element('summary', '曲目与许可'));
      PK.TRACKS.forEach((track) => {
        const link = element('a', track.name);
        link.href = track.source;
        link.target = '_blank';
        link.rel = 'noopener';
        const line = element('p');
        line.append(link, ' · Kevin MacLeod');
        credit.append(line);
      });
      const license = element('a', 'CC BY 4.0');
      license.href = 'https://creativecommons.org/licenses/by/4.0/';
      license.target = '_blank';
      license.rel = 'noopener';
      credit.append(license, ' · 转码并统一响度。');
      this.body.append(credit);
      for (const [id, label, values] of [['motion', '动画', [['full', '完整'], ['fast', '快速'], ['off', '关闭']]],
        ['coach', '教练', [['off', '关闭'], ['live', '桌边提示与复盘'], ['review', '仅牌后复盘']]]]) {
        const row = element('label', label, 'setting-row');
        const select = element('select');
        select.setAttribute('aria-label', label);
        for (const [value, name] of values) { const option = element('option', name); option.value = value; select.append(option); }
        select.value = this.game.options[id];
        select.onchange = () => {
          this.game.options[id] = select.value;
          if (id === 'motion') {
            this.game.setSpeed(select.value === 'fast' ? 2 : 1);
            this.game.view.reduceMotion = select.value === 'off';
            document.body.dataset.motion = select.value;
          } else {
            this.showLiveHint();
            this.updateReplayPractice();
            this.updateReviewButton(this.game.records.at(-1));
          }
          this.state.table = { ...this.game.options };
          const url = new URL(location.href);
          if (url.searchParams.has('table')) {
            url.searchParams.set('table', JSON.stringify(this.state.table));
            try { history.replaceState(null, '', url); } catch (_) { /* 本地设置已保存 */ }
          }
          this.save();
        };
        row.append(select);
        this.body.append(row);
      }
      this.body.append(button('操作与规则', () => { this.dialog.close(); $('help').classList.remove('hidden'); }, 'text-button'));
    }

    clearLiveHint() { $('coach-inline').classList.add('hidden'); }

    renderCoach(block, engine, played) {
      const advice = PK.coachAdvice(PK.readDecision(engine, 0));
      const tail = element('details', '', 'coach-reason');
      tail.append(element('summary', '教练为什么这么选'));
      const head = element('div','','decision-head');
      head.append(element('small','桌边教练'),element('strong',advice.title));
      block.replaceChildren(head);
      if (advice.details.length) {
        if (played) {
          const actual = PK.rebuildHand(played.record,played.step).engine.act(0,played.action)[0];
          block.append(element('p','你当时选了'+PK.describeAction(actual)+'　·　公共牌 '+(engine.board.map(c =>
            PK.RANK_CHARS[c>>2]+PK.SUIT_SYMBOLS[c&3]).join(' ') || '尚未发出'),'review-choice'));
          tail.open = true;
        }
        const context = advice.risk || advice.drawPrice || (engine.currentBet>0 && engine.publicActions.some(a =>
          a.street === engine.street && (a.kind === 'raise' || a.kind === 'bet')) ? advice.basis : '');
        if (context) block.append(element('p',context,'coach-context'));
        block.append(element('p', advice.why), element('p', advice.oddsText, 'coach-odds'));
        for (const line of advice.details)
          if (line !== advice.why && line !== advice.oddsText && line !== context) tail.append(element('p', line));
        block.append(tail);
        if (block.id==='coach-inline' && advice.raiseTo)
          block.append(button('填入 '+PK.formatNum(advice.raiseTo),()=>this.game.hud.setRaise(advice.raiseTo),'use-size'));
      }
    }

    showLiveHint() {
      const { engine, options } = this.game;
      if (!engine || engine.toAct !== 0 || options.coach !== 'live' || this.game.replaying) return this.clearLiveHint();
      const block = $('coach-inline');
      this.renderCoach(block, engine);
      block.classList.remove('hidden');
    }

    updateReviewButton(record) {
      $('res-review').classList.toggle('hidden', this.game.options.coach === 'off' || !record?.decisions.length);
    }

    async onResult(record, over) {
      this.updateReviewButton(record);
      if (this.game.autoHands) return;
      if (over && this.game.options.mode === 'tournament') {
        this.unlock('tournament');
        if (over === 'win') this.unlock('champion');
      }
      this.save();
      if (this.game.view.reduceMotion) return;
      const shares = record.result.awards.filter((pot) => pot.winners.includes(0));
      if (shares.length) {
        const total = shares.reduce((sum, pot) => sum + pot.shares[0], 0);
        const hand = record.result.hands.find((item) => item.seat === 0);
        const title = shares.every((pot) => pot.winners.length > 1) ? '平分底池' :
          !shares.includes(record.result.awards[0]) ? '拿下边池' : '你赢下这一手';
        const reason = hand ? hand.name : '对手弃牌';
        this.flash('handwin', title, reason + ' · ' + PK.formatNum(total));
        this.game.sfx.play('win');
        const view = this.game.view;
        view.ring(view.layout.seatFrame(0).cards, 0xffc077, .14, .78);
        await view.wait(.82);
        this.clearFlash('handwin');
      }
      if (over === 'win') {
        const tournament = this.game.options.mode === 'tournament';
        this.flash('victory', tournament ? '酒馆赛冠军' : '你赢下了整场牌局', `${this.game.seats.length - 1} 位对手已出局`);
        this.game.sfx.play('victory');
        this.game.view.ring([0, 0], 0xffd79b, .42, 1.32);
        await this.game.view.wait(1.11);
        this.clearFlash('victory');
      }
    }

    openReview(record, fromLedger = false) {
      if (!record?.decisions.length) return;
      const preferred = record.decisions.filter((d) => d.hasBet).at(-1) || record.decisions.at(-1);
      this.heading('教练复盘');
      const list = element('select');
      list.setAttribute('aria-label', '复盘选择决定');
      const analysis = element('div', '', 'coach-inline');
      const decisions = record.decisions.map((decision, i) => {
        const { engine } = PK.rebuildHand(record, decision.step);
        const option = element('option', `第 ${i + 1} 次决定 · ${PK.STREET_NAMES[engine.street]}`);
        option.value = decision.step;
        list.append(option);
        return engine;
      });
      list.value = preferred.step;
      const update = () => this.renderCoach(analysis, decisions[list.selectedIndex],
        {record,step:Number(list.value),action:record.actions[Number(list.value)]});
      list.addEventListener('change', update);
      update();
      this.body.append(list, analysis, button('从这个决定重打', () => this.beginPractice(record, Number(list.value)), 'primary'));
      if (fromLedger) this.body.append(button('回到账单',()=>this.openLedger(),'text-button'));
    }

    updateReplayPractice() {
      const replay = this.game.replayState;
      const enabled = this.game.options.coach !== 'off' && replay?.record.decisions.some((d) => d.step === replay.applied);
      $('replay-practice').classList.toggle('hidden', !enabled);
      $('replay-practice').disabled = !!replay?.playing;
    }

    beginPractice(record, step) {
      const rng = new PK.RNG(PK.randomSeed());
      const branch = PK.practiceHand(record, step, rng);
      if (!branch) return;
      this.practice = { engine: branch.engine, rng, seats: record.seats, history: [], record, step };
      this.renderPractice();
    }

    actPractice(action) {
      const { engine, rng, seats, history } = this.practice;
      const act = (seat, choice) => {
        const event = engine.act(seat, choice)[0];
        history.push(`${seats[seat].name} · ${PK.describeAction(event)}`);
      };
      act(0, action);
      while (engine.phase === 'betting' && engine.toAct !== 0) {
        const seat = engine.toAct;
        act(seat, PK.aiDecide(engine, seat, rng, { profile: PK.AI_PROFILES[seats[seat].profile], sims: 140 }));
      }
      if (engine.phase === 'done') this.unlock('practice');
      this.renderPractice();
    }

    renderPractice() {
      const { engine, history, seats, record, step } = this.practice;
      this.heading('重打练习');
      const cardNames = (cards) => cards.map((c) => PK.RANK_CHARS[PK.cardRank(c)] + PK.SUIT_SYMBOLS[PK.cardSuit(c)]).join('  ');
      this.body.append(element('p', `你的牌 ${cardNames(engine.players[0].hole)}　公共牌 ${cardNames(engine.board) || '尚未发出'}`, 'practice-cards'));
      if (history.length) this.body.append(element('p', history.slice(-6).join(' / '), 'form-note'));
      if (engine.phase === 'done') {
        for (const pot of engine.result.awards) this.body.append(element('p', `${pot.label} ${PK.formatNum(pot.amount)} · ${pot.winners.map((i) => seats[i].name).join('、')}`));
        for (const h of engine.result.hands) this.body.append(element('p', `${seats[h.seat].name} · ${cardNames(h.hole)} · ${h.name}`, 'form-note'));
        this.body.append(button('换一组底牌再练', () => this.beginPractice(record, step), 'primary'));
        return;
      }
      const decision = PK.readDecision(engine, 0);
      const analysis = element('div', '', 'coach-inline');
      this.renderCoach(analysis, engine);
      this.body.append(element('p', `${PK.STREET_NAMES[engine.street]} · 底池 ${PK.formatNum(decision.pot)}`), analysis);
      const row = element('div', '', 'practice-actions');
      const { legal } = decision;
      if (legal.fold) row.append(button('弃牌', () => this.actPractice({ type: 'fold' })));
      if (legal.call) row.append(button('跟注 ' + PK.formatNum(legal.callAmount), () => this.actPractice({ type: 'call' })));
      if (legal.check) row.append(button('过牌', () => this.actPractice({ type: 'check' })));
      if (legal.raise) {
        const amount = element('input');
        amount.type = 'number';
        amount.min = legal.minRaiseTo;
        amount.max = legal.maxRaiseTo;
        amount.step = PK.CHIP_UNIT;
        amount.value = amount.min;
        amount.setAttribute('aria-label', '加注到');
        row.append(amount, button('加注', () => {
          if (amount.value && amount.reportValidity()) this.actPractice({ type: 'raise', raiseTo: Number(amount.value) });
        }));
      }
      this.body.append(row);
    }

    flash(kind, title, detail, lifetime) {
      const prev = $('table-banner');
      const banner = prev.cloneNode(true);
      banner.dataset.kind = kind;
      banner.querySelector('b').textContent = title;
      banner.querySelector('small').textContent = detail;
      banner.classList.remove('hidden');
      prev.replaceWith(banner);
      clearTimeout(this.bannerTimer);
      this.bannerTimer = lifetime > 0 ? setTimeout(() => banner.classList.add('hidden'), lifetime) : null;
      if (kind === 'allin') this.audio.duck();
    }

    clearFlash(kind) {
      const banner = $('table-banner');
      if (banner.dataset.kind !== kind) return;
      clearTimeout(this.bannerTimer);
      banner.classList.add('hidden');
    }
  };
})(globalThis.PK);
