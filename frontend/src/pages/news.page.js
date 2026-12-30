import { uploadImages } from "../api/media.js";
import { request, mediaUrl } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";
import { bindDebouncedSearch, bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { captureDetails, preserveScroll, readListPages, restoreDetails } from "../components/partial-updates.js";
import { newsArticlePath, sitePaths } from "../site-paths.js";
import { confirmAction, icon, keepFocus } from "../components/ui.js";
import { bindFormErrors, clearFormErrors, showFormErrors } from "../components/form-errors.js";
import { slugError } from "../data/input-values.js";
import { validateImageFiles } from "../data/upload-validation.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createEmptyState, createErrorState, createSkeleton } from "../components/ui-states.js";
import { newsCategories as categories, newsCategoryLabel, newsStates, newsStateLabel } from "../data/display-labels.js";
import { formatDateTimeVN, resolveSlug } from "../data/formatters.js";
const pageSize = 24;

export function formatDateTimeLocal(value) {
  if (!value) return "";
  const ts = Date.parse(value);
  if (Number.isNaN(ts)) return "";
  const date = new Date(ts);
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 16);
}

export function newsSavedMessage({ mode, editing } = {}) {
  if (mode === "draft") return "Đã lưu bản nháp.";
  if (editing?.publishedAt != null) return "Đã cập nhật bài viết.";
  return "Đã đăng bài viết.";
}

export function buildNewsPayload({
  values,
  mode = "publish",
  editing,
  initialPublishedAt = "",
  now = () => new Date(),
}) {
  const normalizedMode = mode === "draft" ? "draft" : "publish";
  const rawPublishedAt = typeof values.publishedAt === "string" ? values.publishedAt.trim() : "";
  const body = {
    ...(editing?.id && { expectedVersion: editing.revision }),
    title: String(values.title ?? "").trim(),
    slug: resolveSlug(values.title, values.slug, editing?.slug),
    category: values.category,
    content: String(values.content ?? "").trim(),
    thumbnailUrl: String(values.thumbnailUrl ?? "").trim() || null,
    isPinned: Boolean(values.isPinned),
  };
  const fieldErrors = [];
  if (!body.title) fieldErrors.push({ name: "title", message: "Vui lòng điền mục này." });
  if (!body.content) fieldErrors.push({ name: "content", message: "Vui lòng điền mục này." });

  if (normalizedMode === "draft") {
    body.publishedAt = null;
  } else if (editing?.publishedAt != null && rawPublishedAt === initialPublishedAt) {
    // Không gửi publishedAt để backend bảo toàn nguyên vẹn giây/ms của ngày đăng gốc.
  } else if (rawPublishedAt) {
    const parsed = new Date(rawPublishedAt);
    if (Number.isNaN(parsed.getTime())) {
      fieldErrors.push({ name: "publishedAt", message: "Thời điểm đăng không hợp lệ." });
    } else {
      body.publishedAt = parsed.toISOString();
    }
  } else {
    body.publishedAt = now().toISOString();
  }

  return { body, fieldErrors, mode: normalizedMode };
}

function publicationState(item) {
  if (!item.publishedAt) return "DRAFT";
  return Date.parse(item.publishedAt) > Date.now() ? "SCHEDULED" : "PUBLISHED";
}

function articleMeta(item) {
  const meta = document.createElement("p");
  meta.className = "news-meta";
  const date = item.publishedAt ? formatDateTimeVN(item.publishedAt) : "";
  meta.textContent = [newsCategoryLabel(item.category), date].filter(Boolean).join(" · ");
  return meta;
}

function articleBadges(item, admin) {
  const badges = document.createElement("span");
  badges.className = "news-badges";
  if (item.isPinned) {
    const pinned = document.createElement("span");
    pinned.className = "news-pin-badge";
    pinned.innerHTML = icon("pin");
    pinned.append("Đã ghim");
    badges.append(pinned);
  }
  if (admin) {
    const state = publicationState(item);
    const badge = document.createElement("span");
    badge.className = "news-state-badge is-" + state.toLowerCase();
    badge.textContent = newsStateLabel(state);
    badges.append(badge);
  }
  return badges;
}

function searchText(value) {
  return value.replaceAll("\0", "").slice(0, 100).trim();
}

function addPicture(card, item) {
  const src = mediaUrl(item.thumbnailUrl);
  if (!src) return;
  const picture = document.createElement("img");
  applyResponsiveImage(picture, src, "(max-width: 760px) 100vw, 420px");
  picture.width = 640;
  picture.height = 360;
  picture.alt = "";
  picture.loading = "lazy";
  picture.decoding = "async";
  picture.referrerPolicy = "no-referrer";
  picture.addEventListener("error", () => picture.remove(), { once: true });
  card.append(picture);
}

function articleLink(item, label) {
  const link = document.createElement("a");
  link.href = newsArticlePath(item.slug);
  link.className = "text-link";
  link.textContent = label;
  return link;
}

function renderPublicNewsCard(item) {
  const card = document.createElement("article");
  card.className = "trade-card news-preview";
  const heading = document.createElement("h2");
  heading.append(articleLink(item, item.title));
  const copy = document.createElement("div");
  copy.className = "news-preview-copy";
  copy.append(articleBadges(item, false), articleMeta(item), heading);
  const rawContent = String(item.excerpt ?? item.content ?? "").replace(/\s+/g, " ").trim();
  if (rawContent) {
    const excerpt = document.createElement("p");
    excerpt.className = "promo-excerpt";
    excerpt.textContent = rawContent.length > 165 ? rawContent.slice(0, 162).trimEnd() + "…" : rawContent;
    copy.append(excerpt);
  }
  const cta = articleLink(item, "Xem chi tiết");
  cta.className = "text-link promo-cta";
  copy.append(cta);
  addPicture(card, item);
  card.append(copy);
  return card;
}

export function mountNewsArticle(section, slug) {
  const requests = createLatestRequest();
  let pending = false;
  function load() {
    const current = requests.next();
    pending = true;
    return renderNewsArticle(section, slug, current, load).finally(() => {
      if (current.isCurrent()) pending = false;
    });
  }
  bindPageLifecycle(() => requests.abort(), () => { if (pending) load(); });
  return load();
}

async function renderNewsArticle(section, slug, { signal, isCurrent }, retry) {
  section.innerHTML = `
    <article class="news-article trade-card">
      <h1 id="news-title" class="page-title">Tin tức &amp; Ưu đãi</h1>
      <p role="status">Đang tải bài viết…</p>
    </article>`;
  const breadcrumb = createBreadcrumb([
    { label: "Trang chủ", href: sitePaths.home },
    { label: "Tin tức & Ưu đãi", href: sitePaths.news },
    { label: "Chi tiết bài viết" },
  ]);
  section.prepend(breadcrumb.element);
  const article = section.querySelector("article");
  const status = article.querySelector("[role=status]");
  try {
    const { data } = await request("/news/" + encodeURIComponent(slug), { signal });
    if (!isCurrent()) return;
    breadcrumb.setCurrent(data.title);
    article.querySelector("h1").textContent = data.title;
    document.title = data.title + " · vCraft";
    article.append(articleBadges(data, false), articleMeta(data));
    addPicture(article, data);
    const body = document.createElement("p");
    body.className = "news-body";
    body.textContent = data.content;
    article.append(body);
    status.remove();
  } catch (error) {
    if (!isCurrent()) return;
    status.replaceWith(createErrorState({
      error, onRetry: retry, live: "assertive",
      actions: [{ label: "Về Tin tức & Ưu đãi", href: sitePaths.news }],
    }));
  }
}

export function mountNews(section, account) {
  const options = Object.entries(categories).map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
  const statusOptions = Object.entries(newsStates).map(([key, label]) => `<option value="${key}">${label}</option>`).join("");
  section.innerHTML = `
    <div class="village-intro news-intro">
      <p class="eyebrow"><span></span>Bản tin làng lụa Nha Xá</p>
      <h1 id="news-title" class="page-title">Tin tức &amp; Ưu đãi</h1>
      <p>Thông báo giá nguyên vật liệu, lịch cúp điện, chính sách hỗ trợ và các chương trình khuyến mãi từ các xưởng lụa Nha Xá.</p>
    </div>
    <div class="news-filter-bar">
      <div class="news-search-row">
        <label class="search-field">${icon("search")}<span class="sr-only">Tìm tin cộng đồng, khuyến mãi…</span>
          <input id="news-search" type="search" maxlength="100" placeholder="Tìm tin cộng đồng, khuyến mãi…">
        </label>
        <label class="retail-filter" data-news-status-filter hidden>Trạng thái bài viết
          <select data-news-state>${statusOptions}</select>
        </label>
        <button class="button button-outline" type="button" data-clear-filters hidden>Xóa bộ lọc</button>
      </div>
      <div class="category-list news-filter-tabs" role="group" aria-label="Lọc bài viết theo danh mục"></div>
    </div>
    <details class="trade-card news-editor" hidden>
      <summary>Quản lý tin &amp; ưu đãi</summary>
      <form class="account-form">
        <label>Tiêu đề<input name="title" maxlength="255" required></label>
        <label>Đường dẫn chương trình<input name="slug" placeholder="uu-dai-mua-le-hoi-nha-xa" maxlength="280" pattern="[a-z0-9]+(-[a-z0-9]+)*" title="${slugError}" required></label>
        <label>Danh mục<select name="category">${options}</select></label>
        <label>Nội dung<textarea name="content" maxlength="50000" required></textarea></label>
        <label>URL ảnh bìa<input name="thumbnailUrl" type="text" inputmode="url" maxlength="500" placeholder="https://… hoặc /uploads/…"></label>
        <label>Hoặc tải ảnh bìa từ máy (JPG/PNG/WebP, tối đa 5 MB)<input name="thumbnailFile" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <label>Thời điểm đăng (tùy chọn khi bấm “Đăng bài”, bỏ qua khi bấm “Lưu nháp”)<input name="publishedAt" type="datetime-local"></label>
        <label class="trade-choice"><input name="isPinned" type="checkbox">Ghim bài viết</label>
        <p role="status" data-form-status></p>
        <div class="trade-toolbar">
          <button class="button button-primary" type="submit" data-mode="publish">Đăng bài</button>
          <button class="button button-outline" type="submit" data-mode="draft">Lưu nháp</button>
          <button class="button button-outline" type="reset">Tạo bài mới</button>
        </div>
      </form>
    </details>
    <p role="status" data-list-status></p>
    <nav class="news-explore" aria-label="Khám phá làng nghề" hidden>
      <a href="${sitePaths.journal}">Theo dõi lô đã đặt ${icon("arrow")}</a>
      <a href="${sitePaths.map}">Tìm xưởng trên bản đồ ${icon("arrow")}</a>
    </nav>
    <div class="trade-content news-list"></div>
    <button class="button button-outline" type="button" data-more hidden>Xem thêm</button>`;
  const editor = section.querySelector(".news-editor");
  const form = editor.querySelector("form");
  const publishBtn = form.querySelector('button[data-mode="publish"]');
  const draftBtn = form.querySelector('button[data-mode="draft"]');
  const formStatus = form.querySelector("[data-form-status]");
  const slugInput = form.elements.namedItem("slug");
  const titleInput = form.elements.namedItem("title");
  bindFormErrors(form);
  const status = section.querySelector("[data-list-status]");
  const list = section.querySelector(".trade-content");
  const more = section.querySelector("[data-more]");
  const categoryTabs = section.querySelector(".news-filter-tabs");
  const search = section.querySelector("#news-search");
  const stateFilter = section.querySelector("[data-news-state]");
  const clear = section.querySelector("[data-clear-filters]");
  const categoryEntries = [["", "Tất cả"], ...Object.entries(categories)];
  const searchParams = new URLSearchParams(location.search);
  let selectedCategory = Object.hasOwn(categories, searchParams.get("category")) ? searchParams.get("category") : "";
  let initialState = searchParams.get("status");
  let q = searchText(searchParams.get("q") || "");
  let admin;
  let editing;
  let initialPublishedAt = "";
  let manualSlug = false;
  const uploads = new WeakMap();
  let page = 1;
  let displayedFilters;
  let appendNext = false;
  const requests = createLatestRequest();
  let paused = false;
  let confirmController;
  let confirming = false;
  const writing = createSubmitGuard();
  search.value = q;

  function filterParams() {
    const params = new URLSearchParams();
    if (selectedCategory) params.set("category", selectedCategory);
    if (q) params.set("q", q);
    if (admin && stateFilter.value !== "ALL") params.set("status", stateFilter.value);
    return params;
  }

  function syncFilters() {
    const params = filterParams();
    const url = new URL(location.href);
    url.search = params.toString();
    if (url.href !== location.href) history.replaceState(history.state, "", url);
    for (const tab of categoryTabs.children) {
      tab.setAttribute("aria-pressed", String(tab.dataset.category === selectedCategory));
    }
    clear.hidden = params.size === 0;
    clear.textContent = `Xóa bộ lọc (${params.size})`;
  }

  for (const [value, label] of categoryEntries) {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "button button-outline";
    tab.textContent = label;
    tab.dataset.category = value;
    tab.setAttribute("aria-pressed", String(value === selectedCategory));
    tab.addEventListener("click", () => {
      if (value === selectedCategory) return;
      selectedCategory = value;
      changeFilters();
    });
    categoryTabs.append(tab);
  }
  function changeFilters() {
    searchControl.cancel();
    q = searchText(search.value);
    if (admin === undefined) return;
    syncFilters();
    load();
  }

  function clearFilters() {
    selectedCategory = "";
    search.value = "";
    stateFilter.value = "ALL";
    changeFilters();
    search.focus();
  }

  function emptyResults() {
    const filtered = filterParams().size > 0;
    section.querySelector(".news-explore").hidden = admin || filtered;
    const action = filtered ? { label: "Xóa bộ lọc", onClick: clearFilters }
      : admin ? {
        label: "Tạo bài viết mới",
        onClick() { editor.open = true; titleInput.focus(); },
      } : { label: "Giới thiệu làng lụa Nha Xá", href: sitePaths.about };
    return createEmptyState({
      title: filtered ? "Không tìm thấy bài viết phù hợp" : "Chưa có tin tức & ưu đãi",
      description: filtered ? "Thử tìm bằng từ khóa khác hoặc xóa bộ lọc." : "Tin cộng đồng và các chương trình ưu đãi mới sẽ xuất hiện ở đây.",
      actions: [{ ...action, primary: true }],
    });
  }

  function render(item, admin) {
    if (!admin) return renderPublicNewsCard(item);
    const summary = document.createElement("summary");
    const headline = document.createElement("span");
    headline.className = "news-summary-heading";
    const title = document.createElement("span");
    title.textContent = item.title;
    headline.append(title, articleBadges(item, true));
    summary.append(headline);
    const card = document.createElement("details");
    card.className = "trade-card";
    card.dataset.newsId = card.dataset.contextKey = item.id;
    const body = document.createElement("p");
    body.className = "news-body";
    card.append(summary, articleMeta(item));
    addPicture(card, item);
    card.append(body);
    body.textContent = item.content;
    const actions = document.createElement("div");
    actions.className = "trade-toolbar";
    if (publicationState(item) === "PUBLISHED") actions.append(articleLink(item, "Xem bài đã đăng"));
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "button button-outline";
    edit.textContent = "Sửa bài";
    edit.addEventListener("click", () => {
      if (writing.pending || confirming) return;
      editing = item;
      manualSlug = Boolean(item.slug);
      clearFormErrors(form);
      formStatus.textContent = "";
      form.elements.namedItem("thumbnailFile").value = "";
      for (const name of ["title", "slug", "category", "content", "thumbnailUrl"]) form.elements.namedItem(name).value = item[name] || "";
      const initialDate = formatDateTimeLocal(item.publishedAt);
      initialPublishedAt = initialDate;
      form.elements.namedItem("publishedAt").value = initialDate;
      form.elements.namedItem("isPinned").checked = item.isPinned;
      publishBtn.textContent = item.publishedAt != null ? "Cập nhật bài viết" : "Đăng bài";
      draftBtn.textContent = "Lưu nháp";
      editor.open = true;
      form.elements.namedItem("title").focus();
    });
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button button-danger-outline";
    remove.textContent = "Xóa bài";
    remove.addEventListener("click", async () => {
      if (writing.pending || confirming) return;
      const profile = account.profile;
      confirmController = new AbortController();
      confirming = true;
      let confirmed;
      try {
        confirmed = await confirmAction({
          title: "Xóa bài viết",
          message: "Bạn có chắc muốn xóa bài “" + item.title + "”? Thao tác này không thể hoàn tác.",
          confirmLabel: "Xóa bài viết",
          cancelLabel: "Giữ lại",
          tone: "danger",
          trigger: remove,
          signal: confirmController.signal,
        });
      } finally { confirming = false; }
      if (!confirmed || profile !== account.profile || !remove.isConnected) return;
      const restoreFocus = keepFocus(status);
      try {
        await writing.run(remove, async () => {
          await request("/news/" + encodeURIComponent(item.id), { method: "DELETE", auth: true, body: { expectedVersion: item.revision } });
          if (profile !== account.profile) return;
          preserveScroll(() => {
            if (editing?.id === item.id) {
              form.reset();
              editor.open = false;
            }
            list.querySelector(`[data-news-id="${CSS.escape(item.id)}"]`)?.remove();
            if (!list.childElementCount) list.append(emptyResults());
          });
          await load(false, "Đã xóa bài.", true);
        }, { lockControls: [edit], pendingLabel: "Đang xóa…" });
      } catch (error) { status.textContent = error.message; }
      finally { restoreFocus(); }
    });
    actions.append(edit, remove);
    card.append(actions);
    return card;
  }

  async function load(append = false, message = "", keepPages = false) {
    if (paused || admin === undefined) return;
    const savedScrollY = window.scrollY;
    const restoreFocus = keepFocus(more, status);
    const { signal, isCurrent } = requests.next();
    const query = q;
    const params = filterParams();
    const filterKey = params.toString();
    const sameFilters = filterKey === displayedFilters;
    append = append && sameFilters;
    params.set("limit", pageSize);
    more.disabled = true;
    list.setAttribute("aria-busy", "true");
    status.textContent = "Đang tải tin…";
    const skeleton = !append && !keepPages && !list.querySelector(".trade-card") && createSkeleton("card-list");
    if (skeleton) list.replaceChildren(skeleton);
    try {
      const fetchPage = number => {
        params.set("page", number);
        return request(`/news${admin ? "/admin/list" : ""}?${params}`, { auth: admin, signal });
      };
      const { data, pagination } = append ? await fetchPage(page + 1)
        : await readListPages(fetchPage, keepPages && sameFilters ? page : 1);
      if (!isCurrent() || !section.isConnected || searchText(search.value) !== query) return;
      const details = captureDetails(list);
      section.querySelector(".news-explore").hidden = true;
      const items = data.map(item => render(item, admin));
      preserveScroll(() => {
        if (append) list.append(...items);
        else {
          list.replaceChildren(...(items.length ? items : [emptyResults()]));
          restoreDetails(list, details);
        }
        status.textContent = message;
        more.textContent = "Xem thêm";
        more.hidden = !(pagination?.hasNext ?? data.length >= pageSize);
      }, savedScrollY);
      page = pagination?.page ?? (append ? page + 1 : 1);
      displayedFilters = filterKey;
      appendNext = true;
    } catch (error) {
      if (isCurrent() && searchText(search.value) === query) {
        if (list.querySelector(".trade-card")) {
          status.textContent = "Chưa cập nhật được bảng tin. Các bài đã tải vẫn hiển thị.";
          more.textContent = "Thử tải lại";
          more.hidden = false;
          appendNext = append;
        } else {
          status.textContent = "";
          more.hidden = true;
          list.replaceChildren(createErrorState({
            error, onRetry: () => load(append, message, keepPages), live: "assertive",
            actions: [{ label: "Về Tin tức & Ưu đãi", href: sitePaths.news }],
          }));
        }
      }
    } finally {
      if (skeleton) skeleton.remove();
      if (isCurrent() && searchText(search.value) === query) {
        more.disabled = false;
        list.removeAttribute("aria-busy");
        restoreFocus();
      }
    }
  }

  const searchControl = bindDebouncedSearch(search, {
    onImmediate() {
      requests.abort();
      list.removeAttribute("aria-busy");
      list.querySelector("[data-skeleton]")?.remove();
      if (status.textContent === "Đang tải tin…") status.textContent = "";
      more.disabled = false;
    },
    onSearch: changeFilters,
  });
  stateFilter.addEventListener("change", () => changeFilters());
  clear.addEventListener("click", clearFilters);

  titleInput.addEventListener("input", () => {
    if (!editing && !manualSlug) {
      slugInput.value = resolveSlug(titleInput.value);
    }
  });
  slugInput.addEventListener("input", () => { manualSlug = Boolean(slugInput.value.trim()); });
  function syncSlug() {
    slugInput.value = resolveSlug(titleInput.value, slugInput.value, editing?.slug);
  }
  slugInput.addEventListener("blur", syncSlug);
  slugInput.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) syncSlug();
  });

  form.addEventListener("reset", () => {
    editing = undefined;
    initialPublishedAt = "";
    manualSlug = false;
    publishBtn.textContent = "Đăng bài";
    draftBtn.textContent = "Lưu nháp";
    formStatus.textContent = "";
    clearFormErrors(form);
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (writing.pending || confirming) return;
    const trigger = event.submitter ?? publishBtn;
    const currentEditing = editing;
    const currentInitialPublishedAt = initialPublishedAt;
    const mode = trigger.dataset.mode === "draft" ? "draft" : "publish";
    clearFormErrors(form);
    formStatus.textContent = "";
    const { id } = currentEditing || {};
    const { thumbnailFile, publishedAt, ...values } = Object.fromEntries(new FormData(form));
    const rawPublishedAt = typeof publishedAt === "string" ? publishedAt.trim() : "";
    const { body, fieldErrors } = buildNewsPayload({
      values: { ...values, publishedAt, isPinned: form.elements.namedItem("isPinned").checked },
      mode,
      editing: currentEditing,
      initialPublishedAt: currentInitialPublishedAt,
    });
    if (showFormErrors(form, fieldErrors)) return;
    const shouldRefreshNow = mode === "publish" && !rawPublishedAt
      && !(currentEditing?.publishedAt != null && rawPublishedAt === currentInitialPublishedAt);
    const pendingActionLabel = mode === "draft"
      ? "Đang lưu bản nháp…"
      : currentEditing?.publishedAt != null ? "Đang cập nhật bài viết…" : "Đang đăng bài viết…";
    const file = form.elements.namedItem("thumbnailFile").files?.[0];
    const restoreFocus = keepFocus(formStatus, editor.querySelector("summary"));
    const profile = account.profile;
    try {
      const saved = await writing.run(trigger, async ({ setLabel }) => {
        if (file) {
          if (!uploads.has(file)) {
            try {
              await validateImageFiles([file], { maxCount: 1 });
              if (profile !== account.profile) return false;
              const [url] = await uploadImages([file]);
              uploads.set(file, url);
            } catch (error) {
              throw Object.assign(error, { fields: [{ name: "thumbnailFile", message: error.message }] });
            }
          }
          body.thumbnailUrl = uploads.get(file);
        }
        if (profile !== account.profile) return false;
        setLabel(pendingActionLabel);
        if (shouldRefreshNow) body.publishedAt = new Date().toISOString();
        await request(id ? "/news/" + encodeURIComponent(id) : "/news", { method: id ? "PUT" : "POST", auth: true, body });
        return true;
      }, { lockControls: [publishBtn, draftBtn], inert: form,
        pendingLabel: file && !uploads.has(file) ? "Đang tải ảnh bìa…" : pendingActionLabel });
      if (!saved || profile !== account.profile) return;
      preserveScroll(() => {
        form.reset();
        editor.open = false;
      });
      await load(false, newsSavedMessage({ mode, editing: currentEditing }), true);
    } catch (error) {
      if (profile === account.profile && !showFormErrors(form, error.fields)) formStatus.textContent = error.message;
    } finally { restoreFocus(); }
  });
  more.addEventListener("click", () => load(appendNext));

  function syncRole() {
    confirmController?.abort();
    const isAdmin = account.profile?.role === "ADMIN";
    if (isAdmin === admin) return;
    admin = isAdmin;
    displayedFilters = undefined;
    editor.hidden = !admin;
    stateFilter.closest("label").hidden = !admin;
    stateFilter.value = admin && Object.hasOwn(newsStates, initialState) ? initialState : "ALL";
    initialState = null;
    if (!admin) form.reset();
    list.replaceChildren();
    more.hidden = true;
    changeFilters();
  }
  account.onChange(syncRole);
  bindPageLifecycle(persisted => {
    paused = true;
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
    requests.abort();
    confirmController?.abort();
    list.removeAttribute("aria-busy");
    more.disabled = false;
  }, () => { paused = false; changeFilters(); });
  account.resolveProfile().catch(() => {}).then(syncRole);
}
