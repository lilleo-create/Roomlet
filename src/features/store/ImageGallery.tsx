"use client";
import { useRef, useState, useSyncExternalStore } from "react";
import { Scan } from "lucide-react";
import dynamic from "next/dynamic";
import { track } from "@/lib/analytics";
import { Photo } from "@/components/Photo";
import { type Product } from "./products";

const GalleryLightbox = dynamic(() => import("./GalleryLightbox"));
const subscribeHydration = () => () => {};
export function ImageGallery({ product }: { product: Product }) {
  // A fast tap must not be lost while the server-rendered gallery is hydrating.
  const interactive = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const start = useRef<number | null>(null);
  const count = product.media.length;
  const currentIndex = index < count ? index : 0;
  const photo = product.media[currentIndex];
  function change(value: number) {
    if (value !== currentIndex) {
      setIndex(value); track("gallery_swipe", { product: product.slug, index: value });
    }
  }
  if (!photo) return <div className="store-gallery-main"><Photo sizes="100vw" /></div>;
  return <div className="store-gallery">
    {failed.includes(photo.src) ? <div className="store-gallery-main"><Photo sizes="100vw" /></div> :
    <button type="button" className="store-gallery-main" disabled={!interactive} aria-label="Увеличить фотографию"
      onTouchStart={e => { start.current = e.changedTouches[0].clientX; }}
      onTouchEnd={e => {
        const delta = start.current === null ? 0 : e.changedTouches[0].clientX - start.current;
        if (count > 1 && Math.abs(delta) > 40) { e.preventDefault(); change((currentIndex + (delta < 0 ? 1 : count - 1)) % count); }
        start.current = null;
      }}
      onClick={() => { setZoom(true); track("image_zoom", {product: product.slug}); }}>
      <Photo photo={photo} sizes="(max-width: 760px) 100vw, 55vw" priority onUnavailable={() => setFailed(previous => [...previous, photo.src])}/><span className="store-zoom-icon"><Scan size={18}/></span>
    </button>}
    {count > 1 && <div className="store-gallery-thumbs" aria-label="Виды объекта">
      {product.media.map((item, i) => <button type="button" key={item.src} disabled={!interactive} aria-pressed={currentIndex === i} onClick={() => change(i)}>Фото {i + 1}</button>)}
    </div>}
    <GalleryLightbox title={product.title} media={product.media} index={currentIndex} open={zoom} onClose={() => setZoom(false)} onView={change}/>
  </div>;
}
