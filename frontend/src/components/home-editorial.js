import { sitePaths } from "../site-paths.js";
import { asset } from "./ui.js";

export const HERITAGE_METRICS = [
  { value: "700+ năm", description: "Nghề dệt lụa truyền thống bên sông Hồng" },
  { value: "5 công đoạn", description: "Từ ươm tơ đến nhuộm và cán láng" },
  { value: "Nhật ký lô & QR", description: "Tra lô công khai hoặc xem lô riêng theo quyền" },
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
  journal.textContent = "Xem nhật ký lô thực tế";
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
