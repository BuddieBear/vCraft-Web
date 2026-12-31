import { sitePaths } from "../site-paths.js";
import { asset } from "./ui.js";

export const HERITAGE_METRICS = [
  { value: "700+ năm", description: "Nghề dệt lụa truyền thống bên sông Hồng" },
  { value: "5 công đoạn", description: "Từ ươm tơ đến nhuộm và cán láng" },
  { value: "Nhật ký lô & QR", description: "Theo dõi tiến độ từng lô đã đặt" },
  { value: "Lẻ & đặt sỉ", description: "Kết nối trực tiếp với các xưởng dệt Nha Xá" },
];

export const CRAFT_PROCESS_STAGES = [
  {
    step: "01", title: "Ươm tơ", image: "stage-uom-to.webp",
    alt: "Kéo sợi tơ từ kén tằm đã ngâm mềm",
    summary: "Chọn kén tằm rồi kéo tơ đều tay để giữ độ bền và ánh óng tự nhiên của sợi.",
  },
  {
    step: "02", title: "Mắc cửi", image: "stage-mac-cui.webp",
    alt: "Những hàng sợi tơ dọc căng trên khung cửi",
    summary: "Chăng các sợi dọc lên khung cửi với độ căng đều để mặt lụa dệt ra mịn và ít lỗi.",
  },
  {
    step: "03", title: "Dệt lụa", image: "weaving-detail.webp",
    alt: "Con thoi gỗ trên khung cửi đang dệt lụa",
    summary: "Đưa thoi đan sợi ngang qua sợi dọc, tạo mặt lụa trơn hoặc hoa văn theo kiểu dệt.",
  },
  {
    step: "04", title: "Nhuộm tự nhiên", image: "stage-nhuom-mau.webp",
    alt: "Tấm lụa đang được nhúng vào nước nhuộm",
    summary: "Nhúng lụa nhiều lượt trong nước nhuộm từ củ nâu, lá bàng, cánh kiến hoặc lá trầu không để lên màu đều.",
  },
  {
    step: "05", title: "Cán láng", image: "stage-can-lang.webp",
    alt: "Tấm lụa được đưa qua trục cán để hoàn thiện",
    summary: "Hong, hấp và cán để tấm lụa phẳng, mềm rủ. Xưởng có thể gắn tem để người mua tra nhật ký lô.",
  },
];

export function createHeritageStrip(metrics = HERITAGE_METRICS) {
  const section = document.createElement("section");
  section.className = "home-heritage section-shell";
  section.setAttribute("aria-label", "Dấu mốc làng nghề Nha Xá");
  section.dataset.reveal = "";
  const list = document.createElement("dl");
  list.className = "heritage-metrics";
  for (const { value, description } of metrics) {
    const group = document.createElement("div");
    const term = document.createElement("dt");
    const detail = document.createElement("dd");
    term.textContent = description;
    detail.textContent = value;
    group.append(term, detail);
    list.append(group);
  }
  section.append(list);
  return section;
}

export const HERITAGE_SOURCES = [
  { label: "Sở Du lịch Ninh Bình", href: "https://sodulich.ninhbinh.gov.vn/vi/du-lich-lang-nghe/nghe-det-lua-nha-xa-hon-lua-gan-nghin-nam-ben-bo-song-hong-2408.html" },
  { label: "VietnamPlus", href: "https://www.vietnamplus.vn/tu-khung-cui-truyen-thong-den-cong-nghe-moi-lua-nha-xa-doi-thay-giu-nghe-post1080101.vnp" },
  { label: "Báo Tin tức", href: "https://baotintuc.vn/nha-xa-hon-que-gui-trong-tung-vat-lua-post1400354.html" },
];

// The sources name the ingredients, not the colours they give; the swatches are illustrations.
export const NATURAL_DYE_PALETTE = [
  { key: "cunau", name: "Củ nâu" },
  { key: "labang", name: "Lá bàng" },
  { key: "cankien", name: "Cánh kiến" },
  { key: "trau", name: "Lá trầu không" },
];

export function createNaturalDyeStrip(palette = NATURAL_DYE_PALETTE) {
  const section = document.createElement("section");
  section.className = "home-dye-ledger section-shell";
  section.setAttribute("aria-labelledby", "home-dye-title");
  section.dataset.reveal = "";

  const heading = document.createElement("header");
  heading.className = "section-heading";
  const intro = document.createElement("div");
  const title = document.createElement("h2");
  title.id = "home-dye-title";
  title.textContent = "Nguyên liệu nhuộm tự nhiên Nha Xá";
  const subtitle = document.createElement("p");
  subtitle.textContent = "Bốn nguyên liệu tự nhiên dùng để nhuộm lụa ở Nha Xá. Màu các ô chỉ để minh họa, không phải màu vải thành phẩm.";
  intro.append(title, subtitle);
  heading.append(intro);

  const grid = document.createElement("ul");
  grid.className = "dye-ledger-grid";
  grid.setAttribute("role", "list");
  for (const dye of palette) {
    const card = document.createElement("li");
    card.className = "dye-swatch-card";
    const chip = document.createElement("span");
    chip.className = `dye-swatch-chip dye-swatch--${dye.key}`;
    chip.setAttribute("aria-hidden", "true");
    const name = document.createElement("strong");
    name.className = "dye-swatch-title";
    name.textContent = dye.name;
    card.append(chip, name);
    grid.append(card);
  }

  // One source line for the timeline above and this strip.
  const sources = document.createElement("p");
  sources.className = "heritage-sources";
  sources.append("Nguồn:");
  for (const { label, href } of HERITAGE_SOURCES) {
    const link = document.createElement("a");
    link.className = "text-link";
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = label + " ↗";
    sources.append(" ", link);
  }

  section.append(heading, grid, sources);
  return section;
}

export function createCraftProcess(stages = CRAFT_PROCESS_STAGES) {
  const section = document.createElement("section");
  section.className = "home-process section-shell";
  section.setAttribute("aria-labelledby", "home-process-title");
  section.dataset.reveal = "";

  const heading = document.createElement("header");
  heading.className = "section-heading";
  const intro = document.createElement("div");
  const title = document.createElement("h2");
  title.id = "home-process-title";
  const emphasis = document.createElement("em");
  emphasis.textContent = "tấm lụa Nha Xá";
  title.append("Năm công đoạn làm nên ", emphasis);
  const description = document.createElement("p");
  description.textContent = "Từ kén tằm đến tấm lụa hoàn thiện qua từng công đoạn.";
  intro.append(title, description);
  const journal = document.createElement("a");
  journal.className = "text-link";
  journal.href = sitePaths.journal;
  journal.textContent = "Xem nhật ký lô của tôi";
  heading.append(intro, journal);

  const list = document.createElement("ol");
  list.className = "craft-process-list";
  list.setAttribute("role", "list");
  for (const stage of stages) {
    const item = document.createElement("li");
    const media = document.createElement("figure");
    media.className = "craft-stage-media";
    const image = document.createElement("img");
    image.src = asset(stage.image);
    image.width = 480;
    image.height = 360;
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = stage.alt;
    media.append(image);

    const copy = document.createElement("div");
    copy.className = "craft-stage-copy";
    const number = document.createElement("span");
    number.className = "craft-stage-step";
    number.textContent = stage.step;
    const name = document.createElement("h3");
    name.textContent = stage.title;
    const summary = document.createElement("p");
    summary.textContent = stage.summary;
    copy.append(number, name, summary);
    item.append(media, copy);
    list.append(item);
  }
  section.append(heading, list);
  return section;
}

export const NHA_XA_TIMELINE_ERAS = [
  {
    id: "era-origin",
    period: "Cuối thế kỷ XIII – đầu thế kỷ XIV",
    label: "Danh tướng Trần Khánh Dư",
    title: "Khởi nguồn nghề dệt bên sông Hồng",
    image: "hero-nha-xa.webp",
    alt: "Người thợ hong tấm lụa nâu đồng trong sân xưởng làng Nha Xá",
    summary: "Theo tài liệu cổ và truyền thuyết dân gian, làng có từ cuối thế kỷ XIII – đầu thế kỷ XIV, gắn với danh tướng Trần Khánh Dư, người dạy dân ươm cá bột, ươm tơ, dệt lụa. Nghề đã có hơn 700 năm.",
    highlights: ["Bên sông Hồng", "Ươm cá bột · Ươm tơ · Dệt lụa", "Hơn 700 năm"],
    ctaLabel: "Gặp gỡ các xưởng giữ nghề",
    href: sitePaths.artisans,
  },
  {
    id: "era-dye",
    period: "Nghề truyền thống",
    label: "Nhuộm tự nhiên",
    title: "Nhuộm lụa bằng củ nâu, cánh kiến và lá cây",
    image: "stage-nhuom-mau.webp",
    alt: "Tấm lụa đang được nhúng vào nước nhuộm trong xưởng",
    summary: "Người làm lụa Nha Xá nhuộm bằng nguyên liệu tự nhiên như củ nâu, cánh kiến, lá bàng và lá trầu không. Khâu nhuộm cần người thợ có kinh nghiệm lâu năm.",
    highlights: ["Củ nâu · Cánh kiến", "Lá bàng · Lá trầu không", "Kinh nghiệm người thợ"],
    ctaLabel: "Khám phá mẫu lụa Nha Xá",
    href: sitePaths.catalog,
  },
  {
    id: "era-range",
    period: "Khi thị trường mở rộng",
    label: "Thêm dòng sản phẩm",
    title: "Mẫu hoa văn mới và khung dệt hiện đại",
    image: "silk-brocade.webp",
    alt: "Cận cảnh tấm lụa có hoa văn dệt nổi",
    summary: "Bên cạnh lụa trơn, làng nghề làm thêm lụa hoa, đũi, tơ se, lanh với các mẫu hoa văn mới, kết hợp tay nghề thủ công với khung dệt hiện đại.",
    highlights: ["Lụa hoa · Đũi", "Tơ se · Lanh", "Khung dệt hiện đại"],
    ctaLabel: "Đặt dệt theo yêu cầu riêng",
    href: sitePaths.wholesale,
  },
  {
    id: "era-2021",
    period: "2021",
    label: "Di sản quốc gia",
    title: "Di sản văn hóa phi vật thể quốc gia",
    image: "weaving-detail.webp",
    alt: "Con thoi gỗ trên khung cửi đang dệt lụa",
    summary: "Năm 2021, nghề dệt lụa Nha Xá được Bộ Văn hóa, Thể thao và Du lịch công nhận là di sản văn hóa phi vật thể quốc gia.",
    highlights: ["Năm 2021", "Bộ Văn hóa, Thể thao và Du lịch"],
    ctaLabel: "Xem bản đồ làng nghề",
    href: sitePaths.map,
  },
  {
    id: "era-now",
    period: "Hiện tại · vCraft",
    label: "Triển lãm số & QR",
    title: "Giới thiệu xưởng và tra nhật ký từng lô lụa",
    image: "nha-xa-weaver.webp",
    alt: "Người thợ nâng mép tấm lụa đỏ bên cửa sổ nhìn ra sông",
    summary: "Mỗi xưởng có trang giới thiệu trên vCraft và ghi nhật ký sản xuất theo từng công đoạn cho mỗi lô. Trang công khai của lô mở được bằng mã QR, kèm chứng thư xuất xứ số lập từ nhật ký xưởng ghi.",
    highlights: ["Hồ sơ từng xưởng lụa", "Nhật ký theo công đoạn", "Mã QR từng lô"],
    ctaLabel: "Xem nhật ký lô sản xuất",
    href: sitePaths.journal,
  },
];

let nextTimelineId = 0;

export function createHeritageTimeline(eras = NHA_XA_TIMELINE_ERAS) {
  const section = document.createElement("section");
  section.className = "home-timeline section-shell";
  const titleId = ++nextTimelineId === 1 ? "home-timeline-title" : "home-timeline-title-" + nextTimelineId;
  section.setAttribute("aria-labelledby", titleId);
  section.dataset.reveal = "";

  const heading = document.createElement("header");
  heading.className = "section-heading home-timeline-heading";
  const intro = document.createElement("div");
  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  const bar = document.createElement("span");
  eyebrow.append(bar, "Di sản hơn 700 năm");
  const title = document.createElement("h2");
  title.id = titleId;
  const emphasis = document.createElement("em");
  emphasis.textContent = "Làng lụa Nha Xá";
  title.append("Dòng thời gian ", emphasis);
  const subtitle = document.createElement("p");
  subtitle.textContent = "Chọn từng chặng để xem câu chuyện từ khung cửi bên sông Hồng đến nhật ký lô trên vCraft.";
  intro.append(eyebrow, title, subtitle);

  const navControls = document.createElement("div");
  navControls.className = "timeline-nav-controls";
  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "button button-outline timeline-step-btn";
  prevBtn.textContent = "Chặng trước";
  prevBtn.setAttribute("aria-label", "Chặng trước");
  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "button button-outline timeline-step-btn";
  nextBtn.textContent = "Chặng sau";
  nextBtn.setAttribute("aria-label", "Chặng tiếp theo");
  navControls.append(prevBtn, nextBtn);
  heading.append(intro, navControls);

  const rail = document.createElement("div");
  rail.className = "timeline-rail";
  rail.setAttribute("role", "group");
  rail.setAttribute("aria-label", "Chọn chặng trong câu chuyện làng lụa Nha Xá");

  const stage = document.createElement("article");
  stage.className = "timeline-stage";
  const media = document.createElement("figure");
  media.className = "timeline-media";
  const image = document.createElement("img");
  image.width = 640;
  image.height = 400;
  image.loading = "lazy";
  image.decoding = "async";
  media.append(image);

  const copy = document.createElement("div");
  copy.className = "timeline-copy";
  const periodPill = document.createElement("p");
  periodPill.className = "timeline-period-pill";
  const stageTitle = document.createElement("h3");
  const summary = document.createElement("p");
  summary.className = "timeline-summary";
  const tags = document.createElement("ul");
  tags.className = "timeline-tags";
  tags.setAttribute("role", "list");
  const cta = document.createElement("a");
  cta.className = "button button-outline timeline-cta";
  copy.append(periodPill, stageTitle, summary, tags, cta);
  stage.append(media, copy);

  const live = document.createElement("p");
  live.className = "sr-only";
  live.setAttribute("role", "status");

  const buttons = [];
  let activeIndex = 0;

  function selectEra(index, announce = false) {
    if (!eras.length) return;
    const normalized = ((index % eras.length) + eras.length) % eras.length;
    const era = eras[normalized];
    activeIndex = normalized;
    buttons.forEach((btn, idx) => {
      btn.setAttribute("aria-pressed", String(idx === normalized));
    });
    image.src = asset(era.image);
    image.alt = era.alt;
    periodPill.textContent = `${era.period} · ${era.label}`;
    stageTitle.textContent = era.title;
    summary.textContent = era.summary;
    const tagNodes = (era.highlights ?? []).map(text => {
      const li = document.createElement("li");
      li.textContent = text;
      return li;
    });
    tags.replaceChildren(...tagNodes);
    cta.textContent = era.ctaLabel;
    cta.href = era.href;
    if (announce) {
      live.textContent = `Đang xem ${era.period}: ${era.title}.`;
    }
  }

  eras.forEach((era, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "timeline-era-btn";
    button.dataset.era = era.id;
    button.setAttribute("aria-pressed", String(index === 0));
    const step = document.createElement("span");
    step.className = "timeline-era-step";
    step.textContent = String(index + 1).padStart(2, "0");
    const period = document.createElement("strong");
    period.className = "timeline-era-period";
    period.textContent = era.period;
    const label = document.createElement("span");
    label.className = "timeline-era-label";
    label.textContent = era.label;
    button.append(step, period, label);
    button.addEventListener("click", () => selectEra(index, true));
    buttons.push(button);
    rail.append(button);
  });

  rail.addEventListener("keydown", event => {
    const delta = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1
      : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    const current = buttons.indexOf(event.target);
    if (current < 0) return;
    event.preventDefault();
    const next = ((current + delta) + buttons.length) % buttons.length;
    selectEra(next, true);
    buttons[next].focus();
  });

  prevBtn.addEventListener("click", () => selectEra(activeIndex - 1, true));
  nextBtn.addEventListener("click", () => selectEra(activeIndex + 1, true));

  if (eras.length) selectEra(0, false);
  section.append(heading, rail, stage, live);
  return section;
}
