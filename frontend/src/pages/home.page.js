import { asset, icon } from "../components/ui.js";
import { request } from "../api/http.js";
import { homeMapId, newsArticlePath, sitePaths } from "../site-paths.js";
import { referenceProductCard } from "../components/reference-product-card.js";

const stories = [
  {
    image: "hero-loom", alt: "Người thợ đưa con thoi qua những sợi tơ trên khung cửi gỗ",
    title: "Lụa Nha Xá", subtitle: "bên sông Hồng",
    intro: "Khám phá những tấm lụa tơ tằm và câu chuyện của các gia đình giữ nghề dệt ở Nha Xá.",
    action: "Khám phá sản phẩm", href: sitePaths.catalog,
  },
  {
    image: "hero-nha-xa", alt: "Người thợ hong tấm lụa màu nâu đồng trong sân xưởng",
    title: "Sắc lụa", subtitle: "từ tay người thợ",
    intro: "Ghé thăm các xưởng dệt trong làng, tìm hiểu dòng lụa riêng và giờ đón khách của từng nhà.",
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
        fetchpriority="${index ? "low" : "high"}">
      <div class="hero-copy section-shell">
        <p class="eyebrow"><span></span>Nha Xá · Ninh Bình</p>
        <h1 id="${index ? "story-" + index : "hero-title"}">${story.title} <em>${story.subtitle}</em></h1>
        <p class="hero-intro">${story.intro}</p>
        <div class="hero-actions">
          <a class="button button-primary" href="${story.href}">${story.action} ${icon("arrow")}</a>
          <a class="button button-outline" href="#${homeMapId}">${icon("pin")} Bản đồ làng nghề</a>
        </div>
      </div>
    </div>`;
}

export function renderHome(container) {
  container.innerHTML = `
    <div class="hero" role="region" aria-label="Câu chuyện làng lụa" aria-roledescription="Trình chiếu">
      ${stories.map(renderStory).join("")}
      <div class="hero-controls section-shell">
        <div class="hero-position">
          <span data-index aria-hidden="true">01</span>
          <span class="hero-track" aria-hidden="true">${stories.map((_, i) => `<i class="${i === 0 ? "active" : ""}"></i>`).join("")}</span>
          <span class="hero-total" aria-hidden="true">0${stories.length}</span>
          <button type="button" class="hero-playback" aria-label="Tạm dừng trình chiếu">${icon("pause")}</button>
        </div>
        <span class="sr-only" aria-live="polite"></span>
        <div class="hero-arrows">
          <button type="button" data-step="-1" aria-label="Câu chuyện trước">${icon("arrow")}</button>
          <button type="button" data-step="1" aria-label="Câu chuyện tiếp theo">${icon("arrow")}</button>
        </div>
      </div>
    </div>
    <nav class="hero-index section-shell" aria-labelledby="explore-title">
      <h2 id="explore-title">Khám phá làng nghề</h2>
      <a href="${sitePaths.catalog}"><img src="${asset("silk-rose.webp")}" alt=""><strong>Bộ sưu tập lụa</strong>${icon("upRight")}</a>
      <a href="${sitePaths.artisans}"><img src="${asset("artisan-van.webp")}" alt=""><strong>Người giữ nghề</strong>${icon("upRight")}</a>
      <a href="${sitePaths.journal}"><img src="${asset("stage-uom-to.webp")}" alt=""><strong>Nhật ký sản xuất</strong>${icon("upRight")}</a>
    </nav>

    <section class="home-featured section-shell" aria-labelledby="home-silk-title" hidden>
      <div class="section-heading">
        <div><h2 id="home-silk-title">Mẫu lụa từ các xưởng</h2><p>Có vải dệt, khăn và áo dài từ các cơ sở Nha Xá.</p></div>
        <a class="text-link" href="${sitePaths.catalog}">Xem tất cả mẫu lụa ${icon("arrow")}</a>
      </div>
      <div class="reference-grid"></div>
    </section>

    <section class="home-story" aria-labelledby="home-story-title">
      <div class="home-story-grid section-shell">
        <figure>
          <img src="${asset("weaving-detail.webp")}" width="414" height="414" loading="lazy" decoding="async" alt="Con thoi gỗ trên khung cửi với những sợi lụa màu nâu đỏ">
          <figcaption>Minh họa khung cửi và con thoi</figcaption>
        </figure>
        <div class="home-story-copy">
          <p class="eyebrow"><span></span> Nha Xá · Ninh Bình</p>
          <h2 id="home-story-title">Làng lụa bên <em>sông Hồng.</em></h2>
          <p>Nằm ở phường Duy Tân, Nha Xá lưu giữ nghề dệt lụa qua nhiều thế hệ. Vân dệt và những sắc nhuộm từ củ nâu, lá bàng tạo nên vẻ riêng của lụa làng.</p>
          <a class="text-link" href="https://sodulich.ninhbinh.gov.vn/vi/du-lich-lang-nghe/nghe-det-lua-nha-xa-hon-lua-gan-nghin-nam-ben-bo-song-hong-2408.html">Đọc về nghề dệt Nha Xá ${icon("upRight")}</a>
        </div>
      </div>
    </section>

    <section id="${homeMapId}" class="home-map section-shell" aria-labelledby="home-map-title">
      <h2 id="home-map-title" class="page-title">Bản đồ làng nghề</h2>
      <p role="status">Đang tải bản đồ khi bạn cuộn tới đây…</p>
    </section>

    <div class="home-discover section-shell">
      <section aria-labelledby="home-news-title">
        <h2 id="home-news-title">Tin cộng đồng</h2>
        <p data-news-intro>Lịch lễ hội, thông báo và tin tức của làng nghề.</p>
        <ul class="home-news-titles" hidden></ul>
        <a class="text-link" href="${sitePaths.news}">Xem bảng tin ${icon("arrow")}</a>
      </section>
      <section aria-labelledby="home-order-title">
        <h2 id="home-order-title">Đặt lụa theo nhu cầu</h2>
        <p>Gửi số lượng, quy cách và ngày cần hàng để nhận báo giá từ xưởng.</p>
        <a class="text-link" href="${sitePaths.wholesale}">Mở trang đặt sỉ ${icon("arrow")}</a>
      </section>
    </div>`;

  mountStories(container);
  revealSections(container);

  const mapSection = container.querySelector("#" + homeMapId);
  loadHomeMap(mapSection);
  if (location.hash === "#" + homeMapId) mapSection.scrollIntoView();

  const featured = container.querySelector(".home-featured");
  request("/artisans/reference/products").then(({ data }) => {
    const workshops = new Set();
    const highlights = data.filter(product => {
      if (workshops.has(product.workshopName)) return false;
      workshops.add(product.workshopName);
      return true;
    }).slice(0, 4);
    if (!highlights.length) return;
    featured.querySelector(".reference-grid").append(...highlights.map(referenceProductCard));
    featured.hidden = false;
  }).catch(() => { /* The full catalog handles loading errors and retries. */ });

  request("/news?limit=3").then(({ data }) => {
    if (!data.length) return;
    const list = container.querySelector(".home-news-titles");
    for (const { title, slug } of data) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = newsArticlePath(slug);
      link.textContent = title;
      item.append(link);
      list.append(item);
    }
    list.hidden = false;
    container.querySelector("[data-news-intro]").hidden = true;
  }).catch(() => { /* The full news page handles loading errors. */ });
}

function mountStories(container) {
  const hero = container.querySelector(".hero");
  const slides = hero.querySelectorAll(".hero-slide");
  const tracks = hero.querySelectorAll(".hero-track i");
  const playback = hero.querySelector(".hero-playback");
  const announcement = hero.querySelector("[aria-live]");
  let current = 0;
  let paused = false;
  let inView = true;

  function advance(step, manual) {
    slides[current].inert = true;
    tracks[current].classList.remove("active");
    current = (current + step + slides.length) % slides.length;
    slides[current].inert = false;
    tracks[current].classList.add("active");
    const title = slides[current].querySelector("h1");
    container.setAttribute("aria-labelledby", title.id);
    hero.querySelector("[data-index]").textContent = String(current + 1).padStart(2, "0");
    announcement.textContent = manual ? title.textContent : "";
  }

  function syncPlayback() {
    hero.classList.toggle("is-paused", paused || document.hidden || !inView);
  }

  // The progress bar is the clock, so pausing preserves the time left on the current slide.
  hero.querySelector(".hero-track").addEventListener("animationend", event => {
    if (event.animationName === "story-progress" && event.target === tracks[current]) advance(1, false);
  });
  for (const button of hero.querySelectorAll("[data-step]")) {
    button.addEventListener("click", () => advance(Number(button.dataset.step), true));
  }
  playback.addEventListener("click", () => {
    paused = !paused;
    playback.innerHTML = icon(paused ? "play" : "pause");
    playback.setAttribute("aria-label", paused ? "Tiếp tục trình chiếu" : "Tạm dừng trình chiếu");
    syncPlayback();
  });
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
  for (const item of container.querySelectorAll(".hero-index a, .home-featured, .home-story-grid > *, .home-discover section")) {
    observer.observe(item);
  }
}

function loadHomeMap(section) {
  async function start() {
    try {
      const { mountArtisanMap } = await import("./artisan-map.page.js");
      mountArtisanMap(section, { embedded: true });
    } catch {
      section.querySelector("[role=status]").textContent = "Chưa tải được bản đồ.";
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = sitePaths.map;
      link.textContent = "Mở trang bản đồ";
      section.append(link);
    }
  }
  if (!("IntersectionObserver" in window)) {
    start();
    return;
  }
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    start();
  }, { rootMargin: "240px 0px" });
  observer.observe(section);
}
