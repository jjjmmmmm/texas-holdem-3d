'use strict';
// 80_view.js —— 视图编排：把引擎事件翻译成 3D 动画序列
//
// 视图状态完全由"已播放的事件列表"决定，所以同一份事件既能实时播放，也能在回放模式下重放，
// 还能在退出回放时瞬间重建现场。
(function (PK) {
  const DEAL_INTERVAL = 0.12;          // 发牌间隔（秒）
  const ACTION_GAP = 0.2;             // 相邻两个下注动作之间的最短节奏（秒）
  const holeIds = (seat) => ['h' + seat + 'a', 'h' + seat + 'b'];

  PK.TableView = class TableView {
    constructor(stage, assets, opts) {
      this.stage = stage;
      this.scene = stage.scene;
      this.assets = assets;
      this.layout = new PK.Layout(assets, opts.seats, stage.portrait);
      this.speed = 1;
      this.instant = false;
      this.reduceMotion = false;
      this.suspended = false;
      this.engine = null;
      this.hooks = Object.assign({
        onHandStart() {}, onDeal() {}, onBlind() {}, onActionStart() {}, onAction() {}, onStreet() {},
        shouldFeatureShove() { return false; }, onShoveStart() {}, onShovePush() {}, onShoveImpact() {}, onShoveEnd() {},
        onStreetStart() {},
        onShowdown() {}, onRunout() {}, onRefund() {}, onAwardStart() {}, onAward() {}, onAwardEnd() {}, onHandEnd() {},
      }, (opts && opts.hooks) || {});
      this.env = PK.buildEnvironment(stage, assets);
      this.lights = PK.setupLights(this.scene);
      this.chips = new PK.ChipSystem(this.scene, assets, this.layout);
      this.cards = new PK.CardView(this.scene, assets, this.layout, stage.renderer);

      // 庄家钮 / 盲注钮（来自 Blender 资产）
      this.buttons = {};
      for (const k of ['D', 'SB', 'BB']) {
        const m = assets.buttons[k];
        m.visible = false;
        this.scene.add(m);
        this.buttons[k] = m;
      }
      // 高亮框：复用牌面几何放大一点，垫在最佳五张的下面
      this.highlightGeoms = [];
      this.clock = 0;
      this.timers = [];
      this.pending = [];
      this.dealClock = 0;
      this.lastActionAt = -10;
      this.boardCount = 0;
      this.flyTweens = [];
      this.rings = [];
      this.ringGeometry = new THREE.RingGeometry(.76, 1, 52).rotateX(-Math.PI / 2);
      this.shove = null;
      this.applyLayout(false);
    }

    // ------------------------------------------------------------ 时钟与等待（由渲染循环驱动，可被瞬间结算）
    wait(seconds) {
      if (this.instant || !(seconds > 0)) return Promise.resolve();
      return new Promise((resolve) => this.timers.push({ left: seconds / this.speed, resolve }));
    }

    track(promise) {
      const p = promise.then(() => {
        const i = this.pending.indexOf(p);
        if (i >= 0) this.pending.splice(i, 1);
      });
      this.pending.push(p);
      return p;
    }

    async settle() {
      while (this.pending.length) await Promise.all(this.pending.slice());
    }

    async beat(minGap) {
      if (this.instant) return;
      const wait = this.lastActionAt + minGap / this.speed - this.clock;
      if (wait > 0) await this.wait(wait * this.speed);
      this.lastActionAt = this.clock;
    }

    async waitDealSlot() {
      if (this.instant) return;
      const at = Math.max(this.clock, this.dealClock);
      this.dealClock = at + DEAL_INTERVAL / this.speed;
      if (at > this.clock) await this.wait(at - this.clock);
    }

    /** 结束所有进行中的等待与飞行（重置 / 切换回放时用）。 */
    flush() {
      this.cancelShove();
      for (const t of this.timers) t.resolve();
      this.timers.length = 0;
      this.chips.settleAll();
      this.cards.resetDeck();
      this.pending.length = 0;
      for (const effect of this.rings) this.disposeRing(effect);
      this.rings.length = 0;
    }

    // ------------------------------------------------------------ 事件播放
    async play(events, opts) {
      if (this.suspended) return;
      this.rebuilding = !!opts?.instant;
      this.instant = this.reduceMotion || this.rebuilding;
      this.chips.instant = this.instant;
      this.cards.instant = this.instant;
      for (const ev of events) {
        if (this.suspended) break;                 // 进入回放时立刻停手，现场稍后由事件重放重建
        await this.handle(ev);
        if (this.hold && this.hold.type === ev.type) {   // 测试钩子：指定事件播完后停在这里，直到 hold.promise resolve
          if (this.hold.reached) this.hold.reached();
          await this.hold.promise;
        }
      }
      await this.settle();
      this.rebuilding = false;
      this.instant = false;
      this.chips.instant = false;
      this.cards.instant = false;
    }

    async handle(ev) {
      switch (ev.type) {
        case 'handStart': return this.onHandStart(ev);
        case 'deal': return this.onDeal(ev);
        case 'blind': return this.onBlind(ev);
        case 'action': return this.onAction(ev);
        case 'street': return this.onStreet(ev);
        case 'runout': return this.onRunout(ev);
        case 'showdown': return this.onShowdown(ev);
        case 'refund': return this.onRefund(ev);
        case 'award': return this.onAward(ev);
        case 'handEnd': return this.hooks.onHandEnd(ev.result);
        default: return undefined;
      }
    }

    async onHandStart(ev) {
      this.clearHighlights();
      this.boardCount = 0;
      this.publicBoard = [];
      this.runoutHands = null;
      this.showdownHands = null;
      this.featuredShove = false;
      this.dealClock = 0;
      this.lastActionAt = -10;
      this.placeButton('D', ev.button, true);
      this.placeButton('SB', ev.sb === ev.button ? -1 : ev.sb, true);     // 单挑时按钮位就是小盲
      this.placeButton('BB', ev.bb, true);
      this.hooks.onHandStart(ev);
    }

    async onDeal(ev) {
      await this.waitDealSlot();
      const id = holeIds(ev.seat)[ev.round];
      this.track(this.cards.deal(id, ev.card, ev.seat === 0, { dur: 0.46, arc: 0.10 }));
      this.hooks.onDeal(ev);
    }

    async onBlind(ev) {
      await this.chips.bet(ev.seat, ev.amount, { dur: 0.5, arc: 0.15 });
      this.hooks.onBlind(ev);
    }

    async onAction(ev) {
      const closeup = ev.allIn && ev.amount > 0 && (ev.kind === 'bet' || ev.kind === 'raise') &&
        !this.featuredShove && !this.instant && !this.reduceMotion && this.hooks.shouldFeatureShove();
      this.hooks.onActionStart(ev, closeup);
      if (ev.kind === 'fold') {
        const ids = holeIds(ev.seat).filter((id) => this.cards.find(id));
        await this.cards.fold(ids, { delay: 0.05 });
      } else if (ev.kind === 'check') {
        await this.wait(0.22);
      } else if (closeup) await this.playShove(ev);
      else await this.chips.bet(ev.seat, ev.amount, { dur: ev.allIn ? .67 : .50, arc: ev.allIn ? .014 : .15 });
      this.hooks.onAction(ev, closeup);
      await this.beat(ACTION_GAP);
    }

    async playShove(ev) {
      const { stage } = this;
      const groups = this.chips.betGroups(ev.seat, ev.amount);
      const chips = groups.flat();
      this.featuredShove = true;
      if (!chips.length) return;

      const start = new THREE.Vector3();
      chips.forEach((chip) => start.add(chip.cur));
      start.multiplyScalar(1 / chips.length);
      start.y = this.layout.feltY + .054;
      const f = this.layout.seatFrame(ev.seat);
      const angle = Math.atan2(.93 * f.u[0] - .37 * f.dir[0], -.93 * f.u[1] + .37 * f.dir[1]);
      const view = { distance: 1.08, polar: 1.20, azimuth: angle, zoom: 1.29, target: start.clone() };
      const shot = { view, saved: stage.readView(), chips, start, center: new THREE.Vector3(), following: false };
      this.shove = shot;
      this.hooks.onShoveStart(ev);

      // 快速进镜后留一拍，再用短而有重量的推送完成入池。
      const entry = .28, breath = .18;
      const movement = this.chips.flyGroups(groups, { dur: .86, delay: entry + breath, arc: .011, stagger: .003, gap: .038, spin: .08, shove: true });
      await stage.flyTo(view, entry / this.speed);
      if (this.shove !== shot) return;
      stage.controls.enabled = false;
      shot.following = true;
      await this.wait(breath);
      if (this.shove !== shot) return;
      this.hooks.onShovePush(ev);
      await movement;
      if (this.shove !== shot) return;
      shot.impactAt = this.clock;
      this.hooks.onShoveImpact(ev);
      const point = [shot.center.x, -shot.center.z];
      this.ring(point, 0xffa854, .115, .42);
      this.ring(point, 0xffda92, .225, .55, true);
      await this.wait(.30);
      if (this.shove !== shot) return;
      shot.following = false;
      await stage.flyTo(shot.saved, .32 / this.speed);
      if (this.shove === shot) this.cancelShove();
    }

    cancelShove() {
      if (!this.shove) return;
      const { saved } = this.shove;
      this.shove = null;
      if (this.stage.fly) this.stage.fly.finish();
      this.stage.applyView(saved);
      this.stage.controls.enabled = true;
      this.hooks.onShoveEnd();
    }

    async onStreet(ev) {
      this.hooks.onStreetStart(ev);
      const reveal = ev.runout && ev.street === 'river' && !this.instant;
      if (reveal) await this.wait(.44);
      this.dealClock = 0;
      for (let k = 0; k < ev.cards.length; k++) {
        await this.waitDealSlot();
        this.track(this.cards.deal('board' + (this.boardCount + k), ev.cards[k], true, { dur: reveal ? .72 : .5, arc: reveal ? .19 : .12 }));
      }
      this.boardCount += ev.cards.length;
      this.publicBoard.push(...ev.cards);
      await this.settle();
      this.hooks.onStreet(ev);
      if (reveal) {
        const card = this.layout.boardSlot(4);
        this.ring([card.x, card.y], 0xffdc89, .085, .54, true);
        await this.wait(.27);
      }
      if (ev.runout && this.runoutHands) {
        this.hooks.onRunout(this.runoutHands, this.publicBoard);
        if (this.publicBoard.length < 5) await this.wait(0.55);
      }
    }

    async onRunout(ev) {
      this.runoutHands = ev.hands;
      await Promise.all(ev.hands.flatMap((h) => holeIds(h.seat).map((id) => this.cards.flip(id, true, {}))));
      this.hooks.onRunout(ev.hands, this.publicBoard);
      await this.wait(0.65);
    }

    async onShowdown(ev) {
      // 依次亮出所有还在手中的底牌
      const flips = [];
      ev.hands.forEach((h, i) => {
        holeIds(h.seat).forEach((id, j) => flips.push(this.cards.flip(id, true, { delay: 0.09 * i + 0.05 * j })));
      });
      await Promise.all(flips);
      this.showdownHands = ev.hands;
      const best = Math.max(...ev.hands.map((h) => h.score));
      this.highlightHands(ev.hands.filter((h) => h.score === best));
      this.hooks.onShowdown(ev);
      await this.wait(0.54);
    }

    highlightHands(hands) {
      this.clearHighlights();
      const bestSlots = new Set();
      for (const h of hands) {
        for (const idx of h.bestIdx) {
          const id = this.slotOf(h.seat, idx);
          if (!bestSlots.has(id)) this.highlight(id);
          bestSlots.add(id);
        }
      }
      for (const rec of this.cards.tableCards()) {
        if (rec.slot && !bestSlots.has(rec.slot)) this.cards.dim(rec.slot, true);
      }
    }

    async onRefund(ev) {
      await this.chips.collect(ev.seat, ev.amount, { dur: 0.6, arc: 0.18 });
      this.hooks.onRefund(ev);
    }

    async onAward(ev) {
      if (this.showdownHands) this.highlightHands(this.showdownHands.filter((h) => ev.winners.includes(h.seat)));
      this.hooks.onAwardStart(ev);
      const shares = Object.entries(ev.shares);
      const waits = shares.map(([seat, amount], i) => this.chips.collect(Number(seat), amount, { delay: i * 0.1 }));
      await Promise.all(waits);
      for (const [seat] of shares) this.chips.pulse(Number(seat));
      this.hooks.onAward(ev);
      if (!ev.uncontested) await this.wait(0.24);
      this.hooks.onAwardEnd();
    }

    slotOf(seat, idx) {
      return idx < 2 ? holeIds(seat)[idx] : 'board' + (idx - 2);
    }

    ring(position, color, radius, lifetime, thin = false) {
      if (this.instant || this.reduceMotion) return;
      const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .70, depthWrite: false, blending: THREE.AdditiveBlending });
      const mesh = new THREE.Mesh(this.ringGeometry, material);
      mesh.position.set(position[0], this.layout.feltY + .008, -position[1]);
      mesh.scale.setScalar(radius);
      this.scene.add(mesh);
      this.rings.push({ mesh, radius, lifetime: lifetime / this.speed, elapsed: 0, thin });
    }

    disposeRing(effect) {
      effect.mesh.removeFromParent();
      effect.mesh.material.dispose();
    }

    /** 一手结束后：收牌、清高亮，底池必须已经分空。 */
    async prepareNextHand() {
      this.clearHighlights();
      if (this.reduceMotion) this.cards.resetDeck();
      else await this.cards.collectAll();
      this.stage.invalidate(true);
      const leftover = this.chips.totalOf('pot');
      if (leftover !== 0) throw new Error('本手结束时底池仍有筹码: ' + leftover);
    }

    // ------------------------------------------------------------ 钮与高亮
    placeButton(key, seat, animate) {
      this.stage.invalidate();
      const mesh = this.buttons[key];
      if (seat < 0) {
        mesh.visible = false;
        return;
      }
      const p = this.layout.buttonPos(seat);
      const f = this.layout.seatFrame(seat);
      const target = { x: p[0], y: this.layout.feltY + 0.0004, z: -p[1], yaw: PK.Layout.yawToward(f.ind) };
      mesh.visible = true;
      if (!animate || this.instant || !mesh.userData.placed) {
        mesh.position.set(target.x, target.y, target.z);
        mesh.rotation.set(0, target.yaw, 0);
      } else {
        this.flyButton(mesh, target, 0.45 / this.speed);
      }
      mesh.userData.placed = true;
      mesh.userData.seat = seat;
    }

    flyButton(mesh, target, dur) {
      const from = mesh.position.clone();
      const yaw0 = mesh.rotation.y;
      let dy = target.yaw - yaw0;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      const tw = { t: 0 };
      tw.step = (dt) => {
        tw.t = Math.min(1, tw.t + dt / dur);
        const e = PK.easeInOutCubic(tw.t);
        mesh.position.lerpVectors(from, new THREE.Vector3(target.x, target.y, target.z), e);
        mesh.position.y += Math.sin(Math.PI * tw.t) * 0.06;
        mesh.rotation.y = yaw0 + dy * e;
        return tw.t >= 1;
      };
      this.flyTweens.push(tw);
    }

    highlight(slotId) {
      const slot = this.layout.slot(slotId);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffb830, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.assets.card.frontGeom, mat);
      mesh.scale.setScalar(1.3);                           // 比牌大一圈，露出金色描边
      mesh.position.set(slot.x, this.layout.feltY + 0.0003, -slot.y);
      mesh.rotation.y = slot.yaw;
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.highlightGeoms.push({ mesh, slotId, elapsed: 0, target: 0.95 });
      this.cards.lift(slotId, 0.006);
    }

    clearHighlights() {
      if (this.highlightGeoms.length) this.stage.invalidate();
      for (const h of this.highlightGeoms) {
        this.scene.remove(h.mesh);
        h.mesh.material.dispose();
      }
      this.highlightGeoms = [];
      for (const r of this.cards.tableCards()) {
        if (r.slot) this.cards.dim(r.slot, false);
        if (r.lift) {
          r.lift = 0;
          this.cards.lift(r.slot, 0);
        }
      }
    }

    // ------------------------------------------------------------ 布局
    /** 横竖屏切换：座位、筹码、牌、钮、灯位全部按新布局就位。 */
    applyLayout(animateCamera) {
      const v = this.stage.defaultView();
      this.lights.setAzimuth(v.azimuth);
      if (this.env.relayout) this.env.relayout(this.layout);
      this.chips.relayout();
      this.cards.relayout();
      for (const k of ['D', 'SB', 'BB']) {
        const m = this.buttons[k];
        if (m.visible && m.userData.seat >= 0) {
          m.userData.placed = false;
          this.placeButton(k, m.userData.seat, false);
        }
      }
      for (const h of this.highlightGeoms) {
        const slot = this.layout.slot(h.slotId);
        h.mesh.position.set(slot.x, this.layout.feltY + 0.0003, -slot.y);
        h.mesh.rotation.y = slot.yaw;
      }
      if (animateCamera) return this.stage.flyTo(v, this.reduceMotion ? 0 : 1.0);
      this.stage.applyView(v);
      return Promise.resolve();
    }

    setLayout(portrait) {
      this.layout.setPortrait(portrait);
      return this.applyLayout(true);
    }

    /** 回放模式：相机飞到上帝视角俯瞰桌面。 */
    enterOverhead() {
      const v = this.stage.defaultView();
      this.savedView = this.stage.readView();
      this.stage.overhead = true;
      this.stage.updateProjection();
      return this.stage.flyTo({ azimuth: v.azimuth, polar: 0.04, distance: this.stage.portrait ? 4.9 : 4.3, target: new THREE.Vector3(0, 0.75, 0) }, this.reduceMotion ? 0 : 1.1);
    }

    exitOverhead() {
      this.stage.overhead = false;
      this.stage.updateProjection();
      return this.stage.flyTo(this.savedView || this.stage.defaultView(), this.reduceMotion ? 0 : 1.0);
    }

    // ------------------------------------------------------------ 每帧
    update(dt) {
      this.clock += dt;
      this.env.update(dt);
      if (this.rings.length || this.flyTweens.length) this.stage.invalidate();
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const ring = this.rings[i];
        ring.elapsed += dt;
        const progress = ring.elapsed / ring.lifetime;
        if (progress >= 1) {
          this.disposeRing(ring);
          this.rings.splice(i, 1);
        } else {
          ring.mesh.scale.setScalar(ring.radius * (1 + progress * (ring.thin ? 1.80 : 1.15)));
          ring.mesh.material.opacity = (ring.thin ? .48 : .72) * (1 - progress) ** 2;
        }
      }
      this.chips.speed = this.speed;
      this.cards.speed = this.speed;
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const t = this.timers[i];
        t.left -= dt;
        if (t.left <= 0) {
          this.timers.splice(i, 1);
          t.resolve();
        }
      }
      for (let i = this.flyTweens.length - 1; i >= 0; i--) {
        if (this.flyTweens[i].step(dt)) this.flyTweens.splice(i, 1);
      }
      for (const h of this.highlightGeoms) {
        const duration = 1.5;
        if (h.elapsed >= duration) continue;
        h.elapsed = Math.min(duration, h.elapsed + dt);
        const pulse = Math.sin(h.elapsed * Math.PI * 4) * (1 - h.elapsed / duration);
        h.mesh.material.opacity = Math.min(1, h.elapsed / .24) * h.target * (.84 + .16 * pulse);
        this.stage.invalidate();
      }
      if (this.stage.fly) this.stage.fly.step(dt);
      if (this.chips.update(dt)) this.stage.invalidate(true);
      const shot = this.shove;
      if (shot?.following) {
        shot.center.set(0, 0, 0);
        let amount = 0;
        for (const chip of shot.chips) {
          shot.center.add(chip.cur);
          amount = Math.max(amount, chip.flight?.t || 0);
        }
        shot.center.multiplyScalar(1 / shot.chips.length);
        shot.center.y = shot.start.y;
        const bump = shot.impactAt === undefined ? 0 : Math.max(0, 1 - (this.clock - shot.impactAt) * this.speed / .20);
        shot.view.target.copy(shot.start).lerp(shot.center, .78);
        shot.view.target.y -= .026 * bump;
        shot.view.zoom = 1.29 + .16 * (shot.impactAt === undefined ? PK.shoveProgress(amount) : 1) + .13 * bump;
        this.stage.applyView(shot.view);
      }
      if (this.cards.update(dt)) this.stage.invalidate(true);
    }
  };

  PK.TableView.holeIds = holeIds;
})(globalThis.PK);
