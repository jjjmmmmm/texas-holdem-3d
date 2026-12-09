'use strict';

(function (PK) {
  PK.installTavernCameras = function (stage, walk) {
    const canvas = stage.renderer.domElement;
    const free = new THREE.PerspectiveCamera(57, stage.aspect, .06, 65);
    const angles = new THREE.Euler(0, 0, 0, 'YXZ');
    const keys = new Set();
    const axes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'];
    const radius = .15;
    const boxes = [];
    for (let i = 0; i < walk.obstacles.length; i += 4) boxes.push(walk.obstacles.slice(i, i + 4));
    let drag;
    const moving = () => stage.renderCamera === free;
    const [minX, minZ, maxX, maxZ] = walk.bounds;

    function passable(x, z) {
      if (x < minX + radius || x > maxX - radius || z < minZ + radius || z > maxZ - radius) return false;
      return !boxes.some(([left, top, right, bottom]) =>
        Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - z, 0, z - bottom)) < radius);
    }

    function aim() {
      free.quaternion.setFromEuler(angles);
      stage.invalidate();
    }

    stage.resetWalkCamera = () => {
      free.position.set(walk.spawn[0], 1.65, walk.spawn[1]);
      angles.set(-.07, 0, 0, 'YXZ');
      aim();
    };

    function clearInput() {
      keys.clear();
      if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
      drag = null;
    }

    stage.selectTavernCamera = (name) => {
      const previous = stage.renderCamera;
      clearInput();
      if (name === 'free') {
        if (previous.isPerspectiveCamera && previous !== stage.camera && passable(previous.position.x, previous.position.z)) {
          free.position.set(previous.position.x, 1.65, previous.position.z);
          angles.setFromQuaternion(previous.quaternion, 'YXZ');
          angles.z = 0;
          aim();
        } else stage.resetWalkCamera();
        stage.renderCamera = free;
        canvas.tabIndex = 0;
      } else {
        stage.renderCamera = stage.lobbyViews[name] || stage.camera;
        canvas.removeAttribute('tabindex');
      }
      stage.controls.enabled = name === 'table';
      stage.resizeTavernCamera();
      stage.invalidate();
    };

    stage.resizeTavernCamera = () => {
      const lens = stage.renderCamera;
      if (lens === stage.camera) return;
      if (lens.isOrthographicCamera) {
        const [width, height] = lens.userData.frame;
        const halfHeight = Math.max(height, maxZ - minZ + 1.0, Math.max(width, maxX - minX + 1.2) / stage.aspect) / 2;
        lens.left = -halfHeight * stage.aspect;
        lens.right = -lens.left;
        lens.top = halfHeight;
        lens.bottom = -halfHeight;
      } else lens.aspect = stage.aspect;
      lens.updateProjectionMatrix();
      lens.updateMatrixWorld();
    };

    stage.updateWalkCamera = (dt) => {
      if (!moving() || !keys.size) return;
      const forward = Number(keys.has('KeyW') || keys.has('ArrowUp')) - Number(keys.has('KeyS') || keys.has('ArrowDown'));
      const side = Number(keys.has('KeyD') || keys.has('ArrowRight')) - Number(keys.has('KeyA') || keys.has('ArrowLeft'));
      if (!forward && !side) return;
      const distance = 2.0 * Math.min(dt, .06) / Math.hypot(forward, side);
      const dx = (side * Math.cos(angles.y) - forward * Math.sin(angles.y)) * distance;
      const dz = (-forward * Math.cos(angles.y) - side * Math.sin(angles.y)) * distance;
      const p = free.position;
      if (dx && passable(p.x + dx, p.z)) {
        p.x += dx;
        stage.invalidate();
      }
      if (dz && passable(p.x, p.z + dz)) {
        p.z += dz;
        stage.invalidate();
      }
    };

    window.addEventListener('keydown', (event) => {
      if (!moving() || !axes.includes(event.code) || document.querySelector('dialog[open], #camera-menu[open]') ||
          event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.('input, select, textarea, [contenteditable="true"]')) return;
      event.preventDefault();
      keys.add(event.code);
    });
    window.addEventListener('keyup', (event) => keys.delete(event.code));
    window.addEventListener('blur', clearInput);
    document.addEventListener('visibilitychange', clearInput);
    document.addEventListener('focusin', () => { if (document.querySelector('dialog[open]')) clearInput(); });
    canvas.addEventListener('pointerdown', (event) => {
      if (!moving() || event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      angles.y -= (event.clientX - drag.x) * .0034;
      angles.x = PK.clamp(angles.x - (event.clientY - drag.y) * .0034, -1.25, 1.25);
      drag.x = event.clientX;
      drag.y = event.clientY;
      aim();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (event) => { if (drag?.id === event.pointerId) drag = null; });
    }
  };
})(globalThis.PK);
