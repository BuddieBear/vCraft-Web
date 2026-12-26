import { icon } from "./components/ui.js";
import { mountCart } from "./pages/cart.page.js";
import { retailOrderLinkId } from "./data/retail-status.js";
import { mountAccount } from "./pages/login.page.js";
import { mountNotificationBell } from "./components/notification-bell.js";
import { createToastStack } from "./components/toast.js";
import { mountBackofficeNav } from "./components/backoffice-nav.js";
import { mountScrollToTop } from "./components/scroll-to-top.js";
import { mountKeyboardShortcuts } from "./components/keyboard-shortcuts.js";
import { mountMobileMenu } from "./components/mobile-menu.js";
import { createErrorState } from "./components/ui-states.js";
import { mountStickyHeader } from "./components/sticky-header.js";
import { homeFaqId, homeMapId, matchProductPage, pageSegment, quoteJournalRoot, quotePageRoot, referenceWorkshopRoot, sitePaths } from "./site-paths.js";

const pages = new Map([
  [sitePaths.home, { id: "trang-chu", titleId: "hero-title" }],
  [sitePaths.about, { id: "gioi-thieu", titleId: "about-title", className: "about-page", title: "Giới thiệu & Hỏi đáp" }],
  [sitePaths.journal, { id: "trien-lam", titleId: "exhibition-title", className: "section-shell wholesale journal-page", title: "Nhật ký lô" }],
  [sitePaths.artisans, { id: "nghe-nhan", titleId: "artisans-title", className: "artisans section-shell", title: "Hồ sơ xưởng" }],
  [sitePaths.catalog, { id: "san-pham", titleId: "catalog-title", className: "catalog section-shell", title: "Danh mục lụa" }],
  [sitePaths.wholesale, { id: "dat-si", titleId: "wholesale-title", className: "section-shell wholesale", title: "Đặt sỉ" }],
  [sitePaths.bidding, { id: "dau-thau", titleId: "wholesale-title", className: "section-shell wholesale", title: "Đấu thầu" }],
  [sitePaths.workshop, { id: "xuong-cua-toi", titleId: "workshop-title", className: "section-shell wholesale", title: "Xưởng của tôi" }],
  [sitePaths.myOrders, { id: "don-hang-cua-toi", titleId: "buyer-orders-title", className: "section-shell wholesale", title: "Đơn hàng của tôi" }],
  [sitePaths.paymentResult, { id: "thanh-toan", titleId: "payment-result-title", className: "section-shell wholesale payment-result-page", title: "Kết quả thanh toán" }],
  [sitePaths.retailOrders, { id: "don-ban-le", titleId: "retail-orders-title", className: "section-shell wholesale", title: "Đơn bán lẻ" }],
  [sitePaths.map, { id: "ban-do", titleId: "map-title", className: "section-shell wholesale", title: "Bản đồ làng nghề" }],
  [sitePaths.news, { id: "tin-tuc", titleId: "news-title", className: "section-shell wholesale", title: "Tin cộng đồng" }],
  [sitePaths.notifications, { id: "thong-bao", titleId: "notifications-title", className: "section-shell wholesale", title: "Thông báo" }],
  [sitePaths.administration, { id: "quan-ly-xuong", titleId: "admin-title", className: "section-shell wholesale", title: "Quản lý xưởng" }],
  [sitePaths.dashboard, { id: "quan-tri", titleId: "dashboard-title", className: "section-shell wholesale", title: "Tổng quan quản trị" }],
  [sitePaths.adminSystem, { id: "quan-tri-he-thong", titleId: "admin-system-title", className: "section-shell wholesale", title: "Quản trị hệ thống" }],
]);
const requestedPath = location.pathname.replace(/\/+$/, "");
const productPage = matchProductPage(requestedPath);
const quoteId = pageSegment(requestedPath, quotePageRoot);
const journalQuoteId = pageSegment(requestedPath, quoteJournalRoot);
const bidQuoteId = pageSegment(requestedPath, sitePaths.bidding);
const articleSlug = pageSegment(requestedPath, sitePaths.news);
const referenceWorkshopSlug = pageSegment(requestedPath, referenceWorkshopRoot);
const rawWorkshopSegment = referenceWorkshopSlug ? null : pageSegment(requestedPath, sitePaths.artisans);
const verifiedWorkshopId = rawWorkshopSegment && rawWorkshopSegment.toLowerCase() !== "co-so" ? rawWorkshopSegment : null;
const path = productPage ? sitePaths.catalog : quoteId ? sitePaths.wholesale : journalQuoteId ? sitePaths.journal : bidQuoteId ? sitePaths.bidding : articleSlug ? sitePaths.news
  : (referenceWorkshopSlug || verifiedWorkshopId) ? sitePaths.artisans : pages.has(requestedPath) ? requestedPath : sitePaths.home;
function redirectLegacyHash() {
  if (path !== sitePaths.home) return false;
  const legacyPage = [...pages].find(([, page]) => location.hash === "#" + page.id);
  if (!legacyPage) return false;
  location.replace(legacyPage[0] + location.search);
  return true;
}

if (!redirectLegacyHash()) {
  if (path === sitePaths.home) window.addEventListener("hashchange", redirectLegacyHash);
  renderPage();
}

function renderPage() {
  const header = document.querySelector("#header");
  const footer = document.querySelector("#footer");
  const notice = document.querySelector("#notice");
  const brand = '<img src="/public/favicon.svg" width="38" height="38" alt=""><span translate="no">vCraft</span>';

  header.innerHTML = `
    <div class="header-inner section-shell">
      <div class="brand-lockup">
        <a class="brand" href="${sitePaths.home}" aria-label="vCraft — Trang chủ">${brand}</a>
      </div>
      <button class="icon-button menu-toggle" type="button" aria-label="Mở menu" aria-expanded="false" aria-controls="nav">${icon("menu")}</button>
      <nav class="nav-links" id="nav" aria-label="Điều hướng chính">
        <a href="${sitePaths.home}">Trang chủ</a>
        <a href="${sitePaths.catalog}">Sản phẩm</a>
        <a href="${sitePaths.artisans}">Xưởng lụa</a>
        <a href="${sitePaths.journal}">Nhật ký lô</a>
        <a data-trade href="${sitePaths.wholesale}">Đặt sỉ</a>
        <a href="${sitePaths.myOrders}" data-buyer-orders-nav hidden>Đơn của tôi</a>
        <a href="${sitePaths.retailOrders}" data-role-nav hidden>Đơn bán lẻ</a>
        <a href="${sitePaths.workshop}" data-workshop-nav hidden>Xưởng của tôi</a>
        <a href="${sitePaths.dashboard}" data-dashboard-nav hidden>Tổng quan</a>
        <a href="${sitePaths.administration}" data-administration-nav hidden>Quản lý xưởng</a>
        <a href="${sitePaths.news}" data-news-nav>Tin tức</a>
        <a class="mobile-map" href="${sitePaths.map}">Bản đồ làng nghề</a>
      </nav>
      <div class="header-actions">
        <button class="icon-button" type="button" id="search-button" aria-label="Tìm sản phẩm">${icon("search")}</button>
        <button class="icon-button notification-trigger" type="button" id="notification-button" aria-label="Mở thông báo" aria-haspopup="dialog" hidden>${icon("bell")}<span id="notification-count" aria-hidden="true" hidden>0</span></button>
        <button class="icon-button cart-trigger" type="button" id="cart-button" aria-label="Mở giỏ hàng (0)" aria-haspopup="dialog">${icon("bag")}<span id="cart-count" aria-hidden="true">0</span></button>
        <button class="icon-button" type="button" id="account-button" aria-label="Đăng nhập">${icon("user")}<span>Đăng nhập</span></button>
      </div>
    </div>`;
  mountStickyHeader(header, { isHome: path === sitePaths.home });

  footer.innerHTML = `
    <div class="footer-inner section-shell">
      <div><a class="brand" href="${sitePaths.home}" aria-label="vCraft — Trang chủ">${brand}</a><p>Làng lụa Nha Xá<br>Phường Duy Tân, Ninh Bình</p></div>
      <nav class="footer-links" aria-label="Khám phá làng nghề">
        <strong>Làng nghề</strong>
        <a href="${sitePaths.about}">Giới thiệu &amp; BQL</a>
        <a href="${path === sitePaths.home ? "#" + homeFaqId : sitePaths.about + "#" + homeFaqId}">Câu hỏi thường gặp</a>
        <a href="${sitePaths.artisans}">Hồ sơ xưởng</a>
        <a href="${path === sitePaths.home ? "#" + homeMapId : sitePaths.map}">Bản đồ làng nghề</a>
        <a href="${sitePaths.news}">Tin cộng đồng</a>
        <a href="https://sodulich.ninhbinh.gov.vn/vi/du-lich-lang-nghe/nghe-det-lua-nha-xa-hon-lua-gan-nghin-nam-ben-bo-song-hong-2408.html">Nghề dệt Nha Xá ${icon("upRight")}</a>
      </nav>
      <nav class="footer-links" aria-label="Sản phẩm và đặt hàng">
        <strong>Sản phẩm</strong>
        <a href="${sitePaths.catalog}">Mẫu lụa tham khảo</a>
        <a href="${sitePaths.catalog}?mua=1">Sản phẩm đang bán</a>
        <a href="${sitePaths.journal}">Nhật ký lô của tôi</a>
        <a href="${sitePaths.wholesale}">Đặt hàng sỉ</a>
      </nav>
      <a class="text-link" href="#main-content">Về đầu trang ${icon("upRight")}</a>
    </div>`;

  const notify = createToastStack(notice);

  const cartButton = header.querySelector("#cart-button");
  const badge = header.querySelector("#cart-count");
  const account = mountAccount(document.querySelector("#account-dialog"), header.querySelector("#account-button"));
  mountNotificationBell(
    document.querySelector("#notification-dialog"),
    header.querySelector("#notification-button"),
    header.querySelector("#notification-count"),
    account,
    notify,
  );
  const cart = mountCart(document.querySelector("#cart-dialog"), count => {
    badge.textContent = count;
    cartButton.setAttribute("aria-label", `Mở giỏ hàng (${count})`);
  }, notify, account, cartButton);
  const linkedOrder = retailOrderLinkId(location.pathname + location.search);
  if (linkedOrder) cart.open(linkedOrder);

  const main = document.querySelector("#main-content");
  const page = pages.get(path);
  const section = document.createElement("section");
  section.id = page.id;
  section.className = page.className || "";
  section.setAttribute("aria-labelledby", page.titleId);
  main.append(section);
  mountBackofficeNav(main, account, path);
  mountScrollToTop();
  if (page.title && document.querySelector('meta[name="robots"][content="noindex"]')) document.title = page.title + " · vCraft";

  function loadContent() {
    return mountContent(section, account, cart, notify).catch(error => {
      const heading = document.createElement("h1");
      heading.id = page.titleId;
      heading.className = "page-title";
      heading.textContent = page.title || "Trang chủ";
      section.replaceChildren(heading, createErrorState({
        error,
        live: "assertive",
        onRetry() {
          section.replaceChildren();
          pageReady = loadContent();
          return pageReady;
        },
        actions: [{ label: "Về trang chủ", href: sitePaths.home }],
      }));
    });
  }
  let pageReady = loadContent();

  const retailLink = header.querySelector(`a[href="${sitePaths.retailOrders}"]`);
  const nav = header.querySelector("#nav");
  const tradeLink = header.querySelector("[data-trade]");
  const buyerOrdersLink = header.querySelector("[data-buyer-orders-nav]");
  const workshopLink = header.querySelector("[data-workshop-nav]");
  const dashboardLink = header.querySelector("[data-dashboard-nav]");
  const administrationLink = header.querySelector("[data-administration-nav]");
  const newsLink = header.querySelector("[data-news-nav]");
  function revealCurrentLink() {
    const current = nav.querySelector('a[aria-current="page"]');
    if (!current || !nav.clientWidth || nav.scrollWidth <= nav.clientWidth) return;
    const { left, right } = nav.getBoundingClientRect();
    const bounds = current.getBoundingClientRect();
    if (bounds.left < left) nav.scrollLeft += bounds.left - left;
    else if (bounds.right > right) nav.scrollLeft += bounds.right - right;
  }
  function syncNavigation(profile) {
    const role = profile?.role || "GUEST";
    const buyer = role === "BUYER";
    const artisan = role === "ARTISAN";
    const admin = role === "ADMIN";
    header.dataset.role = role;
    header.querySelector('a[href="' + sitePaths.journal + '"]').hidden = false;
    buyerOrdersLink.hidden = !buyer;
    retailLink.hidden = !artisan && !admin;
    retailLink.textContent = artisan ? "Đơn bán của tôi" : "Đơn bán lẻ";
    workshopLink.hidden = !artisan;
    dashboardLink.hidden = !admin;
    dashboardLink.textContent = "Quản trị";
    administrationLink.hidden = !admin;
    newsLink.textContent = admin ? "Quản lý tin" : "Tin tức";
    tradeLink.href = artisan ? sitePaths.bidding : sitePaths.wholesale;
    tradeLink.textContent = artisan ? "Đấu thầu" : admin ? "Điều phối đặt sỉ" : "Đặt sỉ";
    const currentLinks = [
      [tradeLink, path === tradeLink.href],
      [buyerOrdersLink, path === sitePaths.myOrders],
      [retailLink, path === sitePaths.retailOrders],
      [workshopLink, path === sitePaths.workshop],
      [dashboardLink, path === sitePaths.dashboard],
      [administrationLink, path === sitePaths.administration],
      [newsLink, path === sitePaths.news],
    ];
    for (const [link, current] of currentLinks) {
      if (current && !link.hidden) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    const adminDesktopRoutes = [sitePaths.dashboard, sitePaths.administration, sitePaths.wholesale, sitePaths.retailOrders, sitePaths.news, sitePaths.adminSystem, sitePaths.notifications];
    const artisanDesktopRoutes = [sitePaths.workshop, sitePaths.bidding, sitePaths.retailOrders, sitePaths.notifications];
    if (admin && adminDesktopRoutes.includes(path)) dashboardLink.dataset.desktopActive = "true";
    else delete dashboardLink.dataset.desktopActive;
    if (artisan && artisanDesktopRoutes.includes(path)) workshopLink.dataset.desktopActive = "true";
    else delete workshopLink.dataset.desktopActive;
    revealCurrentLink();
  }
  account.onChange(syncNavigation);
  syncNavigation(account.profile);

  async function openSearch() {
    const catalog = path === sitePaths.catalog && !productPage ? await pageReady : null;
    if (document.querySelector("dialog[open]")) return;
    if (!catalog?.focusSearch()) location.assign(sitePaths.catalog + "#catalog-search");
  }
  header.querySelector("#search-button").addEventListener("click", openSearch);
  cartButton.addEventListener("click", cart.open);

  mountMobileMenu(header, nav, header.querySelector(".menu-toggle"));
  mountKeyboardShortcuts({ onSearch: openSearch });

  for (const link of nav.querySelectorAll("a")) {
    if (link.hidden) link.removeAttribute("aria-current");
  }
  nav.querySelector(`a[href="${path}"]:not([hidden])`)?.setAttribute("aria-current", "page");
  revealCurrentLink();
}

async function mountContent(section, account, cart, notify) {
  if (productPage) {
    const { mountProductDetail } = await import("./pages/product-detail.page.js");
    section.classList.add("product-detail-page");
    section.setAttribute("aria-labelledby", "detail-title");
    return mountProductDetail(section, productPage, cart.add, account, notify);
  }
  switch (path) {
    case sitePaths.home:
      return (await import("./pages/home.page.js")).renderHome(section);
    case sitePaths.about:
      return (await import("./pages/about.page.js")).renderAboutPage(section);
    case sitePaths.journal:
      return (await import("./pages/wholesale.page.js")).mountWholesale(section, account, {
        quoteId: journalQuoteId, journal: true,
        query: new URLSearchParams(location.search),
        openRetailHistory: event => cart.open(event, { showHistory: true }),
      });
    case sitePaths.artisans:
      return (await import("./pages/artisan-profile.page.js")).renderArtisans(section, referenceWorkshopSlug, verifiedWorkshopId);
    case sitePaths.catalog:
      return mountCatalogPage(section);
    case sitePaths.wholesale:
      return (await import("./pages/wholesale.page.js")).mountWholesale(section, account, { quoteId, query: new URLSearchParams(location.search) });
    case sitePaths.bidding:
      return (await import("./pages/wholesale.page.js")).mountWholesale(section, account, { bidding: true, bidQuoteId });
    case sitePaths.workshop:
      return (await import("./pages/wholesale.page.js")).mountWholesale(section, account, { workshop: true });
    case sitePaths.myOrders:
      return (await import("./pages/buyer-orders.page.js")).mountBuyerOrders(section, account, notify);
    case sitePaths.paymentResult:
      return (await import("./pages/payment-result.page.js")).mountPaymentResult(section, account, notify);
    case sitePaths.retailOrders:
      return (await import("./pages/retail-orders.page.js")).mountRetailOrders(section, account, notify);
    case sitePaths.news: {
      const { mountNews, mountNewsArticle } = await import("./pages/news.page.js");
      return articleSlug ? mountNewsArticle(section, articleSlug) : mountNews(section, account);
    }
    case sitePaths.map:
      return (await import("./pages/artisan-map.page.js")).mountArtisanMap(section);
    case sitePaths.notifications:
      return (await import("./pages/notifications.page.js")).mountNotifications(section, account);
    case sitePaths.administration:
      return (await import("./pages/admin.page.js")).mountArtisanAdministration(section, account);
    case sitePaths.dashboard:
      return (await import("./pages/admin-dashboard.page.js")).mountAdminDashboard(section, account, notify);
    case sitePaths.adminSystem:
      return (await import("./pages/admin-system.page.js")).mountAdminSystem(section, account, notify);
  }
}

async function mountCatalogPage(section) {
  const query = new URLSearchParams(location.search);
  const store = !query.get("co-so") && (query.get("mua") === "1" || query.has("xuong"));
  const catalog = store
    ? (await import("./pages/catalog.page.js")).mountCatalog(section)
    : (await import("./pages/workshop-reference.page.js")).mountReferenceCatalog(section, query.get("co-so"));
  const views = document.createElement("nav");
  views.className = "catalog-switch";
  views.setAttribute("aria-label", "Loại danh mục");
  views.innerHTML = `
    <a class="button button-outline" href="${sitePaths.catalog}">Mẫu lụa tham khảo</a>
    <a class="button button-outline" href="${sitePaths.catalog}?mua=1">Sản phẩm đang bán</a>`;
  views.children[Number(store)].setAttribute("aria-current", "page");
  section.querySelector(".village-intro").after(views);
  if (location.hash === "#catalog-search") catalog.focusSearch();
  return catalog;
}
