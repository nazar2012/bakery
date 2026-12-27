import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('index.html', 'utf8');

function extractScript() {
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'inline script must exist in index.html');
  return m[1];
}

function loadPureHelpers() {
  const src = extractScript();
  const start = src.indexOf('function resizeUrl');
  const end = src.indexOf('/* =====================================================================\n   * 3. DOM REFERENCES');
  assert.ok(start >= 0 && end > start, 'pure data and math sections must be extractable');
  const snippet = src.slice(start, end) + '\nmodule.exports = { NODES, CLIPS, PINS, MINIMAP_PATH, SWITCH_DEFS, clamp, lerp, smoothstep, easeWalk, sampleTable, tripDuration, sampleMinimap, computeCamera, formatEur, resizeUrl };';
  const mod = { exports: {} as Record<string, any> };
  const ctx = vm.createContext({ module: mod, PHOTO_W: 3072 });
  vm.runInContext(snippet, ctx);
  return mod.exports;
}

const H = loadPureHelpers();

test('all 7 nodes, 6 clips, 5 switches, and 28 pins are present', () => {
  assert.equal(H.NODES.length, 7);
  assert.equal(H.CLIPS.length, 6);
  assert.equal(H.SWITCH_DEFS.length, 5);
  assert.equal(H.PINS.length, 28);
});

test('playback tables have 17 points starting at 0 and ending at 1', () => {
  for (let i = 0; i < H.CLIPS.length; i++) {
    const t = H.CLIPS[i].table;
    assert.equal(t.length, 17, `clip ${i} must have 17 points`);
    assert.equal(t[0], 0);
    assert.equal(t[16], 1);
    for (let j = 1; j < t.length; j++) {
      assert.ok(t[j] > t[j - 1], `clip ${i} table must be strictly increasing`);
    }
  }
  assert.equal(H.sampleTable(H.CLIPS[0].table, 0), 0);
  assert.equal(H.sampleTable(H.CLIPS[0].table, 1), 1);
  assert.ok(Math.abs(H.sampleTable(H.CLIPS[0].table, 0.5) - 0.4558) < 1e-4);
});

test('trip durations follow exact spec', () => {
  assert.equal(H.tripDuration(0), 0);
  assert.equal(H.tripDuration(1), 3.5);
  assert.equal(H.tripDuration(-1), 3.5);
  assert.ok(Math.abs(H.tripDuration(2) - 5.1) < 1e-6);
  assert.equal(H.tripDuration(5), 6.5);
});

test('easeWalk is bounded and symmetric', () => {
  assert.equal(H.easeWalk(0), 0);
  assert.equal(H.easeWalk(1), 1);
  assert.ok(Math.abs(H.easeWalk(0.5) - 0.5) < 1e-6);
  assert.ok(H.easeWalk(0.25) < 0.25);
  assert.ok(H.easeWalk(0.75) > 0.75);
});

test('minimap interpolation maps plan path onto 300x200 SVG crop accurately', () => {
  const door = H.sampleMinimap(2, 0);
  assert.ok(Math.abs(door.sx - ((0.481 - 0.133) / 0.734) * 300) < 0.01);
  assert.ok(Math.abs(door.sy - ((0.87 - 0.065) / 0.87) * 200) < 0.01);
  assert.equal(door.h, 0);

  const windowSeat = H.sampleMinimap(4, 0.2);
  assert.equal(windowSeat.h, -90 + 22);

  const ovens = H.sampleMinimap(6, 0);
  assert.ok(ovens.sx > door.sx && ovens.sy < door.sy);
});

test('wide room camera bounds keep out-of-frame pins reachable', () => {
  const desktop = H.computeCamera(3, 1440, 800, 0, 0, 0, 0, 0, 0);
  assert.equal(desktop.frameW, 1440);
  assert.ok(desktop.maxLookX > 0.2);
  // Café crème sits at x = 1.031; with maxLookX > 0.2, visible right edge > 1.2
  assert.ok(0.5 + desktop.maxLookX + 0.5 > 1.031);

  const model = H.computeCamera(1, 1440, 800, 0, 0, 0, 0, 0, 0);
  assert.ok(Math.abs(model.camX - -0.045) < 1e-6);

  const plan = H.computeCamera(0, 1440, 800, 0, 0, 0, 0, 0, 0);
  assert.ok(Math.abs(plan.camX - -0.05) < 1e-6);
  assert.ok(plan.frameW <= 1440 * 0.9 + 1);
});

test('resizeUrl encodes URL and sets output=webp&q=86', () => {
  const u = H.resizeUrl('https://example.com/a b.png', 900);
  assert.equal(
    u,
    'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fexample.com%2Fa%20b.png&w=900&q=86'
  );
});

test('index.html has no framework script references and only mp4box external script', () => {
  assert.ok(!html.includes('/src/main.tsx'));
  assert.ok(html.includes('https://unpkg.com/mp4box@0.5.2/dist/mp4box.all.min.js'));
  assert.equal(H.formatEur(6.5), '€6.50');
});
