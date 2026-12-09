'use strict';
// 60_chips.js —— 筹码的"实物账本"与 InstancedMesh 渲染
//
// 每个座位和底池各是一个筹码池（若干堆，每堆同面值、不超过 20 枚）。
//   下注 = 从座位池取筹码飞进底池（面值从大到小依次起飞）
//   派彩 / 退还 = 从底池取筹码飞回座位
// 取筹码时面值从大到小；凑不齐就向"银行"拆码（1000→2×500，500→5×100，100→4×25），
// 所以任何 25 的整数倍金额都能精确摆到桌上，且桌上筹码的总面值始终守恒。
(function (PK) {
  const MAX_STACK = 20;
  const BREAKDOWN = { 1000: [500, 500], 500: [100, 100, 100, 100, 100], 100: [25, 25, 25, 25] };
  const DESC = [1000, 500, 100, 25];
  const UP = new THREE.Vector3(0, 1, 0);
  const _m = new THREE.Matrix4();
  const _s = new THREE.Vector3();
  const _spin = new THREE.Quaternion();
  const _yawQ = new THREE.Quaternion();

  PK.ChipSystem = class ChipSystem {
    constructor(scene, assets, layout) {
      this.scene = scene;
      this.assets = assets;
      this.layout = layout;
      this.restY = layout.feltY + 0.0005;
      this.speed = 1;
      this.instant = false;
      this.meshes = {};
      this.lists = {};
      for (const d of PK.DENOMS) {
        const capacity = 8 * PK.START_STACK / d;
        const mesh = new THREE.InstancedMesh(assets.chips[d].geometry, assets.chips[d].material, capacity);
        mesh.count = 0;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(mesh);
        this.meshes[d] = mesh;
        this.lists[d] = [];
      }
      this.pools = {};
      this.flights = [];
      this.pulses = {};
      this.seq = 0;
      this.matricesDirty = false;
    }

    seatZone(seat) { return 'seat' + seat; }

    // ------------------------------------------------------------ 筹码实例
    spawn(denom, pos, quat) {
      const list = this.lists[denom];
      if (list.length >= this.meshes[denom].instanceMatrix.count) throw new Error('筹码实例超出容量：' + denom);
      const chip = {
        denom, zone: null, stack: null, level: 0, pop: 0,
        cur: pos.clone(), quat: quat.clone(), target: pos.clone(), targetQuat: quat.clone(), flight: null,
      };
      list.push(chip);
      this.meshes[denom].count = list.length;
      this.matricesDirty = true;
      return chip;
    }

    despawn(chip) {
      const list = this.lists[chip.denom];
      const i = list.indexOf(chip);
      if (i < 0) return;
      const last = list.pop();
      if (last !== chip) list[i] = last;
      this.meshes[chip.denom].count = list.length;
      this.matricesDirty = true;
    }

    snap(chip) {
      chip.cur.copy(chip.target);
      chip.quat.copy(chip.targetQuat);
      chip.flight = null;
      this.matricesDirty = true;
    }

    // ------------------------------------------------------------ 堆与摆放
    stack(zone, denom, chips, pin, yaw) {
      const st = { id: this.seq++, zone, denom, chips, pin: pin || null, yaw: yaw || 0 };
      (this.pools[zone] = this.pools[zone] || []).push(st);
      chips.forEach((c, k) => {
        c.zone = zone;
        c.stack = st;
        c.level = k;
      });
      return st;
    }

    /** 按模板（来自 Blender 导出的筹码堆 GLB）把一堆筹码落到堆底位置上。 */
    placeStack(st, x, y, lift) {
      _yawQ.setFromAxisAngle(UP, st.yaw);
      const baseY = this.restY + (lift || 0);
      const tpl = this.assets.stacks[50];
      st.chips.forEach((chip, k) => {
        const m = tpl[Math.min(k, tpl.length - 1)];
        chip.target.copy(m.t).applyQuaternion(_yawQ);
        chip.target.x += x;
        chip.target.z += -y;
        chip.target.y += baseY;
        chip.targetQuat.copy(_yawQ).multiply(m.q);
      });
    }

    layoutZone(zone) {
      const pool = this.pools[zone] || [];
      pool.forEach((st, idx) => {
        if (st.pin) {
          this.placeStack(st, st.pin.x, st.pin.y, st.pin.lift);
        } else if (zone === 'pot') {
          const p = this.layout.potSlot(idx);
          this.placeStack(st, p[0], p[1], 0);
        } else {
          const p = this.layout.chipSlot(Number(zone.slice(4)), idx);
          this.placeStack(st, p[0], p[1], 0);
        }
      });
    }

    relayout() {
      for (const zone of Object.keys(this.pools)) this.layoutZone(zone);
      if (this.instant) this.settleAll();
    }

    // ------------------------------------------------------------ 飞行
    /**
     * 让一组筹码飞向各自已设好的 target。opts: { dur, arc, stagger, spin, delay }（秒 / 米）。
     * 返回 Promise，全部落地后 resolve。
     */
    fly(chips, opts) {
      const o = opts || {};
      if (!chips.length) return Promise.resolve();
      if (this.instant) {
        chips.forEach((c) => this.snap(c));
        return Promise.resolve();
      }
      const baseDur = o.dur || 0.5;
      const dur = baseDur / this.speed;
      return new Promise((resolve) => {
        const group = { left: chips.length, resolve };
        for (const chip of chips) {
          if (chip.flight) this.cancelFlight(chip);
          const delay = (o.delay || 0) + chip.level * (o.stagger === undefined ? 0.01 : o.stagger);
          chip.flight = {
            from: chip.cur.clone(), q0: chip.quat.clone(), t: -delay / baseDur, dur,
            arc: o.arc || 0, spin: o.spin || 0, shove: o.shove, group,
          };
          this.flights.push(chip);
        }
      });
    }

    cancelFlight(chip) {
      const old = chip.flight;
      const i = this.flights.indexOf(chip);
      if (i >= 0) this.flights.splice(i, 1);
      this.snap(chip);
      if (old) {
        old.group.left -= 1;
        if (old.group.left === 0) old.group.resolve();
      }
    }

    /** 立刻结束所有飞行（重置 / 即时模式用）。 */
    settleAll() {
      const seen = new Set();
      for (const chip of this.flights.slice()) {
        const g = chip.flight.group;
        this.snap(chip);
        if (!seen.has(g)) {
          seen.add(g);
          g.left = 0;
          g.resolve();
        }
      }
      this.flights.length = 0;
      for (const d of PK.DENOMS) for (const c of this.lists[d]) this.snap(c);
    }

    /** 按面值从大到小依次处理各组筹码，全部落位后 resolve。 */
    flyGroups(groups, opts) {
      const o = Object.assign({ dur: 0.5, arc: 0.15, stagger: 0.012, spin: 0.9, gap: 0.12 }, opts || {});
      const waits = [];
      groups.forEach((g, i) => waits.push(this.fly(g, Object.assign({}, o, { delay: (o.delay || 0) + i * o.gap }))));
      return Promise.all(waits);
    }

    // ------------------------------------------------------------ 取 / 放
    countDenom(zone, d) {
      let n = 0;
      for (const st of this.pools[zone] || []) if (st.denom === d) n += st.chips.length;
      return n;
    }

    /** 从该面值最后一堆的顶部取一枚。 */
    takeTop(zone, d) {
      const pool = this.pools[zone];
      for (let i = pool.length - 1; i >= 0; i--) {
        const st = pool[i];
        if (st.denom === d && st.chips.length) {
          const chip = st.chips.pop();
          chip.stack = null;
          chip.zone = null;
          if (!st.chips.length) pool.splice(i, 1);
          return chip;
        }
      }
      return null;
    }

    /**
     * 从 zone 取出面值合计为 amount 的筹码（面值从大到小，不够就拆码）。
     * 返回取出的筹码数组。
     */
    withdraw(zone, amount) {
      if (amount % 25 !== 0 || amount <= 0) throw new Error('取筹码金额非法: ' + amount);
      let rem = amount;
      let guard = 0;
      const taken = [];
      while (rem > 0) {
        let progressed = false;
        for (const d of DESC) {
          while (rem >= d && this.countDenom(zone, d) > 0) {
            taken.push(this.takeTop(zone, d));
            rem -= d;
            progressed = true;
          }
        }
        if (rem === 0) break;
        if (progressed) continue;
        // 凑不齐：把最小的一枚"面值大于剩余额"的筹码拆开
        const d = PK.DENOMS.find((v) => v > rem && this.countDenom(zone, v) > 0);
        if (!d || d === 25 || ++guard > 400) throw new Error(`筹码无法拆分：${zone} 还需 ${rem}`);
        const chip = this.takeTop(zone, d);
        const parts = BREAKDOWN[d];
        const st = this.stack(zone, parts[0], [], { x: chip.cur.x, y: -chip.cur.z, lift: Math.max(0, chip.cur.y - this.restY) }, 0);
        parts.forEach((pd, k) => {
          const c = this.spawn(pd, new THREE.Vector3(chip.cur.x, chip.cur.y + k * 0.0033, chip.cur.z), chip.quat);
          c.pop = 1;
          st.chips.push(c);
          c.stack = st;
          c.zone = zone;
          c.level = k;
        });
        this.despawn(chip);
      }
      // 拆码剩下的零头归位到普通堆位
      for (const st of this.pools[zone] || []) st.pin = null;
      this.layoutZone(zone);
      return taken;
    }

    /**
     * 把筹码按面值从大到小放入 zone：先补进该面值已有的堆（堆满 20 枚再开新堆），全部落位后按面值分组返回。
     * 这样底池里是少数几摞较高的筹码堆，而不是一地单枚筹码。
     */
    depositAsStacks(zone, chips) {
      const byDenom = new Map();
      for (const c of chips) {
        if (!byDenom.has(c.denom)) byDenom.set(c.denom, []);
        byDenom.get(c.denom).push(c);
      }
      const groups = [];
      for (const d of DESC) {
        const list = byDenom.get(d);
        if (!list) continue;
        const pool = this.pools[zone] = this.pools[zone] || [];
        let rest = list.slice();
        for (const st of pool) {
          if (st.denom !== d || !rest.length) continue;
          const room = MAX_STACK - st.chips.length;
          for (let k = 0; k < room && rest.length; k++) {
            const c = rest.shift();
            c.stack = st;
            c.zone = zone;
            c.level = st.chips.length;
            st.chips.push(c);
          }
        }
        for (let i = 0; i < rest.length; i += MAX_STACK) {
          this.stack(zone, d, rest.slice(i, i + MAX_STACK), null, (this.seq * 0.7) % (Math.PI * 2));
        }
        groups.push(list);
      }
      this.layoutZone(zone);
      return groups;
    }

    // ------------------------------------------------------------ 上层操作
    /**
     * 新开局或重建现场：每个座位按给定的筹码总额摆好筹码，底池清空。
     * stacks 为数组时是各座位的总额；为数字 n 时表示 n 个座位、每个都是起始筹码。
     * 总额恰为起始筹码时用标准构成，否则按面值从大到小分解。
     */
    reset(stacks) {
      this.settleAll();
      for (const d of PK.DENOMS) this.lists[d].length = 0;
      this.pools = {};
      this.pulses = {};
      const totals = Array.isArray(stacks) ? stacks : new Array(stacks).fill(PK.START_STACK);
      const perSeat = PK.STACK_BREAKDOWN.reduce((s, [d, n]) => s + d * n, 0);
      if (perSeat !== PK.START_STACK) throw new Error(`起始筹码构成合计 ${perSeat}，应为 ${PK.START_STACK}`);
      for (let s = 0; s < totals.length; s++) {
        const zone = this.seatZone(s);
        this.pools[zone] = [];
        const plan = totals[s] === PK.START_STACK ? PK.STACK_BREAKDOWN : PK.breakdown(totals[s]);
        for (const [denom, count] of plan) {
          for (let i = 0; i < count; i += MAX_STACK) {
            const st = this.stack(zone, denom, [], null, (this.seq * 0.9) % (Math.PI * 2));
            for (let k = 0; k < Math.min(MAX_STACK, count - i); k++) {
              const c = this.spawn(denom, new THREE.Vector3(), new THREE.Quaternion());
              st.chips.push(c);
              c.stack = st;
              c.zone = zone;
              c.level = k;
            }
          }
        }
        this.layoutZone(zone);
      }
      for (const d of PK.DENOMS) {
        this.meshes[d].count = this.lists[d].length;
        for (const c of this.lists[d]) this.snap(c);
      }
    }

    totalOf(zone) {
      let v = 0;
      for (const st of this.pools[zone] || []) for (const c of st.chips) v += c.denom;
      return v;
    }

    betGroups(seat, amount) {
      const taken = this.withdraw(this.seatZone(seat), amount);
      return this.depositAsStacks('pot', taken);
    }

    /** 下注 / 盲注：从座位取 amount 的筹码，按面值从大到小堆好飞向底池。 */
    bet(seat, amount, opts) {
      return this.flyGroups(this.betGroups(seat, amount), Object.assign({ dur: 0.5, arc: 0.15, spin: 0.9 }, opts));
    }

    /** 派彩 / 退还：从底池取 amount 的筹码飞回座位。 */
    collect(seat, amount, opts) {
      const taken = this.withdraw('pot', amount);
      return this.flyGroups(this.depositAsStacks(this.seatZone(seat), taken),
        Object.assign({ dur: 0.72, arc: 0.24, stagger: 0.009, spin: 0.4, gap: 0.08 }, opts));
    }

    /** 赢家座位上的筹码做一次短促的缩放。 */
    pulse(seat) {
      this.pulses[this.seatZone(seat)] = { t: 0, dur: 0.45, amount: 0.22 };
    }

    // ------------------------------------------------------------ 每帧
    update(dt) {
      for (let i = this.flights.length - 1; i >= 0; i--) {
        const chip = this.flights[i];
        const f = chip.flight;
        f.t += dt / f.dur;
        if (f.t < 0) continue;
        const p = Math.min(1, f.t);
        const e = f.shove ? PK.shoveProgress(p) : PK.easeInOutCubic(p);
        chip.cur.lerpVectors(f.from, chip.target, e);
        chip.cur.y += Math.sin(Math.PI * p) * f.arc;
        chip.quat.slerpQuaternions(f.q0, chip.targetQuat, e);
        this.matricesDirty = true;
        if (f.spin) {
          _spin.setFromAxisAngle(UP, (1 - e) * f.spin);
          chip.quat.premultiply(_spin);
        }
        if (p >= 1) {
          this.snap(chip);
          this.flights.splice(i, 1);
          f.group.left -= 1;
          if (f.group.left === 0) f.group.resolve();
        }
      }
      // 没在飞行的筹码平滑靠拢自己的堆位（重新排列时用）
      const k = 1 - Math.exp(-dt * 14);
      for (const d of PK.DENOMS) {
        const list = this.lists[d];
        for (let i = 0; i < list.length; i++) {
          const chip = list[i];
          if (!chip.flight) {
            if (chip.cur.distanceToSquared(chip.target) > 1e-10) {
              chip.cur.lerp(chip.target, k);
              if (chip.cur.distanceToSquared(chip.target) < 1e-10) chip.cur.copy(chip.target);
              this.matricesDirty = true;
            }
            if (!chip.quat.equals(chip.targetQuat)) {
              if (Math.abs(chip.quat.dot(chip.targetQuat)) > 1 - 1e-10) chip.quat.copy(chip.targetQuat);
              else chip.quat.slerp(chip.targetQuat, k);
              this.matricesDirty = true;
            }
          }
          if (chip.pop > 0) {
            chip.pop = Math.max(0, chip.pop - dt * 5);
            this.matricesDirty = true;
          }
        }
      }
      for (const key of Object.keys(this.pulses)) {
        const pu = this.pulses[key];
        pu.t += dt / pu.dur * this.speed;
        if (pu.t >= 1) delete this.pulses[key];
        this.matricesDirty = true;
      }
      if (!this.matricesDirty) return false;
      this.writeMatrices();
      this.matricesDirty = false;
      return true;
    }

    writeMatrices() {
      for (const d of PK.DENOMS) {
        const mesh = this.meshes[d];
        const list = this.lists[d];
        if (!list.length) continue;
        for (let i = 0; i < list.length; i++) {
          const chip = list[i];
          let sc = 1 - 0.45 * chip.pop;
          const pu = chip.zone && this.pulses[chip.zone];
          if (pu) sc *= 1 + Math.sin(Math.PI * Math.min(1, pu.t)) * pu.amount;
          _s.setScalar(sc);
          _m.compose(chip.cur, chip.quat, _s);
          mesh.setMatrixAt(i, _m);
        }
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, list.length * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  };
})(globalThis.PK);
