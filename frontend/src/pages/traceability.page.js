import { setEvidenceImage } from "../api/http.js";
import { icon } from "../components/ui.js";
import { productionStepTitles } from "../data/production-steps.js";
import { formatDateVN } from "../data/formatters.js";
import { BACKFILL_NOTICE, isBackfilled, recordedNote } from "../components/public-lots.js";

export function batchProgress(batch) {
  const steps = productionStepTitles(batch.productionSteps);
  const count = batch._count?.logs ?? batch.logs.length;
  const latest = batch.logs.at(-1);
  const group = document.createElement("div");
  group.className = "journal-progress";
  const caption = document.createElement("strong");
  caption.textContent = batch.status === "COMPLETED" ? "Đã hoàn thành"
    : count === steps.length ? "Chờ xưởng xác nhận hoàn thành"
    : (count ? "Tiếp theo · " : "Chờ bắt đầu · ") + steps[count];
  const meter = document.createElement("progress");
  meter.max = steps.length;
  meter.value = count;
  meter.setAttribute("aria-label", "Số công đoạn đã ghi nhận của lô " + batch.batchCode);
  const label = document.createElement("span");
  label.textContent = count + "/" + steps.length + " công đoạn";
  group.append(caption, label, meter);
  if (latest) {
    const note = document.createElement("small");
    note.textContent = "Đã ghi nhận · " + latest.stageTitle + " · " + formatDateVN(latest.loggedAt);
    group.append(note);
  }
  return group;
}

export function renderTimeline(target, batch, accordion) {
  const heading = document.createElement("h3");
  heading.textContent = batch.product.name + " · " + batch.product.artisan.workshopName;
  target.classList.add("batch-timeline");
  target.replaceChildren(heading, batchProgress(batch));
  if (batch.logs.some(isBackfilled)) {
    const notice = document.createElement("p");
    notice.className = "lot-backfill";
    notice.textContent = BACKFILL_NOTICE;
    target.append(notice);
  }
  if (batch.logs.length) target.append(stageList(batch.logs, accordion));
  else {
    const pending = document.createElement("p");
    pending.textContent = "Lô chưa có công đoạn nào được ghi nhận.";
    target.append(pending);
  }
}

function stageList(logs, accordion) {
  const stages = document.createElement("div");
  stages.className = "stage-list";
  for (const [index, log] of logs.entries()) {
    const stage = document.createElement("details");
    stage.name = accordion;
    stage.open = index === logs.length - 1;
    stage.innerHTML = `<summary><span class="stage-number"></span><span class="stage-overview"></span>${icon("plus")}</summary>`;
    stage.querySelector(".stage-number").textContent = String(index + 1).padStart(2, "0");
    stage.querySelector(".stage-overview").textContent = log.stageTitle;
    const body = document.createElement("div");
    body.className = "stage-note";
    renderStageNote(body, log);
    body.append(stageMedia(log));
    stage.append(body);
    stages.append(stage);
  }
  return stages;
}

function renderStageNote(target, log) {
  if (log.loggedAt) {
    const time = document.createElement("time");
    time.dateTime = log.loggedAt;
    time.textContent = formatDateVN(log.loggedAt);
    target.append(time);
  }
  if (log.createdAt) {
    const recorded = document.createElement("p");
    const small = document.createElement("small");
    small.textContent = recordedNote(log);
    recorded.append(small);
    target.append(recorded);
  }
  const note = document.createElement("p");
  note.textContent = log.description;
  target.append(note);
}

function stageMedia(log) {
  const media = document.createElement("div");
  media.className = "stage-media";
  for (const path of log.evidenceImageUrls) {
    const image = document.createElement("img");
    image.width = 480;
    image.height = 360;
    image.loading = "lazy";
    image.decoding = "async";
    image.alt = `Minh chứng công đoạn ${log.stageTitle}`;
    image.referrerPolicy = "no-referrer";
    if (setEvidenceImage(image, path)) media.append(image);
  }
  return media;
}
