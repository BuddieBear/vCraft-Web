export const NHA_XA_CENTER_LAT = 20.66024;
export const NHA_XA_CENTER_LNG = 106.02325;
export const NHA_XA_CENTER_LABEL = "Đang dùng tọa độ khu vực trung tâm làng lụa Nha Xá (ước lượng theo khu vực)";

function isCenterCoordinates(latValue, lngValue) {
  const lat = Number(latValue);
  const lng = Number(lngValue);
  return String(latValue ?? "").trim() !== ""
    && String(lngValue ?? "").trim() !== ""
    && Number.isFinite(lat)
    && Number.isFinite(lng)
    && Math.abs(lat - NHA_XA_CENTER_LAT) < 1e-6
    && Math.abs(lng - NHA_XA_CENTER_LNG) < 1e-6;
}

function notifyInput(input) {
  if (typeof Event !== "function" || typeof input.dispatchEvent !== "function") return;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function geolocationErrorMessage(error) {
  if (error?.code === 1) return "Bạn đã từ chối quyền truy cập vị trí. Hãy nhập tọa độ thủ công hoặc dùng tọa độ trung tâm làng lụa Nha Xá.";
  if (error?.code === 2) return "Không xác định được vị trí hiện tại. Hãy thử lại hoặc dùng tọa độ trung tâm làng lụa Nha Xá.";
  if (error?.code === 3) return "Quá thời gian chờ lấy vị trí hiện tại. Hãy thử lại hoặc nhập tọa độ thủ công.";
  return "Không lấy được vị trí hiện tại. Hãy nhập tọa độ thủ công hoặc dùng tọa độ trung tâm làng lụa Nha Xá.";
}

export function mountCoordinatePicker({ latInput, lngInput, container, after } = {}) {
  if (!latInput || !lngInput) return null;

  const picker = document.createElement("div");
  picker.className = "coordinate-picker";

  const actions = document.createElement("div");
  actions.className = "coordinate-picker-actions";
  actions.setAttribute("role", "group");
  actions.setAttribute("aria-label", "Công cụ chọn tọa độ xưởng");

  const centerButton = document.createElement("button");
  centerButton.type = "button";
  centerButton.className = "button button-outline coordinate-picker-button";
  centerButton.dataset.pickCenter = "";
  centerButton.textContent = "Dùng tọa độ trung tâm làng lụa Nha Xá";

  const geoButton = document.createElement("button");
  geoButton.type = "button";
  geoButton.className = "button button-outline coordinate-picker-button";
  geoButton.dataset.pickGeo = "";
  geoButton.textContent = "Lấy vị trí hiện tại";

  const status = document.createElement("p");
  status.className = "coordinate-picker-status field-hint";
  status.dataset.coordinateStatus = "";
  status.setAttribute("role", "status");

  actions.append(centerButton, geoButton);
  picker.append(actions, status);

  function setStatus(text, isCenter = false) {
    status.textContent = text;
    status.classList?.toggle?.("is-center-estimate", isCenter);
  }

  function syncCenterLabel() {
    if (isCenterCoordinates(latInput.value, lngInput.value)) {
      setStatus(NHA_XA_CENTER_LABEL, true);
    } else if (status.textContent === NHA_XA_CENTER_LABEL) {
      setStatus("", false);
    }
  }

  function applyCoordinates(latitude, longitude, message, isCenter) {
    if (latInput.disabled || lngInput.disabled || latInput.readOnly || lngInput.readOnly) return;
    latInput.value = String(latitude);
    lngInput.value = String(longitude);
    notifyInput(latInput);
    notifyInput(lngInput);
    setStatus(message, isCenter);
  }

  centerButton.addEventListener("click", () => {
    applyCoordinates(NHA_XA_CENTER_LAT, NHA_XA_CENTER_LNG, NHA_XA_CENTER_LABEL, true);
  });

  geoButton.addEventListener("click", () => {
    if (latInput.disabled || lngInput.disabled || latInput.readOnly || lngInput.readOnly) return;
    const geolocation = globalThis.navigator?.geolocation;
    if (!geolocation || typeof geolocation.getCurrentPosition !== "function") {
      setStatus("Trình duyệt không hỗ trợ lấy vị trí hiện tại. Hãy nhập tọa độ thủ công hoặc dùng tọa độ trung tâm làng lụa Nha Xá.", false);
      return;
    }
    geoButton.disabled = true;
    setStatus("Đang lấy vị trí hiện tại…", false);
    try {
      geolocation.getCurrentPosition(
        position => {
          geoButton.disabled = false;
          const lat = Number(position?.coords?.latitude);
          const lng = Number(position?.coords?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
            setStatus("Không đọc được tọa độ từ thiết bị. Hãy nhập tọa độ thủ công.", false);
            return;
          }
          const roundedLat = Number(lat.toFixed(6));
          const roundedLng = Number(lng.toFixed(6));
          applyCoordinates(roundedLat, roundedLng, `Đã điền vị trí hiện tại (${roundedLat}, ${roundedLng}).`, false);
        },
        error => {
          geoButton.disabled = false;
          setStatus(geolocationErrorMessage(error), false);
        },
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
      );
    } catch (error) {
      geoButton.disabled = false;
      setStatus(geolocationErrorMessage(error), false);
    }
  });

  latInput.addEventListener("input", syncCenterLabel);
  lngInput.addEventListener("input", syncCenterLabel);

  const form = latInput.form;
  form?.addEventListener?.("reset", () => {
    queueMicrotask(syncCenterLabel);
  });

  syncCenterLabel();

  if (after && typeof after.after === "function") after.after(picker);
  else if (container && typeof container.append === "function") container.append(picker);
  else latInput.closest?.(".workshop-coordinates")?.after?.(picker);

  return picker;
}
