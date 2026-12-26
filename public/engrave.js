// Draws the engraved lines of the seal. It runs beside the page, so that scrolling and tapping never wait for it.
/** Engraved lines: red and green hold their slope, blue how much of the pixel is line, alpha is unused. */
export function engraving(SIZE) {
  const U = SIZE / 1040, k = SIZE / 2048; // 1 unit of rosette.svg; the seal has a radius of 520 units
  const c = self.document ? document.createElement('canvas') : new OffscreenCanvas(SIZE, SIZE); c.width = c.height = SIZE;
  const g = c.getContext('2d', { willReadFrequently: true }), m = SIZE / 2; g.fillStyle = '#000'; g.fillRect(0, 0, SIZE, SIZE); g.strokeStyle = '#fff';
  const ring = (r, amp, waves, count, w) => { g.lineWidth = w * U; for (let k = 0; k < count; k++) { g.beginPath(); for (let i = 0; i <= 900; i++) { const t = i / 900 * Math.PI * 2, q = (r + amp * Math.sin(waves * t + k / count * Math.PI * 2)) * U; g[i ? 'lineTo' : 'moveTo'](m + q * Math.cos(t), m + q * Math.sin(t)); } g.stroke(); } };
  ring(430, 46, 36, 9, 1.5); ring(318, 58, 18, 8, 1.6); ring(205, 44, 12, 8, 1.7); ring(121, 24, 9, 6, 1.7);
  g.save(); g.translate(m, m); g.scale(2.35 * U, 2.35 * U); g.translate(-24, -20); g.lineWidth = 3.6;
  for (const p of ['M2 4 15 36 24 14 33 36 46 4', 'M10 4 18.4 24.6', 'M38 4 29.6 24.6']) g.stroke(new Path2D(p)); g.restore();
  const flat = g.getImageData(0, 0, SIZE, SIZE).data; g.filter = `blur(${1.7 * k}px)`; g.drawImage(c, 0, 0);
  const h = g.getImageData(0, 0, SIZE, SIZE).data, out = new Uint8Array(SIZE * SIZE * 4), at = (i) => h[i * 4];
  for (let y = 1; y < SIZE - 1; y++) for (let x = 1; x < SIZE - 1; x++) {
    const i = y * SIZE + x, dx = (at(i - 1) - at(i + 1)) / 105 * k, dy = (at(i + SIZE) - at(i - SIZE)) / 105 * k, l = Math.hypot(dx, dy, 1), o = i * 4;
    out[o] = (dx / l * 0.5 + 0.5) * 255; out[o + 1] = (dy / l * 0.5 + 0.5) * 255; out[o + 2] = flat[o]; out[o + 3] = 255;
  }
  return out;
}
if (!self.document) addEventListener('message', (e) => { const d = engraving(e.data); postMessage(d, [d.buffer]); });
