// Cat Crime Scene: one wordless comic illustration, rendered deterministically
// with signed-distance shapes and a hand-rolled PNG encoder (Node stdlib only).
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const W = 1024, H = 1024;
const buf = new Float32Array(W * H * 3);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const mix = (a, b, t) => a + (b - a) * t;
function hex(s) { const n = parseInt(s.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }

// ---------- background: warm wall over a wooden floor ----------
const wallTop = hex("#f7e3bd"), wallBot = hex("#f2cf9c");
const floorTop = hex("#b57a4a"), floorBot = hex("#8a5630");
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    let c;
    if (y < 690) { const t = y / 690; c = [mix(wallTop[0], wallBot[0], t), mix(wallTop[1], wallBot[1], t), mix(wallTop[2], wallBot[2], t)]; }
    else { const t = (y - 690) / 334; c = [mix(floorTop[0], floorBot[0], t), mix(floorTop[1], floorBot[1], t), mix(floorTop[2], floorBot[2], t)]; }
    const i = (y * W + x) * 3; buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
  }
}

// ---------- SDF shape rasteriser (bounding-box limited, painter's order) ----------
function paint(sdf, color, bbox, alpha = 1) {
  const x0 = Math.max(0, Math.floor(bbox[0])), y0 = Math.max(0, Math.floor(bbox[1]));
  const x1 = Math.min(W - 1, Math.ceil(bbox[2])), y1 = Math.min(H - 1, Math.ceil(bbox[3]));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const d = sdf(x + 0.5, y + 0.5);
    const a = clamp(0.5 - d, 0, 1) * alpha;
    if (a <= 0) continue;
    const i = (y * W + x) * 3;
    buf[i] = mix(buf[i], color[0], a); buf[i + 1] = mix(buf[i + 1], color[1], a); buf[i + 2] = mix(buf[i + 2], color[2], a);
  }
}
const rot = (x, y, cx, cy, deg) => { const r = -deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), dx = x - cx, dy = y - cy; return [cx + dx * c - dy * s, cy + dx * s + dy * c]; };
function sdEllipse(px, py, a, b) { // iq's exact ellipse distance
  if (Math.abs(a - b) < 0.01) return Math.hypot(px, py) - a;
  px = Math.abs(px); py = Math.abs(py);
  if (px > py) { const t = px; px = py; py = t; const u = a; a = b; b = u; }
  const l = b * b - a * a, m = a * px / l, m2 = m * m, n = b * py / l, n2 = n * n;
  const c = (m2 + n2 - 1) / 3, c3 = c * c * c, q = c3 + m2 * n2 * 2, d = c3 + m2 * n2, g = m + m * n2;
  let co;
  if (d < 0) {
    const h = Math.acos(clamp(q / c3, -1, 1)) / 3, s = Math.cos(h), t = Math.sin(h) * Math.sqrt(3);
    const rx = Math.sqrt(Math.max(0, -c * (s + t + 2) + m2)), ry = Math.sqrt(Math.max(0, -c * (s - t + 2) + m2));
    co = (ry + Math.sign(l) * rx + Math.abs(g) / (rx * ry || 1) - m) / 2;
  } else {
    const h = 2 * m * n * Math.sqrt(d);
    const s = Math.sign(q + h) * Math.pow(Math.abs(q + h), 1 / 3);
    const u = Math.sign(q - h) * Math.pow(Math.abs(q - h), 1 / 3);
    const rx = -s - u - c * 4 + 2 * m2, ry = (s - u) * Math.sqrt(3);
    const rm = Math.sqrt(rx * rx + ry * ry);
    co = (ry / Math.sqrt(Math.max(1e-9, rm - rx)) + 2 * g / (rm || 1) - m) / 2;
  }
  const rx = a * co, ry = b * Math.sqrt(Math.max(0, 1 - co * co));
  return Math.hypot(rx - px, ry - py) * Math.sign(py - ry || 1);
}
function ellipse(cx, cy, rx, ry, deg = 0, grow = 0) {
  const R = Math.max(rx, ry) + grow + 3;
  return { bbox: [cx - R, cy - R, cx + R, cy + R], sdf: (x, y) => { const [px, py] = rot(x, y, cx, cy, deg); return sdEllipse(px - cx, py - cy, rx + grow, ry + grow); } };
}
function capsule(x1, y1, x2, y2, r, grow = 0) {
  const R = r + grow + 2;
  return { bbox: [Math.min(x1, x2) - R, Math.min(y1, y2) - R, Math.max(x1, x2) + R, Math.max(y1, y2) + R],
    sdf: (x, y) => { const dx = x2 - x1, dy = y2 - y1, t = clamp(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy), 0, 1); return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) - r - grow; } };
}
function poly(pts, grow = 0) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  const pad = grow + 2;
  return { bbox: [x0 - pad, y0 - pad, x1 + pad, y1 + pad], sdf: (x, y) => {
    let d = 1e9, inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [ax, ay] = pts[j], [bx, by] = pts[i];
      const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      d = Math.min(d, Math.hypot(x - (ax + dx * t), y - (ay + dy * t)));
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
    }
    return (inside ? -d : d) - grow;
  } };
}
function rrect(cx, cy, hw, hh, r, deg = 0, grow = 0) {
  const R = Math.hypot(hw, hh) + grow + 2;
  return { bbox: [cx - R, cy - R, cx + R, cy + R], sdf: (x, y) => { const [px, py] = rot(x, y, cx, cy, deg); const qx = Math.abs(px - cx) - hw + r, qy = Math.abs(py - cy) - hh + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r - grow; } };
}
function ring(cx, cy, rx, ry, thick, deg = 0) {
  const e = ellipse(cx, cy, rx, ry, deg);
  return { bbox: e.bbox, sdf: (x, y) => Math.abs(e.sdf(x, y)) - thick / 2 };
}
function bez(p0, p1, p2, p3, n = 24) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t;
    pts.push([u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0],
              u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]); }
  return pts;
}
const leaf = (bx, by, tx, ty, w) => { // pointed leaf from base to tip
  const mx = (bx + tx) / 2, my = (by + ty) / 2, dx = tx - bx, dy = ty - by, L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L * w, ny = dx / L * w;
  return [...bez([bx, by], [mx + nx, my + ny], [mx + nx * .6, my + ny * .6], [tx, ty], 14),
          ...bez([tx, ty], [mx - nx * .6, my - ny * .6], [mx - nx, my - ny], [bx, by], 14)];
};
const INK = hex("#3d2417");
// draw a shape with a dark cartoon outline: paint grown copy in ink, then fill
function draw(make, color, alpha = 1) { const s = make(0); paint(s.sdf, color, s.bbox, alpha); }
function drawO(make, color, grow = 5) { const g = make(grow); paint(g.sdf, INK, g.bbox); const s = make(0); paint(s.sdf, color, s.bbox); }

// ---------- room dressing ----------
// skirting board
draw(() => rrect(512, 682, 520, 14, 4), hex("#e8c491"));
// floor plank seams
for (let i = 0; i < 5; i++) draw(() => rrect(512, 740 + i * 62, 520, 3, 3), hex("#7c4c28"), 0.55);
for (const [x, y] of [[180, 772], [700, 834], [380, 896], [860, 958], [120, 958]])
  draw(() => rrect(x, y, 3, 30, 3), hex("#7c4c28"), 0.5);
// crooked picture frame on the wall (knocked askew, of course)
drawO(() => rrect(215, 215, 118, 92, 8, -11), hex("#7a4a2b"), 4);
draw(() => rrect(215, 215, 98, 72, 4, -11), hex("#bfe0e8"));
draw(() => ellipse(255, 180, 26, 26, -11), hex("#f6c453"));           // sun in the picture
draw(() => poly(leaf(140, 272, 205, 205, 34)), hex("#6fae6a"));        // hills in the picture
draw(() => poly(leaf(205, 278, 300, 218, 30)), hex("#578f52"));
// muddy paw print on the wall under the frame
function pawPrint(cx, cy, s, deg, color, alpha = 1) {
  draw(() => ellipse(cx, cy, 15 * s, 12 * s, deg), color, alpha);
  for (const [ox, oy] of [[-20, -13], [-7, -20], [7, -20], [20, -13]]) {
    const [px, py] = rot(cx + ox * s, cy + oy * s, cx, cy, deg);
    draw(() => ellipse(px, py, 6.5 * s, 8.5 * s, deg), color, alpha);
  }
}
pawPrint(360, 360, 1.0, 24, hex("#6b4426"), 0.8);

// rug
draw(() => ellipse(512, 888, 452, 118), hex("#2e6f73"));
draw(() => ellipse(512, 888, 452, 118), hex("#2e6f73"));
draw(() => ring(512, 888, 420, 100, 10), hex("#e9b44c"), 0.9);
draw(() => ring(512, 888, 368, 80, 6), hex("#e9b44c"), 0.55);
// soft contact shadow under the whole scene
draw(() => ellipse(540, 920, 420, 66), hex("#000000"), 0.16);

// ---------- the crime scene: overturned flowerpot, soil, plant ----------
const soil = hex("#5a3a22"), soilD = hex("#422a16"), terra = hex("#c96f4a"), terraD = hex("#a8542f");
// spilled soil fan spreading from the pot toward the cat
draw(() => ellipse(430, 880, 230, 58), soil);
draw(() => ellipse(350, 858, 190, 52), soil);
draw(() => ellipse(560, 902, 150, 40), soil);
for (const [x, y, r] of [[300, 838, 26], [390, 822, 20], [470, 848, 24], [540, 872, 18], [250, 876, 22], [610, 896, 14], [430, 896, 20]])
  draw(() => ellipse(x, y, r, r * 0.62), soilD, 0.85);
for (const [x, y, r] of [[340, 856, 30], [452, 876, 26], [262, 896, 24], [520, 848, 18]])
  draw(() => ellipse(x, y, r, r * 0.5), hex("#7a5230"), 0.8);
// scattered soil crumbs
const crumbs = [[210, 800], [640, 920], [700, 880], [180, 910], [660, 840], [520, 800], [300, 930], [760, 930], [120, 850], [580, 940]];
for (let i = 0; i < crumbs.length; i++) draw(() => ellipse(crumbs[i][0], crumbs[i][1], 7 + (i % 3) * 3, 5 + (i % 2) * 2), soilD, 0.9);

// plant sprawled out of the pot: stems, leaves, one face-down flower
const stem = hex("#4e7d3a"), leafC = hex("#5f9e4a"), leafD = hex("#47803a");
draw(() => capsule(300, 800, 180, 880, 7), stem);
draw(() => capsule(310, 790, 420, 884, 7), stem);
draw(() => capsule(295, 795, 250, 905, 6), stem);
for (const [bx, by, tx, ty, w, c] of [
  [215, 852, 120, 800, 30, leafC], [240, 878, 150, 930, 28, leafD], [360, 852, 455, 812, 30, leafC],
  [330, 872, 410, 935, 26, leafD], [262, 862, 205, 790, 24, leafC], [300, 830, 300, 745, 26, leafD]])
  drawO(() => poly(leaf(bx, by, tx, ty, w)), c, 3.5);
// fallen red flower, petals splayed on the rug
for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.4;
  drawO(() => ellipse(405 + Math.cos(a) * 34, 930 + Math.sin(a) * 18, 30, 17, a * 180 / Math.PI), hex("#d94f4f"), 3.5); }
draw(() => ellipse(405, 930, 19, 14), hex("#f6c453"));

// the pot itself, tipped on its side, mouth facing the viewer-left
drawO(() => poly([[300, 668], [462, 716], [434, 876], [292, 836]]), terra, 6);            // body
draw(() => poly([[300, 668], [462, 716], [454, 762], [296, 716]]), terraD, 0.55);          // shading band
drawO(() => ellipse(294, 752, 48, 94, 14), terraD, 6);                                    // rim
draw(() => ellipse(290, 752, 32, 74, 14), hex("#2e1c10"));                                 // dark mouth
draw(() => ellipse(294, 782, 27, 46, 14), soil);                                           // soil still inside
// crack lines on the pot
draw(() => capsule(402, 752, 382, 800, 3), INK, 0.7);
draw(() => capsule(382, 800, 408, 836, 3), INK, 0.7);
draw(() => capsule(382, 800, 352, 820, 2.5), INK, 0.7);
// a broken shard beside it
drawO(() => poly([[492, 800], [548, 818], [516, 850], [480, 834]]), terra, 4);

// muddy paw-print trail from the pot straight to the cat
pawPrint(498, 902, 1.05, 82, soilD, 0.95);
pawPrint(552, 862, 1.05, 102, soilD, 0.95);

// ---------- the suspect: proud, upright, utterly innocent ----------
const fur = hex("#f09a3e"), furD = hex("#d67c26"), cream = hex("#fff1dc"), pink = hex("#f2a0a8");
// haunches
drawO(() => ellipse(588, 826, 74, 104, 18), fur, 6);
drawO(() => ellipse(806, 826, 74, 104, -18), fur, 6);
// body: chest out, sitting tall
drawO(() => ellipse(697, 700, 138, 196), fur, 6);
draw(() => ellipse(697, 726, 88, 150), cream);                                            // chest bib
// front legs planted together, very proper
drawO(() => capsule(648, 760, 640, 918, 33), fur, 6);
drawO(() => capsule(746, 760, 754, 918, 33), fur, 6);
drawO(() => ellipse(638, 928, 44, 24), cream, 5);                                          // paws
drawO(() => ellipse(756, 928, 44, 24), cream, 5);
draw(() => capsule(626, 916, 626, 938, 3), INK, 0.55);                                     // toe lines
draw(() => capsule(650, 916, 650, 938, 3), INK, 0.55);
draw(() => capsule(744, 916, 744, 938, 3), INK, 0.55);
draw(() => capsule(768, 916, 768, 938, 3), INK, 0.55);
// soil all over the left paw — the smoking gun
draw(() => ellipse(622, 922, 30, 17, -12), soil, 0.92);
draw(() => ellipse(652, 934, 20, 12, 8), soilD, 0.9);
// tail swept around the front below the paws, tip pointing at the evidence
drawO(() => capsule(858, 856, 852, 946, 29), fur, 6);
drawO(() => capsule(852, 946, 710, 970, 27), fur, 6);
drawO(() => capsule(710, 970, 580, 958, 25), fur, 6);
drawO(() => ellipse(552, 952, 32, 22, -16), cream, 5);
for (const [x, y, a] of [[855, 902, 84], [788, 962, 24], [668, 968, 4], [604, 962, -8]])
  draw(() => ellipse(x, y, 11, 24, a), furD, 0.9);
// body stripes, kept inside the silhouette
for (const [x, y, a] of [[600, 642, 55], [594, 714, 70], [794, 642, -55], [800, 714, -70]])
  draw(() => ellipse(x, y, 11, 34, a), furD, 0.85);

// ears up, alert and angelic
drawO(() => poly([[588, 410], [556, 238], [688, 332]]), fur, 6);
drawO(() => poly([[806, 410], [852, 252], [712, 332]]), fur, 6);
draw(() => poly([[600, 376], [584, 282], [654, 338]]), pink);
draw(() => poly([[794, 376], [824, 294], [744, 338]]), pink);
// head held high
drawO(() => ellipse(697, 452, 152, 132), fur, 6);
// forehead tabby stripes
for (const [x, y, a] of [[652, 348, -14], [697, 340, 0], [742, 348, 14]])
  draw(() => ellipse(x, y, 11, 34, a), furD, 0.9);
// cheek stripes
for (const [x, y, a] of [[580, 468, 78], [586, 508, 66], [814, 468, -78], [808, 508, -66]])
  draw(() => ellipse(x, y, 9, 27, a), furD, 0.8);
// one leaf stuck on top of the head — how did that get there?
drawO(() => poly(leaf(726, 330, 792, 262, 24)), leafC, 3.5);
draw(() => capsule(730, 326, 786, 268, 2.5), leafD, 0.8);
// muzzle
draw(() => ellipse(697, 532, 84, 56), cream);
// soil smudge on the cheek
draw(() => ellipse(798, 492, 24, 14, -24), soil, 0.75);
draw(() => ellipse(816, 510, 14, 9, -10), soilD, 0.7);
// nose and smug little mouth
drawO(() => poly([[678, 506], [716, 506], [697, 528]]), hex("#e56b7a"), 3.5);
draw(() => capsule(697, 528, 697, 538, 3), INK);
draw(() => capsule(697, 538, 686, 550, 3), INK);                                          // smug cat smile
draw(() => capsule(686, 550, 670, 552, 3), INK);
draw(() => capsule(670, 552, 660, 544, 3), INK);
draw(() => capsule(697, 538, 708, 550, 3), INK);
draw(() => capsule(708, 550, 724, 552, 3), INK);
draw(() => capsule(724, 552, 734, 543, 3), INK);
// huge innocent eyes, gazing up and away from the evidence
for (const ex of [632, 762]) {
  drawO(() => ellipse(ex, 452, 36, 42), hex("#ffffff"), 5);
  draw(() => ellipse(ex - 14, 434, 20, 25), hex("#3f7d4e"));                              // iris up-left
  draw(() => ellipse(ex - 15, 435, 9.5, 16), INK);                                       // pupil
  draw(() => ellipse(ex - 21, 424, 7, 9), hex("#ffffff"));                               // sparkle
  draw(() => ellipse(ex - 6, 446, 4, 5), hex("#ffffff"), 0.9);
}
// raised innocent brows, thin high arcs
draw(() => capsule(602, 386, 632, 372, 4), furD);
draw(() => capsule(632, 372, 660, 380, 4), furD);
draw(() => capsule(734, 380, 762, 372, 4), furD);
draw(() => capsule(762, 372, 792, 386, 4), furD);
// whiskers
for (const [x1, y1, x2, y2] of [[612, 520, 502, 500], [614, 540, 508, 548], [782, 520, 892, 500], [780, 540, 886, 548]])
  draw(() => capsule(x1, y1, x2, y2, 2.6), hex("#8a6a4d"), 0.85);
// blush
draw(() => ellipse(592, 522, 26, 14), pink, 0.55);
draw(() => ellipse(802, 522, 26, 14), pink, 0.55);

// the tilted halo of total innocence
draw(() => ring(697, 252, 104, 30, 15, -9), hex("#f6c453"));
draw(() => ring(697, 252, 104, 30, 6, -9), hex("#ffe08a"));
// a couple of innocent sparkles
for (const [x, y, s] of [[520, 300, 16], [884, 340, 13], [858, 210, 11]]) {
  draw(() => poly([[x, y - s], [x + s * .28, y - s * .28], [x + s, y], [x + s * .28, y + s * .28], [x, y + s], [x - s * .28, y + s * .28], [x - s, y], [x - s * .28, y - s * .28]]), hex("#f6c453"), 0.95);
}

// ---------- PNG encoder ----------
const crcTable = [];
for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const raw = Buffer.alloc(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 3)] = 0;
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, o = y * (1 + W * 3) + 1 + x * 3;
    raw[o] = clamp(Math.round(buf[i]), 0, 255);
    raw[o + 1] = clamp(Math.round(buf[i + 1]), 0, 255);
    raw[o + 2] = clamp(Math.round(buf[i + 2]), 0, 255);
  }
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
const outDir = process.env.OUTPUT_DIR || "/output";
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "entry.png"), png);
console.log("wrote entry.png", png.length, "bytes");
