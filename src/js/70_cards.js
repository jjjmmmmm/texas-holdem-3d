'use strict';
// 70_cards.js —— 扑克牌：正面 Canvas 贴图 + Blender 牌背实例 + 发牌 / 翻面 / 收牌动画
//
// 牌的朝向约定（three.js 坐标，牌的局部坐标与 Blender 导出一致）：
//   局部 X = 牌宽方向，局部 -Z = 牌顶，局部 +Y = 正面法线。
//   f = 翻面进度：1 = 正面朝上（牌底面贴着毛毡），0 = 背面朝上（翻 180°，牌底面在上）。
(function (PK) {
  const CW = 512;
  const CH = 716;                // 牌面的"逻辑"尺寸（宽 : 高 = 2.5 : 3.5），所有绘制坐标都按它来
  const TEX_H = 1024;            // 画布实际高度取 2 的幂：非 2 的幂纹理在开启 mipmap 时，部分渲染后端会严重模糊
  const RED = '#b8121f';
  const BLACK = '#111118';
  const PAPER = '#f3f0e6';
  const SERIF = 'Georgia, "Times New Roman", "Songti SC", "Noto Serif SC", serif';
  const UP = new THREE.Vector3(0, 1, 0);
  const FWD = new THREE.Vector3(0, 0, 1);
  const _qy = new THREE.Quaternion();
  const _qz = new THREE.Quaternion();
  const _m = new THREE.Matrix4();
  const _zero = new THREE.Vector3(0, 0, 0);
  const _one = new THREE.Vector3(1, 1, 1);

  // 2..10 的点数排布（归一化位置；第三项为 1 表示下半张的倒置点）
  const PIPS = [
    [[0.5, 0.22], [0.5, 0.78, 1]],
    [[0.5, 0.22], [0.5, 0.5], [0.5, 0.78, 1]],
    [[0.3, 0.22], [0.7, 0.22], [0.3, 0.78, 1], [0.7, 0.78, 1]],
    [[0.3, 0.22], [0.7, 0.22], [0.5, 0.5], [0.3, 0.78, 1], [0.7, 0.78, 1]],
    [[0.3, 0.22], [0.7, 0.22], [0.3, 0.5], [0.7, 0.5], [0.3, 0.78, 1], [0.7, 0.78, 1]],
    [[0.3, 0.22], [0.7, 0.22], [0.5, 0.36], [0.3, 0.5], [0.7, 0.5], [0.3, 0.78, 1], [0.7, 0.78, 1]],
    [[0.3, 0.22], [0.7, 0.22], [0.5, 0.36], [0.3, 0.5], [0.7, 0.5], [0.5, 0.64, 1], [0.3, 0.78, 1], [0.7, 0.78, 1]],
    [[0.3, 0.20], [0.7, 0.20], [0.3, 0.40], [0.7, 0.40], [0.5, 0.50], [0.3, 0.60, 1], [0.7, 0.60, 1], [0.3, 0.80, 1], [0.7, 0.80, 1]],
    [[0.3, 0.20], [0.7, 0.20], [0.5, 0.30], [0.3, 0.40], [0.7, 0.40], [0.3, 0.60, 1], [0.7, 0.60, 1], [0.5, 0.70, 1], [0.3, 0.80, 1], [0.7, 0.80, 1]],
  ];

  /** 用矢量路径画花色（不依赖系统字体）。suit: 0 黑桃 1 红心 2 方块 3 梅花；(x, y) 中心，s 半宽。 */
  function drawSuit(g, suit, x, y, s) {
    g.beginPath();
    if (suit === 1) {
      g.moveTo(x, y + 0.44 * s);
      g.bezierCurveTo(x - 0.08 * s, y + 0.30 * s, x - 0.52 * s, y + 0.06 * s, x - 0.52 * s, y - 0.18 * s);
      g.bezierCurveTo(x - 0.52 * s, y - 0.46 * s, x - 0.16 * s, y - 0.54 * s, x, y - 0.28 * s);
      g.bezierCurveTo(x + 0.16 * s, y - 0.54 * s, x + 0.52 * s, y - 0.46 * s, x + 0.52 * s, y - 0.18 * s);
      g.bezierCurveTo(x + 0.52 * s, y + 0.06 * s, x + 0.08 * s, y + 0.30 * s, x, y + 0.44 * s);
    } else if (suit === 2) {
      g.moveTo(x, y - 0.52 * s);
      g.bezierCurveTo(x + 0.10 * s, y - 0.26 * s, x + 0.30 * s, y - 0.10 * s, x + 0.44 * s, y);
      g.bezierCurveTo(x + 0.30 * s, y + 0.10 * s, x + 0.10 * s, y + 0.26 * s, x, y + 0.52 * s);
      g.bezierCurveTo(x - 0.10 * s, y + 0.26 * s, x - 0.30 * s, y + 0.10 * s, x - 0.44 * s, y);
      g.bezierCurveTo(x - 0.30 * s, y - 0.10 * s, x - 0.10 * s, y - 0.26 * s, x, y - 0.52 * s);
    } else if (suit === 0) {
      g.moveTo(x, y - 0.54 * s);
      g.bezierCurveTo(x - 0.08 * s, y - 0.40 * s, x - 0.52 * s, y - 0.14 * s, x - 0.52 * s, y + 0.10 * s);
      g.bezierCurveTo(x - 0.52 * s, y + 0.36 * s, x - 0.16 * s, y + 0.42 * s, x, y + 0.18 * s);
      g.bezierCurveTo(x + 0.16 * s, y + 0.42 * s, x + 0.52 * s, y + 0.36 * s, x + 0.52 * s, y + 0.10 * s);
      g.bezierCurveTo(x + 0.52 * s, y - 0.14 * s, x + 0.08 * s, y - 0.40 * s, x, y - 0.54 * s);
      g.moveTo(x, y + 0.10 * s);
      g.bezierCurveTo(x - 0.04 * s, y + 0.30 * s, x - 0.14 * s, y + 0.44 * s, x - 0.27 * s, y + 0.52 * s);
      g.lineTo(x + 0.27 * s, y + 0.52 * s);
      g.bezierCurveTo(x + 0.14 * s, y + 0.44 * s, x + 0.04 * s, y + 0.30 * s, x, y + 0.10 * s);
    } else {
      g.moveTo(x + 0.23 * s, y + 0.06 * s);
      g.arc(x + 0.24 * s, y + 0.06 * s, 0.23 * s, 0, Math.PI * 2);
      g.moveTo(x, y - 0.06 * s);
      g.arc(x, y - 0.29 * s, 0.23 * s, 0, Math.PI * 2);
      g.moveTo(x - 0.01 * s, y + 0.06 * s);
      g.arc(x - 0.24 * s, y + 0.06 * s, 0.23 * s, 0, Math.PI * 2);
      g.moveTo(x, y + 0.10 * s);
      g.bezierCurveTo(x - 0.04 * s, y + 0.30 * s, x - 0.14 * s, y + 0.44 * s, x - 0.27 * s, y + 0.52 * s);
      g.lineTo(x + 0.27 * s, y + 0.52 * s);
      g.bezierCurveTo(x + 0.14 * s, y + 0.44 * s, x + 0.04 * s, y + 0.30 * s, x, y + 0.10 * s);
    }
    g.closePath();
    g.fill();
  }

  /** 生成一张牌的正面画布（512×716，与 2.5:3.5 的牌面比例一致）。 */
  PK.drawCardFace = function (card) {
    const rank = card >> 2;
    const suit = card & 3;
    const color = (suit === 1 || suit === 2) ? RED : BLACK;
    const canvas = document.createElement('canvas');
    canvas.width = CW;
    canvas.height = TEX_H;
    const g = canvas.getContext('2d');
    g.scale(1, TEX_H / CH);      // 纵向预拉伸：贴到牌面上（按 512×716 展开）后比例恢复正确
    g.fillStyle = PAPER;
    g.fillRect(0, 0, CW, CH);
    g.strokeStyle = 'rgba(30,30,40,0.10)';
    g.lineWidth = 3;
    g.strokeRect(14, 14, CW - 28, CH - 28);
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const ch = PK.RANK_CHARS[rank];
    // 左上 / 右下角标
    g.font = `700 84px ${SERIF}`;
    g.fillText(ch, 64, 68);
    drawSuit(g, suit, 64, 150, 30);
    g.save();
    g.translate(CW - 64, CH - 68);
    g.rotate(Math.PI);
    g.font = `700 84px ${SERIF}`;
    g.fillText(ch, 0, 0);
    g.restore();
    g.save();
    g.translate(CW - 64, CH - 150);
    g.rotate(Math.PI);
    drawSuit(g, suit, 0, 0, 30);
    g.restore();
    const cx = CW / 2;
    if (rank === 12) {
      // A：中央大花色 + 细环
      g.strokeStyle = color;
      g.lineWidth = 4;
      g.globalAlpha = 0.35;
      g.beginPath();
      g.ellipse(cx, CH / 2, 118, 168, 0, 0, Math.PI * 2);
      g.stroke();
      g.globalAlpha = 1;
      drawSuit(g, suit, cx, CH / 2, 128);
    } else if (rank <= 8) {
      for (const pip of PIPS[rank]) {
        const x = CW * pip[0];
        const y = 196 + ((pip[1] - 0.2) / 0.6) * (CH - 392);
        if (pip[2]) {
          g.save();
          g.translate(x, y);
          g.rotate(Math.PI);
          drawSuit(g, suit, 0, 0, 42);
          g.restore();
        } else {
          drawSuit(g, suit, x, y, 42);
        }
      }
    } else {
      // J / Q / K：金色边框 + 大字母 + 两个小花色
      const letter = ch;
      g.strokeStyle = '#b8923c';
      g.lineWidth = 5;
      g.strokeRect(150, 206, CW - 300, CH - 412);
      g.strokeStyle = 'rgba(184,146,60,0.55)';
      g.lineWidth = 2;
      g.strokeRect(160, 216, CW - 320, CH - 432);
      g.font = `700 250px ${SERIF}`;
      g.fillText(letter, cx, CH / 2 - 6);
      drawSuit(g, suit, 200, 270, 34);
      g.save();
      g.translate(CW - 200, CH - 270);
      g.rotate(Math.PI);
      drawSuit(g, suit, 0, 0, 34);
      g.restore();
    }
    return canvas;
  };

  PK.CardView = class CardView {
    constructor(scene, assets, layout, renderer) {
      this.scene = scene;
      this.layout = layout;
      this.assets = assets;
      this.t = assets.card.thickness;
      this.speed = 1;
      this.instant = false;
      const capacity = 2 * 8 + 5 + 3;
      this.body = new THREE.InstancedMesh(assets.card.bodyGeom, assets.card.backMat, capacity);
      this.body.castShadow = true;
      this.body.receiveShadow = true;
      this.body.frustumCulled = false;
      this.body.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(this.body);
      this.recs = [];
      for (let i = 0; i < capacity; i++) {
        const mesh = new THREE.Mesh(assets.card.frontGeom, assets.card.frontMat);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        mesh.visible = false;
        scene.add(mesh);
        this.recs.push({
          i, mesh, active: false, inDeck: false, slot: null, card: -1, f: 0, level: 0, lift: 0,
          rest: null, yaw: 0, cur: new THREE.Vector3(), quat: new THREE.Quaternion(), tween: null,
        });
      }
      this.tweens = [];
      this.materials = new Map();
      this.dimMaterials = new Map();
      this.maxAniso = renderer.capabilities.getMaxAnisotropy();
      this.resetDeck();
    }

    // ------------------------------------------------------------ 位姿
    restVec(r) {
      // 翻面时牌体绕长轴转，牌底面（原点所在平面）到毛毡的距离随角度变化；lift 为高亮时的抬升量
      const a = Math.PI * (1 - r.f);
      const y = this.layout.feltY + 0.0006 - Math.min(0, this.t * Math.cos(a)) + r.level * this.t + r.lift;
      return new THREE.Vector3(r.rest.x, y, -r.rest.y);
    }

    restQuat(r, out) {
      _qy.setFromAxisAngle(UP, r.yaw);
      _qz.setFromAxisAngle(FWD, Math.PI * (1 - r.f));
      return out.copy(_qy).multiply(_qz);
    }

    snap(r) {
      this.matricesDirty = true;
      r.yaw = r.rest.yaw;
      r.cur.copy(this.restVec(r));
      this.restQuat(r, r.quat);
      r.tween = null;
    }

    /** 牌靴位置（俯视平面坐标 + 朝向）。牌在牌靴里的层高由 rec.level 决定。 */
    deckRest() {
      const d = this.layout.deckPos();
      return { x: d.x, y: d.y, yaw: this.layout.boardYaw() };
    }

    assignMaterial(rec) {
      let m = this.materials.get(rec.card);
      if (!m) {
        const tex = new THREE.CanvasTexture(PK.drawCardFace(rec.card));
        tex.flipY = false;                          // glTF 的 UV 约定：v=0 对应图片顶部
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = this.maxAniso;
        m = this.assets.card.frontMat.clone();
        m.map = tex;
        m.color.set(0xffffff);
        m.roughness = 0.88;                                // 哑光纸面：避免聚光灯在牌面上叠出一层白色高光把点数冲淡
        m.metalness = 0;
        m.envMapIntensity = 0.2;
        m.needsUpdate = true;
        this.materials.set(rec.card, m);
      }
      rec.mesh.material = m;
    }

    // ------------------------------------------------------------ 动画
    animate(rec, o) {
      const baseDur = o.dur || 0.4;
      if (this.instant) {
        rec.f = o.toF;
        this.snap(rec);
        if (o.onDone) o.onDone();
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        if (rec.tween) {
          const old = rec.tween;
          const i = this.tweens.indexOf(old);
          if (i >= 0) this.tweens.splice(i, 1);
          if (old.resolve) old.resolve();
        }
        let dy = rec.rest.yaw - rec.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        rec.tween = {
          r: rec, t: -(o.delay || 0) / baseDur, dur: baseDur / this.speed,
          from: rec.cur.clone(), fromF: rec.f, toF: o.toF, yaw0: rec.yaw, yaw1: dy,
          spin: o.spin || 0, arc: o.arc || 0, resolve, onDone: o.onDone,
        };
        this.tweens.push(rec.tween);
      });
    }

    /** 从牌靴顶发一张牌到槽位。faceUp=true 时在飞行后半段翻成正面。 */
    deal(slotId, card, faceUp, opts) {
      if (this.deckTop <= 0) throw new Error('牌靴已空');
      const rec = this.deck[this.deckTop - 1];
      this.deckTop -= 1;
      rec.inDeck = false;
      rec.slot = slotId;
      rec.card = card;
      rec.level = 0;
      rec.rest = this.layout.slot(slotId);
      this.assignMaterial(rec);
      const o = Object.assign({ dur: 0.44, arc: 0.10, spin: (Math.random() - 0.5) * 1.4, delay: 0 }, opts || {});
      return this.animate(rec, Object.assign({}, o, { toF: faceUp ? 1 : 0 }));
    }

    flip(slotId, faceUp, opts) {
      const rec = this.find(slotId);
      if (!rec) return Promise.resolve();
      const o = Object.assign({ dur: 0.34, arc: 0.028, delay: 0 }, opts || {});
      return this.animate(rec, Object.assign({}, o, { toF: faceUp ? 1 : 0 }));
    }

    /** 弃牌：牌盖着滑回牌靴上方，然后隐藏。 */
    fold(slotIds, opts) {
      const base = this.deckRest();
      const waits = [];
      slotIds.forEach((id, k) => {
        const rec = this.find(id);
        if (!rec) return;
        rec.rest = base;
        rec.level = this.deckTop + k;                // 落在牌靴顶上（牌面高度由 r.level 决定）
        rec.slot = null;
        waits.push(this.animate(rec, {
          toF: 0, dur: 0.46, arc: 0.07, spin: 0.6, delay: 0.05 * k + ((opts && opts.delay) || 0),
          onDone: () => { rec.active = false; },
        }));
      });
      return Promise.all(waits);
    }

    find(slotId) {
      return this.recs.find((r) => r.active && r.slot === slotId) || null;
    }

    /** 把一张在桌上的牌抬起 / 放下（摊牌高亮用）。 */
    lift(slotId, height) {
      const rec = this.find(slotId);
      if (!rec) return Promise.resolve();
      rec.lift = height;
      return this.animate(rec, { toF: rec.f, dur: 0.3, arc: 0, spin: 0 });
    }

    tableCards() {
      return this.recs.filter((r) => r.active && !r.inDeck);
    }

    /** 摊牌时调暗（on=true）或恢复（on=false）某张牌的牌面，用来突出"最佳五张"。 */
    dim(slotId, on) {
      const rec = this.find(slotId);
      const base = rec && this.materials.get(rec.card);
      if (!base) return;
      if (!on) {
        rec.mesh.material = base;
        return;
      }
      let m = this.dimMaterials.get(rec.card);
      if (!m) {
        m = base.clone();
        m.color.set(0x77778a);
        this.dimMaterials.set(rec.card, m);
      }
      rec.mesh.material = m;
    }

    /** 一手结束后把桌上的牌收回牌靴。 */
    collectAll() {
      const cards = this.tableCards();
      if (!cards.length) {
        this.resetDeck();
        return Promise.resolve();
      }
      const base = this.deckRest();
      const waits = cards.map((rec, k) => {
        rec.rest = base;
        rec.level = this.deckTop + k;
        rec.slot = null;
        return this.animate(rec, { toF: 0, dur: 0.42, arc: 0.09, delay: k * 0.03 });
      });
      return Promise.all(waits).then(() => this.resetDeck());
    }

    resetDeck() {
      for (const tw of this.tweens) if (tw.resolve) tw.resolve();
      this.tweens.length = 0;
      this.deck = this.recs.slice(0, Math.max(14, 2 * this.layout.seats + 5 + 3));
      this.deckTop = this.deck.length;
      this.deck.forEach((r, k) => {
        r.active = true;
        r.inDeck = true;
        r.slot = null;
        r.card = -1;
        r.f = 0;
        r.lift = 0;
        r.tween = null;
        r.level = k;                               // 牌靴里自底向上叠放（牌面高度用 r.level 计算）
        r.rest = this.deckRest();
        this.snap(r);
      });
      for (let i = this.deckTop; i < this.recs.length; i++) {
        const rec = this.recs[i];
        rec.active = false;
        rec.inDeck = false;
        rec.slot = null;
        rec.tween = null;
      }
      this.writeMatrices();
    }

    /** 横竖屏切换时立即按新布局摆放。 */
    relayout() {
      for (const r of this.recs) {
        if (!r.active) continue;
        if (r.inDeck) r.rest = this.deckRest();
        else if (r.slot) r.rest = this.layout.slot(r.slot);
        else continue;
        if (r.tween) {
          const i = this.tweens.indexOf(r.tween);
          if (i >= 0) this.tweens.splice(i, 1);
          r.tween.resolve && r.tween.resolve();
          r.tween = null;
        }
        this.snap(r);
      }
      this.writeMatrices();
    }

    // ------------------------------------------------------------ 每帧
    update(dt) {
      if (!this.matricesDirty && !this.tweens.length) return false;
      for (let i = this.tweens.length - 1; i >= 0; i--) {
        const tw = this.tweens[i];
        tw.t += dt / tw.dur;
        if (tw.t < 0) continue;
        const r = tw.r;
        const p = Math.min(1, tw.t);
        const e = PK.easeInOutCubic(p);
        const ff = PK.easeInOutCubic(PK.clamp((p - 0.42) / 0.58, 0, 1));    // 翻面在飞行后半段完成
        r.f = PK.lerp(tw.fromF, tw.toF, ff);
        const to = this.restVec(r);
        r.cur.lerpVectors(tw.from, to, e);
        r.cur.y += Math.sin(Math.PI * p) * tw.arc;
        r.yaw = tw.yaw0 + tw.yaw1 * e;
        _qy.setFromAxisAngle(UP, r.yaw + tw.spin * (1 - e));
        _qz.setFromAxisAngle(FWD, Math.PI * (1 - r.f));
        r.quat.copy(_qy).multiply(_qz);
        if (p >= 1) {
          this.snap(r);
          this.tweens.splice(i, 1);
          if (tw.onDone) tw.onDone();
          if (tw.resolve) tw.resolve();
        }
      }
      this.writeMatrices();
      return true;
    }

    writeMatrices() {
      for (const r of this.recs) {
        if (!r.active) {
          _m.compose(_zero, r.quat, _zero);
        } else {
          _m.compose(r.cur, r.quat, _one);
        }
        this.body.setMatrixAt(r.i, _m);
        const showFront = r.active && r.f > 0.001;
        r.mesh.visible = showFront;
        if (showFront) {
          r.mesh.position.copy(r.cur);
          r.mesh.quaternion.copy(r.quat);
        }
      }
      this.body.instanceMatrix.needsUpdate = true;
      this.matricesDirty = false;
    }
  };
})(globalThis.PK);
