export function getRetailProgressSteps(order) {
  const isPrepaid = order?.paymentMethod === "BANK_TRANSFER" || order?.paymentMethod === "VNPAY";
  const status = order?.status || "PENDING";
  const paid = order?.paymentStatus === "PAID"
    || order?.paymentStatus === "REFUNDED"
    || order?.paymentStatus === "PARTIALLY_REFUNDED";
  const confirmed = status === "CONFIRMED" || status === "SHIPPING" || status === "DELIVERED";
  const shipping = status === "SHIPPING";
  const delivered = status === "DELIVERED";

  if (!isPrepaid) {
    return [
      { key: "PLACED", label: "Đặt hàng", state: "done", sub: "" },
      {
        key: "CONFIRMED",
        label: confirmed ? "Đã xác nhận" : "Chờ xác nhận",
        state: status === "PENDING" ? "current" : (status === "CONFIRMED" ? "done-current" : "done"),
        sub: status === "PENDING" ? "Đang chờ xưởng" : (status === "CONFIRMED" ? "Đang chuẩn bị hàng" : ""),
      },
      {
        key: "SHIPPING",
        label: "Đang giao",
        state: delivered ? "done" : (shipping ? "current" : "pending"),
        sub: shipping ? "Đang vận chuyển" : "",
      },
      {
        key: "DELIVERED",
        label: "Giao thành công",
        state: delivered ? "done-current" : "pending",
        sub: delivered ? "Hoàn tất" : "",
      },
    ];
  }

  return [
    { key: "PLACED", label: "Đặt hàng", state: "done", sub: "" },
    {
      key: "CONFIRMED",
      label: confirmed ? "Đã xác nhận" : "Chờ xác nhận",
      state: status === "PENDING" ? "current" : "done",
      sub: status === "PENDING" ? "Đang chờ xưởng" : "",
    },
    {
      key: "PAID",
      label: paid ? "Đã thanh toán" : (shipping || delivered ? "Chưa đối chiếu" : "Chờ thanh toán"),
      state: paid ? (status === "CONFIRMED" ? "done-current" : "done") : (status === "CONFIRMED" ? "current" : "pending"),
      sub: !paid && status === "CONFIRMED" ? "Cần xác nhận để giao" : "",
    },
    {
      key: "SHIPPING",
      label: "Đang giao",
      state: delivered ? "done" : (shipping ? "current" : "pending"),
      sub: shipping ? "Đang vận chuyển" : "",
    },
    {
      key: "DELIVERED",
      label: "Giao thành công",
      state: delivered ? "done-current" : "pending",
      sub: delivered ? "Hoàn tất" : "",
    },
  ];
}

function stepClassName(state) {
  if (state === "done") return "retail-step is-done";
  if (state === "done-current") return "retail-step is-done is-current";
  if (state === "current") return "retail-step is-current";
  return "retail-step is-pending";
}

export function renderRetailProgressStepper(order) {
  if (order?.status === "CANCELLED") {
    const cancelled = document.createElement("div");
    cancelled.className = "retail-order-stepper is-cancelled";
    cancelled.setAttribute("role", "status");
    cancelled.setAttribute("aria-label", "Tiến trình đơn hàng");

    const node = document.createElement("span");
    node.className = "retail-step-node is-cancelled";
    node.setAttribute("aria-hidden", "true");
    node.textContent = "✕";

    const copy = document.createElement("div");
    copy.className = "retail-step-cancel-copy";

    const label = document.createElement("strong");
    label.className = "retail-step-label";
    label.textContent = "Đơn hàng đã hủy";

    const sub = document.createElement("span");
    sub.className = "retail-step-sub";
    const refunded = order.paymentStatus === "REFUNDED" || Number(order.refundedAmount) > 0;
    sub.textContent = refunded ? "Đã hoàn tiền theo phần hủy" : "Đơn không còn hiệu lực giao nhận";

    copy.append(label, sub);
    cancelled.append(node, copy);
    return cancelled;
  }

  const steps = getRetailProgressSteps(order);
  const list = document.createElement("ol");
  list.className = "retail-order-stepper";
  list.setAttribute("aria-label", "Tiến trình đơn hàng");
  list.dataset.stepCount = String(steps.length);

  const isDone = step => step.state === "done" || step.state === "done-current";
  const isReached = step => step.state !== "pending";

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const item = document.createElement("li");
    item.className = stepClassName(step.state);
    item.dataset.stepKey = step.key;

    if (i > 0 && isDone(steps[i - 1]) && isReached(step)) {
      item.dataset.prevLine = "done";
    }
    if (i < steps.length - 1 && isDone(step) && isReached(steps[i + 1])) {
      item.dataset.nextLine = "done";
    }
    if (step.state === "current" || step.state === "done-current") {
      item.setAttribute("aria-current", "step");
    }

    const node = document.createElement("span");
    node.className = "retail-step-node";
    node.setAttribute("aria-hidden", "true");
    node.textContent = isDone(step) ? "✓" : String(i + 1);

    const label = document.createElement("span");
    label.className = "retail-step-label";
    label.textContent = step.label;

    item.append(node, label);
    if (step.sub) {
      const sub = document.createElement("span");
      sub.className = "retail-step-sub";
      sub.textContent = step.sub;
      item.append(sub);
    }

    list.append(item);
  }

  return list;
}
