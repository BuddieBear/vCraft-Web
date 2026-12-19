import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const srcRoot = fileURLToPath(new URL("../src/", import.meta.url));

test("main.js code-splits route pages using dynamic import() instead of eager static imports", () => {
  const mainSource = readFileSync(join(srcRoot, "main.js"), "utf8");
  const staticImports = mainSource.match(/^import\s+[\s\S]*?from\s+["'][^"']+["'];/gm) || [];
  const mainDynamicPages = [
    "admin.page.js",
    "admin-dashboard.page.js",
    "wholesale.page.js",
    "artisan-map.page.js",
    "retail-orders.page.js",
    "news.page.js",
    "product-detail.page.js",
    "catalog.page.js",
    "notifications.page.js",
  ];
  for (const page of [...mainDynamicPages, "my-workshop.page.js"]) {
    for (const statement of staticImports) {
      assert.equal(statement.includes(page), false, `main.js must not statically import ${page}`);
    }
  }
  for (const page of mainDynamicPages) {
    assert.ok(mainSource.includes(`import("./pages/${page}")`), `main.js must dynamically import ${page}`);
  }
  const wholesaleSource = readFileSync(join(srcRoot, "pages/wholesale.page.js"), "utf8");
  assert.ok(wholesaleSource.includes('import("./exhibition.page.js")'), "Load buyer journals on demand");
  assert.ok(wholesaleSource.includes('import("./my-workshop.page.js")'), "wholesale.page.js must dynamically import my-workshop.page.js");
});

test("home.page.js sets explicit dimensions and fetchpriority on all hero slides and lazy-loads the map", async () => {
  const homeSource = readFileSync(join(srcRoot, "pages/home.page.js"), "utf8");
  const { renderHeroSlides } = await import("../src/pages/home.page.js");
  const images = renderHeroSlides().match(/<img\b[^>]+>/g);
  assert.equal(images.length, 3);
  assert.match(images[0], /src="[^"]*hero-loom\.webp"/);
  assert.match(images[2], /src="[^"]*nha-xa-weaver\.webp"/);
  for (const [index, image] of images.entries()) {
    assert.match(image, /srcset="[^"]+-small\.webp [\d]+w, [^"]+\.webp [\d]+w"/);
    assert.match(image, index === 2 ? /width="1600" height="900"/ : /width="1280" height="960"/);
    assert.ok(image.includes(index ? 'fetchpriority="low"' : 'fetchpriority="high"'));
  }
  assert.match(homeSource, /IntersectionObserver/);
  assert.match(homeSource, /import\("\.\/artisan-map\.page\.js"\)/);
});

test("every dynamically created img element defines explicit width, height, async decoding, and lazy loading where appropriate", () => {
  const files = readdirSync(srcRoot, { recursive: true }).filter(file => file.endsWith(".js"));
  const createImgFiles = files.filter(file => readFileSync(join(srcRoot, file), "utf8").includes('createElement("img")'));
  assert.ok(createImgFiles.length >= 10, "Expected at least 10 files creating img elements");

  for (const file of createImgFiles) {
    const source = readFileSync(join(srcRoot, file), "utf8");
    const rel = file.replaceAll("\\", "/");
    assert.match(source, /\.width\s*=/, `${rel} must set img.width`);
    assert.match(source, /\.height\s*=/, `${rel} must set img.height`);
    assert.match(source, /\.decoding\s*=\s*"async"/, `${rel} must set img.decoding = "async"`);
    if (rel !== "pages/login.page.js") {
      assert.match(source, /\.loading\s*=\s*"lazy"/, `${rel} must set img.loading = "lazy"`);
    }
  }
});
