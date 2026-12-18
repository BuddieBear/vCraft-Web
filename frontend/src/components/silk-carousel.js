import { referenceProductCard } from "./reference-product-card.js";
import { silkSummaries } from "../data/silk-summaries.js";

// Show one sample per workshop before showing its second sample.
function interleaveWorkshops(products) {
  const counts = new Map();
  const rounds = [];
  for (const product of products) {
    const round = counts.get(product.workshopName) ?? 0;
    (rounds[round] ??= []).push(product);
    counts.set(product.workshopName, round + 1);
  }
  return rounds.flat();
}

function silkCard(product, index) {
  const card = referenceProductCard(product);
  const summary = document.createElement("span");
  summary.className = "silk-summary";
  summary.id = "silk-summary-" + index;
  summary.textContent = product.description || silkSummaries[product.slug] || `${product.type} của ${product.workshopName}.`;
  card.querySelector(".reference-product-image").append(summary);
  card.querySelector("a").setAttribute("aria-describedby", summary.id);
  return card;
}

export function mountSilkCarousel(section, products) {
  const track = section.querySelector("#silk-track");
  const arrows = section.querySelector(".silk-arrows");
  const status = section.querySelector("[role=status]");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  track.append(...interleaveWorkshops(products).map(silkCard));
  let inView = false;
  let timer;
  let moving = false;

  function schedule() {
    clearTimeout(timer);
    if (!inView || document.hidden || reduced.matches || moving || arrows.hidden ||
        track.matches(":hover, :focus-within") || arrows.querySelector(":focus-visible")) return;
    timer = setTimeout(() => move(1), 5000);
  }

  function syncCards() {
    const visible = Number(getComputedStyle(track).getPropertyValue("--visible"));
    arrows.hidden = products.length <= visible;
    Array.from(track.children).forEach((card, index) => { card.inert = index >= visible; });
    schedule();
  }

  async function move(step, manual = false) {
    if (moving || arrows.hidden) return;
    moving = true;
    clearTimeout(timer);
    const forward = step === 1;
    if (!forward) track.prepend(track.lastElementChild);
    if (!reduced.matches) {
      const [first, second] = track.children;
      const distance = second.getBoundingClientRect().left - first.getBoundingClientRect().left;
      await track.animate([{ transform: "translateX(0)" }, { transform: `translateX(-${distance}px)` }], {
        duration: 520, easing: "cubic-bezier(.4, 0, .2, 1)", direction: forward ? "normal" : "reverse",
      }).finished;
    }
    if (forward) track.append(track.firstElementChild);
    moving = false;
    syncCards();
    if (manual) status.textContent = track.firstElementChild.querySelector(".reference-product-title").textContent;
  }

  for (const button of arrows.querySelectorAll("button")) {
    button.addEventListener("click", () => move(Number(button.dataset.step), true));
  }
  track.addEventListener("mouseenter", schedule);
  track.addEventListener("mouseleave", schedule);
  section.addEventListener("focusin", schedule);
  section.addEventListener("focusout", schedule);
  document.addEventListener("visibilitychange", schedule);
  reduced.addEventListener("change", schedule);
  new ResizeObserver(syncCards).observe(track);
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    schedule();
  }).observe(track);
}
