"use client";
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ZoomIn } from "lucide-react";
import dynamic from "next/dynamic";
import { track } from "@/lib/analytics";
import { Photo } from "@/components/Photo";
import { type Product } from "./products";

const GalleryLightbox = dynamic(() => import("./GalleryLightbox"));
const subscribeHydration = () => () => {};
export function ImageGallery({ product }: { product: Product }) {
  // A fast tap must not be lost while the server-rendered gallery is hydrating.
  const interactive = useSyncExternalStore(subscribeHydration, () => true, () => false);
  const [selected, setSelected] = useState<string>();
  const [zoom, setZoom] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const start = useRef<React.Touch | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const media = useMemo(() => product.media.filter(item => !failed.includes(item.src)), [product.media, failed]);
  const count = media.length;
  const currentIndex = Math.max(0,media.findIndex(item => item.src === selected));
  const photo = media[currentIndex];
  function unavailable(src: string) {
    setFailed(previous => previous.includes(src) ? previous : [...previous, src]);
  }
  function change(value: number) {
    if (value !== currentIndex && media[value]) {
      const row = strip.current;
      const item = row?.children[value] as HTMLElement | undefined;
      if (row && item) {
        const x = item.getBoundingClientRect().left - row.getBoundingClientRect().left;
        if (x < 4 || x + item.offsetWidth > row.clientWidth - 4)
          row.scrollLeft += x - (row.clientWidth - item.offsetWidth) / 2;
      }
      setSelected(media[value].src); track("gallery_swipe", { product: product.slug, index: value });
    }
  }
  if (!photo) return <div className="store-gallery-main"><Photo sizes="100vw" /></div>;
  return <div className="store-gallery">
    <button type="button" className="store-gallery-main" disabled={!interactive} aria-label="Увеличить фотографию"
      onTouchStart={e => { start.current = e.touches.length === 1 ? e.touches[0] : null; }}
      onTouchCancel={() => { start.current = null; }}
      onTouchEnd={e => {
        const from = start.current, to = e.changedTouches[0];
        start.current = null;
        if (!from || e.touches.length || count < 2) return;
        const delta = to.clientX - from.clientX;
        if (Math.abs(delta) > Math.max(40, Math.abs(to.clientY-from.clientY)*1.3))
          change((currentIndex + (delta < 0 ? 1 : count - 1)) % count);
      }}
      onClick={() => { setZoom(true); track("image_zoom", {product: product.slug}); }}>
      <Photo key={photo.src} photo={photo} sizes="(max-width: 760px) 100vw, 55vw" priority onUnavailable={() => unavailable(photo.src)}/><span className="store-zoom-icon"><ZoomIn size={20}/></span>
    </button>
    {count > 1 && <div ref={strip} className="store-gallery-thumbs" role="group" aria-label="Виды объекта">
      {media.map((item, i) => <button type="button" key={item.src} aria-label={`Фото ${i+1}`}
        disabled={!interactive} aria-pressed={currentIndex === i} onClick={() => change(i)}>
        <Photo photo={{...item,alt:""}} sizes="66px" onUnavailable={() => unavailable(item.src)}/>
      </button>)}
    </div>}
    <GalleryLightbox title={product.title} media={media} index={currentIndex} open={zoom} onClose={() => setZoom(false)} onView={change}/>
  </div>;
}
