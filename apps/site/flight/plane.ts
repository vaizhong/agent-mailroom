import { wingPaper } from "./paper";

type Point = { x: number; y: number };
type Paint = CanvasRenderingContext2D;
type Pose = {
  size: number;
  x: number;
  y: number;
  yaw: number;
  pitch: number;
  roll: number;
};

function triangle(ctx: Paint, a: Point, b: Point, c: Point) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.closePath();
}

function surface(ctx: Paint, start: Point, end: Point, colors: string[]) {
  const g = ctx.createLinearGradient(start.x, start.y, end.x, end.y);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  ctx.fillStyle = g;
  ctx.fill();
}

function texture(ctx: Paint, image: HTMLCanvasElement, tip: Point, inner: Point, outer: Point) {
  // Each triangular wing is planar. Project the print along its two basis vectors.
  const ux = (tip.x - inner.x) / 765;
  const uy = (tip.y - inner.y) / 765;
  const vx = (outer.x - tip.x + ux * 1100) / 620;
  const vy = (outer.y - tip.y + uy * 1100) / 620;
  ctx.save();
  ctx.clip();
  ctx.transform(ux, uy, vx, vy, tip.x - ux * 1160, tip.y - uy * 1160);
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}

export function makePlane() {
  const top = wingPaper(false);
  const bottom = wingPaper(true);
  return (ctx: Paint, pose: Pose) => {
    const { x, y, size, yaw, pitch, roll } = pose;
    const cos = Math.cos, sin = Math.sin;
    const view = 0.72;
    function project(aft: number, span: number, rise: number): Point {
      const s = span * cos(roll) - rise * sin(roll);
      const z = span * sin(roll) + rise * cos(roll);
      const across = -(aft - 0.68) * cos(yaw) + s * sin(yaw);
      const depth = (aft - 0.68) * sin(yaw) + s * cos(yaw);
      const down = depth * sin(view) - z * cos(view);
      return {
        x: x + size * (across * cos(pitch) + down * sin(pitch)),
        y: y + size * (down * cos(pitch) - across * sin(pitch)),
      };
    }
    const nose = project(0, 0, 0);
    const far = project(1.10, -0.62, 0.06);
    const left = project(0.765, -0.059, 0);
    const keel = project(0.92, 0, -0.246);
    const right = project(0.765, 0.064, 0);
    const near = project(1.1, 0.62, 0.07);
    const light = 0.08 + roll * 0.18;
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(size * 0.0021, 0.5);
    ctx.strokeStyle = "#ff9450";
    triangle(ctx, nose, far, left);
    ctx.stroke();
    texture(ctx, top, nose, left, far);

    triangle(ctx, nose, left, keel);
    ctx.strokeStyle = "#ad270b";
    ctx.stroke();
    surface(ctx, left, keel, ["#9f2100", "#cf3000", "#ff701c"]);
    triangle(ctx, nose, keel, right);
    ctx.strokeStyle = "#cc3009";
    ctx.stroke();
    surface(ctx, keel, right, ["#ed470a", "#b62701", "#701500"]);
    triangle(ctx, nose, right, near);
    ctx.strokeStyle = "#ff9b64";
    ctx.stroke();
    texture(ctx, bottom, nose, right, near);
    const glint = ctx.createLinearGradient(right.x, right.y, near.x, near.y);
    glint.addColorStop(0, "rgba(255,247,197," + light + ")");
    glint.addColorStop(1, "#ffffbb00");
    ctx.fillStyle = glint;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(far.x, far.y);
    ctx.lineTo(nose.x, nose.y);
    ctx.lineTo(near.x, near.y);
    ctx.strokeStyle = "#fff6c8c9";
    ctx.lineWidth = size * 0.0016;
    ctx.stroke();
  };
}
