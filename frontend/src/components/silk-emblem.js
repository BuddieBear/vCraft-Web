import { internalHref, sitePaths } from "../site-paths.js";
import { asset } from "./ui.js";

const retailCatalog = sitePaths.catalog + "?mua=1";
const referenceLabel = "Xem mẫu lụa tham khảo";
const retailLabel = "Khám phá sản phẩm đang bán";
const sealText = "LÀNG LỤA NHA XÁ · THỦ CÔNG BÊN SÔNG HỒNG · 100% TƠ TẰM ·";
const svgNamespace = "http://www.w3.org/2000/svg";
let nextSealId = 0;
let nextShowcaseId = 0;

export const SILK_SHOWCASE_ITEMS = [
  {
    id: "brocade", name: "Lụa gấm hoa văn", craftTag: "Dệt hoa nổi",
    summary: "Hoa văn nổi lên từ cách đan sợi ngay trên khung cửi.",
    originNote: "Nhìn nghiêng để thấy đường nét hoa văn thay đổi theo ánh sáng.",
    image: "silk-brocade.webp", alt: "Cận cảnh tấm lụa gấm với hoa văn dệt nổi",
    href: sitePaths.catalog, ctaLabel: referenceLabel,
  },
  {
    id: "undyed", name: "Lụa tơ tằm mộc", craftTag: "Giữ màu tơ",
    summary: "Tấm lụa giữ sắc ngà và độ óng tự nhiên của tơ tằm.",
    originNote: "Bề mặt mộc để lộ đường sợi và độ bóng của từng nếp vải.",
    image: "silk-undyed.webp", alt: "Tấm lụa tơ tằm mộc màu ngà với những nếp rủ nhẹ",
    href: retailCatalog, ctaLabel: retailLabel,
  },
  {
    id: "indigo", name: "Khăn lụa nhuộm chàm", craftTag: "Nhuộm nhiều nước",
    summary: "Thợ nhuộm nhúng lụa qua nhiều nước chàm để tạo sắc xanh sâu.",
    originNote: "Nếp gấp của khăn làm hiện rõ những sắc độ chàm dưới ánh sáng.",
    image: "scarf-indigo.webp", alt: "Khăn lụa xanh chàm sâu với các nếp gấp mềm",
    href: retailCatalog, ctaLabel: retailLabel,
  },
  {
    id: "natural", name: "Lụa sắc nhuộm tự nhiên", craftTag: "Nhuộm từ nguyên liệu tự nhiên",
    summary: "Củ nâu, cánh kiến và lá cây cho lụa những sắc đỏ và nâu ấm.",
    originNote: "Mỗi mẻ nhuộm có thể lên sắc hơi khác, tùy nguyên liệu và cách nhuộm.",
    image: "silk-rose.webp", alt: "Tấm lụa màu hồng đỏ ấm minh họa sắc nhuộm tự nhiên",
    href: sitePaths.catalog, ctaLabel: referenceLabel,
  },
];

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgElement(tag, attributes = {}) {
  const node = document.createElementNS(svgNamespace, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function link(className, text, href) {
  const node = element("a", className, text);
  node.href = internalHref(href) ?? sitePaths.catalog;
  return node;
}

function sealArtwork() {
  const pathId = "silk-seal-ring-" + ++nextSealId;
  const svg = svgElement("svg", { viewBox: "0 0 160 160", width: "104", height: "104", "aria-hidden": "true" });
  const defs = svgElement("defs");
  defs.append(svgElement("path", { id: pathId, d: "M 80,80 m -58,0 a 58,58 0 1,1 116,0 a 58,58 0 1,1 -116,0" }));
  const orbit = svgElement("g", { class: "silk-seal-orbit" });
  const letters = svgElement("text", { "text-anchor": "middle", textLength: "350", lengthAdjust: "spacing" });
  const textPath = svgElement("textPath", { href: "#" + pathId, startOffset: "50%" });
  textPath.textContent = sealText;
  letters.append(textPath);
  orbit.append(
    svgElement("circle", { cx: "80", cy: "80", r: "75" }),
    svgElement("circle", { cx: "80", cy: "80", r: "48" }),
    letters,
  );
  const core = svgElement("g", { class: "silk-seal-core" });
  const monogram = svgElement("text", { x: "80", y: "113", "text-anchor": "middle" });
  monogram.textContent = "NX";
  core.append(
    svgElement("path", { d: "M43 72 61 62 99 62 117 72 99 84 61 84Z M57 72H103 M67 67H92 M67 77H92" }),
    svgElement("path", { d: "M109 88C97 103 83 96 73 91C63 86 54 90 48 95" }),
    monogram,
  );
  svg.append(defs, orbit, core);
  return svg;
}

export function createSilkSeal({ paused = false } = {}) {
  const aside = element("aside", "hero-heritage-seal");
  aside.setAttribute("aria-label", "Con dấu làng lụa Nha Xá");
  const toggle = element("button", "silk-seal-toggle");
  toggle.type = "button";
  const cue = element("span", "silk-seal-cue");
  cue.setAttribute("aria-hidden", "true");
  toggle.append(sealArtwork(), cue);
  const details = element("div", "hero-seal-copy");
  details.append(
    element("p", "hero-seal-title", "Di sản dệt thủ công"),
    element("p", "hero-seal-location", "Phường Duy Tân, Ninh Bình · truy xuất từng lô dệt"),
    link("hero-seal-link", "Theo dõi lô của tôi", sitePaths.journal),
  );
  aside.append(toggle, details);

  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let userPaused = Boolean(paused);
  const isPaused = () => userPaused || Boolean(reduced?.matches);
  function sync() {
    const stopped = isPaused();
    aside.dataset.paused = String(stopped);
    toggle.disabled = Boolean(reduced?.matches);
    toggle.setAttribute("aria-pressed", String(stopped));
    toggle.setAttribute("aria-label", reduced?.matches ? "Con dấu đang đứng yên theo tùy chọn giảm chuyển động"
      : (stopped ? "Tiếp tục" : "Tạm dừng") + " xoay con dấu làng lụa Nha Xá");
    cue.textContent = stopped ? "▶" : "Ⅱ";
  }
  function setPaused(next) {
    userPaused = Boolean(next);
    sync();
  }
  toggle.addEventListener("click", () => setPaused(!userPaused));
  reduced?.addEventListener?.("change", sync);
  sync();
  return { element: aside, setPaused, isPaused };
}

function materialImage(item, width, height) {
  const image = element("img");
  image.width = width;
  image.height = height;
  image.loading = "lazy";
  image.decoding = "async";
  image.alt = item.alt;
  image.src = asset(item.image);
  return image;
}

export function createSilkShowcase(items = SILK_SHOWCASE_ITEMS) {
  const section = element("section", "home-showcase section-shell");
  const heading = element("header", "section-heading home-showcase-heading");
  const titleBlock = element("div");
  const title = element("h2", "", "Dấu ấn chất liệu ");
  title.id = ++nextShowcaseId === 1 ? "home-showcase-title" : "home-showcase-title-" + nextShowcaseId;
  title.append(element("em", "", "Nha Xá"));
  section.setAttribute("aria-labelledby", title.id);
  titleBlock.append(title, element("p", "", "Xem vân dệt, sắc tơ và cách nhuộm của bốn dòng lụa Nha Xá."));
  heading.append(titleBlock, link("text-link", retailLabel, retailCatalog));
  section.append(heading);
  if (!items.length) return section;

  const layout = element("div", "silk-showcase-layout");
  const stage = element("div", "silk-showcase-stage");
  const choices = element("div", "silk-showcase-tabs");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", "Chọn chất liệu lụa");
  const status = element("p", "sr-only");
  status.setAttribute("role", "status");
  const entries = items.map((item, index) => {
    const panel = element("article", "silk-showcase-panel");
    panel.id = title.id + "-material-" + (index + 1);
    const name = element("h3", "", item.name);
    name.id = panel.id + "-title";
    panel.setAttribute("aria-labelledby", name.id);
    const frame = element("figure", "silk-showcase-mat");
    frame.append(materialImage(item, 640, 480));
    const copy = element("div", "silk-showcase-copy");
    copy.append(element("p", "silk-showcase-tag", item.craftTag), name,
      element("p", "silk-showcase-summary", item.summary),
      element("p", "silk-showcase-note", item.originNote),
      link("button button-outline silk-showcase-cta", item.ctaLabel, item.href));
    panel.append(frame, copy);

    const button = element("button", "silk-showcase-choice");
    button.type = "button";
    button.dataset.material = item.id;
    button.setAttribute("aria-controls", panel.id);
    const swatch = materialImage(item, 96, 72);
    swatch.setAttribute("aria-hidden", "true");
    const label = element("span", "silk-showcase-choice-copy");
    label.append(element("strong", "", item.name), element("span", "", item.craftTag));
    button.append(swatch, label);
    button.addEventListener("click", () => {
      if (active === index) return;
      select(index);
      status.textContent = `Đang xem ${item.name} — ${item.craftTag}.`;
    });
    stage.append(panel);
    choices.append(button);
    return { button, panel };
  });
  let active;
  function select(index) {
    active = index;
    entries.forEach(({ button, panel }, position) => {
      const selected = index === position;
      button.setAttribute("aria-pressed", String(selected));
      panel.dataset.active = String(selected);
      panel.setAttribute("aria-hidden", String(!selected));
      panel.inert = !selected;
    });
  }
  choices.addEventListener("keydown", event => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const currentIndex = entries.findIndex(({ button }) => button === event.target);
    if (currentIndex < 0) return;
    event.preventDefault();
    const nextIndex = (currentIndex + step + entries.length) % entries.length;
    select(nextIndex);
    status.textContent = `Đang xem ${items[nextIndex].name} — ${items[nextIndex].craftTag}.`;
    entries[nextIndex].button.focus();
  });
  select(0);
  layout.append(choices, stage);
  section.append(layout, status);
  return section;
}
