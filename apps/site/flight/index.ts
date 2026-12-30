import { makePlane } from "./plane";

export function initFlight(hero: HTMLElement) {
  const canvas = hero.querySelector("canvas")!;
  const paint = canvas.getContext("2d")!;
  const toggle = hero.querySelector<HTMLButtonElement>(".motion")!;
  const fly = hero.querySelector<HTMLButtonElement>(".fly")!;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const mobile = matchMedia("(max-width: 559px), (max-aspect-ratio: 4/5)");
  const plane = makePlane();
  const dialogs = Array.from(document.querySelectorAll("dialog"));
  let width = 0, height = 0, time = 0, frame = 0;
  let last: number | undefined;
  let visible = false, paused = reduced.matches, launch = -1;
  let pointerX = 0, pointerY = 0, dx = 0, dy = 0;
  const { sin, cos, PI } = Math;

  function draw() {
    const small = mobile.matches;
    const w = width, h = height;
    const scale = small ? Math.min(w * 0.531, h * 0.33) : Math.min(w * 0.316, h * 0.675);
    const middle = small ? w * 0.6 : w * 0.723;
    const y = small ? h * 0.69 : h * 0.485;
    const t = time * 0.84;
    let x = middle + scale * (0.014 * cos(t * 0.64) + dx * 0.033);
    let level = y + scale * (0.021 * sin(t) + dy * 0.034);
    const distance = paused ? 0 : Math.max(0, Math.min(window.scrollY / h, 1));
    x += scale * distance ** 2 * 1.5;
    level -= scale * distance * 0.21;
    let bank = 0.75 * distance;
    if (launch >= 0) {
      // The plane leaves to the upper right and approaches again from the cloud bank.
      const progress = (time - launch) / 2.6;
      if (progress < 0.43) {
        const p = progress / 0.43;
        bank += sin(p * PI);
        x += (w - middle + scale) * p ** 3;
        level -= h * 0.48 * p ** 3;
      } else if (progress < 1) {
        const p = (progress - 0.43) / 0.57;
        bank -= sin(p * PI);
        x -= scale * 0.37 * (1 - p) ** 2;
        level += h * 0.94 * (1 - p) ** 3;
      } else {
        launch = -1;
        fly.classList.remove("airborne");
      }
    }
    paint.clearRect(0, 0, w, h);
    const vapor = paint.createLinearGradient(w * 0.12, 0, x, 0);
    vapor.addColorStop(0, "#ffffff00");
    vapor.addColorStop(1, "#fffffff2");
    paint.beginPath();
    paint.moveTo(w * 0.08, h * 1.02);
    paint.bezierCurveTo(w * 0.42, h * 0.94, x - scale * 0.53, level + scale * 0.33, x, level);
    paint.strokeStyle = vapor;
    paint.lineWidth = small ? 1 : 1.4;
    paint.stroke();

    plane(paint, {
      x, y: level, size: scale, yaw: 0.62 + dx * 0.073 + sin(t * 0.71) * 0.029,
      pitch: 0.14 - dy * 0.077 + 0.023 * cos(t) + bank * 0.38,
      roll: 0.058 + sin(t * 0.78) * 0.039 + dx * 0.081 - dy * 0.145 - bank * 0.245,
    });
  }

  function animate(now: number) {
    frame = 0;
    const delta = last === undefined ? 0 : Math.min((now - last) / 1000, 0.064);
    time += delta;
    last = now;
    const follow = 1 - Math.exp(-6 * delta);
    dx += (pointerX - dx) * follow;
    dy += (pointerY - dy) * follow;
    draw();
    frame = requestAnimationFrame(animate);
  }

  function sync() {
    cancelAnimationFrame(frame);
    toggle.setAttribute("aria-label", paused ? toggle.dataset.play! : toggle.dataset.pause!);
    const sleeping = paused || !visible || document.hidden || dialogs.some(dialog => dialog.open);
    hero.classList.toggle("still", sleeping);
    fly.hidden = paused;
    if (sleeping) return;
    last = undefined;
    frame = requestAnimationFrame(animate);
  }

  function resize() {
    const ratio = Math.min(window.devicePixelRatio, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    paint.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  }

  function pause(value: boolean) {
    paused = value;
    if (paused) {
      launch = -1;
      fly.classList.remove("airborne");
      draw();
    }
    sync();
  }

  toggle.addEventListener("click", () => pause(!paused));
  fly.addEventListener("click", () => {
    if (launch < 0) {
      launch = time;
      fly.classList.add("airborne");
    }
  });
  hero.addEventListener("pointermove", event => {
    if (event.pointerType === "touch") return;
    pointerX = (event.clientX / width - 0.5) * 2;
    pointerY = (event.clientY / height - 0.5) * 2;
  });
  hero.addEventListener("pointerleave", () => {pointerX = pointerY = 0;});
  reduced.addEventListener("change", () => pause(reduced.matches));
  document.addEventListener("visibilitychange", sync);
  dialogs.forEach(dialog => dialog.addEventListener("toggle", sync));
  new ResizeObserver(resize).observe(hero);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }).observe(hero);
  resize();
  sync();
}
