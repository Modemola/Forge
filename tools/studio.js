// Runs inside a browser page. Lights a model like a small film set and returns
// a picture with a transparent background. Used once, when artwork is made.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

export const INK = "#2a1233";
const V = (x, y, z = 0) => new THREE.Vector3(x - 150, 320 - y, z);

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.setClearColor(0, 0);
const environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.03).texture;

/** Grain, weave or fur, drawn rather than photographed. */
function texture(kind) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, 512, 512);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (kind === "wood") {
    for (let i = 0; i < 260; i++) {
      const y = random() * 512;
      const sway = 4 + random() * 12;
      pen.strokeStyle = `rgba(40,10,10,${0.05 + random() * 0.17})`;
      pen.lineWidth = 0.6 + random() * 2.4;
      pen.beginPath();
      for (let x = -10; x <= 522; x += 16) pen.lineTo(x, y + Math.sin(x / 90 + i) * sway * 0.4 + Math.sin(x / 31 + i * 2) * 1.3);
      pen.stroke();
    }
  } else {
    for (let i = 0; i < 22000; i++) {
      pen.fillStyle = `rgba(0,0,0,${random() * (kind === "fur" ? 0.16 : 0.09)})`;
      pen.fillRect(random() * 512, random() * 512, 1.4, kind === "fur" ? 9 : 1.4);
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
const maps = {};
const FINISH = {
  gloss: { roughness: 0.3, clearcoat: 0.75, clearcoatRoughness: 0.16 },
  matte: { roughness: 0.78 },
  metal: { roughness: 0.27, metalness: 0.85 },
  cloth: { roughness: 0.95, sheen: 1, sheenRoughness: 0.5, map: "speck" },
  fur: { roughness: 1, sheen: 1, sheenRoughness: 0.35, map: "fur" },
  wood: { roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.3, map: "wood" },
  glow: { emissiveIntensity: 0.55, roughness: 0.4, clearcoat: 1 },
  skin: { roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5 },
};
function paint(colour, finish = "gloss") {
  const { map, ...rest } = FINISH[finish];
  const material = new THREE.MeshPhysicalMaterial({ color: colour, side: THREE.DoubleSide, envMapIntensity: 0.42, ...rest });
  if (rest.sheen) material.sheenColor = new THREE.Color(colour).lerp(new THREE.Color("#fff"), 0.4);
  if (finish === "glow") material.emissive = new THREE.Color(colour);
  if (map) {
    material.map = (maps[map] ??= texture(map)).clone();
    const size = map === "wood" ? 1 : 2;
    material.map.repeat.set(size, size);
  }
  return material;
}

/** The kit every model is built from. Places are given on a 300 by 320 sheet, with z towards the viewer. */
export function kit() {
  const group = new THREE.Group();
  const add = (geometry, colour, finish, at, turn) => {
    const mesh = new THREE.Mesh(geometry, colour?.isMaterial ? colour : paint(colour, finish));
    if (at) mesh.position.copy(at);
    if (turn) mesh.rotation.set(...turn);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const k = {
    group,
    face: null,
    /** A rounded box from its top left corner. */
    box: (x, y, w, h, d, r, colour, finish, z = 0, turn) =>
      add(new RoundedBoxGeometry(w, h, d, 6, Math.min(r, w / 2.02, h / 2.02, d / 2.02)), colour, finish, V(x + w / 2, y + h / 2, z), turn),
    ball: (x, y, z, r, colour, finish, turn) => {
      const mesh = add(new THREE.SphereGeometry(1, 48, 32), colour, finish, V(x, y, z), turn);
      mesh.scale.set(...(Array.isArray(r) ? r : [r, r, r]));
      return mesh;
    },
    /** Upright unless turned. */
    rod: (x, y, z, top, bottom, h, colour, finish, turn) => add(new THREE.CylinderGeometry(top, bottom, h, 48), colour, finish, V(x, y, z), turn),
    ring: (x, y, z, r, thick, colour, finish, turn) => add(new THREE.TorusGeometry(r, thick, 20, 64), colour, finish, V(x, y, z), turn),
    tube: (points, r, colour, finish) => {
      const path = new THREE.CatmullRomCurve3(points.map((p) => V(...p)));
      add(new THREE.TubeGeometry(path, 48, r, 16), colour, finish);
      for (const end of [points[0], points.at(-1)]) k.ball(end[0], end[1], end[2] ?? 0, r, colour, finish);
    },
    /** Spins an outline of [radius, height on the sheet] around the middle. */
    spin: (x, outline, colour, finish, z = 0, squash = 1) => {
      const mesh = add(new THREE.LatheGeometry(new THREE.SplineCurve(outline.map(([r, y]) => new THREE.Vector2(r, 320 - y))).getPoints(60), 64), colour, finish, new THREE.Vector3(x - 150, 0, z));
      mesh.scale.z = squash;
      return mesh;
    },
    /** Cuts a drawing out of thick, soft-edged board. */
    cut: (d, depth, bevel, colour, finish, z = 0) => {
      const shapes = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`).paths.flatMap((path) => SVGLoader.createShapes(path));
      for (const drawn of shapes) {
        // Points that nearly touch make the soft edge spike, so they are dropped.
        const tidy = (points) => {
          const kept = [];
          for (const p of points) if (!kept.length || (p.distanceTo(kept.at(-1)) > 1.2 && p.distanceTo(kept[0]) > 1.2)) kept.push(p);
          return kept;
        };
        const { shape: outline, holes } = drawn.extractPoints(24);
        const shape = new THREE.Shape(tidy(outline));
        shape.holes = holes.map((hole) => new THREE.Path(tidy(hole)));
        const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 8, curveSegments: 40 });
        geometry.translate(0, 0, -depth / 2);
        const mesh = add(geometry, colour, finish, new THREE.Vector3(-150, 320, z));
        mesh.scale.y = -1;
        const uv = geometry.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 200, uv.getY(i) / 200);
      }
    },
    /** Noodle arms and white gloves. */
    arms: (left, right, y, z = 10) => {
      for (const [x, side] of [[left, -1], [right, 1]]) {
        k.tube([[x - side * 6, y, z], [x + side * 26, y + 4, z + 6], [x + side * 41, y + 26, z + 14], [x + side * 42, y + 48, z + 20]], 6.5, INK, "gloss");
        k.ball(x + side * 42, y + 62, z + 22, [16, 17, 15], "#fff", "matte");
        k.ball(x + side * 29, y + 57, z + 31, [6.5, 9, 6.5], "#fff", "matte", [0, 0, side * 0.7]);
        k.ring(x + side * 42, y + 47, z + 20, 9, 4, "#fff", "matte", [Math.PI / 2, 0, 0]);
      }
    },
    eyes: (x, y, z, size = 1) => (k.face = { x, y, z, size }),
  };
  return k;
}

const quad = (fragmentShader, uniforms, extra) =>
  new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms, fragmentShader, vertexShader: "varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}", depthTest: false, depthWrite: false, ...extra }));

/** Averages many small lights and camera nudges, which gives soft shadows and smooth edges. */
export async function photograph(k, { width, height, frame = [-46, 0, 392, 324], samples = 72, quality = 0.84, key = [-0.55, 0.9, 1], blur = 0, dark = 1, type = "image/webp", tilt = 0.05 }) {
  const scene = new THREE.Scene();
  scene.add(k.group);
  scene.environment = environment;
  scene.environmentIntensity = 0.55 * dark;
  const [fx, fy, fw, fh] = frame;
  const centre = V(fx + fw / 2, fy + fh / 2);
  const reach = Math.max(fw, fh);
  const camera = new THREE.PerspectiveCamera(14, fw / fh, 10, 20000);
  const away = fh / 2 / Math.tan((7 * Math.PI) / 180);
  camera.position.set(centre.x, centre.y + away * tilt, away);
  camera.lookAt(centre);
  const light = new THREE.DirectionalLight("#fff", 1);
  light.castShadow = true;
  light.shadow.mapSize.set(1024, 1024);
  Object.assign(light.shadow.camera, { left: -reach * 0.72, right: reach * 0.72, top: reach * 0.72, bottom: -reach * 0.72, near: 1, far: reach * 6 });
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = reach / 330;
  light.shadow.radius = 2;
  light.target.position.copy(centre);
  scene.add(light, light.target);
  const kicker = new THREE.DirectionalLight("#ff9ec4", 0.8 * dark);
  kicker.position.set(centre.x + reach * 1.6, centre.y + reach * 0.5, -reach * 0.9);
  kicker.target = light.target;
  const cool = new THREE.DirectionalLight("#7fc4ff", 0.6 * dark);
  cool.position.set(centre.x - reach * 1.7, centre.y + reach * 0.2, -reach * 0.8);
  cool.target = light.target;
  scene.add(kicker, cool);

  renderer.setSize(width, height, false);
  const options = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
  const shot = new THREE.WebGLRenderTarget(width, height, options);
  const sum = new THREE.WebGLRenderTarget(width, height, { ...options, type: THREE.FloatType, depthBuffer: false });
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const adding = quad("varying vec2 at;uniform sampler2D a;void main(){gl_FragColor=texture2D(a,at);}", { a: { value: shot.texture } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true });
  renderer.setRenderTarget(sum);
  renderer.clear();
  const aim = new THREE.Vector3(...key).normalize();
  const spot = new THREE.Vector3();
  for (let i = 0; i < samples; i++) {
    // Golden-ratio steps spread the samples evenly without clumps.
    const a = (i * 0.618034) % 1;
    const b = (i + 0.5) / samples;
    const isKey = i % 2 === 0;
    if (isKey) {
      spot.copy(aim).add(new THREE.Vector3(Math.cos(a * 6.283), Math.sin(a * 6.283), 0).multiplyScalar(0.3 * Math.sqrt(b)));
      light.color.set("#fff1dc");
      light.intensity = 5.4 * dark;
    } else {
      const up = 0.08 + 0.92 * b;
      const flatness = Math.sqrt(1 - up * up);
      spot.set(Math.cos(a * 6.283) * flatness, up, Math.abs(Math.sin(a * 6.283)) * flatness + 0.12);
      light.color.set("#dfe6ff");
      light.intensity = 2.3 * dark;
    }
    light.position.copy(centre).addScaledVector(spot.normalize(), reach * 3);
    camera.setViewOffset(width, height, ((i * 0.7548) % 1) - 0.5, ((i * 0.5698) % 1) - 0.5, width, height);
    renderer.setRenderTarget(shot);
    renderer.autoClear = true;
    renderer.render(scene, camera);
    renderer.setRenderTarget(sum);
    renderer.autoClear = false;
    renderer.render(adding, flat);
    if (i % 12 === 0) await new Promise((next) => setTimeout(next));
  }
  camera.clearViewOffset();
  const develop = quad(
    `varying vec2 at;uniform sampler2D a;uniform float n;
vec3 film(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){vec4 c=texture2D(a,at)/n;float k=min(c.a,1.);vec3 v=k>0.?c.rgb/k:vec3(0.);v=film(v*.8);float g=dot(v,vec3(.21,.72,.07));v=clamp(mix(vec3(g),v,1.14),0.,1.);
v=mix(v*12.92,1.055*pow(v,vec3(1./2.4))-.055,step(.0031308,v));gl_FragColor=vec4(v*k,k);}`,
    { a: { value: sum.texture }, n: { value: samples } }, { blending: THREE.NoBlending });
  renderer.setRenderTarget(null);
  renderer.autoClear = true;
  renderer.render(develop, flat);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  if (blur) pen.filter = `blur(${blur}px)`;
  pen.drawImage(renderer.domElement, 0, 0);
  shot.dispose();
  sum.dispose();
  let face = null;
  if (k.face) {
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    const at = V(k.face.x, k.face.y, k.face.z).project(camera);
    const beside = V(k.face.x + 100, k.face.y, k.face.z).project(camera);
    // Percentages of the picture, so the live face can be laid over it at any size.
    face = [(at.x + 1) * 50, (1 - at.y) * 50, ((beside.x - at.x) / 2) * k.face.size].map((n) => Math.round(n * 1000) / 1000);
  }
  return { url: canvas.toDataURL(type, quality), face };
}
