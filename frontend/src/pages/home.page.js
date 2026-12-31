import { formatDateVN } from "../data/formatters.js";
import { asset, icon } from "../components/ui.js";
import { mediaUrl, request } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";
import { mountVillageFaqAndContact } from "../components/village-info.js";
import { homeContactId, homeFaqId, homeMapId, newsArticlePath, sitePaths } from "../site-paths.js";
import { createSilkSeal, createSilkShowcase } from "../components/silk-emblem.js";
import { createCraftProcess, createHeritageStrip, createHeritageTimeline, createNaturalDyeStrip } from "../components/home-editorial.js";
import { mountScrollReveal } from "../components/scroll-reveal.js";
import { mountSilkCarousel } from "../components/silk-carousel.js";

const collections = [
  { type: "Vải lụa satin", label: "Lụa satin", image: "silk-rose.webp" },
  { type: "Khăn lụa", label: "Khăn lụa", image: "scarf-indigo.webp" },
  { type: "Vải lụa hoa", label: "Lụa hoa", image: "silk-brocade.webp" },
  { type: "Vải lụa tơ tằm", label: "Lụa tơ tằm", image: "silk-moss.webp" },
];

const stories = [
  {
    image: "hero-loom", alt: "Người thợ đưa con thoi qua những sợi tơ trên khung cửi gỗ",
    title: "Lụa Nha Xá", subtitle: "bên sông Hồng",
    intro: "Khám phá những tấm lụa tơ tằm và câu chuyện của các gia đình giữ nghề dệt ở Nha Xá.",
    action: "Xem mẫu lụa", href: sitePaths.catalog,
  },
  {
    image: "hero-nha-xa", alt: "Người thợ hong tấm lụa màu nâu đồng trong sân xưởng",
    title: "Sắc lụa", subtitle: "từ tay người thợ",
    intro: "Ghé thăm các xưởng dệt trong làng, tìm hiểu dòng lụa riêng và lịch tham quan của từng nhà.",
    action: "Gặp gỡ các xưởng", href: sitePaths.artisans,
  },
  {
    image: "nha-xa-weaver", alt: "Người thợ nâng mép tấm lụa đỏ bên cửa sổ nhìn ra sông",
    title: "Từ sợi tơ", subtitle: "đến tấm lụa",
    intro: "Theo dấu một lô lụa qua từng công đoạn, từ lúc ươm tơ cho đến khi người thợ cán láng mặt vải.",
    action: "Xem nhật ký lô", href: sitePaths.journal,
  },
];

function renderStory(story, index) {
  const wide = story.image === "nha-xa-weaver";
  return `
    <div class="hero-slide" ${index ? "inert" : ""}>
      <img class="hero-photo ${wide ? "panorama" : ""}" src="${asset(story.image + ".webp")}"
        srcset="${asset(story.image + "-small.webp")} ${wide ? 720 : 640}w, ${asset(story.image + ".webp")} ${wide ? 1600 : 1280}w"
        sizes="${wide ? "100vw" : "(max-width: 760px) 100vw, 80vw"}" alt="${story.alt}"
        width="${wide ? 1600 : 1280}" height="${wide ? 900 : 960}" decoding="async"
        fetchpriority="${index ? "low" : "high"}">
      <div class="hero-copy section-shell">
        <p class="eyebrow"><span></span>Làng dệt Nha Xá, Ninh Bình</p>
        <${index ? "h2" : "h1"} id="${index ? "story-" + index : "hero-title"}" class="hero-slide-title">${story.title} <em>${story.subtitle}</em></${index ? "h2" : "h1"}>
        <p class="hero-intro">${story.intro}</p>
        <div class="hero-actions">
          <a class="button button-primary" href="${story.href}">${story.action} ${icon("arrow")}</a>
          <a class="button button-outline" href="${sitePaths.wholesale}">Yêu cầu báo giá</a>
        </div>
      </div>
    </div>`;
}

export function renderHeroSlides() {
  return stories.map(renderStory).join("");
}

export function renderHome(container) {
  container.innerHTML = `
    <div class="hero" role="region" aria-label="Câu chuyện làng lụa" aria-roledescription="Trình chiếu">
      ${renderHeroSlides()}
      <div class="hero-controls section-shell">
        <div class="hero-position">
          <span aria-hidden="true" data-index>01</span>
          <span aria-hidden="true" class="hero-total">/ ${String(stories.length).padStart(2, "0")}</span>
          <a class="hero-map-link" href="#${homeMapId}">${icon("pin")} Bản đồ làng nghề</a>
        </div>
        <span class="sr-only" aria-live="polite"></span>
        <div class="hero-arrows">
          <button type="button" data-hero-pause aria-pressed="false" aria-label="Tạm dừng trình chiếu">Tạm dừng</button>
          <button type="button" data-step="-1" aria-label="Câu chuyện trước">${icon("arrow")}</button>
          <button type="button" data-step="1" aria-label="Câu chuyện tiếp theo">${icon("arrow")}</button>
        </div>
      </div>
    </div>
    <nav class="hero-index section-shell" aria-labelledby="explore-title">
      <h2 id="explore-title">Các dòng lụa Nha Xá</h2>
      ${collections.map(({ type, label, image }) => `
        <a href="${sitePaths.catalog}?${new URLSearchParams({ loai: type })}">
          <img src="${asset(image)}" alt="" decoding="async">
          <strong>${label}</strong>${icon("upRight")}
        </a>`).join("")}
    </nav>

    <section class="home-story" aria-labelledby="home-story-title">
      <div class="home-story-grid section-shell">
        <figure>
          <img src="${asset("artisan-van.webp")}" width="414" height="414" loading="lazy" alt="Minh họa người thợ giữa những guồng tơ trong xưởng">
          <img src="${asset("weaving-detail.webp")}" width="414" height="414" loading="lazy" alt="Con thoi gỗ trên khung cửi">
        </figure>
        <div class="home-story-copy">
          <p class="eyebrow"><span></span>Câu chuyện làng nghề</p>
          <h2 id="home-story-title">Người giữ nghề <em>dệt lụa</em></h2>
          <p>Bên bờ sông Hồng, các gia đình ở Nha Xá truyền nghề dệt qua nhiều thế hệ. Từ cách mắc sợi trên khung cửi đến cách nhuộm bằng củ nâu, lá bàng, mỗi nhà đều có bí quyết riêng.</p>
          <div class="story-links">
            <a class="button button-primary" href="${sitePaths.artisans}">Ghé thăm các xưởng ${icon("arrow")}</a>
            <a class="text-link" href="${sitePaths.journal}">Xem nhật ký sản xuất ${icon("arrow")}</a>
          </div>
        </div>
      </div>
    </section>

    <section class="home-featured section-shell" aria-labelledby="home-silk-title" hidden>
      <div class="section-heading">
        <div><p class="eyebrow"><span></span>Bộ sưu tập</p><h2 id="home-silk-title">Mẫu lụa từ các xưởng</h2></div>
        <a class="text-link" href="${sitePaths.catalog}">Xem tất cả mẫu lụa ${icon("arrow")}</a>
      </div>
      <div class="silk-carousel">
        <div class="silk-arrows" hidden>
          <button type="button" data-step="-1" aria-controls="silk-track" aria-label="Mẫu lụa trước">${icon("left")}</button>
          <button type="button" data-step="1" aria-controls="silk-track" aria-label="Mẫu lụa tiếp theo">${icon("right")}</button>
        </div>
        <div class="silk-viewport"><div id="silk-track"></div></div>
      </div>
      <span class="sr-only" role="status"></span>
    </section>

    <section class="home-order" aria-labelledby="home-order-title">
      <div class="section-shell">
        <div>
          <h2 id="home-order-title">Đặt dệt theo yêu cầu</h2>
          <p>Chọn mẫu lụa, số lượng và ngày cần hàng để nhận báo giá từ các xưởng Nha Xá.</p>
          <a class="button button-primary" href="${sitePaths.wholesale}">Yêu cầu báo giá ${icon("arrow")}</a>
        </div>
        <img src="${asset("gift-gold.webp")}" alt="Lụa màu vàng mật ong trong hộp quà" loading="lazy">
      </div>
    </section>

    <section class="home-news section-shell" aria-labelledby="home-news-title" hidden>
      <div class="section-heading">
        <h2 id="home-news-title">Tin cộng đồng</h2>
        <a class="text-link" href="${sitePaths.news}">Xem bảng tin ${icon("arrow")}</a>
      </div>
      <ul></ul>
    </section>

    <section id="${homeMapId}" class="home-map section-shell" aria-labelledby="home-map-title">
      <h2 id="home-map-title" class="page-title">Bản đồ làng nghề</h2>
      <p role="status" data-map-placeholder>Đang tải bản đồ khi bạn cuộn tới đây…</p>
    </section>
    <div class="home-village-info"></div>`;

  const heritage = createHeritageStrip();
  heritage.prepend(createSilkSeal().element);
  container.querySelector(".home-story").after(heritage, createHeritageTimeline(), createNaturalDyeStrip());
  const showcase = createSilkShowcase();
  showcase.dataset.reveal = "";
  container.querySelector(".home-order").after(showcase, createCraftProcess());
  mountVillageFaqAndContact(container.querySelector(".home-village-info"), { showCraftSteps: false });
  mountScrollReveal(container);
  mountStories(container);
  revealSections(container);

  const mapSection = container.querySelector("#" + homeMapId);
  loadHomeMap(mapSection);
  const villageAnchor = [homeFaqId, homeContactId].find(id => location.hash === "#" + id);
  if (villageAnchor) container.querySelector("#" + villageAnchor)?.scrollIntoView({ behavior: "instant" });

  // Keep the map in view when a section above the anchor finishes loading.
  function showSection(section) {
    const top = mapSection.getBoundingClientRect().top;
    const pinMap = location.hash === "#" + homeMapId && top >= 0 && top < innerHeight;
    section.hidden = false;
    if (pinMap) mapSection.scrollIntoView({ behavior: "instant" });
  }

  const featured = container.querySelector(".home-featured");
  request("/artisans/reference/products").then(({ data }) => {
    if (!data.length) return;
    mountSilkCarousel(featured, data);
    showSection(featured);
  }).catch(() => { /* The full catalog handles loading errors and retries. */ });

  request("/news?limit=3").then(({ data }) => {
    if (!data.length) return;
    const news = container.querySelector(".home-news");
    const list = news.querySelector("ul");
    for (const { title, slug, publishedAt, thumbnailUrl } of data) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = newsArticlePath(slug);
      const src = mediaUrl(thumbnailUrl);
      if (src) {
        const cover = document.createElement("img");
        applyResponsiveImage(cover, src, "(max-width: 760px) 100vw, 420px");
        cover.width = 600;
        cover.height = 334;
        cover.decoding = "async";
        cover.alt = "";
        cover.loading = "lazy";
        cover.referrerPolicy = "no-referrer";
        cover.addEventListener("error", () => cover.remove());
        link.append(cover);
      }
      const time = document.createElement("time");
      time.dateTime = publishedAt;
      time.textContent = formatDateVN(publishedAt);
      const heading = document.createElement("h3");
      heading.textContent = title;
      link.append(time, heading);
      item.append(link);
      list.append(item);
    }
    showSection(news);
  }).catch(() => { /* The full news page handles loading errors. */ });
}

function mountStories(container) {
  const hero = container.querySelector(".hero");
  const slides = hero.querySelectorAll(".hero-slide");
  const announcement = hero.querySelector("[aria-live]");
  let current = 0;
  let inView = true;
  let manualPaused = false;
  const pauseBtn = hero.querySelector("[data-hero-pause]");

  function advance(step, manual) {
    slides[current].inert = true;
    current = (current + step + slides.length) % slides.length;
    slides[current].inert = false;
    const title = slides[current].querySelector(".hero-slide-title, h1");
    container.setAttribute("aria-labelledby", title.id);
    hero.querySelector("[data-index]").textContent = String(current + 1).padStart(2, "0");
    announcement.textContent = manual ? title.textContent : "";
  }

  function syncPlayback() {
    hero.classList.toggle("is-paused", manualPaused || document.hidden || !inView);
  }

  if (pauseBtn) {
    pauseBtn.addEventListener("click", () => {
      manualPaused = !manualPaused;
      pauseBtn.setAttribute("aria-pressed", String(manualPaused));
      pauseBtn.textContent = manualPaused ? "Tiếp tục" : "Tạm dừng";
      pauseBtn.setAttribute("aria-label", manualPaused ? "Tiếp tục trình chiếu" : "Tạm dừng trình chiếu");
      syncPlayback();
    });
  }

  hero.addEventListener("animationend", event => {
    if (event.animationName === "story-zoom" && slides[current].contains(event.target)) advance(1, false);
  });
  for (const button of hero.querySelectorAll("[data-step]")) {
    button.addEventListener("click", () => advance(Number(button.dataset.step), true));
  }
  document.addEventListener("visibilitychange", syncPlayback);
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      syncPlayback();
    });
    observer.observe(hero);
  }
  syncPlayback();
}

function revealSections(container) {
  if (!("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("in-view");
      observer.unobserve(entry.target);
    }
  });
  for (const item of container.querySelectorAll(".hero-index a, .home-featured, .home-story-grid > *, .home-order, .home-news")) {
    observer.observe(item);
  }
}

function loadHomeMap(section) {
  async function start() {
    try {
      const { mountArtisanMap } = await import("./artisan-map.page.js");
      mountArtisanMap(section, { embedded: true });
    } catch {
      const status = section.querySelector("[role=status]");
      status.removeAttribute("data-map-placeholder");
      status.textContent = "Chưa tải được bản đồ.";
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = sitePaths.map;
      link.textContent = "Mở trang bản đồ";
      section.append(link);
    }
    if (location.hash === "#" + homeMapId) section.scrollIntoView({ behavior: "instant" });
  }
  if (location.hash === "#" + homeMapId || [homeFaqId, homeContactId].some(id => location.hash === "#" + id) || !("IntersectionObserver" in window)) {
    start();
    return;
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    start();
  }, { rootMargin: "480px 0px" });
  observer.observe(section);
}
