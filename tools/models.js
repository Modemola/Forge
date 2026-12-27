// Every character and every piece of the set, as small sculptures.
import * as THREE from "three";
import { INK } from "./studio.js";
import { WORDS } from "./words.js";
const RED = "#e0303a", SUN = "#ff9d0a", BLUE = "#4a6ff0", SKY = "#5ccbf0", GREEN = "#2f9e55", ORANGE = "#f5832a", STEEL = "#c4c0d2", WOOD = "#74261c", TURN = Math.PI / 2;

export const THINGS = {
  generator(k) {
    k.box(34, 104, 232, 184, 120, 20, RED);
    k.box(44, 240, 212, 40, 124, 10, "#a81627", "matte");
    k.tube([[42, 110, 40], [42, 74, 40], [60, 62, 40], [240, 62, 40], [258, 74, 40], [258, 110, 40]], 7, INK, "metal");
    k.box(62, 66, 96, 46, 74, 14, SUN);
    k.rod(110, 62, 0, 17, 19, 14, INK, "metal");
    k.tube([[250, 138, 0], [284, 138, 0], [286, 96, 0]], 9, STEEL, "metal");
    k.rod(286, 88, 0, 13, 9, 14, STEEL, "metal");
    for (const x of [56, 206]) k.rod(x + 19, 298, 20, 24, 24, 42, INK, "matte", [0, 0, TURN]);
    for (const y of [252, 262, 272]) k.box(66, y - 3, 74, 5, 8, 2, INK, "matte", 62);
    k.rod(222, 260, 66, 15, 17, 16, SUN, "gloss", [TURN, 0, 0]);
    k.arms(34, 266, 196);
    k.eyes(142, 168, 62);
  },
  clock(k) {
    k.rod(150, 190, 0, 112, 112, 70, RED, "gloss", [TURN, 0, 0]);
    k.ring(150, 190, 34, 104, 13, RED);
    k.rod(150, 190, 34, 97, 97, 6, "#fffaf0", "matte", [TURN, 0, 0]);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      k.box(150 + Math.sin(a) * 86 - 3, 190 - Math.cos(a) * 86 - (i % 3 ? 4 : 8), 6, i % 3 ? 8 : 16, 5, 2, INK, "matte", 38, [0, 0, -a]);
    }
    for (const [x, t] of [[82, 0.55], [218, -0.55]]) {
      const bell = k.ball(x, 76, 0, [40, 34, 40], SUN, "metal", [0, 0, t]);
      bell.position.z = 0;
      k.ball(x + (x < 150 ? -18 : 18), 48, 0, 8, SUN, "metal");
    }
    k.tube([[124, 76, 0], [130, 34, 0], [150, 24, 0], [170, 34, 0], [176, 76, 0]], 6, STEEL, "metal");
    k.ball(150, 60, 6, 13, STEEL, "metal");
    k.tube([[92, 288, 0], [76, 312, 14]], 9, INK);
    k.tube([[208, 288, 0], [224, 312, 14]], 9, INK);
    k.arms(40, 260, 190);
    k.eyes(150, 180, 40);
  },
  cat(k) {
    k.spin(150, [[1, 178], [52, 196], [80, 250], [84, 298], [60, 318], [1, 319]], ORANGE, "fur", -10, 0.8);
    k.ball(150, 268, 38, [46, 46, 26], "#fff1dc", "fur");
    k.tube([[222, 292, -20], [262, 268, -10], [266, 222, 0], [248, 196, 6]], 13, ORANGE, "fur");
    k.ball(150, 128, 6, [96, 82, 76], ORANGE, "fur");
    for (const s of [-1, 1]) {
      k.cut(`M${150 + s * 34} 62L${150 + s * 80} 12L${150 + s * 90} 92Z`, 18, 9, ORANGE, "fur", 4);
      k.cut(`M${150 + s * 52} 60L${150 + s * 76} 32L${150 + s * 81} 78Z`, 12, 3, "#ffb0a8", "matte", 15);
      k.ball(150 + s * 22, 170, 68, [27, 20, 18], "#fff1dc", "fur");
      k.ball(150 + s * 40, 306, 48, [28, 16, 26], "#fff1dc", "fur");
      for (const t of [-6, 6]) k.tube([[150 + s * 42, 166 + t, 80], [150 + s * 108, 160 + t * 2.6, 70]], 1.7, "#fff", "matte");
    }
    k.ball(150, 156, 86, [11, 8, 8], "#e0607a");
    for (const [x, y, w] of [[150, 58, 12], [126, 62, 9], [174, 62, 9]]) k.ball(x, y, 40, [w * 0.55, 22, 20], "#c4540f", "fur", [0.5, 0, 0]);
    k.eyes(150, 118, 78, 0.98);
  },
  judge(k) {
    k.spin(190, [[1, 196], [44, 200], [104, 232], [142, 292], [150, 346], [1, 348]], "#43206b", "cloth", -14, 0.62);
    k.cut("M146 214L190 296L234 214Z", 14, 5, "#fff", "matte", 64);
    k.cut("M176 240h28l12 88h-52z", 12, 5, RED, "cloth", 74);
    k.box(170, 226, 40, 22, 22, 8, RED, "cloth", 76);
    k.ball(190, 138, 14, [74, 82, 68], "#8a4b2a", "skin");
    k.ball(190, 152, 82, [13, 11, 13], "#7d4124", "skin");
    for (const s of [-1, 1]) {
      const curls = [[70, 84, 31], [88, 118, 31], [92, 154, 31], [88, 190, 30], [80, 224, 26], [46, 58, 34]];
      for (const [x, y, r] of curls) {
        k.ball(190 + s * x, y, 6, r, "#f7f2ea", "fur");
        k.ring(190 + s * x, y, 22, r * 0.52, 5, "#e2d9cc", "fur");
      }
      k.ring(190 + s * 27, 132, 84, 25, 4, SUN, "metal");
    }
    for (const [x, y, r] of [[190, 50, 38], [156, 62, 30], [224, 62, 30]]) k.ball(x, y, 28, r, "#f7f2ea", "fur");
    k.tube([[178, 130, 88], [190, 126, 90], [202, 130, 88]], 3, SUN, "metal");
    k.eyes(190, 132, 82, 0.92);
  },
  dock(k) {
    k.box(6, 34, 336, 150, 90, 6, WOOD, "wood");
    k.box(-4, 12, 356, 28, 116, 10, "#8f3524", "wood", 6);
    k.box(-2, 40, 352, 8, 104, 3, SUN, "metal", 2);
    k.box(34, 66, 280, 92, 12, 5, "#551a13", "wood", 44);
    k.box(46, 76, 256, 72, 10, 4, "#6a2219", "wood", 50);
    for (const x of [18, 330]) k.spin(x, [[10, 50], [14, 60], [8, 74], [9, 150], [14, 166], [12, 184]], "#8f3524", "wood", 44);
    k.box(-2, 172, 352, 16, 104, 4, "#3f120e", "wood", 2);
  },
  phone(k) {
    k.box(68, 22, 164, 292, 40, 26, INK, "gloss");
    k.box(62, 18, 176, 300, 30, 28, "#8d86a6", "metal", -4);
    k.box(82, 44, 136, 240, 8, 14, SKY, "gloss", 20);
    k.box(166, 56, 38, 19, 6, 5, "#fff", "matte", 25);
    k.box(204, 61, 5, 9, 5, 2, "#fff", "matte", 25);
    k.box(170, 60, 9, 11, 4, 2, RED, "matte", 28);
    k.rod(150, 299, 20, 8, 8, 5, "#8d86a6", "metal", [TURN, 0, 0]);
    k.arms(66, 234, 176);
    k.eyes(150, 158, 26);
  },
  printer(k) {
    k.box(84, 20, 132, 120, 5, 3, "#fffdf6", "matte", -24, [-0.12, 0, 0]);
    for (const [y, w] of [[46, 92], [64, 70]]) k.box(104, y, w, 6, 4, 2, "#b9b2c8", "matte", -20);
    k.box(28, 102, 244, 154, 130, 24, BLUE);
    k.box(50, 94, 200, 22, 96, 10, "#2f4fc4", "matte", -8);
    k.box(62, 228, 176, 26, 20, 10, INK, "matte", 60);
    k.box(82, 250, 136, 62, 5, 3, "#fffdf6", "matte", 92, [-0.5, 0, 0]);
    k.rod(240, 134, 64, 10, 11, 10, GREEN, "glow", [TURN, 0, 0]);
    k.rod(212, 134, 64, 7, 8, 10, SUN, "glow", [TURN, 0, 0]);
    k.arms(28, 272, 176);
    k.eyes(150, 158, 66);
  },
  toilet(k) {
    k.box(76, 20, 148, 118, 60, 18, "#fffdf6", "gloss", -40);
    k.box(68, 12, 164, 20, 72, 9, "#fffdf6", "gloss", -40);
    k.tube([[206, 52, -6], [234, 54, 0]], 6, STEEL, "metal");
    k.spin(150, [[1, 316], [66, 314], [54, 296], [44, 268], [62, 240], [96, 200], [108, 164], [100, 156]], "#fffdf6", "gloss", 10, 0.86);
    const seat = k.ring(150, 158, 10, 96, 13, "#f3ece0", "gloss", [TURN + 0.16, 0, 0]);
    seat.scale.y = 0.86;
    k.rod(150, 160, 10, 88, 84, 5, SKY, "gloss", [0.16, 0, 0]);
    k.arms(52, 248, 196, 30);
    k.eyes(150, 80, -8, 0.88);
  },
  umbrella(k) {
    k.tube([[150, 150, 0], [150, 274, 0], [142, 302, 0], [122, 308, 0], [102, 300, 0], [98, 280, 0]], 7, "#a8602c", "wood");
    k.rod(150, 14, 0, 3, 6, 26, SUN, "metal");
    const dome = [[1, 22], [46, 32], [96, 72], [126, 122], [134, 158]].map(([r, y]) => new THREE.Vector2(r, 320 - y));
    for (let i = 0; i < 10; i++) {
      const gore = new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(dome).getPoints(40), 8, (i * Math.PI) / 5 + 0.314, Math.PI / 5), k.ball(150, 40, 0, 1, i % 2 ? "#6a30c4" : "#9a5cf0", "gloss").material);
      gore.scale.z = 0.7;
      gore.castShadow = gore.receiveShadow = true;
      k.group.add(gore);
    }
    k.ring(150, 158, 0, 133, 5, SUN, "metal", [TURN, 0, 0]).scale.y = 0.7;
    k.arms(144, 156, 210, 0);
    k.eyes(150, 98, 84, 0.92);
  },
  plant(k) {
    const leaf = (x, y, a, size, colour) => k.ball(x, y, 0, [size * 0.46, size, 9], colour, "gloss", [0.25, 0, a]);
    for (const p of [[[150, 176, 0], [146, 110, 0], [150, 44, 0]], [[150, 150, 0], [112, 118, 8], [88, 92, 14]], [[150, 140, 0], [190, 106, 8], [216, 74, 14]]]) k.tube(p, 5, "#1f7a3e", "matte");
    leaf(82, 84, 0.95, 50, GREEN);
    leaf(222, 66, -0.95, 52, "#37b265");
    leaf(148, 40, 0.1, 40, "#46c274");
    leaf(116, 128, 1.2, 34, "#37b265").position.z = 26;
    leaf(188, 128, -1.2, 32, GREEN).position.z = 26;
    k.spin(150, [[1, 317], [54, 316], [62, 296], [78, 204], [74, 196]], "#d8622a", "matte");
    k.ring(150, 186, 0, 80, 15, "#e87a3c", "matte", [TURN, 0, 0]);
    k.rod(150, 180, 0, 76, 76, 8, "#4a2a1c", "fur");
    k.arms(82, 218, 232);
    k.eyes(150, 244, 76, 0.84);
  },
  sock(k) {
    k.cut("M92 44H188V176Q188 202 214 216Q262 240 252 276Q242 304 190 298L118 280Q88 270 88 230Z", 54, 20, "#fbf6ec", "cloth");
    k.cut("M80 24H200V68H80Z", 66, 14, RED, "cloth");
    for (const y of [92, 128]) k.cut(`M86 ${y}H194V${y + 14}H86Z`, 78, 6, BLUE, "cloth", 9);
    k.ball(232, 262, 16, [30, 34, 34], RED, "cloth");
    k.arms(88, 194, 172, 0);
    k.eyes(140, 184, 46, 0.86);
  },
  slipper(k) {
    k.cut("M98 300Q58 262 74 176Q56 40 150 34Q244 40 226 176Q242 262 202 300Q150 318 98 300Z", 26, 9, "#fbf6ec", "matte", -16);
    k.cut("M98 296Q62 262 78 176Q62 46 150 40Q238 46 222 176Q238 262 202 296Q150 312 98 296Z", 20, 9, BLUE, "matte", 8);
    k.tube([[78, 160, 18], [106, 118, 48], [150, 76, 24]], 10, "#2540a8", "gloss");
    k.tube([[222, 160, 18], [194, 118, 48], [150, 76, 24]], 10, "#2540a8", "gloss");
    k.ball(150, 74, 30, 15, SUN, "metal");
    k.arms(68, 232, 206);
    k.eyes(150, 202, 26);
  },
  shoe(k) {
    k.cut("M52 100H128Q138 160 200 176Q274 192 276 250H52Z", 74, 22, RED, "cloth");
    k.box(34, 246, 258, 40, 116, 18, "#fbf6ec", "matte");
    k.box(36, 262, 254, 9, 120, 4, BLUE, "matte");
    k.ball(252, 236, 0, [38, 28, 56], "#fbf6ec", "matte");
    k.ring(90, 98, 0, 38, 11, "#a81627", "cloth", [TURN, 0, 0]);
    for (const [x, y] of [[142, 126], [168, 146], [196, 160]]) k.tube([[x - 14, y + 26, 58], [x - 2, y + 4, 52], [x + 8, y - 4, 26]], 5, "#fff", "cloth");
    k.arms(40, 270, 206, 34);
    k.eyes(100, 184, 60, 0.84);
  },
  mirror(k) {
    k.box(104, 296, 92, 18, 60, 8, SUN, "metal");
    k.rod(150, 288, 0, 14, 26, 28, SUN, "metal");
    const rim = k.ring(150, 150, 0, 104, 17, SUN, "metal");
    rim.scale.y = 1.24;
    for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; k.ball(150 + Math.cos(a) * 118, 150 + Math.sin(a) * 146, 4, 8, "#ffb52a", "metal"); }
    k.rod(150, 150, 0, 100, 100, 8, "#a9e2f5", "gloss", [TURN, 0, 0]).scale.z = 1.24;
    k.cut("M86 128L142 60H168L86 160ZM178 66L190 76L104 182L98 166Z", 2, 0.5, "#eefbff", "matte", 6);
    k.arms(36, 264, 176);
    k.eyes(150, 150, 12);
  },
  dumbbell(k) {
    k.rod(150, 170, 0, 30, 30, 170, STEEL, "metal", [0, 0, TURN]);
    for (const s of [-1, 1]) {
      k.rod(150 + s * 82, 170, 0, 102, 102, 40, BLUE, "gloss", [0, 0, TURN]);
      k.rod(150 + s * 114, 170, 0, 74, 74, 30, INK, "gloss", [0, 0, TURN]);
      k.rod(150 + s * 134, 170, 0, 16, 16, 18, STEEL, "metal", [0, 0, TURN]);
    }
    k.box(90, 114, 120, 112, 84, 26, "#e9e4f0", "gloss", 30);
    k.eyes(150, 158, 74, 0.9);
  },
  calendar(k) {
    k.box(40, 48, 220, 256, 34, 16, "#fffdf6", "matte");
    k.box(46, 56, 208, 252, 34, 14, "#e6dfd2", "matte", -8);
    k.box(38, 46, 224, 74, 42, 16, RED);
    for (const x of [92, 150, 208]) { k.ring(x, 46, 4, 17, 5, STEEL, "metal", [0, TURN * 0.75, 0]); }
    for (let i = 0; i < 9; i++) k.box(74 + (i % 5) * 33, 238 + Math.floor(i / 5) * 28, 22, 19, 5, 4, i === 4 ? RED : "#cfc6dc", "matte", 18);
    k.arms(42, 258, 190);
    k.eyes(150, 162, 20);
  },
  traffic(k) {
    k.rod(150, 292, 0, 15, 18, 60, INK, "metal");
    k.box(72, 14, 156, 252, 84, 30, SUN);
    for (const [y, c, f] of [[62, RED, "glow"], [222, GREEN, "glow"]]) {
      k.rod(150, y, 44, 37, 37, 14, INK, "matte", [TURN, 0, 0]);
      k.ball(150, y, 48, [30, 30, 15], c, f);
      k.cut(`M110 ${y}A40 40 0 0 1 190 ${y}L182 ${y}A32 32 0 0 0 118 ${y}Z`, 46, 2, INK, "matte", 64);
    }
    k.arms(72, 228, 160);
    k.eyes(150, 134, 46, 0.86);
  },
  router(k) {
    for (const [x, t] of [[70, 0.2], [230, -0.2]]) { k.rod(x + (x < 150 ? -12 : 12), 100, -20, 6, 9, 130, INK, "gloss", [0, 0, t]); k.ball(x + (x < 150 ? -25 : 25), 36, -20, 12, RED, "glow"); }
    k.box(26, 150, 248, 136, 110, 32, "#fffdf6");
    for (const [i, r] of [[0, 20], [1, 40]]) k.tube([[150 - r, 118 - i * 24 + r * 0.4, 0], [150, 104 - i * 26, 0], [150 + r, 118 - i * 24 + r * 0.4, 0]], 6, SKY, "glow");
    k.ball(150, 134, 0, 9, SKY, "glow");
    for (const [i, c] of [GREEN, GREEN, RED].entries()) k.box(60 + i * 26, 258, 16, 9, 6, 4, c, "glow", 56);
    for (const x of [74, 226]) k.rod(x, 296, 10, 13, 10, 24, INK, "matte");
    k.arms(28, 272, 200);
    k.eyes(150, 202, 56, 0.9);
  },
  kettle(k) {
    k.tube([[206, 184, 0], [244, 150, 0], [262, 100, 0], [280, 92, 0]], 17, STEEL, "metal");
    k.spin(150, [[1, 82], [34, 86], [72, 122], [96, 200], [100, 290], [92, 300], [1, 301]], STEEL, "metal");
    k.rod(150, 302, 0, 104, 108, 24, INK, "matte");
    k.ring(150, 118, 0, 66, 5, RED, "gloss", [TURN, 0, 0]);
    k.ball(150, 74, 0, 15, RED);
    k.tube([[86, 122, 0], [74, 60, 0], [108, 26, 0], [192, 26, 0], [226, 60, 0], [214, 122, 0]], 10, INK, "gloss");
    k.arms(56, 244, 206);
    k.eyes(150, 184, 92);
  },
  toaster(k) {
    for (const [x, y, z] of [[76, 28, 14], [164, 18, -10]]) { k.box(x, y, 66, 110, 18, 16, "#c47a30", "fur", z); k.box(x + 8, y + 8, 50, 90, 20, 11, "#ffdf9f", "fur", z); }
    k.box(28, 100, 244, 188, 130, 50, SKY);
    k.box(56, 96, 188, 12, 72, 5, INK, "matte");
    k.box(36, 262, 228, 14, 136, 6, STEEL, "metal");
    k.box(248, 146, 34, 22, 34, 9, RED, "gloss", 30);
    for (const x of [66, 234]) k.rod(x, 296, 14, 20, 22, 24, INK, "matte");
    k.arms(28, 272, 206);
    k.eyes(142, 184, 66);
  },
  mug(k) {
    k.ring(236, 188, 0, 44, 13, "#b81f30", "gloss");
    k.spin(146, [[80, 92], [86, 96], [84, 180], [80, 272], [66, 306], [1, 308]], RED);
    k.ring(146, 94, 0, 82, 7, "#ff5a66", "gloss", [TURN, 0, 0]);
    k.rod(146, 100, 0, 80, 80, 6, "#4a2413", "gloss");
    for (const x of [112, 146, 180]) k.tube([[x, 76, 0], [x - 9, 58, 0], [x + 7, 42, 0], [x - 2, 22, 0]], 5, "#fff6ea", "matte");
    k.arms(62, 224, 214);
    k.eyes(144, 180, 80);
  },
  pillow(k) {
    const shape = "M44 84Q34 50 66 62Q150 76 234 62Q266 50 256 84Q240 156 256 228Q266 262 234 250Q150 236 66 250Q34 262 44 228Q60 156 44 84Z";
    k.cut(shape, 34, 26, "#dfe9ff", "cloth");
    k.ball(150, 156, 16, [92, 80, 46], "#dfe9ff", "cloth");
    for (const x of [66, 234]) k.cut(`M${x - 7} 86H${x + 7}V226H${x - 7}Z`, 60, 5, "#8fb0f8", "cloth", 8);
    for (const [x, y] of [[44, 62], [256, 62], [44, 250], [256, 250]]) k.ball(x, y, 0, 14, SUN, "cloth");
    k.arms(48, 252, 190, 0);
    k.eyes(150, 148, 62);
  },
  bowl(k) {
    k.tube([[196, 130, -20], [226, 76, -20], [252, 34, -14]], 7, STEEL, "metal");
    k.ball(260, 24, -12, [17, 24, 8], STEEL, "metal", [0, 0, -0.4]);
    let seed = 5;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    k.ball(150, 146, 0, [104, 62, 88], "#fff0b8", "fur");
    for (let i = 0; i < 110; i++) { const a = random() * 6.28, r = Math.sqrt(random()); k.ball(150 + Math.cos(a) * r * 98, 142 - Math.sqrt(1 - r * r * 0.9) * 58, Math.sin(a) * r * 80, 5 + random() * 7, ["#fff6d2", "#ffe9a6", "#fff"][i % 3], "matte"); }
    k.spin(150, [[122, 142], [120, 170], [98, 236], [56, 282], [44, 292], [52, 312], [1, 314]], GREEN);
    k.ring(150, 144, 0, 120, 8, "#3dbd6b", "gloss", [TURN, 0, 0]);
    k.ring(150, 170, 0, 117, 5, SUN, "gloss", [TURN, 0, 0]);
    k.arms(38, 262, 204);
    k.eyes(150, 220, 96, 0.88);
  },
  chair(k) {
    for (const s of [-1, 1]) { k.rod(150 + s * 80, 272, 34, 9, 7, 96, "#7a4420", "wood", [0, 0, s * 0.14]); k.rod(150 + s * 48, 262, -40, 9, 7, 80, "#7a4420", "wood"); }
    k.box(66, 14, 168, 184, 44, 36, ORANGE, "cloth", -16);
    k.box(84, 30, 132, 150, 26, 28, "#ff8630", "cloth", 4);
    k.box(42, 186, 216, 54, 120, 26, ORANGE, "cloth", 24);
    k.arms(66, 234, 126, 0);
    k.eyes(150, 94, 20);
  },
  car(k) {
    k.box(72, 58, 156, 104, 100, 34, SUN);
    k.box(86, 72, 128, 72, 104, 20, SKY, "gloss", 2);
    k.box(114, 40, 72, 24, 40, 9, "#fffdf6", "glow");
    k.box(22, 134, 256, 124, 130, 34, SUN);
    k.box(24, 224, 252, 20, 136, 9, INK, "matte");
    k.box(96, 246, 108, 26, 10, 6, "#fffdf6", "matte", 66);
    for (const s of [-1, 1]) { k.ring(150 + s * 100, 166, 64, 18, 5, STEEL, "metal"); k.ball(150 + s * 100, 166, 62, [17, 17, 9], "#fff8d8", "glow"); k.rod(150 + s * 92, 280, 26, 34, 34, 46, INK, "matte", [0, 0, TURN]); }
    k.arms(22, 278, 200);
    k.eyes(150, 172, 66, 0.86);
  },
  bulb(k) {
    k.spin(150, [[1, 24], [44, 30], [84, 66], [96, 118], [80, 168], [52, 208], [46, 230]], "#ffe07a", "glow");
    for (const [i, y] of [232, 246, 260, 274].entries()) k.ring(150, y, 0, 42 - i * 3, 9, STEEL, "metal", [TURN, 0, 0]);
    k.rod(150, 252, 0, 42, 36, 50, STEEL, "metal");
    k.spin(150, [[32, 280], [24, 296], [10, 306], [1, 308]], INK, "gloss");
    k.arms(62, 238, 176, 0);
    k.eyes(150, 128, 92);
  },
  fan(k) {
    k.rod(150, 268, -10, 12, 14, 80, INK, "metal");
    k.spin(150, [[1, 290], [44, 294], [78, 308], [80, 316], [1, 317]], BLUE);
    k.ring(150, 134, 0, 116, 9, STEEL, "metal");
    for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283 + 0.3; k.ball(150 + Math.cos(a) * 66, 134 + Math.sin(a) * 66, -6, [46, 27, 6], SKY, "gloss", [0.5, 0, -a]); }
    for (let i = 0; i < 28; i++) { const a = (i / 28) * 6.283; k.tube([[150 + Math.cos(a) * 52, 134 + Math.sin(a) * 52, 34], [150 + Math.cos(a) * 92, 134 + Math.sin(a) * 92, 26], [150 + Math.cos(a) * 116, 134 + Math.sin(a) * 116, 0]], 2, STEEL, "metal"); }
    k.ball(150, 134, 26, [64, 64, 30], BLUE);
    k.eyes(150, 126, 54, 0.86);
  },
  fridge(k) {
    k.box(58, 10, 184, 100, 120, 24, SKY);
    k.box(58, 108, 184, 200, 120, 24, SKY);
    for (const [y, h] of [[42, 42], [132, 74]]) k.tube([[214, y, 60], [214, y + 6, 74], [214, y + h - 6, 74], [214, y + h, 60]], 6, STEEL, "metal");
    k.box(84, 34, 40, 32, 5, 4, SUN, "matte", 62, [0, 0, 0.08]);
    k.ball(104, 36, 66, 6, RED);
    k.ball(150, 78, 62, 8, GREEN);
    for (const x of [86, 214]) k.rod(x, 312, 20, 14, 14, 14, INK, "matte");
    k.arms(58, 242, 194);
    k.eyes(140, 176, 62);
  },
  envelope(k) {
    k.box(20, 76, 260, 196, 26, 14, "#fffdf6", "matte");
    k.cut("M34 82H266L156 176Q150 181 144 176Z", 8, 4, "#ffc4cb", "matte", 17);
    k.ball(254, 84, 24, 27, RED);
    k.box(250, 70, 8, 18, 6, 3, "#fff", "matte", 50);
    k.ball(254, 97, 49, 4.5, "#fff", "matte");
    k.arms(22, 278, 200);
    k.eyes(150, 202, 24, 0.84);
  },
  knee(k) {
    k.tube([[150, 60, 0], [152, 160, 12], [142, 278, 0]], 50, "#a35d35", "skin");
    k.ball(152, 160, 26, [62, 60, 50], "#b26a3e", "skin");
    k.ball(178, 296, 28, [66, 22, 34], "#a35d35", "skin");
    k.spin(150, [[60, 12], [70, 20], [74, 84], [68, 92]], BLUE, "cloth");
    k.ring(150, 88, 0, 70, 7, "#2f4fc4", "cloth", [TURN, 0, 0]);
    for (const t of [-0.6, 0.6]) k.box(186, 196, 40, 13, 6, 6, "#ffd9a8", "matte", 44, [0, 0.5, t]);
    k.arms(100, 204, 196, 0);
    k.eyes(152, 148, 74, 0.92);
  },
  money(k) {
    for (const [x, y, t] of [[58, 30, 0.08], [74, 40, -0.05]]) k.box(x, y, 172, 110, 5, 5, "#7ed29c", "matte", -10 + x / 9, [0, 0, t]);
    k.box(20, 82, 260, 216, 70, 32, "#8a4b2a", "cloth");
    k.box(30, 92, 240, 196, 76, 26, "#9b5832", "cloth");
    k.box(196, 154, 92, 58, 20, 24, "#6e3a1f", "cloth", 40);
    k.rod(220, 183, 52, 11, 11, 8, SUN, "metal", [TURN, 0, 0]);
    k.arms(20, 280, 226);
    k.eyes(112, 184, 40, 0.94);
  },
  mosquito(k) {
    for (const s of [-1, 1]) {
      k.ball(150 + s * 82, 120, -16, [66, 27, 4], "#d3f1fb", "gloss", [0, 0, s * 0.3]);
      k.tube([[150 + s * 24, 70, 0], [150 + s * 34, 40, 6], [150 + s * 48, 26, 12]], 4, INK);
      k.ball(150 + s * 49, 25, 12, 8, "#8748e0");
      for (const [y, d] of [[222, 78], [250, 56]]) k.tube([[150 + s * 26, y, 10], [150 + s * d, y + 12, 24], [150 + s * (d + 10), 314, 20]], 5, INK);
    }
    k.ball(150, 224, 0, [44, 76, 44], "#6a30c4");
    for (const y of [206, 232, 258]) k.ring(150, y, 0, 45 - Math.abs(y - 226) * 0.22, 5, SUN, "gloss", [TURN, 0, 0]);
    k.ball(150, 120, 14, [66, 62, 56], "#8748e0");
    k.eyes(150, 112, 66, 0.9);
  },
  box(k) {
    k.box(28, 112, 244, 198, 150, 5, "#c98a48", "fur");
    k.box(-38, 84, 78, 7, 146, 2, "#dca160", "fur", 0, [0, 0, -0.62]);
    k.box(260, 84, 78, 7, 146, 2, "#dca160", "fur", 0, [0, 0, 0.62]);
    k.box(32, 58, 236, 60, 6, 2, "#b87a3c", "fur", -72, [-0.25, 0, 0]);
    k.box(40, 104, 220, 10, 130, 2, "#6b3f1a", "matte", -4);
    k.box(130, 111, 40, 46, 153, 2, "#ffe3b0", "matte");
    k.arms(28, 272, 206, 30);
    k.eyes(150, 196, 76, 0.94);
  },
  clerk(k) {
    k.spin(150, [[1, 204], [34, 206], [78, 232], [104, 280], [110, 334], [1, 336]], BLUE, "cloth", -14, 0.66);
    k.rod(150, 208, 6, 24, 28, 40, "#8f4f2c", "skin");
    k.ball(150, 146, 14, [60, 68, 56], "#a35d35", "skin");
    k.ball(150, 160, 70, [11, 9, 11], "#935230", "skin");
    for (const s of [-1, 1]) { k.ball(150 + s * 60, 150, 6, 13, "#a35d35", "skin"); k.ring(150 + s * 64, 176, 10, 11, 4, SUN, "metal"); }
    for (let i = -5; i <= 5; i++) k.ball(150 + i * 10, 234 + (25 - i * i) * 0.7, 62 - i * i * 0.7, 7, i % 2 ? SUN : RED, "gloss");
    k.ball(150, 74, 0, [80, 44, 60], "#e63b90", "cloth");
    for (const [y, r, z, t, c] of [[100, 60, 22, 0.1, "#f0469a"], [82, 66, 20, -0.12, "#ff62ae"], [62, 66, 12, 0.14, "#f0469a"], [44, 56, 6, -0.16, "#ff62ae"], [28, 38, 2, 0.2, "#f0469a"]]) k.ring(150, y, z, r, 15, c, "cloth", [TURN - 0.2, t, 0]);
    for (const [x, y, a, c] of [[208, 40, -0.7, "#ff62ae"], [222, 66, -1.15, "#e63b90"], [186, 22, -0.3, "#f0469a"]]) k.ball(x, y, 14, [17, 42, 10], c, "cloth", [0, 0, a]);
    k.box(180, 236, 80, 88, 6, 4, "#fffdf6", "matte", 78, [-0.1, 0, -0.2]);
    for (const [i, w] of [[0, 52], [1, 52], [2, 34]]) k.box(196 + i * -3.4, 256 + i * 17, w, 5, 4, 2, "#a99fbb", "matte", 83, [0, 0, -0.2]);
    k.ball(186, 296, 86, [15, 13, 13], "#a35d35", "skin");
    k.eyes(150, 146, 66, 0.84);
  },
  gavel(k) {
    k.tube([[330, 352, 20], [312, 318, 60], [292, 288, 84]], 25, "#43206b", "cloth");
    k.ring(291, 286, 85, 22, 7, "#fff", "cloth", [1, 0.4, 0]);
    k.tube([[282, 280, 96], [304, 176, 96]], 8, "#b8732f", "wood");
    k.ball(286, 266, 98, [19, 18, 18], "#8a4b2a", "skin");
    for (const y of [256, 268, 279]) k.ball(274, y, 108, [11, 6.5, 9], "#8a4b2a", "skin", [0, 0, -0.2]);
    const tilt = [0, 0, TURN - 0.25];
    k.rod(308, 160, 96, 27, 27, 62, "#c47d36", "wood", tilt);
    for (const s of [-1, 1]) { k.rod(308 + s * 38, 160 + s * 9.7, 96, 32, 32, 18, "#a8622a", "wood", tilt); k.rod(308 + s * 26, 160 + s * 6.6, 96, 29, 29, 6, SUN, "metal", tilt); }
  },
  bench(k) {
    k.box(6, 40, 528, 330, 120, 8, WOOD, "wood");
    k.box(-8, 12, 556, 36, 160, 12, "#8f3524", "wood", 6);
    k.box(-2, 48, 544, 9, 140, 4, SUN, "metal", 2);
    for (const x of [44, 384]) { k.box(x, 84, 112, 262, 14, 6, "#551a13", "wood", 58); k.box(x + 13, 97, 86, 236, 12, 5, "#6a2219", "wood", 64); }
    k.box(176, 84, 188, 262, 14, 6, "#551a13", "wood", 58);
    for (const x of [20, 520]) k.spin(x, [[14, 58], [19, 70], [11, 88], [13, 300], [20, 320], [16, 352]], "#8f3524", "wood", 62);
    // The scales of justice, in brass.
    k.ring(270, 246, 70, 72, 7, SUN, "metal");
    k.tube([[270, 192, 74], [270, 290, 74]], 4.5, SUN, "metal");
    k.tube([[222, 212, 74], [270, 202, 76], [318, 212, 74]], 4, SUN, "metal");
    k.ball(270, 190, 76, 8, SUN, "metal");
    k.box(244, 286, 52, 9, 12, 4, SUN, "metal", 74);
    for (const s of [-1, 1]) { k.tube([[270 + s * 48, 212, 74], [270 + s * 62, 252, 74]], 1.6, SUN, "metal"); k.tube([[270 + s * 48, 212, 74], [270 + s * 34, 252, 74]], 1.6, SUN, "metal"); k.ball(270 + s * 48, 254, 74, [17, 7, 10], SUN, "metal"); }
  },
  sign(k) {
    for (const x of [70, 440]) k.tube([[x, -60, -4], [x, 30, 0]], 5, SUN, "metal");
    k.box(6, 22, 498, 122, 26, 18, "#8f3524", "wood");
    k.box(18, 34, 474, 98, 26, 12, RED, "gloss", 5);
    for (const [x, y] of [[32, 48], [478, 48], [32, 118], [478, 118]]) k.ball(x, y, 19, 6, SUN, "metal");
  },
  backdrop(k) {
    const wall = -160;
    k.box(-900, -400, 3400, 1300, 20, 2, "#ee8a06", "matte", wall - 20);
    // A carved sunrise behind the judge.
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, b = ((i + 1) / 30) * Math.PI * 2, r = 760;
      if (Math.sin((a + b) / 2) > 0.1) continue;
      k.cut(`M830 440L${830 + Math.cos(a) * r} ${440 + Math.sin(a) * r}L${830 + Math.cos(b) * r} ${440 + Math.sin(b) * r}Z`, i % 2 ? 26 : 8, 2, i % 2 ? "#ffb020" : "#f29008", "gloss", wall);
    }
    k.box(-900, 500, 3400, 300, 40, 4, "#702419", "wood", wall + 10);
    k.box(-900, 486, 3400, 22, 64, 8, "#8f3524", "wood", wall + 16);
    k.box(-900, 738, 3400, 26, 60, 6, "#3f120e", "wood", wall + 16);
    for (let x = -880; x < 2500; x += 190) { k.box(x, 530, 166, 188, 14, 6, "#551a13", "wood", wall + 28); k.box(x + 14, 544, 138, 160, 14, 5, "#702419", "wood", wall + 32); }
    for (const x of [-330, 60, 470, 1190, 1600, 1990]) {
      k.spin(x, [[40, -300], [40, 430], [50, 440], [46, 456], [58, 470], [58, 500]], "#fff2dc", "matte", wall + 40);
      k.ring(x, 440, wall + 40, 46, 7, SUN, "metal", [TURN, 0, 0]);
      k.ring(x, 60, wall + 40, 43, 6, SUN, "metal", [TURN, 0, 0]);
    }
    for (const x of [265, 1395, -135, 1795]) {
      const arch = (r, low) => `M${x - r} ${low}V${190 - (low - 430)}A${r} ${r} 0 0 1 ${x + r} ${190 - (low - 430)}V${low}Z`;
      k.cut(arch(92, 440), 30, 6, "#8f3524", "wood", wall + 6);
      k.cut(arch(74, 424), 8, 1, "#9fe4ff", "glow", wall + 24);
      for (const [dx, r] of [[-44, 40], [0, 52], [46, 36]]) k.ball(x + dx, 420, wall + 24, [r, r * 0.8, 8], "#48b368", "matte");
      k.ball(x + 26, 176, wall + 26, [20, 20, 5], "#fff3b0", "glow");
      k.box(x - 5, 100, 10, 330, 12, 3, "#8f3524", "wood", wall + 34);
      k.box(x - 76, 262, 152, 9, 12, 3, "#8f3524", "wood", wall + 34);
      k.box(x - 104, 426, 208, 20, 60, 6, "#8f3524", "wood", wall + 26);
      const glow = new THREE.MeshBasicMaterial({ color: "#fff0b8", transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      for (const s of [0, 1]) {
        const beam = new THREE.Shape([[x - 70 + s * 76, 130], [x - 6 + s * 76, 130], [x + 250 + s * 120, 900], [x + 100 + s * 120, 900]].map(([a, b]) => new THREE.Vector2(a - 150, 320 - b)));
        const mesh = new THREE.Mesh(new THREE.ShapeGeometry(beam), glow);
        mesh.position.z = 60 + s;
        k.group.add(mesh);
      }
    }
    for (let i = 0; i < 24; i++) k.box(-900, 764, 3400, 24, 47, 2, ["#c9682c", "#d6753a", "#bf5f28"][i % 3], "wood", wall + 30 + i * 48);
    // Bunting along the top.
    for (let s = 0; s < 6; s++) {
      const x0 = -540 + s * 450, dip = (t) => 20 + Math.sin(t * Math.PI) * 74;
      k.tube([0, 0.25, 0.5, 0.75, 1].map((t) => [x0 + t * 450, dip(t), wall + 96]), 3, "#fff", "cloth");
      for (let i = 0; i < 9; i++) { const t = (i + 0.5) / 9, x = x0 + t * 450, y = dip(t); k.cut(`M${x - 20} ${y}H${x + 20}L${x} ${y + 48}Z`, 3, 1, ["#23894a", "#fffdf6", "#d92c3c"][i % 3], "cloth", wall + 98); }
    }
  },
  crowd(k) {
    const tone = ["#4a2440", "#3a1c3c", "#532a3a"];
    for (let i = 0; i < 12; i++) {
      const x = 40 + i * 185, y = 96 + (i * 37) % 26, c = tone[i % 3];
      k.ball(x, y, 0, [58, 66, 56], ["#5b3222", "#482718", "#6a3b26"][i % 3], "skin");
      for (const s of [-1, 1]) k.ball(x + s * 60, y + 8, 0, [9, 14, 8], "#5b3222", "skin");
      k.rod(x, y + 66, 0, 26, 32, 50, "#5b3222", "skin");
      k.ball(x, y - 6, 14, [62, 64, 60], c, "fur");
      if (i % 4 === 1) k.ball(x, y - 88, -10, 34, c, "fur");
      if (i % 4 === 2) for (const [dy, r] of [[-20, 60], [-44, 58], [-66, 44]]) k.ring(x, y + dy, 0, r, 17, ["#7a4fb0", "#5f3a94"][Math.abs(dy) % 3 ? 0 : 1], "cloth", [TURN - 0.1, dy / 200, 0]);
      if (i % 4 === 3) k.spin(x, [[1, y - 92], [48, y - 88], [58, y - 26], [58, y - 18]], "#1f5e3c", "cloth");
      k.ball(x, y + 190, -20, [104, 130, 60], ["#7c3350", "#2f4a86", "#6b4a24", "#2c6a48"][i % 4], "cloth");
    }
  },
  curtain(k) {
    const points = [];
    for (let i = 0; i <= 160; i++) { const x = -20 + (i / 160) * 440; points.push(new THREE.Vector2(x - 150, Math.sin((x / 400) * Math.PI * 2 * 7) * 24 + Math.sin(x / 23) * 5)); }
    const shape = new THREE.Shape([...points, ...points.toReversed().map((p) => new THREE.Vector2(p.x, p.y - 3))]);
    const cloth = new THREE.ExtrudeGeometry(shape, { depth: 1000, bevelEnabled: false });
    cloth.rotateX(TURN);
    const material = k.box(0, 900, 1, 1, 1, 0.2, "#a90d1e", "cloth").material;
    material.map = null;
    material.sheen = 0.25;
    const mesh = new THREE.Mesh(cloth, material);
    mesh.position.y = 420;
    mesh.castShadow = mesh.receiveShadow = true;
    k.group.add(mesh);
    k.box(-30, 742, 470, 20, 70, 6, SUN, "metal", 0);
    for (let x = -10; x < 430; x += 13) k.tube([[x, 760, 30], [x, 792, 32]], 5, SUN, "cloth");
  },
  title(k) { letters(k, WORDS.title, "#e01e30", "#5c0a18", 40); },
  objection(k) {
    const star = (r1, r2) => { let d = ""; for (let i = 0; i < 32; i++) { const a = (i / 32) * 6.283, r = i % 2 ? r2 : r1 * (i % 4 ? 0.9 : 1.04); d += `${i ? "L" : "M"}${WORDS.objection.w / 2 + Math.cos(a) * r * 2.75} ${WORDS.objection.h / 2 + Math.sin(a) * r}`; } return d + "Z"; };
    k.cut(star(306, 214), 40, 8, SUN, "gloss", -90);
    k.cut(star(270, 184), 30, 8, RED, "gloss", -50);
    letters(k, WORDS.objection, "#fffdf6", INK, 34);
  },
};

/** Raised lettering on a darker slab, like a shop front. */
function letters(k, { d }, colour, slab, depth) {
  k.cut(d, depth, 5, colour, "gloss", 14);
  k.cut(d, depth, 1, slab, "gloss", -depth * 0.8);
}

/** How each picture is framed, where it differs from the usual 348 by 324 sheet. */
const word = ({ w, h }, x, y, scale, more) => ({ frame: [-x, -y, w + x * 2, h + y * 2], width: Math.round((w + x * 2) * scale), height: Math.round((h + y * 2) * scale), tilt: -0.12, ...more });
export const SHOTS = {
  judge: { frame: [0, 0, 380, 348], width: 760, height: 696 },
  clerk: { frame: [0, -22, 300, 356], width: 540, height: 641 },
  gavel: { frame: [225, 105, 155, 243], width: 310, height: 486 },
  dock: { frame: [-12, 0, 372, 190], width: 660, height: 337 },
  bench: { frame: [-16, 0, 572, 350], width: 1000, height: 612 },
  sign: { frame: [-6, -50, 522, 206], width: 900, height: 355 },
  backdrop: { frame: [-560, -10, 2700, 900], width: 1800, height: 600, blur: 1.1, quality: 0.82, samples: 64 },
  crowd: { frame: [-52, -30, 2220, 330], width: 1220, height: 181, blur: 2.4, dark: 0.55, quality: 0.8, key: [0.5, 0.9, -0.5] },
  curtain: { frame: [0, 0, 400, 800], width: 500, height: 1000, quality: 0.8, dark: 0.9, tilt: 0 },
  title: word(WORDS.title, 40, 40, 0.92),
  objection: word(WORDS.objection, 240, 250, 0.56),
};
