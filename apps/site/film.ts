const stepSeconds = 6;

export function initFilm() {
  const film = document.querySelector<HTMLElement>(".film")!;
  const projection = film.parentElement!;
  const theater = document.querySelector<HTMLDialogElement>(".theater")!;
  const scenes = film.querySelectorAll<HTMLElement>(".scene");
  const chapters = film.querySelectorAll<HTMLButtonElement>("[data-chapter]");
  const clock = film.querySelector("time.elapsed")!;
  const scrubber = film.querySelector("input")!;
  const playback = film.querySelector<HTMLButtonElement>(".playback")!;
  const icon = playback.querySelector("use")!;
  const enlarge = film.querySelector<HTMLButtonElement>(".enlarge")!;
  const duration = scenes.length * stepSeconds;
  let at = 0;
  let chapter = 0;
  let last: number | undefined;
  let frame = 0;

  function seek(seconds: number) {
    at = Math.min(duration, seconds);
    const next = Math.min(scenes.length - 1, Math.floor(at / stepSeconds));
    if (next !== chapter) {
      scenes[chapter].hidden = true;
      chapters[chapter].setAttribute("aria-pressed", "false");
      scenes[next].hidden = false;
      chapters[next].setAttribute("aria-pressed", "true");
      chapter = next;
    }
    const time = "00:" + String(Math.floor(at)).padStart(2, "0");
    if (clock.textContent !== time) clock.textContent = time;
    scrubber.valueAsNumber = at;
    scrubber.style.setProperty("--played", (100 * at) / duration + "%");
  }

  function tick(now: number) {
    if (last !== undefined) seek(at + (now - last) / 1000);
    last = now;
    if (at === duration) play(false);
    else frame = requestAnimationFrame(tick);
  }

  function play(running: boolean) {
    cancelAnimationFrame(frame);
    frame = 0;
    if (running) {
      if (at === duration) seek(0);
      last = undefined;
      frame = requestAnimationFrame(tick);
    }
    icon.setAttribute("href", running ? "#pause" : at === duration ? "#loop" : "#play");
    playback.setAttribute("aria-label", running ? playback.dataset.pause! : at === duration ? playback.dataset.replay! : playback.dataset.play!);
  }

  // Move the same player to the dialog so the chapter and playhead survive resizing.
  function expand() {
    projection.style.height = projection.offsetHeight + "px";
    theater.appendChild(film);
    enlarge.hidden = true;
    theater.showModal();
  }
  theater.addEventListener("close", () => {
    play(false);
    projection.appendChild(film);
    projection.style.removeProperty("height");
    enlarge.hidden = false;
  });
  document.querySelector("[data-watch]")!.addEventListener("click", () => {
    seek(0);
    expand();
    play(true);
  });
  enlarge.addEventListener("click", expand);
  chapters.forEach((button, i) => button.addEventListener("click", () => {
    seek(i * stepSeconds);
    play(false);
  }));
  playback.addEventListener("click", () => play(!frame));
  scrubber.addEventListener("input", () => {
    seek(scrubber.valueAsNumber);
    play(false);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) play(false);
  });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && !theater.open) play(false);
  }).observe(projection);
}
