import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import model from './models/pip.glb?inline&url';
import { jackets, shirts } from './pet.js';

const ink = 0x293e4c;

function dress(root, mood, kind, layer) {
  const ramp = new THREE.DataTexture(new Uint8Array([66, 109, 188, 255]), 4, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.LinearFilter;
  ramp.needsUpdate = true;
  const line = new THREE.MeshBasicMaterial({ color: ink, side: THREE.BackSide });
  // Expand the back faces in camera space so even a flattened oval gets a uniform line.
  line.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
      vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.);
      mvPosition.xyz += normalize(normalMatrix * normal) * .024;
      gl_Position = projectionMatrix * mvPosition;
    `);
  };
  const colors = { Jersey: shirts[kind]?.color, Shell: jackets[layer] };
  if (mood === 'cold') Object.assign(colors, { Poppy: 0xb7a6df, Garnet: 0x8a77af });
  const paints = new Map();
  const outlined = [];
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    const original = mesh.material;
    if (!paints.has(original)) {
      paints.set(original, new THREE.MeshToonMaterial({ color: colors[original.name] ?? original.color, gradientMap: ramp }));
      original.dispose();
    }
    mesh.material = paints.get(original);
    if (mesh.userData.outline) outlined.push(mesh);
  });
  for (const mesh of outlined) mesh.add(new THREE.Mesh(mesh.geometry, line));
}

function groundShadow() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const r = Math.hypot(i % size - 31.5, Math.floor(i / size) - 31.5) / 32;
    pixels.set([255, 255, 255, Math.round(108 * Math.max(0, 1 - r * r) ** 2)], i * 4);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.8, .51),
    new THREE.MeshBasicMaterial({ color: ink, map, transparent: true, depthWrite: false }));
  shadow.position.set(0, 0, -.48);
  return shadow;
}

function dispose(scene) {
  const resources = new Set();
  scene.traverse(mesh => {
    if (!mesh.isMesh) return;
    resources.add(mesh.geometry);
    resources.add(mesh.material);
    if (mesh.material.map) resources.add(mesh.material.map);
    if (mesh.material.gradientMap) resources.add(mesh.material.gradientMap);
  });
  for (const resource of resources) resource.dispose();
}

const outfits = {
  plain: [],
  rain: ['Umbrella', 'Rain'],
  snow: ['Beanie', 'Scarf', 'Tucked', 'Snow'],
  cold: ['Beanie', 'Scarf', 'Tucked'],
  wind: ['Scarf', 'Stream', 'Wind'],
  fog: ['Fog'],
  sunny: ['Sunglasses', 'Sun'],
  cloudy: ['Cloud'],
};

// Props live in the same GLB as the bird. Only the sky moves independently.
function weather(root, mood, kind, layer) {
  const find = name => root.getObjectByName(name);
  for (const name of new Set(Object.values(outfits).flat())) {
    find(name).visible = outfits[mood].includes(name);
  }

  const body = find('Breath');
  const bird = find('Pip');
  bird.rotation.y = -.23;
  const bundled = mood === 'snow' || mood === 'cold';
  find('TuftL').visible = find('TuftR').visible = !bundled && kind !== 'game';
  find('Bib').visible = !kind;
  find('Shirt').visible = Boolean(kind);
  for (const name of Object.keys(shirts)) find(name).visible = name === kind;
  find('Sneakers').visible = kind === 'travel';
  find('Quilt').visible = layer === 'warm';
  for (const name of ['Jacket', 'SleeveL', 'SleeveR']) find(name).visible = Boolean(jackets[layer]);
  // A beanie replaces other headwear. Keep the shirt visible under the open coat.
  find('Ballcap').visible = find('Headband').visible = !bundled;
  if (kind) find('Scarf').visible = false;
  if (mood === 'rain') find('Ballcap').scale.y = .62;
  if (mood === 'plain') return () => {};

  if (mood === 'wind') {
    const stream = find('Stream');
    const gusts = find('Wind');
    return t => {
      body.rotation.z = .15 + .027 * Math.sin(4 * t);
      stream.rotation.z = .14 * Math.sin(6 * t);
      gusts.position.x = .156 * Math.sin(4 * t);
    };
  }
  if (mood === 'cold') {
    return t => {
      const shiver = Math.sin(t * 35) * Math.max(0, Math.sin(t * 2.9));
      body.rotation.z = .027 * shiver;
    };
  }
  if (mood === 'fog') {
    const fog = find('Fog');
    fog.traverse(mesh => {
      if (!mesh.isMesh) return;
      mesh.material.transparent = true;
      mesh.material.opacity = .69;
      mesh.material.depthWrite = false;
    });
    const centers = fog.children.map(puff => puff.position.x);
    return t => fog.children.forEach((puff, i) => {
      puff.position.x = centers[i] + .129 * Math.sin(1.23 * t + i);
      puff.rotation.z = .047 * Math.sin(1.8 * t + i);
    });
  }
  if (mood === 'sunny' || mood === 'cloudy') {
    const sky = find(mood === 'sunny' ? 'Sun' : 'Cloud');
    const height = (mood === 'sunny' ? 2.46 : 2.57) + (kind === 'game' ? .121 : 0);
    return t => {
      sky.position.y = height + .048 * Math.sin(t * 1.9);
      if (mood === 'sunny') sky.rotation.z = .19 * t;
    };
  }

  const rain = mood === 'rain';
  const arm = find('FlapR');
  const height = rain ? 2.953 : 2.85;
  const particles = find(rain ? 'Rain' : 'Snow').children.map(node => ({
    node, x: node.position.x, y: node.position.y, scale: node.scale.clone(),
  }));
  return t => {
    if (rain) {
      bird.position.x = -.145;
      arm.rotation.z = .66;
    }
    for (const { node, x, y, scale } of particles) {
      const fall = (height - y + t * (rain ? 2.3 : .56)) % height;
      node.position.y = height - fall;
      node.position.x = x + (rain ? .14 * (1.47 - fall) : .079 * Math.sin(t * 2 + x * 4));
      node.scale.copy(scale).multiplyScalar(Math.min(1, fall * 5, node.position.y * 5));
      if (!rain) node.rotation.z = t * .75;
    }
  };
}

export function mountPip(canvas, mood, kind, layer, setPose) {
  let gl;
  try {
    gl = canvas.getContext('webgl2', { alpha: true, antialias: true });
  } catch {
    return;
  }
  if (!gl) return;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let renderer, mixer, hop, frame, last, still;
  let stopped = false;
  const scene = new THREE.Scene();
  // Leave headroom for the pom-pom and umbrella at the top of the hop.
  const radius = { rain: 1.82, wind: 1.82, snow: 1.77, cold: 1.77 }[mood] ?? (kind === 'game' ? 1.76 : 1.7);
  const camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, .1, 30);
  camera.position.set(0, 2.52, 10);
  camera.lookAt(0, radius - .25, 0);

  function jump() {
    if (!still && !hop.isRunning()) hop.reset().play();
  }

  function key(event) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      jump();
    }
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', sync);
    motion.removeEventListener('change', sync);
    canvas.removeEventListener('click', jump);
    canvas.removeEventListener('keydown', key);
    canvas.removeEventListener('webglcontextlost', fail);
    mixer?.stopAllAction();
    dispose(scene);
    renderer?.dispose();
  }

  function fail() {
    if (stopped) return;
    stop();
    setPose(null);
  }

  function sync() {
    cancelAnimationFrame(frame);
    if (document.hidden) return;
    // Read this on change, since polling it inside the frame can swallow Chromium's change event.
    still = motion.matches;
    last = performance.now();
    if (still) {
      hop.stop();
      mixer.setTime(0);
    }
    draw(last);
    if (!stopped) setPose(still ? 'still' : 'live');
  }

  function tick(now) {
    // Skip redundant frames on high-refresh displays.
    if (now - last < 15) frame = requestAnimationFrame(tick);
    else draw(now);
  }

  function draw(now) {
    try {
      const dt = Math.min((now - last) / 1000, .08);
      last = now;
      mixer.update(dt);
      updateWeather(mixer.time);
      shadow.scale.setScalar(1 - bird.position.y);
      renderer.render(scene, camera);
      if (!still) frame = requestAnimationFrame(tick);
    } catch {
      fail();
    }
  }

  let bird, shadow, updateWeather;
  canvas.addEventListener('webglcontextlost', fail);
  new GLTFLoader().loadAsync(model).then(({ scene: root, animations }) => {
    if (stopped) return dispose(root);
    renderer = new THREE.WebGLRenderer({ canvas, context: gl, alpha: true, antialias: true });
    renderer.setSize(352, 352, false);
    const keyLight = new THREE.DirectionalLight(0xffffff, Math.PI * .68);
    keyLight.position.set(-2.1, 2.7, 1.86);
    shadow = groundShadow();
    scene.add(root, shadow, keyLight, new THREE.HemisphereLight(0xffffff, 0xded3ed, Math.PI * .32));
    bird = root.getObjectByName('Pip');
    dress(root, mood, kind, layer);
    updateWeather = weather(root, mood, kind, layer);
    mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(THREE.AnimationClip.findByName(animations, 'Idle')).play();
    hop = mixer.clipAction(THREE.AnimationClip.findByName(animations, 'Hop')).setLoop(THREE.LoopOnce, 1);
    canvas.addEventListener('click', jump);
    canvas.addEventListener('keydown', key);
    motion.addEventListener('change', sync);
    document.addEventListener('visibilitychange', sync);
    sync();
  }).catch(fail);
  return stop;
}
