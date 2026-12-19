'use strict';
// 45_layout.js —— 桌面布局：座位、底牌、筹码堆、公共牌、底池、牌靴的位置
//
// 约定"俯视平面坐标"与 Blender 建模时一致：x 向右、y 向远端（单位米），原点在桌面中心。
// 转到 three.js：toThree(x, y, h) = (x, 毛毡面高度 + h, -y)。
(function (PK) {
  const SLOT = 0.047;                  // 筹码堆间距（筹码直径 39mm + 8mm）
  const CARD_PITCH = 0.076;           // 相邻扑克牌中心距
  const deg = Math.PI / 180;

  // 底池筹码堆的落位：围绕底池中心，按 (右, 远) 偏移螺旋铺开
  const POT_SLOTS = [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1],
    [2, 0], [0, 2], [-2, 0], [0, -2], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1],
    [2, 2], [-2, 2], [-2, -2], [2, -2]];

  PK.Layout = class Layout {
    constructor(assets, seats, portrait) {
      this.feltY = assets.feltTopY;
      this.radius = assets.feltRadius;
      this.halfLen = assets.feltHalfLen;
      this.seats = seats;
      this.portrait = portrait;
    }

    setPortrait(p) {
      this.portrait = !!p;
    }

    // 屏幕上的"右"与"远"方向（俯视平面坐标）。竖屏时玩家坐到桌子短边，长轴顺着视线方向。
    right() { return this.portrait ? [0, 1] : [1, 0]; }
    far() { return this.portrait ? [-1, 0] : [0, 1]; }

    /** 座位 i（从玩家起顺时针编号）相对桌心的方位角（度）。玩家永远坐在靠近默认相机的一侧。 */
    seatAngle(i) {
      const hero = this.portrait ? 0 : 270;
      return (((hero - i * 360 / this.seats) % 360) + 360) % 360;
    }

    /** 从桌心沿方向 d 到毛毡边缘的距离（体育场轮廓）。 */
    edgeDistance(d) {
      const ax = Math.abs(d[0]);
      const ay = Math.abs(d[1]);
      if (ay > 1e-9 && this.radius * ax / ay <= this.halfLen) return this.radius / ay;
      const c = this.halfLen * ax;
      return c + Math.sqrt(c * c + this.radius * this.radius - this.halfLen * this.halfLen);
    }

    /**
     * 座位坐标系：dir 从桌心指向座位，ind 指向桌心，u 是该座位的右手方向。
     * cards 为该座位底牌中心（俯视坐标）。
     */
    seatFrame(i) {
      const a = this.seatAngle(i) * deg;
      const dir = [Math.cos(a), Math.sin(a)];
      const ind = [-dir[0], -dir[1]];
      const u = [ind[1], -ind[0]];
      const reach = this.edgeDistance(dir) - 0.165;
      return { dir, ind, u, cards: [dir[0] * reach, dir[1] * reach] };
    }

    /** 底牌朝向：牌顶朝向桌心。返回绕 three.js Y 轴的旋转角。 */
    static yawToward(ind) {
      return Math.atan2(-ind[0], ind[1]);
    }

    chairPlacement(i, railWidth) {
      const { dir, ind, u } = this.seatFrame(i);
      const reach = this.edgeDistance(dir) + railWidth + .26;
      return { x: dir[0] * reach, y: dir[1] * reach, yaw: PK.Layout.yawToward(ind), dir, u };
    }

    /** 座位 i 的两张底牌：[{ x, y, yaw }, ...] */
    holeSlots(i) {
      const f = this.seatFrame(i);
      const yaw = PK.Layout.yawToward(f.ind);
      return [-0.5, 0.5].map((s) => ({
        x: f.cards[0] + f.u[0] * CARD_PITCH * s,
        y: f.cards[1] + f.u[1] * CARD_PITCH * s,
        yaw,
      }));
    }

    /** 将筹码中心限制在毛毡轮廓内，给堆的底面留出半径与余量。 */
    insetFelt(x, y, margin = 0.040) {
      const axis = PK.clamp(x, -this.halfLen, this.halfLen);
      const dx = x - axis;
      const distance = Math.hypot(dx, y);
      const radius = this.radius - margin;
      if (distance <= radius) return [x, y];
      return [axis + dx * radius / distance, y * radius / distance];
    }

    /** 座位 i 的筹码从底牌同一侧开始排列，额外一行往桌心放。 */
    chipSlot(i, idx) {
      const f = this.seatFrame(i);
      const columns = this.seats >= 6 ? 2 : 4;
      const col = idx % columns;
      const row = Math.floor(idx / columns);
      return this.insetFelt(f.cards[0] + f.u[0] * (0.12 + col * SLOT) - f.dir[0] * row * SLOT,
        f.cards[1] + f.u[1] * (0.12 + col * SLOT) - f.dir[1] * row * SLOT);
    }

    /** 庄家钮 / 盲注钮放在该座位底牌左手边。 */
    buttonPos(i) {
      const f = this.seatFrame(i);
      return [f.cards[0] - f.u[0] * 0.105, f.cards[1] - f.u[1] * 0.105];
    }

    /** 座位标签的锚点：底牌上方一点，由 HUD 投影到屏幕。返回 three.js 坐标。 */
    labelAnchor(i, mode = this.labelMode(i)) {
      const f = this.seatFrame(i);
      // 近侧名牌往椅背方向偏移，给平放的牌留出完整画面。
      const push = mode === 'below' ? .136 : mode === 'above' ? .03 : 0;
      const height = mode === 'below' ? .004 : .12;
      return new THREE.Vector3(f.cards[0] + f.dir[0] * push, this.feltY + height, -(f.cards[1] + f.dir[1] * push));
    }

    /** 座位标签相对锚点的方向：按该座位在屏幕上是"远 / 近 / 左 / 右"来定。 */
    labelMode(i, azimuth) {
      const a = this.seatAngle(i) * deg - (azimuth ?? 0);
      const dir = [Math.cos(a), Math.sin(a)];
      if (azimuth !== undefined) {
        if (Math.abs(dir[1]) > .45) return dir[1] < 0 ? 'below' : 'above';
        return dir[0] > 0 ? 'right' : 'left';
      }
      const r = this.right();
      const fr = this.far();
      const sx = dir[0] * r[0] + dir[1] * r[1];
      const sy = dir[0] * fr[0] + dir[1] * fr[1];
      if (sy < 0 && -sy + 1e-9 >= Math.abs(sx)) return 'below';
      if (Math.abs(sx) > Math.abs(sy)) return sx > 0 ? 'right' : 'left';
      return sy > 0 ? 'above' : 'below';
    }

    /** 按槽位 ID 取牌位：h{座位}a / h{座位}b 为底牌，board{0..4} 为公共牌。 */
    slot(id) {
      if (id.startsWith('board')) return this.boardSlot(Number(id.slice(5)));
      const seat = Number(id[1]);
      return this.holeSlots(seat)[id.endsWith('a') ? 0 : 1];
    }

    boardYaw() {
      return PK.Layout.yawToward(this.far());
    }

    /** 第 k 张公共牌（k = 0..4）。 */
    boardSlot(k) {
      const r = this.right();
      const fr = this.far();
      return { x: r[0] * (k - 2) * 0.0745 - fr[0] * 0.075, y: r[1] * (k - 2) * 0.0745 - fr[1] * 0.075, yaw: this.boardYaw() };
    }

    /** 底池第 idx 堆筹码的位置。 */
    potSlot(idx) {
      const r = this.right();
      const fr = this.far();
      const o = POT_SLOTS[idx % POT_SLOTS.length];
      return this.insetFelt(r[0] * o[0] * SLOT + fr[0] * (0.235 + o[1] * SLOT), r[1] * o[0] * SLOT + fr[1] * (0.235 + o[1] * SLOT));
    }

    /** 牌靴（发牌起点）：公共牌右手边。 */
    deckPos() {
      const r = this.right();
      const fr = this.far();
      return { x: r[0] * 0.26 - fr[0] * 0.075, y: r[1] * 0.26 - fr[1] * 0.075 };
    }
  };

  PK.Layout.SLOT = SLOT;
})(globalThis.PK);
