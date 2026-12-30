import assert from "node:assert/strict";
import test from "node:test";
import { buildSatelliteStyle, enhanceVietnameseStyle, hasWebGL2 } from "../src/pages/map/maplibre-engine.js";

test("buildSatelliteStyle defines Esri World Imagery and reference label layers", () => {
  const style = buildSatelliteStyle();
  assert.equal(style.version, 8);
  assert.ok(style.sources["esri-imagery"].tiles[0].includes("World_Imagery"));
  assert.ok(style.sources["esri-labels"].tiles[0].includes("World_Boundaries_and_Places"));
  assert.deepEqual(
    style.layers.map(layer => layer.id),
    ["esri-imagery-layer", "esri-labels-layer"],
  );
});

test("enhanceVietnameseStyle prioritizes name:vi on symbol labels and warms building-3d", () => {
  const input = {
    version: 8,
    layers: [
      { id: "building-3d", type: "fill-extrusion", paint: { "fill-extrusion-color": "#aaa" } },
      { id: "label_town", type: "symbol", layout: { "text-field": ["coalesce", ["get", "name_en"], ["get", "name"]] } },
      { id: "water", type: "fill", paint: { "fill-color": "#00f" } },
    ],
  };
  const out = enhanceVietnameseStyle(input);
  assert.equal(out.layers[0].paint["fill-extrusion-color"], "#d8c6b0");
  assert.deepEqual(
    out.layers[1].layout["text-field"],
    ["coalesce", ["get", "name:vi"], ["get", "name"], ["get", "name:latin"], ["get", "name_en"]],
  );
  assert.equal(out.layers[2].paint["fill-color"], "#00f");
  // Original object stays unmodified.
  assert.equal(input.layers[0].paint["fill-extrusion-color"], "#aaa");
});

test("hasWebGL2 returns false safely without browser DOM", () => {
  assert.equal(hasWebGL2(), false);
});
