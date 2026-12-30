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
    summary: "Nhúng lụa nhiều lượt trong nước nhuộm từ củ nâu, lá bàng, cánh kiến hoặc chàm để lên màu đều.",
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

export const NATURAL_DYE_PALETTE = [
  {
    key: "cunau",
    name: "Củ nâu",
    tone: "Nâu đồng trầm",
    summary: "Nhuộm nhiều lượt bằng nước củ nâu giã nhỏ, giữ sắc ấm mộc mạc và bền màu theo thời gian.",
    note: "Thường dùng cho áo dài truyền thống, khăn choàng thu đông và dòng vải dệt thủ công.",
  },
  {
    key: "cham",
    name: "Lá chàm",
    tone: "Chàm sâu ven sông",
    summary: "Ủ và nhúng liên tiếp để sắc chàm ăn sâu vào từng sợi tơ tằm mà vẫn giữ độ mềm thoáng.",
    note: "Phù hợp cho khăn lụa, trang phục thường nhật và quà tặng mang nét trầm tĩnh.",
  },
  {
    key: "dau",
    name: "Vỏ cây dâu",
    tone: "Vàng tơ ấm",
    summary: "Lên tông vàng mật dịu nhẹ hài hòa với ánh óng tự nhiên của sợi kén tằm Nha Xá.",
    note: "Nổi bật dưới ánh sáng tự nhiên, dễ phối cùng phụ kiện gỗ, mây và gốm men ngà.",
  },
  {
    key: "sen",
    name: "Cánh sen",
    tone: "Hồng phai dịu",
    summary: "Cho sắc đỏ mận – hồng sen thanh nhã, tạo điểm nhấn mềm mại mà không gắt mắt.",
    note: "Được ưa chuộng ở các bộ sưu tập áo dài lễ hội và khăn lụa làm quà biếu.",
  },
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
  title.textContent = "Bảng sắc nhuộm tự nhiên Nha Xá";
  const subtitle = document.createElement("p");
  subtitle.textContent = "Chọn một sắc nhuộm bên dưới để xem nhanh nguồn gốc màu và gợi ý ứng dụng mặt vải.";
  intro.append(title, subtitle);
  heading.append(intro);

  const grid = document.createElement("div");
  grid.className = "dye-ledger-grid";
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "Chọn sắc nhuộm tự nhiên");

  const note = document.createElement("p");
  note.className = "dye-ledger-note";
  note.setAttribute("role", "status");
  const buttons = [];

  function selectDye(index) {
    const dye = palette[index];
    if (!dye) return;
    buttons.forEach((button, idx) => {
      button.setAttribute("aria-pressed", String(idx === index));
    });
    note.textContent = `${dye.name} (${dye.tone}): ${dye.note}`;
  }

  palette.forEach((dye, index) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "dye-swatch-card";
    card.setAttribute("aria-pressed", String(index === 0));

    const chip = document.createElement("span");
    chip.className = `dye-swatch-chip dye-swatch--${dye.key}`;
    chip.setAttribute("aria-hidden", "true");

    const name = document.createElement("strong");
    name.className = "dye-swatch-title";
    name.textContent = dye.name;

    const tone = document.createElement("span");
    tone.className = "dye-swatch-tone";
    tone.textContent = dye.tone;

    const desc = document.createElement("span");
    desc.className = "dye-swatch-desc";
    desc.textContent = dye.summary;

    card.append(chip, name, tone, desc);
    card.addEventListener("click", () => selectDye(index));
    buttons.push(card);
    grid.append(card);
  });

  selectDye(0);
  section.append(heading, grid, note);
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
    id: "era-13",
    period: "Thế kỷ XIII–XIV",
    label: "Tổ nghề Trần Khánh Dư",
    title: "Khởi nguồn nghề dệt bên tả ngạn sông Hồng",
    image: "hero-nha-xa.webp",
    alt: "Người thợ hong tấm lụa nâu đồng trong sân xưởng làng Nha Xá",
    summary: "Theo truyền tích làng nghề, Nhân Huệ Vương Trần Khánh Dư khi về vùng tả ngạn sông Hồng đã truyền dạy dân làng trồng dâu, nuôi tằm và dệt lụa, đặt nền móng cho hơn 700 năm giữ nghề ở Nha Xá.",
    highlights: ["Bãi dâu ven sông Hồng", "Đền Lảnh Giang", "Khung cửi gỗ truyền đời"],
    ctaLabel: "Gặp gỡ các xưởng giữ nghề",
    href: sitePaths.artisans,
  },
  {
    id: "era-17",
    period: "Thế kỷ XVII–XIX",
    label: "Nhuộm thảo mộc",
    title: "Bí quyết nhuộm củ nâu, cánh kiến và phơi lụa triền đê",
    image: "stage-nhuom-mau.webp",
    alt: "Tấm lụa đang được nhúng vào nước nhuộm tự nhiên trong xưởng",
    summary: "Nghệ nhân Nha Xá tận dụng nguồn nguyên liệu sẵn có quanh làng như củ nâu, lá chàm, cánh kiến, hoa hòe để nhuộm nhiều lượt rồi phơi đón gió triền đê sông Hồng, giữ sắc trầm ấm và bền màu.",
    highlights: ["Củ nâu · Lá chàm · Cánh kiến", "Nhuộm nhiều nước thủ công", "Sắc trầm ấm bền màu"],
    ctaLabel: "Khám phá mẫu lụa Nha Xá",
    href: sitePaths.catalog,
  },
  {
    id: "era-20",
    period: "Thế kỷ XX",
    label: "Hoa văn cổ Nha Xá",
    title: "Khung cửi hoa văn sen, chữ Thọ và lụa gấm Bắc Bộ",
    image: "silk-brocade.webp",
    alt: "Cận cảnh tấm lụa gấm với hoa văn dệt nổi truyền thống",
    summary: "Bên cạnh lụa trơn và đũi tơ tằm, các hộ dệt phát triển thêm lụa hoa, lụa gấm và satin tơ tằm mang họa tiết cổ điển như hoa sen, chữ Thọ, tứ quý, đáp ứng cả nhu cầu mặc lễ hội lẫn đặt dệt số lượng lớn.",
    highlights: ["Hoa sen · Chữ Thọ · Tứ quý", "Lụa gấm & satin tơ tằm", "Đơn đặt dệt truyền thống"],
    ctaLabel: "Đặt dệt theo yêu cầu riêng",
    href: sitePaths.wholesale,
  },
  {
    id: "era-now",
    period: "Hiện tại · vCraft",
    label: "Triển lãm số & QR",
    title: "Số hóa di sản làng nghề và truy xuất từng lô lụa",
    image: "nha-xa-weaver.webp",
    alt: "Người thợ nâng mép tấm lụa đỏ bên cửa sổ nhìn ra sông",
    summary: "Mỗi xưởng có không gian giới thiệu riêng trên vCraft, ghi chép nhật ký sản xuất 5 công đoạn theo từng lô và phát hành chứng thư xuất xứ số có dấu triện son tra cứu trực tiếp bằng mã QR.",
    highlights: ["Hồ sơ từng xưởng lụa", "Nhật ký 5 công đoạn", "Chứng thư xuất xứ mã QR"],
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
  subtitle.textContent = "Chọn từng chặng lịch sử để theo dõi hành trình từ khung cửi ven sông Hồng đến nền tảng truy xuất số.";
  intro.append(eyebrow, title, subtitle);

  const navControls = document.createElement("div");
  navControls.className = "timeline-nav-controls";
  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "button button-outline timeline-step-btn";
  prevBtn.textContent = "Chặng trước";
  prevBtn.setAttribute("aria-label", "Chặng lịch sử trước");
  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "button button-outline timeline-step-btn";
  nextBtn.textContent = "Chặng sau";
  nextBtn.setAttribute("aria-label", "Chặng lịch sử tiếp theo");
  navControls.append(prevBtn, nextBtn);
  heading.append(intro, navControls);

  const rail = document.createElement("div");
  rail.className = "timeline-rail";
  rail.setAttribute("role", "group");
  rail.setAttribute("aria-label", "Chọn giai đoạn lịch sử làng lụa Nha Xá");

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
