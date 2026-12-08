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
      renderer, scene, camera, controls,
      aspect: 1, portrait: false, width: 1, height: 1,
      fly: null, overhead: false, location: 'table',
    };

    // 环境反射（程序生成的房间环境，不含任何外部资源）
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.27;
    pmrem.dispose();

    const roomMin = new THREE.Vector3(-4.79, 0.46, -3.69);
    const roomMax = new THREE.Vector3(5.20, 3.08, 3.98);
    const offset = new THREE.Vector3();
    stage.keepCameraInside = () => {
      offset.subVectors(camera.position, controls.target);
      let scale = 1;
      for (const key of ['x', 'y', 'z']) {
        if (camera.position[key] < roomMin[key]) scale = Math.min(scale, (roomMin[key] - controls.target[key]) / offset[key]);
        if (camera.position[key] > roomMax[key]) scale = Math.min(scale, (roomMax[key] - controls.target[key]) / offset[key]);
      }
      if (scale < 1) {
        camera.position.copy(controls.target).addScaledVector(offset, scale);
        camera.lookAt(controls.target);
      }
    };
    stage.updateProjection = () => {
      const lobbyFov = { entry: 65, guests: 53, service: 54, bar: 42 };
      camera.fov = stage.overhead ? 54 : stage.portrait ? 46 : lobbyFov[stage.location] || 38;
      camera.updateProjectionMatrix();
    };

    stage.readView = () => ({
      distance: controls.getDistance(), polar: controls.getPolarAngle(), azimuth: controls.getAzimuthalAngle(),
      zoom: camera.zoom, target: controls.target.clone(),
    });

    /** 默认机位：横向时玩家在长边、桌子横放；竖屏时玩家在短边、桌子长轴顺着视线。 */
    stage.defaultView = () => {
      if (stage.location === 'bar') {
        return { azimuth: -1.25, polar: 1.28, distance: stage.portrait ? 2.92 : 2.64,
          target: new THREE.Vector3(3.42, 1.24, -0.15) };
      }
      if (stage.location === 'entry') return { azimuth: .06, polar: 1.25, distance: 4.10, target: new THREE.Vector3(.10, 1.04, -.48) };
      if (stage.location === 'guests') return { azimuth: 1.41, polar: 1.28, distance: 3.71, target: new THREE.Vector3(-3.58, 1.05, .14) };
      if (stage.location === 'service') return { azimuth: .21, polar: 1.22, distance: 3.46, target: new THREE.Vector3(4.03, .93, -.36) };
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
    const key = new THREE.SpotLight(0xffdfb8, 56, 0, 0.47, 0.73, 2);
    key.position.set(0.5, 4.6, 1.9);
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
    const led = new THREE.PointLight(0xffb46a, 0.55, 3.2, 2);
    led.position.set(0, 1.15, 0);
    scene.add(led);
    for (const [x, y, z, intensity] of [
      [-4.22, 1.18, .32, 4.4], [-3.66, 2.33, -1.54, 11], [-3.66, 2.33, 2.06, 10],
      [-.25, 1.18, 3.87, 3], [3.55, 2.38, -.16, 13], [4.64, 1.95, .58, 5.8],
    ]) {
      const lamp = new THREE.PointLight(0xffbf7e, intensity, 4, 2);
      lamp.position.set(x, y, z);
      scene.add(lamp);
    }
    return {
      group, key, fill, rim, hemi, led,
      setAzimuth(rad) { group.rotation.y = rad; },
    };
  };

  /** 酒馆、牌桌、按桌型摆放的椅子与玩家的桌边物件。 */
  PK.buildEnvironment = function (stage, assets) {
    const scene = stage.scene;
    const table = assets.table;
    table.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material;
      if (m && m.name === 'LedGlow') {
        // 毛毡上的柔光带：灯光洒在毛毡上的暖色渐变已经烘焙进毛毡贴图，
        // 这块附加的半透明网格在网页渲染下会变成一条刺眼的实心亮带，所以不显示。
        // 真正发光的灯带是下面的 LedStrip（自发光材质），.blend 工程里两者都保留。
        o.visible = false;
        o.castShadow = false;
        o.receiveShadow = false;
      } else if (m && m.name === 'Felt') {
        m.color.setHex(0xb39884);
      } else if (m && m.name === 'LedStrip') {
        // 自发光灯带：压低强度、偏琥珀色，避免在 ACES 色调映射下过曝成白色
        m.emissive.set(0xffa64d);
        m.emissiveIntensity = 0.34;
        m.needsUpdate = true;
      }
    });
    scene.add(table);

    const root = assets.tavern;
    const backdrop = root.getObjectByName('Backdrop');
    let woodMap = null;
    const bar = root.getObjectByName('FrontBar');
    let barGlass;
    let crystalMaterial;
    let displayMaterial;
    for (const part of [backdrop, bar]) part.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.receiveShadow = true;
      if (obj.material.name === 'Tavern walnut') woodMap = obj.material.map;
      if (obj.material.name === 'Night through the window') obj.material.emissive.setRGB(0.68, 0.78, 0.92);
      if (obj.material.name === 'Clear thick crystal') {
        barGlass = obj;
        crystalMaterial = obj.material;
        displayMaterial = new THREE.MeshPhysicalMaterial({ color: 0xd2e2dd, opacity: .23, transparent: true,
          depthWrite: false, roughness: .13, clearcoat: .62, side: THREE.DoubleSide });
        obj.material = displayMaterial;
      }
    });
    scene.add(root);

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
    let onTable = true;
    let petAction = 0;
    let time = 0;

    function placeStand(layout) {
      const right = layout.right();
      const near = layout.far().map((v) => -v);
      const side = layout.portrait ? 0.76 : -1.66;
      if (byBar) stand.position.set(3.36, 0, 1.60);
      else stand.position.set(right[0] * side + near[0] * 1.17, 0, -(right[1] * side + near[1] * 1.17));
      stand.rotation.y = layout.portrait ? 0.94 : -0.70;
    }

    function placeDrink(layout) {
      if (!onTable) {
        desk.position.set(2.92, 1.056, .24);
        desk.rotation.y = -0.28;
        return;
      }
      const right = layout.right();
      const near = layout.far().map((v) => -v);
      const nearRail = layout.edgeDistance(near) - .101;
      const side = layout.portrait ? -0.26 : -0.34;
      desk.position.set(right[0] * side + near[0] * nearRail, layout.feltY + .001,
        -(right[1] * side + near[1] * nearRail));
      desk.rotation.y = layout.portrait ? Math.PI / 2 : 0;
    }

    const env = {
      bar,
      setTableActive(active) {
        onTable = active;
        if (barGlass) barGlass.material = active ? displayMaterial : crystalMaterial;
        placeDrink(currentLayout);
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
        placeDrink(layout);
        placeStand(layout);
      },
      setDrink(id) {
        selected = id;
        Object.entries(cups).forEach(([key, obj]) => { obj.visible = id === key; });
        coaster.visible = !!id;
        steam.visible = id === 'coffee';
      },
      setKeepsake(id) {
        displayCoaster.visible = true;
        const colors = { champion: 0xe7ad62, tournament: 0xb69362, practice: 0x876b56, note: 0x739379, drink: 0xb67443 };
        displayCoaster.traverse((o) => { if (o.isMesh) o.material.color.setHex(colors[id] || colors.drink); });
      },
      inspectPet() { petAction = 1.7; },
      movePet() { byBar = !byBar; placeStand(currentLayout); petAction = 1.7; },
      update(dt) {
        time += dt;
        if (petAction > 0) petAction = Math.max(0, petAction - dt);
        petLight.intensity = 0.34 + 0.5 * Math.min(petAction, 1);
        if (selected === 'coffee' && document.body.dataset.motion !== 'off') {
          steam.children.forEach((particle, i) => {
            const phase = (time * 0.55 + i / 3) % 1;
            particle.position.set(Math.sin(phase * 4 + i) * 0.024, 0.12 + phase * 0.10, 0);
            particle.material.opacity = Math.sin(phase * Math.PI) * 0.10;
          });
        }
      },
    };
    env.setDrink('');
    return env;
  };
})(globalThis.PK);
