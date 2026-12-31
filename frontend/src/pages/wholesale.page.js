import { request } from "../api/http.js";
import { batchPath } from "../components/public-lots.js";
import { renderPublicLotTree } from "../components/lot-tree.js";
import { refreshBackofficeBadge } from "../components/backoffice-nav.js";
import { bindFormErrors, clearFormErrors, setFormFieldError, showFormErrors } from "../components/form-errors.js";
import { bindPageLifecycle } from "../components/async-control.js";
import { createSubmitGuard } from "../components/submit-guard.js";
import { preserveScroll, refreshLists, restoreScroll } from "../components/partial-updates.js";
import { mountPageList, paragraph } from "./wholesale/view.js";
import { sitePaths } from "../site-paths.js";
import { asset, confirmAction, keepFocus } from "../components/ui.js";
import { createBreadcrumb } from "../components/breadcrumb.js";
import { createErrorState, createSkeleton } from "../components/ui-states.js";
import { createToastStack } from "../components/toast.js";

const lotCodePattern = /^[A-Za-z0-9_-]{1,50}$/;
const lotCodeFormatMessage = "Mã lô tối đa 50 ký tự, gồm chữ không dấu, số, dấu gạch ngang hoặc gạch dưới.";

export function mountWholesaleSaveFeedback(container) {
  const stack = document.createElement("div");
  stack.className = "toast-stack";
  stack.setAttribute("popover", "manual");
  stack.setAttribute("aria-label", "Thông báo lưu thay đổi");
  container.append(stack);
  return createToastStack(stack);
}

// The page has just reloaded itself, so the shared "reload" advice would ask for a step already done.
export function reloadedMessage({ code, message }) {
  return code === "QUOTE_CHANGED" ? message.replace(/Hãy tải lại[^.]*\./, "Hãy kiểm tra thông tin mới cập nhật trước khi tiếp tục.") : message;
}

export function mountWholesale(container, account, { quoteId, query, bidding = false, bidQuoteId, workshop = false, journal = false, openRetailHistory, navigate = url => location.assign(url) }) {
  const journalIndex = journal && !quoteId;
  const title = journalIndex ? "Nhật ký lô" : workshop ? "Xưởng của tôi" : bidQuoteId ? "Chi tiết yêu cầu chào giá"
    : bidding ? "Đấu thầu đặt sỉ" : journal ? "Nhật ký đơn đặt sỉ" : quoteId ? "Chi tiết yêu cầu đặt sỉ" : "Đặt hàng sỉ";
  const breadcrumbLabel = journal ? "Nhật ký lô" : title;
  const description = document.querySelector('meta[name="description"]');
  const originalTitle = document.title;
  const originalDescription = description?.content;

  function updateMetadata(code) {
    if (!quoteId && !bidQuoteId) return;
    document.title = code ? title + " · " + code + " · vCraft" : originalTitle;
    if (description) description.content = code ? title + " · " + code : originalDescription;
  }
  container.innerHTML = `
    <div class="${journalIndex ? "village-intro journal-intro" : "section-heading"}">
      <div>
        <p class="eyebrow"><span></span><b data-area>${workshop || bidding ? "Không gian nghệ nhân" : journal ? "Tiến độ sản xuất" : "Kết nối với xưởng"}</b></p>
        <h1 id="${workshop ? "workshop-title" : journal ? "exhibition-title" : "wholesale-title"}" class="page-title">${title}</h1>
      </div>
      ${journalIndex ? `<p>Tra cứu nhật ký công khai bằng mã lô hoặc quét QR trên sản phẩm.</p>
      <form class="trade-toolbar" data-lookup-lot>
        <label>Mã lô <input name="code" required pattern="[A-Za-z0-9_\\-]{1,50}" title="Mã lô tối đa 50 ký tự, gồm chữ không dấu, số, dấu gạch ngang hoặc gạch dưới." placeholder="Nhập mã lô trên sản phẩm"></label>
        <button class="button button-primary" type="submit">Xem nhật ký</button>
      </form>
      <div class="trade-toolbar" data-journal-order-links hidden>
        <button class="text-button text-link" type="button" data-retail-history aria-haspopup="dialog" hidden>Theo dõi đơn bán lẻ</button>
        ${sitePaths.myOrders ? `<a class="text-link" href="${sitePaths.myOrders}" data-my-orders-link hidden>Mở trang đơn hàng đầy đủ</a>` : ""}
      </div>` : ""}
      ${workshop || bidding ? `<a class="text-link" data-workshop-catalog-link href="${sitePaths.catalog}?mua=1">Xem sản phẩm các xưởng</a>` : ""}</div>
    ${journalIndex ? `<div class="public-lot-tree-slot" data-public-lot-tree hidden></div>` : ""}
    <div class="trade-toolbar" data-wholesale-toolbar hidden>
      <button class="button button-outline" type="button" data-refresh>Tải lại</button>
      <p role="status"></p>
    </div>
    <div data-wholesale-error hidden></div>
    <div class="trade-content"></div>`;
  const lookup = container.querySelector("[data-lookup-lot]");
  const lookupInput = lookup?.elements?.namedItem?.("code") ?? lookup?.querySelector?.('input[name="code"]');
  if (lookup) bindFormErrors(lookup);
  // change fires before validation on both Enter and click, so pasted spaces never reach the pattern.
  lookup?.addEventListener("change", ({ target }) => { target.value = target.value.trim(); });
  lookup?.addEventListener("submit", event => {
    event.preventDefault();
    const code = (event.currentTarget.elements?.code?.value ?? event.currentTarget.elements?.namedItem?.("code")?.value ?? "").trim();
    if (!lotCodePattern.test(code)) {
      if (lookupInput) setFormFieldError(lookupInput, lotCodeFormatMessage);
      return;
    }
    navigate(batchPath(code));
  });
  if (journalIndex) {
    const queryLot = query?.get?.("lo")?.trim() ?? "";
    if (queryLot) {
      if (lookupInput) lookupInput.value = queryLot;
      if (lotCodePattern.test(queryLot)) {
        navigate(batchPath(queryLot));
        return;
      }
      if (lookupInput) setFormFieldError(lookupInput, lotCodeFormatMessage);
    }
  }
  let breadcrumb;
  if (quoteId || bidQuoteId) {
    const trail = [{ label: "Trang chủ", href: sitePaths.home }];
    if (journal) trail.push({ label: "Nhật ký lô", href: sitePaths.journal });
    else if (bidQuoteId) trail.push({ label: "Đấu thầu", href: sitePaths.bidding });
    else trail.push({ label: "Đặt sỉ", href: sitePaths.wholesale });
    breadcrumb = createBreadcrumb([...trail, { label: breadcrumbLabel }]);
    container.prepend(breadcrumb.element);
  }
  const content = container.querySelector(".trade-content");
  const saveFeedback = (workshop || bidQuoteId) ? mountWholesaleSaveFeedback(container) : undefined;
  const toolbar = container.querySelector("[data-wholesale-toolbar]");
  const status = container.querySelector("[role=status]");
  const refresh = container.querySelector("[data-refresh]");
  const catalogLink = container.querySelector("[data-workshop-catalog-link]");
  const journalOrderLinks = container.querySelector("[data-journal-order-links]");
  const retailHistory = container.querySelector("[data-retail-history]");
  const myOrdersLink = container.querySelector("[data-my-orders-link]");
  if (retailHistory && openRetailHistory) retailHistory.addEventListener("click", openRetailHistory);
  const errorSlot = container.querySelector("[data-wholesale-error]");

  function syncToolbar() {
    if (toolbar) toolbar.hidden = Boolean(refresh.hidden && !(status.textContent ?? "").trim());
  }
  function setStatus(text) {
    status.textContent = text;
    syncToolbar();
  }
  function setRefreshHidden(hidden) {
    refresh.hidden = hidden;
    syncToolbar();
  }
  function setCatalogLinkHidden(hidden) {
    if (catalogLink) catalogLink.hidden = hidden;
  }
  function syncErrorSlot() {
    errorSlot.hidden = !errorSlot.childElementCount && !(errorSlot.textContent ?? "").trim();
  }
  function clearError() {
    errorSlot.replaceChildren();
    syncErrorSlot();
  }

  let recentController;
  let recentLoaded = false;
  async function loadRecentLots() {
    if (!journalIndex || !lookup || recentLoaded) return;
    recentController?.abort();
    const controller = recentController = new AbortController();
    try {
      const result = await request("/traceability/public/recent", { signal: controller.signal });
      if (controller.signal.aborted || lookup.isConnected === false) return;
      const lots = Array.isArray(result?.data)
        ? result.data.filter(lot => typeof lot?.batchCode === "string" && lot.batchCode.trim())
        : [];
      recentLoaded = true;
      if (!lots.length) return;
      const codeInput = lookup.elements?.namedItem?.("code") ?? lookup.querySelector?.('input[name="code"]');
      if (codeInput) codeInput.placeholder = "Ví dụ " + lots[0].batchCode;
      const chips = document.createElement("nav");
      chips.className = "lot-quick-chips";
      chips.setAttribute("aria-label", "Lô sản xuất công khai gần đây");
      for (const lot of lots) {
        const link = document.createElement("a");
        link.className = "lot-chip";
        link.href = batchPath(lot.batchCode);
        const productName = typeof lot.product?.name === "string" ? lot.product.name.trim() : "";
        link.textContent = productName ? `${lot.batchCode} · ${productName}` : lot.batchCode;
        chips.append(link);
      }
      lookup.after(chips);
      const treeSlot = container.querySelector("[data-public-lot-tree]");
      if (treeSlot && lots.some(lot => lot.product?.artisan?.workshopName)) {
        treeSlot.replaceChildren(renderPublicLotTree(lots));
        treeSlot.hidden = false;
      }
    } catch {
      // Silent fallback: keep neutral placeholder and render zero chip containers.
    }
  }
  const requiredRole = bidding || workshop ? "Nghệ nhân" : journal || quoteId ? "Người mua đã tạo yêu cầu" : "Người mua hoặc Ban quản lý";
  let activeLoad;
  let visibleView;
  let busy = false;
  let confirming = false;
  const mutations = createSubmitGuard();
  let loading = false;
  let focusAssignments = bidding && location.hash === "#don-phan-cong";
  const pages = new Map();
  const openSections = new Set();

  let restoreFocus;

  function syncControls() {
    const locked = busy || loading || mutations.pending;
    if (locked) restoreFocus ??= keepFocus(status);
    refresh.disabled = content.inert = locked;
    syncToolbar();
    if (!locked) {
      restoreFocus?.();
      restoreFocus = undefined;
    }
  }

  function button(label, action, type = "button", options = {}) {
    const control = document.createElement("button");
    control.className = "button button-" + (options.variant ?? "outline");
    control.type = type;
    control.textContent = label;
    if (action) control.addEventListener("click", async () => {
      if (busy || confirming || loading || mutations.pending) return;
      if (options.confirm) {
        const profile = account.profile;
        confirming = true;
        let confirmed;
        try {
          confirmed = await confirmAction({ ...options.confirm, trigger: control, signal: visibleView?.controller.signal });
        } finally { confirming = false; }
        if (!confirmed || busy || loading || profile !== account.profile || !control.isConnected) return;
      }
      await act(control, action, { preserveOnConflict: options.preserveOnConflict });
    });
    return control;
  }

  function form(markup, label, submit, { primary = false, secondary, prepare, preserveOnConflict = false } = {}) {
    const node = document.createElement("form");
    node.className = "account-form";
    node.innerHTML = markup;
    const control = button(label, null, "submit");
    if (primary) control.className = "button button-primary";
    const feedback = paragraph("");
    feedback.className = "trade-feedback";
    feedback.setAttribute("role", "status");
    if (secondary) {
      const actions = document.createElement("div");
      actions.className = "trade-toolbar";
      const alt = button(secondary.label, null, "submit");
      alt.dataset.submitMode = secondary.mode;
      actions.append(control, alt);
      node.append(actions, feedback);
    } else {
      node.append(control, feedback);
    }
    bindFormErrors(node);
    node.addEventListener("submit", async event => {
      event.preventDefault();
      if (busy || confirming || loading || mutations.pending) return;
      clearFormErrors(node);
      const activeControl = event.submitter?.closest("button") || control;
      const values = new FormData(node);
      if (!prepare) return act(activeControl, () => submit(values, activeControl.dataset.submitMode), { preserveOnConflict });
      const profile = account.profile;
      confirming = true;
      let payload;
      try {
        payload = await prepare(values, activeControl);
      } catch (error) {
        if (profile === account.profile && node.isConnected && !showFormErrors(node, error.fields)) {
          feedback.textContent = error.message;
        }
        return;
      } finally {
        confirming = false;
      }
      if (payload && profile === account.profile && node.isConnected) {
        await act(activeControl, () => submit(payload), { preserveOnConflict });
      }
    });
    return node;
  }

  async function act(control, action, { preserveOnConflict = false } = {}) {
    if (busy || confirming || loading || mutations.pending) return;
    const profile = account.profile;
    const fields = control.closest("form");
    const feedback = fields?.querySelector(".trade-feedback") || status;
    const listKey = control.closest("[data-refresh-list]")?.dataset.refreshList;
    const savedScrollY = window.scrollY;
    let failure;
    let conflictReload = false;
    let saved = false;
    restoreFocus ??= keepFocus(status);
    busy = true;
    syncControls();
    setStatus("");
    try {
      await mutations.run(control, async ({ keepLocked }) => {
        const result = await action();
        if (result === false) {
          feedback.textContent = "";
          return;
        }
        if (profile === account.profile) {
          if (typeof result === "string") {
            keepLocked();
            location.assign(result);
            return;
          }
          const message = result?.message || "Đã lưu.";
          feedback.textContent = message;
          const refreshed = result?.refresh && refreshLists(visibleView?.reloadLists, result.refresh);
          if (result?.stay) {
            edited.delete(fields);
          } else if (refreshed) {
            const view = visibleView;
            await refreshed;
            if (profile === account.profile && view === visibleView) setStatus(message);
          } else await load(message, savedScrollY);
          saved = true;
          if (fields && !paused && profile === account.profile) saveFeedback?.success(message);
        }
      }, { lockControls: fields?.querySelectorAll('button[type="submit"]'),
        statusEl: feedback, pendingLabel: fields ? "Đang lưu…" : "Đang xử lý…", onUnlock: syncControls });
    } catch (error) {
      if (profile === account.profile) {
        failure = error;
        conflictReload = !preserveOnConflict && error.status === 409 && [
          "BID_STATE_CHANGED",
          "ARTISAN_UNAVAILABLE",
          "STALE_STOCK",
          "STALE_PRODUCT",
          "ALREADY_ASSIGNED",
          "QUOTE_EXPIRED",
          "QUOTE_CHANGED",
          "LATE_DELIVERY_CONFIRMATION_REQUIRED",
        ].includes(error.code);
      }
    } finally {
      busy = false;
      syncControls();
      if ((saved || conflictReload) && profile === account.profile && !workshop && !journal) {
        refreshBackofficeBadge(bidding ? "bidding" : "wholesale");
      }
      if (saved && profile === account.profile) restoreScroll(savedScrollY);
      if (failure) {
        if (conflictReload) {
          const refreshed = listKey && refreshLists(visibleView?.reloadLists, [listKey]);
          if (refreshed) {
            setStatus(reloadedMessage(failure));
            await refreshed;
          } else await load(reloadedMessage(failure), savedScrollY);
        } else {
          feedback.textContent = fields && showFormErrors(fields, failure.fields) ? "" : failure.message;
        }
      }
    }
  }
  function discardView() {
    updateMetadata();
    visibleView?.controller.abort();
    visibleView = undefined;
    content.replaceChildren();
    breadcrumb?.setCurrent(breadcrumbLabel);
  }

  function showLoadError(options) {
    errorSlot.replaceChildren(createErrorState({ requiredRole, live: "assertive", ...options }));
    syncErrorSlot();
  }

  const profileKey = profile => profile
    ? `${profile.id ?? ""}:${profile.role ?? ""}:${profile.artisan?.verificationStatus ?? ""}:${Boolean(profile.artisan?.isSuspended)}`
    : "GUEST";
  let settledProfileKey;
  let paused = false;
  async function load(message, savedScrollY = window.scrollY) {
    if (paused) return;
    if (activeLoad !== visibleView?.controller) activeLoad?.abort();
    const controller = activeLoad = new AbortController();
    const { signal } = controller;
    const root = document.createDocumentFragment();
    clearError();
    loading = true;
    syncControls();
    const skeleton = !content.childElementCount && createSkeleton("card-list", { count: 2 });
    if (skeleton) {
      content.append(skeleton);
      signal.addEventListener("abort", () => skeleton.remove(), { once: true });
    }
    setRefreshHidden(true);
    setCatalogLinkHidden(false);
    setStatus("Đang xác minh tài khoản…");
    let profile;
    try {
      profile = account.profile ?? await account.resolveProfile();
    } catch (error) {
      if (signal.aborted) return;
      discardView();
      setStatus("");
      showLoadError({ error, onRetry: () => load() });
      loading = false;
      syncControls();
      return;
    }
    if (signal.aborted) return;
    settledProfileKey = profileKey(profile);
    if (query && !quoteId && !journal && !bidding && !workshop) {
      const heading = profile?.role === "ADMIN" ? "Điều phối đặt sỉ" : title;
      container.querySelector("[data-area]").textContent =
        profile?.role === "ADMIN" ? "Ban quản lý làng nghề" : profile?.role === "ARTISAN" ? "Không gian nghệ nhân" : "Kết nối với xưởng";
      container.querySelector("h1").textContent = heading;
      document.title = heading + " · vCraft";
    }
    loading = Boolean(profile);
    syncControls();
    setRefreshHidden(!profile);
    const showRetailHistory = profile?.role === "BUYER" && Boolean(openRetailHistory);
    const showMyOrders = profile?.role === "BUYER" && Boolean(myOrdersLink);
    if (retailHistory) retailHistory.hidden = !showRetailHistory;
    if (myOrdersLink) myOrdersLink.hidden = !showMyOrders;
    if (journalOrderLinks) journalOrderLinks.hidden = !showRetailHistory && !showMyOrders;
    if (!profile) {
      discardView();
      if (journalIndex) {
        const login = button("Đăng nhập để xem đơn của tôi");
        login.addEventListener("click", () => account.requireSignIn("journal"));
        content.replaceChildren(login);
      } else if (journal || quoteId) {
        account.requireSignIn(journal ? "journal" : "quote");
      } else if (!workshop && !bidding) {
        const signIn = button("Đăng nhập để đặt sỉ");
        signIn.addEventListener("click", account.open);
        const welcome = document.createElement("div");
        welcome.className = "wholesale-welcome";
        welcome.innerHTML = `
          <div>
            <h2>Đặt dệt theo yêu cầu</h2>
            <ol class="order-steps">
              <li><strong>Gửi yêu cầu</strong>Chọn mẫu lụa, số lượng và ngày cần hàng.</li>
              <li><strong>Chọn xưởng</strong>Chỉ định xưởng hoặc nhờ ban quản lý kết nối.</li>
              <li><strong>Xác nhận đơn</strong>So sánh báo giá rồi theo dõi tiến độ dệt qua nhật ký lô.</li>
            </ol>
            <div class="trade-toolbar"><a class="text-link" href="${sitePaths.catalog}">Xem mẫu lụa</a></div>
          </div>
          <img src="${asset("weaving-detail.webp")}" alt="Con thoi trên khung cửi">`;
        signIn.className = "button button-primary";
        welcome.querySelector(".trade-toolbar").prepend(signIn);
        content.replaceChildren(welcome);
      } else {
        showLoadError({ kind: "auth", title: "Đăng nhập để xem " + title.toLowerCase() });
      }
      setStatus("");
      loading = false;
      syncControls();
      return;
    }
    setStatus(journal ? "Đang tải nhật ký lô…" : workshop ? "Đang tải hồ sơ xưởng…" : "Đang tải yêu cầu…");
    try {
      const reloadLists = new Map();
      const initialLists = visibleView ? [] : null;
      let currentLabel;
      let detailCode;
      const tools = {
        button, form, query, quoteId, bidQuoteId, signal,
        setBreadcrumbLabel(label, code) { currentLabel = label; detailCode = code; },
        isSuspended: profile.artisanProfile?.isSuspended,
        verificationStatus: profile.artisanProfile?.verificationStatus,
        rejectionReason: profile.artisanProfile?.rejectionReason,
        list(target, options, parentSignal = signal) {
          const reload = mountPageList(target, { ...options, state: pages, signal: parentSignal });
          if (parentSignal === signal) {
            target.dataset.refreshList = options.key;
            reloadLists.set(options.key, reload);
            initialLists?.push(reload.ready);
          }
        },
        expand: (target, options, parentSignal = signal) => expandable(target, { ...options, openSections, signal: parentSignal }),
      };
      if (journalIndex && profile.role === "ADMIN") {
        const { adminBatchesView } = await import("./wholesale/admin-batches.js");
        if (signal.aborted) return;
        await adminBatchesView(root, tools);
        visibleView?.controller.abort();
        visibleView = { controller, reloadLists };
        content.replaceChildren(root);
        setStatus("");
        setRefreshHidden(false);
        setCatalogLinkHidden(true);
        return;
      }
      if (journalIndex && profile.role !== "BUYER") {
        discardView();
        setStatus("");
        const actions = document.createElement("div");
        actions.className = "trade-toolbar";
        const workshopLink = document.createElement("a");
        workshopLink.className = "button button-primary";
        workshopLink.href = sitePaths.workshop;
        workshopLink.textContent = "Quản lý lô & in QR của xưởng";
        const assignLink = document.createElement("a");
        assignLink.className = "button button-outline";
        assignLink.href = sitePaths.bidding + "#don-phan-cong";
        assignLink.textContent = "Xem đơn đặt sỉ được phân công";
        actions.append(workshopLink, assignLink);
        content.append(paragraph("Quản lý tạo lô, ghi công đoạn, upload ảnh và tải/in tem QR của xưởng bạn tại Xưởng của tôi."), actions);
        setRefreshHidden(true);
        return;
      }
      if (quoteId && profile.role !== "BUYER") {
        discardView();
        setStatus("");
        setRefreshHidden(true);
        setCatalogLinkHidden(true);
        showLoadError({ kind: "forbidden" });
        return;
      }
      if ((bidding || workshop) && profile.role !== "ARTISAN") {
        discardView();
        setStatus("");
        setRefreshHidden(true);
        setCatalogLinkHidden(true);
        showLoadError({ kind: "forbidden" });
        return;
      }
      if (profile.role === "BUYER") {
        if (journalIndex) {
          const { mountJournalList } = await import("./exhibition.page.js");
          if (!signal.aborted) mountJournalList(root, tools);
        } else if (journal) {
          const { buyerJournalView } = await import("./wholesale/journal.js");
          if (!signal.aborted) await buyerJournalView(root, tools);
        } else {
          const { buyerView, buyerQuoteView } = await import("./wholesale/buyer.js");
          if (!signal.aborted) await (quoteId ? buyerQuoteView(root, tools) : buyerView(root, tools));
        }
      } else if (profile.role === "ARTISAN") {
        if (workshop) {
          const { workshopView } = await import("./my-workshop.page.js");
          if (!signal.aborted) await workshopView(root, tools);
        } else {
          const { artisanView, artisanBidView } = await import("./wholesale/artisan.js");
          if (signal.aborted) return;
          if (bidQuoteId) await artisanBidView(root, tools);
          else artisanView(root, tools);
        }
      } else if (profile.role === "ADMIN") {
        const { adminView } = await import("./wholesale/admin.js");
        if (signal.aborted) return;
        adminView(root, tools);
      }
      // Keep the current layout until its replacement has real list rows.
      if (initialLists?.length) await Promise.all(initialLists);
      if (signal.aborted || profile !== account.profile || !container.isConnected) return;
      updateMetadata(detailCode);
      visibleView?.controller.abort();
      visibleView = { controller, reloadLists };
      preserveScroll(() => {
        content.replaceChildren(root);
        breadcrumb?.setCurrent(currentLabel ?? breadcrumbLabel);
        setStatus(message || "");
      }, savedScrollY);
      if (focusAssignments) {
        content.querySelector("#don-phan-cong")?.scrollIntoView();
        focusAssignments = false;
      }
    } catch (error) {
      if (!signal.aborted) {
        controller.abort();
        if ([401, 403, 404].includes(error.status)) discardView();
        if (error.status === 403) {
          setRefreshHidden(true);
          setCatalogLinkHidden(true);
        }
        setStatus(message ? message + " Chưa tải lại được dữ liệu." : "");
        showLoadError({
          error, onRetry: () => load(), actions: error.status === 404
            ? [{ label: "Về danh sách", href: journal ? sitePaths.journal : bidding ? sitePaths.bidding : sitePaths.wholesale }]
            : [],
        });
      }
    } finally {
      if (skeleton) skeleton.remove();
      if (controller === activeLoad) {
        loading = false;
        syncControls();
      }
    }
  }

  bindPageLifecycle(() => {
    paused = true;
    updateMetadata();
    activeLoad?.abort();
    visibleView?.controller.abort();
    recentController?.abort();
  }, () => {
    paused = false;
    load();
    if (!recentLoaded) loadRecentLots();
  });
  account.onChange((nextProfile) => {
    const nextKey = profileKey(nextProfile ?? account.profile);
    if (settledProfileKey === undefined || nextKey === settledProfileKey) return;
    settledProfileKey = undefined;
    saveFeedback?.clear();
    pages.clear();
    openSections.clear();
    discardView();
    load();
  });
  const edited = new WeakSet();
  function markEdited(event) {
    if (event.target.form) edited.add(event.target.form);
  }
  content.addEventListener("input", markEdited);
  content.addEventListener("change", markEdited);
  refresh.addEventListener("click", async () => {
    if (busy || confirming || loading || mutations.pending) return;
    const view = visibleView;
    const refreshWorkshop = bidding && account.profile?.role === "ARTISAN";
    const listsOnly = !refreshWorkshop && !quoteId && !workshop && view?.reloadLists.size;
    // Refreshing the buyer's lists leaves the creation form intact.
    const replaced = content.querySelectorAll(listsOnly ? "[data-refresh-list] form" : "form");
    if ([...replaced].some(node => edited.has(node))) {
      confirming = true;
      try {
        const discard = await confirmAction({
          title: "Tải lại và bỏ thay đổi?", message: "Thông tin chưa lưu trên biểu mẫu sẽ bị mất.",
          confirmLabel: "Bỏ thay đổi và tải lại", cancelLabel: "Tiếp tục nhập",
          tone: "warning", trigger: refresh, signal: view?.controller.signal,
        });
        if (!discard || view !== visibleView || view?.controller.signal.aborted) return;
      } finally { confirming = false; }
    }
    if (!workshop && !journal) refreshBackofficeBadge(bidding ? "bidding" : "wholesale");
    if (refreshWorkshop) {
      confirming = true;
      try {
        if (await account.refreshWorkshop() === false && view === visibleView) {
          if (!view?.reloadLists.size || !refreshLists(view.reloadLists)) load();
        }
      }
      catch (error) { if (view === visibleView) setStatus(error.message); }
      finally { confirming = false; syncControls(); }
      return;
    }
    const refreshed = listsOnly && refreshLists(view.reloadLists);
    if (!refreshed) {
      load();
      return;
    }
    setStatus("");
  });
  syncToolbar();
  syncErrorSlot();
  loadRecentLots();
  load();
}

function expandable(target, { key, label, mount, openSections, signal, defaultOpen = false }) {
  const details = document.createElement("details");
  details.className = "trade-batch";
  const summary = document.createElement("summary");
  summary.textContent = label;
  details.append(summary);
  target.append(details);
  let mounted = false;
  details.addEventListener("toggle", () => {
    if (signal.aborted) return;
    if (!details.open) {
      openSections.delete(key);
      return;
    }
    openSections.add(key);
    if (!mounted) {
      mounted = true;
      mount(details);
    }
  });
  details.open = defaultOpen || openSections.has(key);
}
