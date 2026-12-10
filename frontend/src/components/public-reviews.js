import { mediaUrl, request } from "../api/http.js";
import { bindPageLifecycle, createLatestRequest } from "./async-control.js";
import { icon, keepFocus } from "./ui.js";

const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeZone: "Asia/Ho_Chi_Minh" });
const ratings = [5, 4, 3, 2, 1];
const filterValues = [0, ...ratings];
let nextSection = 0;

function renderReview(review, workshop) {
  const item = document.createElement("li");
  const header = document.createElement("header");
  const author = document.createElement("strong");
  const time = document.createElement("time");
  const rating = document.createElement("p");
  const comment = document.createElement("p");
  author.textContent = review.buyer.fullName;
  time.dateTime = review.createdAt;
  time.textContent = date.format(new Date(review.createdAt));
  header.append(author, time);
  rating.className = "public-review-rating";
  rating.textContent = [
    `${review.rating}/5 sao`,
    workshop && (review.targetType === "ARTISAN" ? "Về xưởng" : "Về sản phẩm"),
  ].filter(Boolean).join(" · ");
  if (review.isVerifiedPurchase) {
    const badge = document.createElement("span");
    badge.className = "review-verified-badge";
    badge.innerHTML = icon("check");
    badge.append("Đã mua xác minh");
    rating.append(" ", badge);
  }
  comment.className = "public-review-comment";
  comment.textContent = review.comment;
  item.append(header, rating, comment);
  const gallery = document.createElement("div");
  gallery.className = "workshop-pictures";
  for (const url of review.mediaUrls) {
    const src = mediaUrl(url);
    if (!src) continue;
    const link = document.createElement("a");
    link.href = src;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    const image = document.createElement("img");
    image.src = src;
    image.width = 126;
    image.height = 95;
    image.alt = "Ảnh khách hàng đính kèm";
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    link.append(image);
    gallery.append(link);
  }
  if (gallery.childElementCount) item.append(gallery);
  return item;
}

function renderDistribution(distribution, total) {
  return ratings.map(rating => {
    const count = distribution?.[rating] ?? 0;
    const percentage = total ? Math.round(count / total * 100) : 0;
    const row = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = `${rating} sao`;
    const track = document.createElement("span");
    track.className = "review-bar-track";
    track.setAttribute("aria-hidden", "true");
    const fill = document.createElement("span");
    fill.className = "review-bar-fill";
    fill.style.width = percentage + "%";
    track.append(fill);
    const amount = document.createElement("span");
    amount.textContent = `${number.format(count)} lượt · ${percentage}%`;
    row.append(label, track, amount);
    return row;
  });
}

export function mountPublicReviews(parent, { productSlug, workshopId }) {
  const workshop = Boolean(workshopId);
  const path = workshop ? "/reviews/artisans/" + encodeURIComponent(workshopId) : "/reviews/products/" + encodeURIComponent(productSlug);
  const titleId = "public-reviews-title-" + ++nextSection;
  const section = document.createElement("section");
  section.className = "public-reviews";
  section.setAttribute("aria-labelledby", titleId);
  section.innerHTML = `
    <h2 id="${titleId}">${workshop ? "Đánh giá về xưởng" : "Đánh giá sản phẩm"}</h2>
    <div class="public-review-overview" hidden>
      <div class="public-review-score">
        <span class="sr-only">Điểm trung bình</span>
        <strong data-review-score></strong>
        <span class="public-review-stars" aria-hidden="true">★★★★★<span>★★★★★</span></span>
        <p data-review-total></p>
      </div>
      <ul class="public-review-distribution" aria-label="Phân bổ theo mức sao"></ul>
    </div>
    <div class="public-review-filters" role="group" aria-label="Lọc đánh giá theo mức sao" hidden></div>
    <ul class="public-review-list"></ul>
    <p role="status"></p>
    <button class="button button-outline" type="button" data-review-all hidden>Xem tất cả đánh giá</button>
    <button class="button button-outline" type="button" data-review-more hidden>Xem thêm đánh giá</button>`;
  parent.append(section);
  const overview = section.querySelector(".public-review-overview");
  const score = section.querySelector("[data-review-score]");
  const total = section.querySelector("[data-review-total]");
  const stars = section.querySelector(".public-review-stars span");
  const distribution = section.querySelector(".public-review-distribution");
  const filters = section.querySelector(".public-review-filters");
  const list = section.querySelector(".public-review-list");
  const status = section.querySelector("[role=status]");
  const reset = section.querySelector("[data-review-all]");
  const more = section.querySelector("[data-review-more]");
  let rating = 0;
  let page = 1;
  const requests = createLatestRequest();
  let pending = false;

  const buttons = filterValues.map(value => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-outline";
    button.setAttribute("aria-pressed", String(value === rating));
    button.addEventListener("click", () => selectRating(value));
    filters.append(button);
    return button;
  });

  function selectRating(value) {
    if (rating === value) return;
    rating = value;
    page = 1;
    more.hidden = reset.hidden = true;
    buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(value === filterValues[index])));
    list.replaceChildren();
    load();
  }

  async function load() {
    const { signal, isCurrent } = requests.next();
    pending = true;
    const params = new URLSearchParams({ page, limit: 6 });
    if (rating) params.set("rating", rating);
    const restoreFocus = keepFocus(filters.querySelector('[aria-pressed="true"]'), status);
    more.disabled = true;
    list.setAttribute("aria-busy", "true");
    status.textContent = "Đang tải đánh giá…";
    try {
      const result = await request(path + "?" + params, { signal });
      if (!isCurrent() || !section.isConnected) return;
      const { totalReviews, averageRating } = result.summary;
      overview.hidden = filters.hidden = totalReviews === 0;
      if (totalReviews) {
        score.textContent = number.format(averageRating) + " / 5";
        total.textContent = number.format(totalReviews) + " đánh giá đã xác minh";
        stars.style.width = averageRating / 5 * 100 + "%";
        distribution.replaceChildren(...renderDistribution(result.distribution, totalReviews));
        buttons[0].textContent = `Tất cả (${number.format(totalReviews)})`;
        ratings.forEach((value, index) => {
          buttons[index + 1].textContent = `${value} sao (${number.format(result.distribution?.[value] ?? 0)})`;
        });
      }
      list.append(...result.data.map(review => renderReview(review, workshop)));
      const emptyRating = rating && page === 1 && result.data.length === 0 && totalReviews > 0;
      status.textContent = emptyRating ? `Chưa có đánh giá mức ${rating} sao.` : totalReviews === 0 ? "Chưa có đánh giá." : "";
      reset.hidden = !emptyRating;
      more.hidden = !result.pagination.hasNext;
      more.textContent = "Xem thêm đánh giá";
      page++;
    } catch {
      if (!isCurrent()) return;
      status.textContent = "Chưa tải được đánh giá.";
      more.textContent = "Thử lại";
      more.hidden = false;
    } finally {
      if (isCurrent()) {
        pending = false;
        more.disabled = false;
        list.removeAttribute("aria-busy");
        restoreFocus();
      }
    }
  }
  reset.addEventListener("click", () => {
    selectRating(0);
    buttons[0].focus();
  });
  more.addEventListener("click", load);
  bindPageLifecycle(() => requests.abort(), () => { if (pending && section.isConnected) load(); });
  load();
}
