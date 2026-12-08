import { mountVillageFaqAndContact } from "../components/village-info.js";
import { homeContactId, homeFaqId } from "../site-paths.js";

export function renderAboutPage(container) {
  const hero = document.createElement("div");
  hero.className = "about-hero";

  const shell = document.createElement("div");
  shell.className = "section-shell";

  const eyebrow = document.createElement("p");
  eyebrow.className = "eyebrow";
  eyebrow.append(document.createElement("span"), document.createTextNode(" Làng lụa Nha Xá · Ninh Bình"));

  const title = document.createElement("h1");
  title.id = "about-title";
  title.className = "page-title";
  title.textContent = "Giới thiệu & Câu hỏi thường gặp";

  const lead = document.createElement("p");
  lead.className = "about-lead";
  lead.textContent =
    "Tìm hiểu di sản dệt lụa bên sông Hồng, thông tin liên hệ Ban quản lý làng nghề và giải đáp chi tiết về mua lẻ, đặt sỉ nhiều xưởng cũng như truy xuất tem QR.";

  shell.append(eyebrow, title, lead);
  hero.append(shell);
  container.append(hero);

  const mounted = mountVillageFaqAndContact(container, { showAboutIntro: true });

  if (location.hash === `#${homeFaqId}` || location.hash === `#${homeContactId}`) {
    const target = container.querySelector(location.hash);
    if (target) target.scrollIntoView();
  }

  return mounted;
}
