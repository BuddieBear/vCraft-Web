const messages = {
  pending: ["Hồ sơ chờ xác minh", "Ban quản lý làng nghề Nha Xá đang xác minh hồ sơ. Bạn vẫn có thể hoàn thiện hồ sơ và chứng nhận. Quyền đăng sản phẩm công khai và chào giá sỉ sẽ mở sau khi xưởng được duyệt."],
  rejected: ["Hồ sơ bị từ chối", "Hãy chỉnh sửa hồ sơ hoặc bổ sung chứng nhận, sau đó nộp lại để Ban quản lý xác minh."],
  suspended: ["Xưởng đang bị đình chỉ", "Ban quản lý đã tạm ẩn sản phẩm khỏi danh mục và khóa đăng, sửa sản phẩm và chào giá mới. Bạn vẫn có thể xem đơn bán lẻ, báo giá đã gửi và nhật ký các lô đã tạo."],
  identity: ["Thay đổi định danh đang chờ duyệt", "Trang công khai tiếp tục hiển thị thông tin đã được xác minh cho đến khi Ban quản lý duyệt thay đổi."],
  approved: ["Xưởng đang hoạt động", ""],
};

function identityDiff(workshop) {
  const pending = workshop.pendingIdentity;
  const changes = [];
  if (workshop.workshopName !== pending.workshopName) changes.push(["Tên xưởng", workshop.workshopName, pending.workshopName]);
  if (workshop.address !== pending.address) changes.push(["Địa chỉ", workshop.address, pending.address]);
  if (Number(workshop.latitude) !== Number(pending.latitude) || Number(workshop.longitude) !== Number(pending.longitude)) {
    changes.push(["Tọa độ", [workshop.latitude, workshop.longitude].join(", "), [pending.latitude, pending.longitude].join(", ")]);
  }
  const diff = document.createElement("div");
  diff.className = "workshop-identity-diff";
  for (const [index, title] of ["Thông tin công khai hiện tại", "Thông tin định danh mới đang chờ BQL duyệt"].entries()) {
    const column = document.createElement("div");
    const heading = document.createElement("h3");
    heading.textContent = title;
    const list = document.createElement("dl");
    for (const [label, before, after] of changes) {
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = label;
      description.textContent = index === 0 ? before : after;
      list.append(term, description);
    }
    column.append(heading, list);
    diff.append(column);
  }
  return diff;
}

export function renderWorkshopStatusBanner(workshop) {
  const { verificationStatus, isSuspended, pendingIdentity, rejectionReason } = workshop;
  const tone = isSuspended ? "suspended" : verificationStatus === "REJECTED" ? "rejected"
    : verificationStatus !== "APPROVED" ? "pending" : pendingIdentity ? "identity" : "approved";
  const [title, message] = messages[tone];
  const banner = document.createElement("section");
  banner.className = "workshop-status-banner is-" + tone;
  banner.setAttribute("aria-label", "Trạng thái xưởng");
  const heading = document.createElement("h2");
  heading.textContent = title;
  const description = document.createElement("p");
  description.textContent = message || (workshop.isOpenForVisitors ? "Đang đón khách tham quan" : "Tạm đóng đón khách");
  banner.append(heading, description);
  if (tone === "rejected" && rejectionReason) {
    const reason = document.createElement("p");
    reason.className = "workshop-rejection-reason";
    reason.textContent = "Lý do từ chối · " + rejectionReason;
    banner.append(reason);
  }
  if (tone === "approved" && rejectionReason && !pendingIdentity) {
    const reason = document.createElement("p");
    reason.className = "workshop-rejection-reason is-identity-rejected";
    reason.textContent = "Yêu cầu đổi định danh gần nhất bị từ chối · " + rejectionReason + " — Xưởng vẫn đang hoạt động bình thường.";
    banner.append(reason);
  }
  if (verificationStatus === "APPROVED" && pendingIdentity) {
    if (tone === "suspended") {
      const pendingNote = document.createElement("p");
      pendingNote.textContent = "Xưởng hiện vẫn còn đề nghị thay đổi định danh đang chờ Ban quản lý duyệt.";
      banner.append(pendingNote);
    }
    banner.append(identityDiff(workshop));
  }
  return banner;
}
