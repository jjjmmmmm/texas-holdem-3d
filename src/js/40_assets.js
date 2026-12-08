'use strict';
// 40_assets.js —— 内嵌 GLB 的解码 / 加载 / 实例化工具
(function (PK) {
  const FILE_NAMES = ['tavern', 'chip_25', 'chip_100', 'chip_500', 'chip_1000',
    'chipstack_5', 'chipstack_10', 'chipstack_25', 'chipstack_50',
    'button_dealer', 'button_sb', 'button_bb', 'card_back'];
  PK.ASSET_COUNT = FILE_NAMES.length;

  PK.decodeBase64 = function (b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  };

  /** Base64 → Blob → GLTFLoader（进度由 fileloader 的 onProgress 给出）。 */
  function loadGLB(loader, b64) {
    return new Promise((resolve, reject) => {
      const blob = new Blob([PK.decodeBase64(b64)], { type: 'model/gltf-binary' });
      const url = URL.createObjectURL(blob);
      loader.load(url, (gltf) => {
        URL.revokeObjectURL(url);
        resolve(gltf);
      }, undefined, (err) => {
        URL.revokeObjectURL(url);
        reject(new Error('GLB 解析失败: ' + (err && err.message ? err.message : err)));
      });
    });
  }

  /** 收集场景里所有要画的三角面：[{ geometry, material, matrix }]，matrix 为相对根节点的矩阵。 */
  PK.collectMeshes = function (THREE, root) {
    root.updateMatrixWorld(true);
    const out = [];
    const tmp = new THREE.Matrix4();
    root.traverse((obj) => {
      if (obj.isInstancedMesh) {
        for (let i = 0; i < obj.count; i++) {
          obj.getMatrixAt(i, tmp);
          out.push({ geometry: obj.geometry, material: obj.material, matrix: new THREE.Matrix4().multiplyMatrices(obj.matrixWorld, tmp) });
        }
      } else if (obj.isMesh) {
        out.push({ geometry: obj.geometry, material: obj.material, matrix: obj.matrixWorld.clone() });
      }
    });
    return out;
  };

  /** 把一组 (几何, 材质, 矩阵) 按几何+材质归并成 InstancedMesh，加入场景。 */
  PK.instantiate = function (THREE, items, scene) {
    const groups = new Map();
    for (const it of items) {
      const key = it.geometry.uuid + '|' + it.material.uuid;
      if (!groups.has(key)) groups.set(key, { geometry: it.geometry, material: it.material, list: [] });
      groups.get(key).list.push(it.matrix);
    }
    const out = [];
    for (const g of groups.values()) {
      const mesh = new THREE.InstancedMesh(g.geometry, g.material, g.list.length);
      g.list.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;                 // 实例散布在整张桌子上，按几何体包围盒剔除会出错
      scene.add(mesh);
      out.push(mesh);
    }
    return out;
  };

  function findExtras(gltf, key) {
    let found = null;
    gltf.scene.traverse((o) => {
      if (!found && o.userData && o.userData[key] !== undefined) found = o.userData;
    });
    return found;
  }

  /**
   * 加载内嵌 GLB 并整理成游戏直接可用的资产对象。
   * data: { 文件名: base64 字符串 }；onProgress(fraction, name)。
   */
  PK.loadAssets = async function (THREE, GLTFLoader, data, onProgress) {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const raw = {};
    for (let i = 0; i < FILE_NAMES.length; i++) {
      const name = FILE_NAMES[i];
      if (!data[name]) throw new Error('缺少内嵌资产: ' + name);
      raw[name] = await loadGLB(loader, data[name]);
      if (onProgress) onProgress((i + 1) / FILE_NAMES.length, name);
    }
    const assets = { raw };

    assets.tavern = raw.tavern.scene;
    assets.rooms = {};
    for (const [id, prefix] of [['standard', 'Standard'], ['vip', 'Vip']]) {
      const table = assets.tavern.getObjectByName(prefix + 'Table');
      const settledSeats = assets.tavern.getObjectByName(prefix + 'Seats');
      const chair = assets.tavern.getObjectByName(prefix + 'Chair');
      if (!table || !settledSeats || !chair || table.userData.felt_top_z === undefined) throw new Error('缺少牌桌模型或尺寸 ' + id);
      const { felt_top_z, felt_radius, felt_half_len, rail_width } = table.userData;
      assets.rooms[id] = { table, settledSeats, origin: table.position.clone(), chairItems: PK.collectMeshes(THREE, chair),
        feltTopY: felt_top_z, feltRadius: felt_radius, feltHalfLen: felt_half_len, railWidth: rail_width };
      chair.removeFromParent();
    }
    Object.assign(assets, assets.rooms.standard);

    // ---- 筹码：每种面值一个几何 + 一个材质（顶点色）
    assets.chips = {};
    for (const d of PK.DENOMS) {
      const items = PK.collectMeshes(THREE, raw['chip_' + d].scene);
      if (items.length !== 1) throw new Error('单枚筹码 GLB 应只含 1 个 primitive');
      const mat = items[0].material;
      mat.vertexColors = true;
      mat.side = THREE.FrontSide;
      assets.chips[d] = { geometry: items[0].geometry, material: mat };
      const ex = findExtras(raw['chip_' + d], 'thickness');
      if (ex) assets.chipInfo = { thickness: ex.thickness, radius: ex.radius, relief: ex.relief };
    }

    // ---- 筹码堆：从 Blender 导出的实例矩阵里取出"第 k 枚相对堆底"的位移与旋转，作为堆叠模板
    assets.stacks = {};
    for (const n of [5, 10, 25, 50]) {
      const items = PK.collectMeshes(THREE, raw['chipstack_' + n].scene);
      items.sort((a, b) => a.matrix.elements[13] - b.matrix.elements[13]);      // 按高度升序：底 → 顶
      assets.stacks[n] = items.map((it) => {
        const t = new THREE.Vector3();
        const q = new THREE.Quaternion();
        const s = new THREE.Vector3();
        it.matrix.decompose(t, q, s);
        return { t, q };
      });
    }

    // ---- 庄家钮 / 盲注钮
    assets.buttons = {};
    for (const [file, key] of [['button_dealer', 'D'], ['button_sb', 'SB'], ['button_bb', 'BB']]) {
      const items = PK.collectMeshes(THREE, raw[file].scene);
      if (items.length !== 1) throw new Error(file + ' 应只含 1 个 primitive');
      const mat = items[0].material;
      mat.vertexColors = true;
      const mesh = new THREE.Mesh(items[0].geometry, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      assets.buttons[key] = mesh;
    }

    // ---- 扑克牌：两个 primitive —— 正面（白）与 背面+侧边（花纹贴图）
    const cardItems = PK.collectMeshes(THREE, raw.card_back.scene);
    let front = null;
    let body = null;
    for (const it of cardItems) {
      if (it.material.map) body = it;
      else front = it;
    }
    if (!front || !body) throw new Error('牌背 GLB 应含正面与背面两个 primitive');
    const cardEx = findExtras(raw.card_back, 'thickness');
    assets.card = { bodyGeom: body.geometry, backMat: body.material, frontGeom: front.geometry, frontMat: front.material,
      width: cardEx.width, height: cardEx.height, thickness: cardEx.thickness };

    return assets;
  };
})(globalThis.PK);
