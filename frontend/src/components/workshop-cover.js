import { mediaUrl } from "../api/http.js";
import { applyResponsiveImage } from "../data/media-url.js";

const demoPhotos = {
  "/public/images/artisan-van.webp": 2,
  "/public/images/artisan-to.webp": 3,
  "/public/images/artisan-nhien.webp": 7,
  "/public/images/artisan-thuan.webp": 9,
  "/public/images/artisan-ha.webp": 10,
};

export function workshopCover(workshop) {
  const figure = document.createElement("figure");
  figure.className = "workshop-photo-figure";
  const wrapper = document.createElement("div");
  wrapper.className = "workshop-photo";
  const fallback = document.createElement("span");
  fallback.className = "workshop-photo-placeholder";
  fallback.textContent = "Xưởng chưa cập nhật ảnh";
  wrapper.append(fallback);

  figure.append(wrapper);
  const demoNumber = demoPhotos[workshop.coverImageUrl];
  const src = demoNumber ? `/public/images/workshop-silk-hadong-${demoNumber}.webp` : mediaUrl(workshop.coverImageUrl);
  if (src) {
    const image = document.createElement("img");
    image.alt = demoNumber ? "Ảnh tư liệu dệt lụa tại Hà Đông" : `Ảnh của ${workshop.workshopName}`;
    image.width = 480;
    image.height = 300;
    image.loading = "lazy";
    image.decoding = "async";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("error", () => image.remove(), { once: true });
    applyResponsiveImage(image, src, "(max-width: 760px) 100vw, 480px");
    wrapper.prepend(image);
    if (demoNumber) {
      const caption = document.createElement("figcaption");
      const source = document.createElement("a");
      source.href = `https://commons.wikimedia.org/wiki/File:Silk_weaving,_2003_Ha_Dong_${demoNumber}.jpg`;
      source.target = "_blank";
      source.rel = "noopener noreferrer";
      source.textContent = "Syced · Wikimedia Commons, CC0";
      caption.append("Ảnh tư liệu dệt lụa tại Hà Đông, 2003 · ", source);
      figure.append(caption);
      image.addEventListener("error", () => caption.remove(), { once: true });
    }
  }
  return figure;
}
