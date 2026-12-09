import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const css = readFileSync(new URL("../src/styles/main.css", import.meta.url), "utf8");
const root = css.match(/^:root\s*\{([^}]*)\}/m)?.[1] ?? "";
const tokens = new Map(Array.from(root.matchAll(/--([\w-]+):\s*#([\da-f]{6})\s*;/gi), ([, token, hex]) => [token, hex]));

function luminance(token) {
  const hex = tokens.get(token);
  assert.ok(hex, `Missing color token --${token}`);
  const [red, green, blue] = hex.match(/../g).map(pair => {
    const channel = Number.parseInt(pair, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function assertContrast(foreground, background, minimum) {
  const first = luminance(foreground);
  const second = luminance(background);
  const ratio = (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  assert.ok(ratio >= minimum, `--${foreground} on --${background} is ${ratio.toFixed(2)}:1, expected at least ${minimum}:1`);
}

test("brand and semantic colors meet WCAG AA text and control contrast", () => {
  const textPairs = [
    ["ink", "paper"],
    ["ink", "white"],
    ["soft-ink", "paper"],
    ["soft-ink", "cream"],
    ["soft-ink", "mist"],
    ["indigo", "white"],
    ["indigo", "paper"],
    ["indigo", "cream"],
    ["rust", "white"],
    ["rust", "paper"],
    ["rust", "cream"],
    ["white", "indigo"],
    ["white", "rust"],
    ["gold", "indigo"],
    ["gold", "indigo-deep"],
    ["indigo", "status-info-bg"],
    ["white", "indigo-deep"],
    ["white", "button-warning-fill"],
    ["status-warning-ink", "white"],
  ];
  for (const [foreground, background] of textPairs) {
    assertContrast(foreground, background, 4.5);
  }
  for (const tone of ["success", "info", "warning", "danger", "neutral"]) {
    assertContrast(`status-${tone}-ink`, `status-${tone}-bg`, 4.5);
  }
  for (const border of ["control-line", "control-line-strong", "rust", "button-warning-fill"]) {
    for (const surface of ["paper", "white", "cream", "mist"]) {
      assertContrast(border, surface, 3);
    }
  }
});
