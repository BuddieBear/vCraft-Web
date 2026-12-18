import { batchStatusLabel } from "../data/display-labels.js";
import { bindPageLifecycle, createLatestRequest } from "../components/async-control.js";
import { request } from "../api/http.js";
import { batchQr } from "../components/batch-qr.js";
import { keepFocus } from "../components/ui.js";
import { productionStepTitles } from "../data/production-steps.js";
import { privateBatchTracePath, signInPath, sitePaths } from "../site-paths.js";

const BATCH_CODE_PATTERN = /^[a-zA-Z0-9_-]{1,50}$/;

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

export function parseBatchLookupInput(raw) {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    return { error: "Vui lòng nhập mã lô hoặc dán đường dẫn QR cần tra cứu." };
  }

  let candidate = trimmed;
  let scope = "auto";
  let skipTraceChecks = false;

  if (trimmed.startsWith("/") || /^https?:\/\//i.test(trimmed)) {
    try {
      const parsedUrl = new URL(trimmed, "https://vcraft.local");
      if (/^\/trace\/product(?:\/|$)/i.test(parsedUrl.pathname)) {
        return { error: "Đường dẫn hướng dẫn sản xuất không phải mã lô. Hãy nhập mã lô cụ thể (vd: NX-004)." };
      }
      if (parsedUrl.pathname.replace(/\/+$/, "").toLowerCase() === sitePaths.journal && parsedUrl.searchParams.get("lo")) {
        candidate = parsedUrl.searchParams.get("lo").trim();
        skipTraceChecks = true;
      }
    } catch {
      // Fall back to the regular trace-path checks for malformed URLs.
    }
  }

  if (!skipTraceChecks) {
    const privateMatch = trimmed.match(/(?:^|\/)trace\/private\/([^/?#]+)\/?(?:[?#].*)?$/i);
    if (privateMatch) {
      const decoded = decodeSegment(privateMatch[1]);
      if (!decoded) {
        return { error: "Đường dẫn mã lô riêng tư không hợp lệ." };
      }
      candidate = decoded.trim();
      scope = "private";
    } else {
      const publicMatch = trimmed.match(/(?:^|\/)trace\/([^/?#]+)\/?(?:[?#].*)?$/i);
      if (publicMatch && publicMatch[1].toLowerCase() !== "product" && publicMatch[1].toLowerCase() !== "private") {
        const decoded = decodeSegment(publicMatch[1]);
        if (!decoded) {
          return { error: "Đường dẫn mã lô không hợp lệ." };
        }
        candidate = decoded.trim();
        scope = "public";
      }
    }
  }

  if (!BATCH_CODE_PATTERN.test(candidate)) {
    return {
      error: "Mã lô chỉ gồm chữ cái không dấu, chữ số, dấu gạch ngang (-) hoặc gạch dưới (_), tối đa 50 ký tự.",
    };
  }

  return { code: candidate, scope };
}

function createSummaryCard(data, { isPrivate = false } = {}) {
  const canonicalCode = data.batchCode;
  const totalSteps = productionStepTitles(data.productionSteps).length;
  const loggedSteps = Array.isArray(data.logs) ? data.logs.length : 0;
  const productName = data.product?.name || "Sản phẩm lụa Nha Xá";
  const workshopName = data.product?.artisan?.workshopName || "Xưởng dệt làng lụa Nha Xá";
  const href = isPrivate ? privateBatchTracePath(canonicalCode) : `/trace/${encodeURIComponent(canonicalCode)}`;
  const actionLabel = isPrivate ? "Mở nhật ký lô riêng tư" : "Xem nhật ký lô đầy đủ";
  const badgeClass = isPrivate ? "batch-badge batch-badge-private" : "batch-badge";
  const badgeLabel = isPrivate ? "Lô đơn sỉ riêng tư · Đã xác thực quyền xem" : "Lô công khai";

  const card = document.createElement("div");
  card.className = "batch-lookup-summary batch-preview";

  const badge = document.createElement("span");
  badge.className = badgeClass;
  badge.textContent = badgeLabel;

  const meta = document.createElement("dl");
  meta.className = "batch-lookup-meta";
  const rows = [
    ["Mã lô", canonicalCode],
    ["Sản phẩm", productName],
    ["Xưởng dệt", workshopName],
    ["Trạng thái", batchStatusLabel(data.status)],
    ["Công đoạn", `${loggedSteps}/${totalSteps} công đoạn đã ghi`],
  ];
  for (const [label, value] of rows) {
    const dt = document.createElement("dt");
    dt.textContent = label;
    const dd = document.createElement("dd");
    dd.textContent = value;
    meta.append(dt, dd);
  }

  const action = document.createElement("a");
  action.className = "button button-primary journal-open";
  action.href = href;
  action.textContent = actionLabel;

  card.append(badge, meta);
  if (!isPrivate && data.product?.description) {
    const description = document.createElement("p");
    description.dataset.description = "";
    description.textContent = data.product.description;
    card.append(description);
  }
  if (data.logs?.length) {
    const steps = document.createElement("ol");
    for (const log of data.logs) {
      if (!log.stageTitle) continue;
      const step = document.createElement("li");
      step.textContent = log.stageTitle;
      steps.append(step);
    }
    if (steps.childElementCount) card.append(steps);
  }
  card.append(action);
  return card;
}

function createNoticeCard({ message, actionLabel, actionHref, buttonClass = "button button-outline" }) {
  const notice = document.createElement("div");
  notice.className = "batch-lookup-notice";
  const paragraph = document.createElement("p");
  paragraph.textContent = message;
  notice.append(paragraph);
  if (actionLabel && actionHref) {
    const link = document.createElement("a");
    link.className = buttonClass;
    link.href = actionHref;
    link.textContent = actionLabel;
    notice.append(link);
  }
  return notice;
}

export function mountExhibition(container, account) {
  container.innerHTML = `
    <div class="exhibition-grid section-shell">
      <div class="exhibition-copy">
        <p class="eyebrow"><span></span>Truy xuất nguồn gốc</p>
        <h1 id="exhibition-title" class="page-title">Nhật ký lô</h1>
        <p>Nhập mã lô, dán đường dẫn QR hoặc chọn lô công khai bên cạnh để xem ảnh và mô tả từng công đoạn sản xuất tại Nha Xá.</p>
        <a class="text-link" href="${sitePaths.wholesale}">Theo dõi nhật ký đơn đặt sỉ của bạn</a>
      </div>
      <div class="exhibition-controls">
        <label class="batch-field">Lô sản xuất công khai <select id="batch-select" disabled><option value="" disabled selected>Chọn lô sản xuất</option></select></label>
        <form class="batch-search" novalidate>
          <label class="search-field"><span class="sr-only">Mã lô hoặc đường dẫn QR</span>
            <input name="code" autocomplete="off" placeholder="Nhập mã lô (vd: NX-004) hoặc dán link QR" maxlength="240">
          </label>
          <button type="submit" class="button button-outline">Tra cứu mã lô</button>
        </form>
        <div class="batch-samples" aria-label="Mã lô mẫu tra cứu nhanh" hidden></div>
         <p id="batch-lookup-error" class="exhibition-status" role="status" aria-live="polite"></p>
        <button type="button" class="text-button" data-retry hidden>Thử lại</button>
      </div>
      <div class="journal-qr"></div>
    </div>`;

  const select = container.querySelector("#batch-select");
  const target = container.querySelector(".journal-qr");
  const status = container.querySelector("[role=status]");
  const retry = container.querySelector("[data-retry]");
  const search = container.querySelector("form.batch-search");
  const input = search.elements.namedItem("code");
  const find = search.querySelector("button[type=submit]");
  const samplesContainer = container.querySelector(".batch-samples");

  const lookupRequests = createLatestRequest();
  const batchRequests = createLatestRequest();
  let paused = false;
  let lastLookupInput = null;
  let editingCode = false;
  const url = new URL(location.href);

  function currentRole() {
    return account?.profile?.role || null;
  }

  function setStatus(message, { isError = false } = {}) {
    status.textContent = message || "";
    status.classList.toggle("is-error", isError);
    input.setAttribute("aria-invalid", isError ? "true" : "false");
    if (isError) input.setAttribute("aria-describedby", "batch-lookup-error");
    else input.removeAttribute("aria-describedby");
  }

  function setCodeQuery(code) {
    if (!code) {
      if (!url.searchParams.has("lo")) return;
      url.searchParams.delete("lo");
      history.replaceState(history.state, "", url);
      return;
    }
    if (url.searchParams.get("lo") === code) return;
    url.searchParams.set("lo", code);
    history.replaceState(history.state, "", url);
  }

  function renderSampleChips(batches) {
    samplesContainer.replaceChildren();
    const top = batches.slice(0, 4);
    if (!top.length) {
      samplesContainer.hidden = true;
      return;
    }
    const label = document.createElement("span");
    label.className = "batch-samples-label";
    label.textContent = "Mã mẫu:";
    samplesContainer.append(label);
    for (const { batchCode } of top) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "batch-sample-chip";
      chip.textContent = batchCode;
      chip.addEventListener("click", () => {
        input.value = batchCode;
        submitLookup(batchCode);
      });
      samplesContainer.append(chip);
    }
    samplesContainer.hidden = false;
  }

  function renderPublicBatch(data, { updateUrl = true } = {}) {
    const canonicalCode = data.batchCode;
    const productName = data.product?.name;
    const optionLabel = productName ? `${canonicalCode} · ${productName}` : canonicalCode;
    const existing = [...select.options].find(option => option.value === canonicalCode);
    if (existing) existing.textContent = optionLabel;
    else select.add(new Option(optionLabel, canonicalCode));
    select.value = canonicalCode;
    select.disabled = false;
    if (!editingCode) input.value = canonicalCode;

    target.replaceChildren(
      createSummaryCard(data, { isPrivate: false }),
      batchQr(canonicalCode, { initiallyOpen: true }),
    );
    if (updateUrl) setCodeQuery(canonicalCode);
  }

  function renderPrivateBatch(data) {
    select.value = "";
    if (!editingCode) input.value = data.batchCode;
    target.replaceChildren(createSummaryCard(data, { isPrivate: true }));
    setCodeQuery(null);
  }

  function privateSignInHref(code) {
    return `${signInPath}?returnTo=${encodeURIComponent(privateBatchTracePath(code))}`;
  }

  async function handlePrivateScope(code, { signal, isCurrent }) {
    const role = currentRole();
    if (role === "BUYER" || role === "ARTISAN") {
      try {
        const { data } = await request(`/traceability/private/${encodeURIComponent(code)}/timeline`, { auth: true, signal });
        if (!isCurrent()) return;
        renderPrivateBatch(data);
        setStatus("");
      } catch (error) {
        if (!isCurrent()) return;
        if (error.status === 404) {
          setStatus(`Không tìm thấy lô riêng tư thuộc quyền xem của tài khoản hiện tại với mã “${code}”.`, { isError: true });
          target.replaceChildren();
        } else {
          throw error;
        }
      }
      return;
    }

    if (role === "ADMIN") {
      if (!isCurrent()) return;
      setStatus("");
      target.replaceChildren(createNoticeCard({
        message: "Nhật ký lô riêng tư chỉ hiển thị cho người mua đặt sỉ và xưởng dệt thực hiện đơn hàng đó.",
        actionLabel: "Mở trang điều phối đặt sỉ",
        actionHref: sitePaths.wholesale,
      }));
      return;
    }

    if (!isCurrent()) return;
    setStatus("Mã lô riêng tư yêu cầu đăng nhập đúng tài khoản mua hàng hoặc xưởng dệt.");
    target.replaceChildren(createNoticeCard({
      message: `Mã “${code}” là đường dẫn nhật ký lô riêng tư của đơn đặt sỉ. Đăng nhập để hệ thống tự động mở lại đúng lô này.`,
      actionLabel: "Đăng nhập để xem lô riêng tư",
      actionHref: privateSignInHref(code),
      buttonClass: "button button-primary",
    }));
  }

  async function handlePublicOrAutoScope(code, scope, { signal, isCurrent }, { updateUrl }) {
    try {
      const { data } = await request(`/traceability/by-code/${encodeURIComponent(code)}`, { signal });
      if (!isCurrent()) return;
      renderPublicBatch(data, { updateUrl });
      setStatus("");
    } catch (error) {
      if (!isCurrent()) return;
      if (error.status === 404 && scope === "auto") {
        const role = currentRole();
        if (role === "BUYER" || role === "ARTISAN") {
          try {
            const { data } = await request(`/traceability/private/${encodeURIComponent(code)}/timeline`, { auth: true, signal });
            if (!isCurrent()) return;
            renderPrivateBatch(data);
            setStatus("");
            return;
          } catch (privateError) {
            if (!isCurrent()) return;
            if (privateError.status !== 404) throw privateError;
          }
          setStatus(`Không tìm thấy lô công khai hoặc lô riêng tư thuộc quyền xem của bạn với mã “${code}”.`, { isError: true });
          target.replaceChildren();
          return;
        }

        if (role === "ADMIN") {
          setStatus(`Không tìm thấy lô công khai với mã “${code}”.`, { isError: true });
          target.replaceChildren(createNoticeCard({
            message: "Nếu đây là mã lô riêng tư của đơn đặt sỉ, nhật ký lô riêng tư chỉ hiển thị cho người mua và xưởng thực hiện đơn.",
            actionLabel: "Xem danh sách đơn đặt sỉ",
            actionHref: sitePaths.wholesale,
          }));
          return;
        }

        setStatus(`Không tìm thấy lô công khai với mã “${code}”.`, { isError: true });
        target.replaceChildren(createNoticeCard({
          message: "Nếu đây là mã lô riêng tư của đơn đặt sỉ, hãy đăng nhập đúng tài khoản mua hàng hoặc xưởng dệt để mở nhật ký.",
          actionLabel: "Đăng nhập để mở lô riêng tư",
          actionHref: privateSignInHref(code),
        }));
        return;
      }

      if (error.status === 404) {
        setStatus(`Không tìm thấy lô công khai với mã “${code}”.`, { isError: true });
        target.replaceChildren();
        return;
      }
      throw error;
    }
  }

  async function lookupCode(rawInput, { updateUrl = true } = {}) {
    if (paused) return;
    batchRequests.abort();
    const current = lookupRequests.next();
    const parsed = parseBatchLookupInput(rawInput);
    select.value = "";
    target.replaceChildren();
    if (parsed.error) {
      lastLookupInput = null;
      find.disabled = false;
      setStatus(parsed.error, { isError: true });
      return;
    }

    lastLookupInput = rawInput;
    const { code, scope } = parsed;
    const restoreFocus = keepFocus(input, status);

    find.disabled = true;
    setStatus("Đang tra cứu mã lô…");

    try {
      if (scope === "private") {
        await handlePrivateScope(code, current);
      } else {
        await handlePublicOrAutoScope(code, scope, current, { updateUrl });
      }
    } catch (error) {
      if (!current.isCurrent()) return;
      setStatus(error.message || "Không thể tra cứu mã lô. Vui lòng thử lại.", { isError: true });
    } finally {
      if (current.isCurrent()) {
        find.disabled = false;
        restoreFocus();
      }
    }
  }

  async function loadBatches() {
    if (paused) return;
    lookupRequests.abort();
    find.disabled = false;
    const { signal, isCurrent } = batchRequests.next();
    select.options.length = 1;
    select.disabled = true;
    renderSampleChips([]);
    target.replaceChildren();
    let errorMessage;
    retry.hidden = true;
    setStatus("Đang tải danh sách lô…");

    try {
      const { data } = await request("/traceability/public/recent", { signal });
      if (!isCurrent()) return;
      for (const { batchCode, product } of data) {
        const label = `${batchCode} · ${product.name}`;
        const option = [...select.options].find(item => item.value === batchCode);
        if (option) option.textContent = label;
        else select.add(new Option(label, batchCode));
      }
      renderSampleChips(data);
      select.disabled = select.options.length < 2;
    } catch (error) {
      if (!isCurrent()) return;
      errorMessage = error.message;
      retry.hidden = false;
    }

    if (editingCode) {
      setStatus(errorMessage || "", { isError: Boolean(errorMessage) });
      return;
    }
    const requestedCode = url.searchParams.get("lo");
    if (requestedCode) {
      input.value = requestedCode;
      await lookupCode(requestedCode, { updateUrl: false });
    } else if (select.options.length > 1) {
      await lookupCode(select.options[1].value, { updateUrl: false });
    } else {
      setStatus(errorMessage || "Chưa có lô công khai.", { isError: Boolean(errorMessage) });
    }
  }

  function submitLookup(code) {
    editingCode = false;
    lookupCode(code);
  }

  select.addEventListener("change", () => {
    if (!select.value) return;
    input.value = select.value;
    submitLookup(select.value);
  });

  search.addEventListener("submit", event => {
    event.preventDefault();
    submitLookup(input.value);
  });

  input.addEventListener("input", () => {
    editingCode = true;
    lastLookupInput = null;
    lookupRequests.abort();
    if (find.disabled || input.getAttribute("aria-invalid") === "true") setStatus("");
    find.disabled = false;
  });

  retry.addEventListener("click", loadBatches);

  const currentActor = () => account?.profile ? account.profile.id + ":" + currentRole() : null;
  let previousActor = currentActor();
  if (account?.onChange) {
    account.onChange(() => {
      const nextActor = currentActor();
      if (nextActor === previousActor) return;
      previousActor = nextActor;
      if (editingCode) {
        target.replaceChildren();
      } else if (lastLookupInput) {
        lookupCode(lastLookupInput);
      } else if (url.searchParams.get("lo")) {
        lookupCode(url.searchParams.get("lo"), { updateUrl: false });
      }
    });
  }
  bindPageLifecycle(() => {
    paused = true;
    lookupRequests.abort();
    batchRequests.abort();
    find.disabled = false;
  }, () => {
    paused = false;
    if (lastLookupInput && !editingCode) lookupCode(lastLookupInput, { updateUrl: false });
    else loadBatches();
  });
  loadBatches();
}
