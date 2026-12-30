// The paper is printed once, in the wing's own coordinate system.
type Paint = CanvasRenderingContext2D;

function fibers(ctx: Paint) {
  const { width, height } = ctx.canvas;
  const data = ctx.getImageData(0, 0, width, height);
  let seed = 31;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < data.data.length; i += 4) {
    const amount = (random() + random() - 1) * 10;
    for (let c = 0; c < 3; c++) data.data[i + c] += amount;
  }
  ctx.putImageData(data, 0, 0);
  ctx.strokeStyle = "rgba(255,244,219,0.10)";
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  for (let i = 0; i < 23000; i++) {
    const x = random() * width;
    const y = random() * height;
    ctx.moveTo(x, y);
    ctx.lineTo(x + random() * 5 - 2, y + random() * 3 - 1);
  }
  ctx.stroke();
}

function ink(ctx: Paint, near: boolean) {
  ctx.fillStyle = "rgba(255,251,224,.94)";
  if (!near) {
    ctx.save();
    ctx.translate(302, 243);
    ctx.scale(1, -1);
    ctx.font = "bold 26px Arial, sans-serif";
    ctx.fillText("AM 025", 0, 0);
    for (let i = 0; i < 26; i++) ctx.fillRect(i * 4.1, 12, i % 3 === 0 ? 2 : 1, 8);
    ctx.restore();
    return;
  }
  ctx.save();
  ctx.translate(257, 279);
  ctx.scale(2.94, 2.94);
  ctx.fill(new Path2D("M0 13.8 41.5 0 14.9 19.7zM16.8 21.7 41.5 0 29.7 35.8 22 27zM16.8 21.7v12.1L22 27z"));
  ctx.restore();
}

export function wingPaper(near: boolean) {
  const sheet = document.createElement("canvas");
  sheet.width = 1160;
  sheet.height = 620;
  const ctx = sheet.getContext("2d")!;
  const base = ctx.createLinearGradient(335, 0, 615, 453);
  const palette = near
    ? ["#c72102", "#ee3108", "#ff5310", "#ff8c3d"]
    : ["#f75010", "#ff7519", "#ff8628", "#ffc76a"];
  palette.forEach((color, i) => base.addColorStop(i / 3, color));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  // Slight change of grain at the folded leading edge.
  const fold = ctx.createLinearGradient(920, 0, 977.9, 103);
  fold.addColorStop(0, "#8b120800");
  fold.addColorStop(0.73, "#7c1e0c10");
  fold.addColorStop(0.74, "#fff0b332");
  fold.addColorStop(1, "#ffeded00");
  ctx.fillStyle = fold;
  ctx.fillRect(0, 0, sheet.width, sheet.height);

  const seam = ctx.createLinearGradient(0, 0, 0, 54);
  seam.addColorStop(0, near ? "#b7201380" : "#a620064a");
  seam.addColorStop(0.07, "#c5310b22");
  seam.addColorStop(1, "#d4380800");
  ctx.fillStyle = seam;
  ctx.fillRect(0, 0, sheet.width, 54);
  const rim = ctx.createLinearGradient(880, 75, 915.5, 138.1);
  rim.addColorStop(0, "#ffb24500");
  rim.addColorStop(0.64, "#ff9c4300");
  rim.addColorStop(0.94, "#ffeaa36b");
  rim.addColorStop(1, "#fffacbeb");
  ctx.fillStyle = rim;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  const warmth = ctx.createRadialGradient(1100, 0, 0, 1100, 0, 630);
  warmth.addColorStop(0, "#fff1a496");
  warmth.addColorStop(1, "#ff953a00");
  ctx.fillStyle = warmth;
  ctx.fillRect(0, 0, sheet.width, sheet.height);
  ink(ctx, near);
  fibers(ctx);
  return sheet;
}
