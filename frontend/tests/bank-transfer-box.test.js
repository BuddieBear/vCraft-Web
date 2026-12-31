import assert from "node:assert/strict";
import test from "node:test";
import { renderBankTransferBox } from "../src/components/bank-transfer-box.js";

function installFakeDom() {
  const previous = globalThis.document;
  function makeNode(tag) {
    const attrs = new Map();
    const children = [];
    const node = {
      tagName: tag.toUpperCase(),
      className: "",
      textContent: "",
      dataset: {},
      setAttribute(name, value) {
        attrs.set(name, String(value));
      },
      getAttribute(name) {
        return attrs.get(name) ?? null;
      },
      append(...items) {
        children.push(...items);
      },
      addEventListener() {},
      get text() {
        return [node.textContent, ...children.map(child => (typeof child === "string" ? child : child.text))].join(" ");
      },
    };
    return node;
  }
  globalThis.document = {
    createElement: makeNode,
    createTextNode: text => ({ text: String(text) }),
  };
  return () => {
    globalThis.document = previous;
  };
}

test("renderBankTransferBox closes transfer when any fulfillment is SHIPPING or DELIVERED", () => {
  const restore = installFakeDom();
  try {
    const box = renderBankTransferBox({
      orderCode: "ORD-TEST-1",
      status: "CONFIRMED",
      totalAmount: 200000,
      paymentInstructions: {
        bankName: "Vietcombank",
        accountName: "VCRAFT",
        accountNumber: "1048861118",
        transferContent: "VCRAFT ORD-TEST-1",
        payableAmount: 200000,
      },
      fulfillments: [
        { status: "CONFIRMED" },
        { status: "SHIPPING" },
      ],
    });
    assert.match(box.text, /đã đóng/i);
    assert.doesNotMatch(box.text, /1048861118/);
  } finally {
    restore();
  }
});
