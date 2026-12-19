'use strict';
// 50_scene.js —— 渲染器 / 相机 / 三点布光 / 地面 / 赌桌与座椅
(function (PK) {
  const deg = Math.PI / 180;

  /**
   * 舞台：渲染器 + 场景 + 相机 + 轨道控制。
   * 相机限制：俯仰角 5°~74.5°，永远在桌面上方，不会把桌子翻转过来。
   */
  PK.createStage = function (canvas) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.93;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x201913);
    scene.fog = new THREE.Fog(0x201913, 8, 18);

    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 60);
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.0;
    controls.maxDistance = 4.9;
    controls.minPolarAngle = 5 * deg;
    controls.maxPolarAngle = 74.5 * deg;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.85;
    controls.target.set(0, 0.78, 0);

    const stage = {
      renderer, scene, camera, controls, renderCamera: camera,
      aspect: 1, portrait: false, width: 1, height: 1,
      fly: null, overhead: false, location: 'table', lobbyViews: {}, cameraRoom: 'standard',
      needsFrame: true,
    };
    stage.invalidate = (shadows = false) => {
      stage.needsFrame = true;
      if (shadows) renderer.shadowMap.needsUpdate = true;
    };
    controls.addEventListener('change', () => stage.invalidate());

    // 反射贴图由 GPU 生成。上下文恢复后需要重新生成其像素。
    scene.environmentIntensity = 0.27;
    let reflection;
    stage.rebuildReflection = () => {
      const generator = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      try {
        const next = generator.fromScene(room, 0.04);
        reflection?.dispose();
        reflection = next;
        scene.environment = next.texture;
      } finally {
        room.dispose();
        generator.dispose();
      }
      stage.invalidate(true);
    };
    stage.rebuildReflection();

    const roomMin = new THREE.Vector3();
    const roomMax = new THREE.Vector3();
    stage.setCameraRoom = (name, shift = new THREE.Vector3()) => {
      const vip = name === 'vip';
      stage.cameraRoom = name;
      const atTable = stage.location === 'table';
      roomMin.set(-3.12, .48, atTable ? (vip ? -7.20 : -2.99) : -7.71).add(shift);
      roomMax.set(vip ? 2.42 : 8.52, 3.22, vip ? -3.36 : 3.15).add(shift);
      controls.maxDistance = atTable ? 4.9 : 10.5;
    };
    stage.setCameraRoom('standard');
    const offset = new THREE.Vector3();
    stage.keepCameraInside = () => {
      offset.subVectors(camera.position, controls.target);
      let scale = 1;
      for (const key of ['x', 'y', 'z']) {
        if (camera.position[key] < roomMin[key]) scale = Math.min(scale, (roomMin[key] - controls.target[key]) / offset[key]);
        if (camera.position[key] > roomMax[key]) scale = Math.min(scale, (roomMax[key] - controls.target[key]) / offset[key]);
      }
      if (scale < 1) {
        camera.position.copy(controls.target).addScaledVector(offset, Math.max(0, scale)).clamp(roomMin, roomMax);
        camera.lookAt(controls.target);
      }
    };
    stage.updateProjection = () => {
      camera.fov = stage.overhead ? 54 : stage.portrait ? 46 : (stage.cameraRoom === 'vip' ? 44 : 38);
      camera.updateProjectionMatrix();
      stage.resizeTavernCamera?.();
      stage.invalidate();
    };

    stage.readView = () => {
      const sphere = new THREE.Spherical().setFromVector3(offset.subVectors(camera.position, controls.target));
      return { distance: sphere.radius, polar: sphere.phi, azimuth: sphere.theta, zoom: camera.zoom, target: controls.target.clone() };
    };

    /** 默认机位：横向时玩家在长边、桌子横放；竖屏时玩家在短边、桌子长轴顺着视线。 */
    stage.defaultView = () => {
      if (stage.cameraRoom === 'vip' && !stage.portrait) {
        return { azimuth: 0, polar: .89, distance: 2.96, target: new THREE.Vector3(0, .96, 0) };
      }
      const vfov = stage.portrait ? 46 : 38;
      const hHalf = Math.tan(vfov / 2 * deg) * stage.aspect;
      const need = stage.portrait ? 0.93 : 1.52;
      return {
        azimuth: stage.portrait ? Math.PI / 2 : 0,
        polar: stage.portrait ? 0.83 : 1.10,
        distance: Math.max(stage.portrait ? 4.5 : 3.55, need / hHalf),
        target: new THREE.Vector3(0, stage.portrait ? 0.68 : 1.12, 0),
      };
    };

    stage.tableView = (name) => {
      const view = stage.defaultView();
      if (name === 'opposite') {
        view.azimuth += Math.PI;
        if (stage.cameraRoom === 'vip') Object.assign(view, { polar: .60, distance: 2.69 });
      }
      if (name === 'side') view.azimuth += Math.PI / 2;
      if (name === 'overhead') Object.assign(view, { polar: .10, distance: 2.68, target: new THREE.Vector3(0, .75, 0) });
      return { ...view, zoom: 1 };
    };

    stage.applyView = (v) => {
      const sp = new THREE.Spherical(v.distance, v.polar, v.azimuth);
      camera.position.setFromSpherical(sp).add(v.target);
      controls.target.copy(v.target);
      camera.lookAt(v.target);
      if (v.zoom !== undefined && camera.zoom !== v.zoom) {
        camera.zoom = v.zoom;
        camera.updateProjectionMatrix();
      }
      controls.update();
      stage.keepCameraInside();
      stage.invalidate();
    };

    /** 相机飞行：球坐标插值 + 目标点插值。duration 秒；返回 Promise。 */
    stage.flyTo = (v, duration) => {
      if (stage.fly) stage.fly.finish();
      if (!(duration > 0)) {
        stage.applyView(v);
        return Promise.resolve();
      }
      const from = stage.readView();
      let dAz = v.azimuth - from.azimuth;
      dAz = Math.atan2(Math.sin(dAz), Math.cos(dAz));        // 走最短弧
      const clampedPolar = PK.clamp(v.polar, controls.minPolarAngle, controls.maxPolarAngle);
      return new Promise((resolve) => {
        const fly = { t: 0, done: false };
        fly.finish = () => {
          if (fly.done) return;
          fly.done = true;
          stage.fly = null;
          controls.enabled = true;
          resolve();
        };
        fly.step = (dt) => {
          fly.t = Math.min(1, fly.t + dt / duration);
          const e = PK.easeInOutCubic(fly.t);
          stage.applyView({
            distance: PK.lerp(from.distance, v.distance, e),
            polar: PK.lerp(from.polar, clampedPolar, e),
            azimuth: from.azimuth + dAz * e,
            zoom: PK.lerp(from.zoom, v.zoom ?? 1, e),
            target: from.target.clone().lerp(v.target, e),
          });
          if (fly.t >= 1) fly.finish();
        };
        stage.fly = fly;
        controls.enabled = false;
      });
    };

    stage.resize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w < 240 || h < 240) return;                 // 忽略嵌入/截图过程中的瞬态异常尺寸
      stage.width = w;
      stage.height = h;
      stage.aspect = w / h;
      const wasPortrait = stage.portrait;
      stage.portrait = stage.aspect < 0.82;
      camera.aspect = stage.aspect;
      stage.updateProjection();
      renderer.setSize(w, h, false);
      // 视口宽高比变化时保持桌面完整可见（不打断用户的手动环绕，除非横竖屏切换）
      if (stage.renderCamera !== camera) return;
      if (stage.portrait !== wasPortrait && stage.onOrientation) stage.onOrientation(stage.portrait);
      else if (!stage.fly && !stage.overhead) {
        const v = stage.defaultView();
        const cur = controls.getDistance();
        const want = v.distance;
        if (Math.abs(cur - want) > 0.02) {
          const sp = new THREE.Spherical(want, controls.getPolarAngle(), controls.getAzimuthalAngle());
          camera.position.setFromSpherical(sp).add(controls.target);
          stage.keepCameraInside();
        }
      }
    };

    return stage;
  };

  /**
   * 电影感三点布光 + 顶部聚光灯：
   *   主光：桌面上方的暖色聚光灯（唯一投影光源）
   *   补光：玩家左前方的冷色平行光
   *   轮廓光：对家身后的冷蓝平行光，勾出椅背与桌沿
   * 三盏灯挂在同一个 Group 里，随默认机位一起旋转，保证"玩家视角"下的光位始终成立。
   */
  PK.setupLights = function (scene) {
    const group = new THREE.Group();
    // 强度按"物理光照单位"取值：让白色牌面留在色调映射的线性段里，红色点数不会被漂白
    const key = new THREE.SpotLight(0xffe2c2, 46, 0, 0.51, 0.81, 2);
    key.position.set(-1.08, 4.6, 1.36);
    key.target.position.set(0, 0.75, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.015;
    key.shadow.camera.near = 2;
    key.shadow.camera.far = 8;
    key.shadow.focus = 1;
    const fill = new THREE.DirectionalLight(0xffd4a6, 0.48);
    fill.position.set(-4, 3, 2.5);
    const rim = new THREE.DirectionalLight(0x9bc8e2, 0.67);
    rim.position.set(0.4, 2.6, -5);
    group.add(key, key.target, fill, rim);
    scene.add(group);
    const hemi = new THREE.HemisphereLight(0xffeed6, 0x504b52, 0.50);
    scene.add(hemi);
    // 灯带在桌面上方的暖色反光：强度很弱（平方衰减，离桌面近），只为给毛毡中央加一点暖意
    const led = new THREE.PointLight(0xffb46a, 0.38, 3.2, 2);
    led.position.set(0, 1.48, 0);
    scene.add(led);
    return {
      group, key, fill, rim, hemi, led,
      setAzimuth(rad) { group.rotation.y = rad; },
    };
  };

  /** 酒馆、牌桌、按桌型摆放的椅子与玩家的桌边物件。 */
  PK.buildEnvironment = function (stage, assets) {
    const scene = stage.scene;
    const root = assets.tavern;
    const bar = root.getObjectByName('FrontBar');
    const door = root.getObjectByName('VipDoor');
    scene.add(root);
    root.updateMatrixWorld(true);
    const publicNames = ['EntryDecor', 'FrontBar', 'BarDecor', 'BottleDisplay', 'LoungeDecor', 'PublicDecor', 'StandardDecor', 'StandardTable'];
    const vipNames = ['VipDecor', 'VipTable'];
    const ceiling = root.getObjectByName('Ceiling');
    const street = root.getObjectByName('Street');
    const showroom = root.getObjectByName('ShowroomPoker');
    const architecture = root.getObjectByName('Backdrop');
    const staticNames = [...publicNames, ...vipNames, 'Backdrop', 'Ceiling', 'Street', 'VipDoor'];
    const shade = new Map();
    const glassCloseup = [];
    for (const name of staticNames) {
      root.getObjectByName(name).traverse((object) => {
        if (!object.isMesh || !(object.material.transmission > 0)) return;
        const material = object.material;
        const architectural = /glazing|etched/.test(material.name);
        const vessel = /glass|crystal|bottle/i.test(material.name);
        if (!shade.has(material)) {
          const glass = material.clone();
          glass.transmission = 0;
          glass.transparent = architectural || vessel;
          glass.opacity = architectural ? .15 : material.name === 'Cypress green bottle' ? .31 : vessel ? .22 : 1;
          glass.depthWrite = !glass.transparent;
          shade.set(material, glass);
        }
        object.material = shade.get(material);
        if (vessel && (name === 'BottleDisplay' || name === 'FrontBar' || name === 'BarDecor')) {
          const optical = material.clone();
          optical.transparent = false;
          optical.opacity = 1;
          optical.depthWrite = true;
          glassCloseup.push({ object, optical, fast: object.material });
        }
      });
    }
    let woodMap;
    root.traverse((object) => {
      if (object.isMesh) {
        object.receiveShadow = true;
        if (object.material.name === 'Smoked walnut veneer') woodMap = object.material.map;
      }
      if (object.isCamera && object.name.startsWith('View_')) {
        const lens = object.clone();
        object.matrixWorld.decompose(lens.position, lens.quaternion, lens.scale);
        if (lens.isOrthographicCamera) lens.userData.frame = [lens.right - lens.left, lens.top - lens.bottom];
        stage.lobbyViews[object.name.slice(5)] = lens;
      }
    });
    PK.installTavernCameras(stage, architecture.userData.walk);
    for (const room of Object.values(assets.rooms)) {
      for (const solid of [room.table, room.settledSeats]) solid.traverse((obj) => { if (obj.isMesh) obj.castShadow = true; });
    }
    const peripheral = ['EntryDecor', 'LoungeDecor', 'BarDecor', 'BottleDisplay', 'FrontBar'].map((name) => {
      const node = root.getObjectByName(name);
      return { node, bounds: new THREE.Box3().setFromObject(node) };
    });
    const frustum = new THREE.Frustum();
    const clipMatrix = new THREE.Matrix4();
    for (const [x, y, z, power] of [
      [5.29, 2.47, -5.84, 16], [5.20, 1.87, -7.51, 9.2], [8.10, 1.49, -3.0, 5.5],
      [5.15, 1.22, -2.77, 4.8], [5.52, 1.75, 2.62, 5.7], [4.48, 1.97, 3.90, 6],
      [-.43, 2.69, -5.59, 15], [-.40, 1.93, -7.36, 8.7], [1.93, 2.59, -2.04, 7],
    ]) {
      const lamp = new THREE.PointLight(0xffc088, power, 4.6, 2);
      lamp.position.set(x, y, z);
      root.add(lamp);
    }

    const desk = new THREE.Group();
    const cup = new THREE.Group();
    desk.add(cup);
    const coaster = root.getObjectByName('Coaster');
    desk.add(coaster);
    const cups = {};
    for (const id of Object.keys(PK.DRINKS)) {
      const name = id[0].toUpperCase() + id.slice(1);
      cups[id] = root.getObjectByName(name);
      cup.add(cups[id]);
    }
    cup.position.y = 0.007;
    const displayCoaster = coaster.clone();
    displayCoaster.position.set(0.14, 0, -0.03);
    displayCoaster.visible = false;
    displayCoaster.traverse((obj) => {
      if (obj.isMesh) obj.material = obj.material.clone();
    });
    desk.add(displayCoaster);
    const stand = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0xaf9b84, map: woodMap, roughness: 0.54 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.084, 0.70, 14), wood);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.15, 0.035, 24), wood);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.135, 0.032, 24), wood);
    post.position.y = 0.352;
    top.position.y = 0.685;
    base.position.y = 0.035;
    const pet = new THREE.Group();
    pet.position.y = 0.702;
    pet.add(...['Rabbit', 'EarNear', 'EarFar'].map((name) => root.getObjectByName(name)));
    stand.add(post, top, base, pet);
    const petLight = new THREE.PointLight(0xffcb91, 0.34, 1.0);
    petLight.position.set(0.10, 0.97, 0.14);
    stand.add(petLight);
    scene.add(desk, stand);

    const steam = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const vapor = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xe6cdb1, transparent: true, opacity: 0.08, depthWrite: false }));
      vapor.scale.set(0.65, 1.5, 0.65);
      steam.add(vapor);
    }
    cup.add(steam);
    let selected = '';
    let chairs = [];
    let currentLayout;
    let byBar = false;
    let onTable = false;
    let activeRoom = 'standard';
    let petAction = 0;
    let time = 0;
    let nextSteamFrame = 0;
    const displays = {};
    const slate = document.createElement('canvas');
    slate.width = 480;
    slate.height = 160;
    const ink = slate.getContext('2d');
    const slateMap = new THREE.CanvasTexture(slate);
    slateMap.colorSpace = THREE.SRGBColorSpace;
    const panel = new THREE.MeshBasicMaterial({ map: slateMap, toneMapped: false });
    for (const [room, width, height, position, yaw] of [
      ['standard', .93, .35, [-.17, 2.21, -3.016], 0],
      ['vip', .57, .267, [2.422, 2.30, -6.72], -Math.PI / 2],
    ]) {
      const display = new THREE.Mesh(new THREE.PlaneGeometry(width, height), panel);
      display.name = room === 'vip' ? 'VipLiveDisplay' : 'StandardLiveDisplay';
      display.position.set(...position);
      display.rotation.y = yaw;
      display.visible = false;
      root.add(display);
      displays[room] = display;
    }
    let displayState = '';

    function placeStand(layout) {
      const right = layout.right();
      const near = layout.far().map((v) => -v);
      const side = layout.portrait ? 0.76 : -1.66;
      if (!onTable || byBar) stand.position.set(4.68 + root.position.x, 0, -4.32 + root.position.z);
      else if (activeRoom === 'vip' && !layout.portrait) stand.position.set(2.09, 0, .60);
      else stand.position.set(right[0] * side + near[0] * 1.17, 0, -(right[1] * side + near[1] * 1.17));
      stand.rotation.y = layout.portrait ? 0.94 : -0.70;
    }

    function placeDrink(layout) {
      displayCoaster.position.set(0.14, 0, -0.03);
      if (!onTable) {
        desk.position.set(5.04, 1.122, -5.56);
        desk.rotation.y = -0.28;
        return;
      }
      if (!layout.portrait) {
        // 两桌的玩家侧杯托都在 x=±.52，托口高 .806 m。杯垫盖住托口，留出整块毛毡行牌。
        desk.position.set(-.52, .807, layout.radius + assets.railWidth / 2);
        desk.rotation.y = 0;
        displayCoaster.position.set(1.04, 0, 0);
        return;
      }
      const right = layout.right();
      const near = layout.far().map((v) => -v);
      const nearRail = layout.edgeDistance(near) - .101;
      const side = -0.26;
      desk.position.set(right[0] * side + near[0] * nearRail, layout.feltY + .001,
        -(right[1] * side + near[1] * nearRail));
      desk.rotation.y = Math.PI / 2;
    }

    const env = {
      bar,
      setTableActive(active, room = 'standard') {
        activeRoom = room;
        onTable = active;
        const data = assets.rooms[room];
        Object.assign(assets, data);
        const target = data.origin.clone().negate();
        const shift = target.clone().sub(root.position);
        root.position.copy(target);
        stage.camera.position.add(shift);
        stage.controls.target.add(shift);
        stage.setCameraRoom(active ? room : stage.location, root.position);
        door.rotation.y = active ? Math.PI / 2 : 0;
        ceiling.visible = street.visible = active || stage.location !== 'plan';
        showroom.visible = !active;
        for (const [key, display] of Object.entries(displays)) display.visible = active && key === room;
        for (const { object, fast, optical } of glassCloseup) object.material = !active && stage.location === 'bottles' ? optical : fast;
        for (const name of publicNames) root.getObjectByName(name).visible = !onTable || room === 'standard';
        for (const name of vipNames) root.getObjectByName(name).visible = !onTable || room === 'vip';
        for (const section of Object.values(assets.rooms)) section.settledSeats.visible = !onTable;
        for (const mesh of chairs) mesh.visible = onTable;
        if (currentLayout) {
          placeDrink(currentLayout);
          placeStand(currentLayout);
        }
        stage.invalidate(true);
      },
      relayout(layout) {
        currentLayout = layout;
        for (const mesh of chairs) { mesh.removeFromParent(); mesh.dispose(); }
        const items = [];
        for (let i = 0; i < layout.seats; i++) {
          const f = layout.chairPlacement(i, assets.railWidth);
          const matrix = new THREE.Matrix4().makeRotationY(f.yaw);
          matrix.setPosition(f.x, 0, -f.y);
          for (const item of assets.chairItems) items.push({ ...item, matrix: matrix.clone().multiply(item.matrix) });
        }
        chairs = PK.instantiate(THREE, items, scene);
        for (const mesh of chairs) mesh.visible = onTable;
        placeDrink(layout);
        placeStand(layout);
        stage.invalidate(true);
      },
      setDrink(id) {
        selected = id;
        Object.entries(cups).forEach(([key, obj]) => { obj.visible = id === key; });
        coaster.visible = !!id;
        steam.visible = id === 'coffee';
        stage.invalidate();
      },
      updateDisplay(hand, blinds, pot) {
        const state = [activeRoom, hand, blinds.sb, blinds.bb, pot].join('/');
        if (state === displayState) return;
        displayState = state;
        ink.fillStyle = '#12100c';
        ink.fillRect(0, 0, slate.width, slate.height);
        ink.strokeStyle = '#886742';
        ink.lineWidth = 2;
        ink.strokeRect(8, 8, 464, 144);
        ink.font = '22px Georgia, serif';
        ink.fillStyle = '#bd9870';
        ink.fillText(activeRoom === 'vip' ? 'PRIVATE RESERVE' : 'LATE LAMP  •  STANDARD', 27, 44);
        ink.fillStyle = '#ead2a8';
        ink.font = '36px Georgia, serif';
        ink.fillText(`POT  ${PK.formatNum(pot)}`, 27, 93);
        ink.font = '22px Georgia, serif';
        ink.fillText(`HAND ${hand}    /    BLINDS ${PK.formatNum(blinds.sb)}–${PK.formatNum(blinds.bb)}`, 27, 131);
        slateMap.needsUpdate = true;
        stage.invalidate();
      },
      setKeepsake(id) {
        displayCoaster.visible = true;
        const colors = { champion: 0xe7ad62, tournament: 0xb69362, practice: 0x876b56, note: 0x739379, drink: 0xb67443 };
        displayCoaster.traverse((o) => { if (o.isMesh) o.material.color.setHex(colors[id] || colors.drink); });
        stage.invalidate();
      },
      inspectPet() { petAction = 1.7; stage.invalidate(); },
      movePet() { byBar = !byBar; placeStand(currentLayout); this.inspectPet(); },
      prepareFrame() {
        if (onTable && activeRoom === 'standard') {
          // A tighter room-sized box avoids drawing furnishings outside the main table's view.
          stage.camera.updateMatrixWorld();
          frustum.setFromProjectionMatrix(clipMatrix.multiplyMatrices(stage.camera.projectionMatrix, stage.camera.matrixWorldInverse));
          for (const { node, bounds } of peripheral) node.visible = frustum.intersectsBox(bounds);
        }
      },
      update(dt) {
        time += dt;
        if (petAction > 0) petAction = Math.max(0, petAction - dt);
        const intensity = .34 + .5 * Math.min(petAction, 1);
        if (petLight.intensity !== intensity) {
          petLight.intensity = intensity;
          stage.invalidate();
        }
        if (selected === 'coffee' && document.body.dataset.motion !== 'off' &&
            ['bar', 'table', 'free'].includes(stage.location) && time >= nextSteamFrame) {
          nextSteamFrame = time + 1 / 30;
          steam.children.forEach((particle, i) => {
            const phase = (time * 0.55 + i / 3) % 1;
            particle.position.set(Math.sin(phase * 4 + i) * 0.024, 0.12 + phase * 0.10, 0);
            particle.material.opacity = Math.sin(phase * Math.PI) * 0.10;
          });
          stage.invalidate();
        }
      },
    };
    env.setDrink('');
    return env;
  };
})(globalThis.PK);
