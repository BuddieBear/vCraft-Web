import { faqCategories, faqItems, filterFaqItems, villageContactInfo } from "../data/village-faq.js";
import { homeContactId, homeFaqId, sitePaths } from "../site-paths.js";
import { icon } from "./ui.js";
import { bindDebouncedSearch, bindPageLifecycle } from "./async-control.js";

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderFaqSection() {
  const section = createElement("section", "village-faq");
  section.id = homeFaqId;
  section.setAttribute("aria-labelledby", "faq-title");

  const shell = createElement("div", "section-shell");

  const headingWrap = createElement("div", "section-heading");
  const headingCopy = createElement("div");
  const eyebrow = createElement("p", "eyebrow");
  eyebrow.append(createElement("span"), document.createTextNode(" Giải đáp giao thương & truy xuất"));
  const title = createElement("h2", "", "Câu hỏi thường gặp");
  title.id = "faq-title";
  const subtitle = createElement("p", "", "Hướng dẫn mua lẻ, quy trình đặt sỉ nhiều xưởng, theo dõi lô sản xuất và cơ chế bảo đảm của Ban quản lý Nha Xá.");
  headingCopy.append(eyebrow, title, subtitle);
  headingWrap.append(headingCopy);

  const toolbar = createElement("div", "faq-toolbar");
  const filters = createElement("div", "faq-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Lọc câu hỏi theo chủ đề");

  const actions = createElement("div", "faq-actions");
  const searchLabel = createElement("label");
  const srLabel = createElement("span", "sr-only", "Tìm nhanh câu hỏi");
  const search = createElement("input", "faq-search");
  search.type = "search";
  search.name = "faqQuery";
  search.placeholder = "Tìm nhanh câu hỏi…";
  search.autocomplete = "off";
  search.setAttribute("aria-controls", "faq-list");
  searchLabel.append(srLabel, search);

  const toggleAll = createElement("button", "button button-outline", "Mở tất cả");
  toggleAll.type = "button";
  toggleAll.setAttribute("aria-expanded", "false");
  actions.append(searchLabel, toggleAll);
  toolbar.append(filters, actions);

  const status = createElement("p", "faq-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const list = createElement("div", "faq-list");
  list.id = "faq-list";

  let activeCategory = "all";
  let allExpanded = false;

  function renderFilterChips() {
    filters.replaceChildren();
    for (const category of faqCategories) {
      const chip = createElement("button", "faq-chip", category.label);
      chip.type = "button";
      chip.dataset.faqCategory = category.id;
      chip.setAttribute("aria-pressed", String(category.id === activeCategory));
      chip.addEventListener("click", () => {
        searchControl.cancel();
        activeCategory = category.id;
        renderFilterChips();
        renderFaqList();
      });
      filters.append(chip);
    }
  }

  function renderFaqList() {
    const matches = filterFaqItems(faqItems, {
      category: activeCategory,
      query: search.value,
    });

    list.replaceChildren();

    if (!matches.length) {
      const empty = createElement("div", "faq-empty");
      empty.append(createElement("p", "", "Không tìm thấy câu hỏi phù hợp với từ khóa hiện tại."));
      const reset = createElement("button", "button button-outline", "Xóa bộ lọc");
      reset.type = "button";
      reset.addEventListener("click", () => {
        searchControl.cancel();
        activeCategory = "all";
        search.value = "";
        renderFilterChips();
        renderFaqList();
        search.focus();
      });
      empty.append(reset);
      list.append(empty);
    } else {
      for (const item of matches) {
        const details = createElement("details", "faq-item");
        details.open = allExpanded;

        const summary = createElement("summary", "", item.question);
        const answer = createElement("div", "faq-answer");
        answer.append(createElement("p", "", item.answer));
        if (item.linkLabel && item.linkHref) {
          const link = createElement("a", "text-link", item.linkLabel + " ");
          link.href = item.linkHref;
          link.insertAdjacentHTML("beforeend", icon("arrow"));
          answer.append(link);
        }
        details.append(summary, answer);
        list.append(details);
      }
    }

    status.textContent = `${matches.length} câu hỏi phù hợp`;
    toggleAll.textContent = allExpanded ? "Thu gọn tất cả" : "Mở tất cả";
    toggleAll.setAttribute("aria-expanded", String(allExpanded));
  }

  toggleAll.addEventListener("click", () => {
    searchControl.cancel();
    allExpanded = !allExpanded;
    renderFaqList();
  });
  const searchControl = bindDebouncedSearch(search, { delay: 200, onSearch: renderFaqList });
  bindPageLifecycle(persisted => {
    if (persisted) searchControl.cancel();
    else searchControl.dispose();
  }, renderFaqList);

  renderFilterChips();
  renderFaqList();

  shell.append(headingWrap, toolbar, status, list);
  section.append(shell);
  return section;
}

function renderContactSection(showAboutIntro, showCraftSteps) {
  const section = createElement("section", "village-contact");
  section.id = homeContactId;
  section.setAttribute("aria-labelledby", "contact-title");

  const shell = createElement("div", "section-shell");
  const grid = createElement("div", "village-contact-grid");

  const story = createElement("div", "village-contact-story");
  const eyebrow = createElement("p", "eyebrow");
  eyebrow.append(createElement("span"), document.createTextNode(" Bảo tồn nghề dệt truyền thống"));
  const title = createElement("h2", "", villageContactInfo.title);
  title.id = "contact-title";
  story.append(eyebrow, title);

  if (showAboutIntro) {
    story.append(createElement("p", "village-contact-subtitle", villageContactInfo.subtitle));
  }
  for (const paragraph of villageContactInfo.heritageParagraphs) {
    story.append(createElement("p", "", paragraph));
  }

  if (showCraftSteps) {
    const steps = createElement("ol", "village-craft-steps");
    villageContactInfo.craftSteps.forEach((stepName, index) => {
      const li = createElement("li");
      const stepNum = createElement("span", "village-craft-step-index", `0${index + 1}`);
      const stepLabel = createElement("strong", "", stepName);
      li.append(stepNum, stepLabel);
      steps.append(li);
    });
    story.append(steps);
  }

  const commitment = createElement("aside", "village-commitment");
  commitment.append(
    createElement("strong", "", villageContactInfo.commitmentTitle),
    createElement("p", "", villageContactInfo.commitmentText),
  );
  story.append(commitment);

  const card = createElement("aside", "village-contact-card");
  card.setAttribute("aria-label", "Thông tin liên hệ Ban quản lý");
  card.append(createElement("h3", "", "Thông tin liên hệ Ban quản lý"));

  const meta = createElement("dl", "village-contact-meta");
  for (const [label, value] of [
    ["Địa chỉ", villageContactInfo.address],
    ["Giờ đón khách trải nghiệm", villageContactInfo.visitingHours],
    ["Email Ban quản lý", villageContactInfo.supportEmail],
  ]) {
    meta.append(createElement("dt", "", label), createElement("dd", "", value));
  }
  card.append(meta, createElement("p", "village-contact-note", villageContactInfo.supportNote));

  const actions = createElement("nav", "village-contact-actions");
  actions.setAttribute("aria-label", "Liên kết nhanh tới bản đồ và dịch vụ");
  for (const [label, href, btnClass] of [
    ["Mở bản đồ làng nghề", sitePaths.map, "button button-primary"],
    ["Nhật ký lô của tôi", sitePaths.journal, "button button-outline"],
    ["Gửi yêu cầu đặt sỉ", sitePaths.wholesale, "button button-outline"],
  ]) {
    const link = createElement("a", btnClass, label);
    link.href = href;
    actions.append(link);
  }
  card.append(actions);

  grid.append(story, card);
  shell.append(grid);
  section.append(shell);
  return section;
}

export function mountVillageFaqAndContact(container, { showAboutIntro = false, showCraftSteps = true } = {}) {
  const faqSection = renderFaqSection();
  const contactSection = renderContactSection(showAboutIntro, showCraftSteps);
  container.append(faqSection, contactSection);
  return { faqSection, contactSection };
}
