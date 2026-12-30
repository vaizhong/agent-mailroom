import { isLanguage, languageKey } from "../i18n/language";
import { initFlight } from "./flight";
import { initFilm } from "./film";
import { initConnect } from "./connect";

function initNavigation() {
  const header = document.querySelector<HTMLElement>(".mast")!;
  const picker = header.querySelector("select")!;
  picker.addEventListener("change", () => {
    const code = picker.value;
    if (!isLanguage(code)) return;
    localStorage.setItem(languageKey, code);
    location.assign("./" + code + ".html" + location.search + location.hash);
  });
  const menu = header.querySelector<HTMLButtonElement>(".menu")!;
  const links = header.querySelectorAll<HTMLAnchorElement>('nav a[href^="#"]');
  const sections = Array.from(links, link => document.querySelector<HTMLElement>(link.hash)!);

  function expand(open: boolean) {
    header.classList.toggle("expanded", open);
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? menu.dataset.close! : menu.dataset.open!);
  }

  function scroll() {
    header.classList.toggle("docked", window.scrollY > 24);
    sections.forEach((section, i) => {
      const rect = section.getBoundingClientRect();
      if (rect.top < 150 && rect.bottom > 150) links[i].setAttribute("aria-current", "location");
      else links[i].removeAttribute("aria-current");
    });
  }

  menu.addEventListener("click", event => {
    const open = !header.classList.contains("expanded");
    expand(open);
    if (open && event.detail === 0) links[0].focus();
  });
  document.addEventListener("click", event => {
    if (header.classList.contains("expanded") && !(event.target as Element).closest(".menu")) expand(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && header.classList.contains("expanded")) {
      expand(false);
      menu.focus();
    }
  });
  matchMedia("(max-width: 900px)").addEventListener("change", () => expand(false));
  window.addEventListener("scroll", scroll, { passive: true });
  scroll();
}

function initGallery() {
  const features = document.querySelectorAll<HTMLButtonElement>("[data-photo]");
  const screen = document.querySelector<HTMLButtonElement>(".screen")!;
  const capture = screen.querySelector("img")!;
  const mobile = screen.querySelector("source")!;
  const dialog = document.querySelector<HTMLDialogElement>(".zoom")!;
  const image = dialog.querySelector("img")!;

  features.forEach(button => button.addEventListener("click", () => {
    const id = button.dataset.photo!;
    const opening = button.getAttribute("aria-expanded") !== "true";
    features.forEach(el => {
      const active = opening && el === button;
      el.setAttribute("aria-expanded", String(active));
      document.getElementById(el.getAttribute("aria-controls")!)!.hidden = !active;
    });
    if (screen.dataset.display === id) return;
    screen.dataset.display = id;
    const path = "./assets/screens/" + document.documentElement.lang + "/" + id;
    mobile.srcset = path + "-mobile.png";
    capture.src = path + ".png";
    capture.alt = button.textContent!.trim();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      capture.animate([{opacity: 0.35, translate: "0 10px"}, {opacity: 1, translate: "0 0"}],
        { duration: 360, easing: "ease-out" });
    }
  }));

  screen.addEventListener("click", () => {
    image.src = capture.currentSrc;
    image.alt = capture.alt;
    dialog.showModal();
  });
}

function initPage() {
  document.querySelectorAll("dialog").forEach(dialog => {
    dialog.querySelector(".close")!.addEventListener("click", () => dialog.close());
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) dialog.close();
    });
  });
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      entry.target.classList.add("arrived");
      observer.unobserve(entry.target);
    }
  }, {threshold: 0.08});
  document.querySelectorAll(".reveal").forEach(element => observer.observe(element));
}

initPage();
initNavigation();
initGallery();
initFilm();
initConnect();
initFlight(document.querySelector<HTMLElement>(".hero")!);
