"use client";
import {useEffect, useMemo, useRef} from 'react';
import Lightbox from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import {ImageOff} from 'lucide-react';
import type {Product} from './products';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/counter.css';
import './lightbox.css';

export default function GalleryLightbox({title,media,index,open,onClose,onView}:{
 title:string;media:Product['media'];index:number;open:boolean;onClose:()=>void;onView:(index:number)=>void;
}) {
 // Catalog URLs return the full stored image, not a thumbnail or a signed URL.
 const slides=useMemo(()=>media.map(photo=>({src:photo.src,alt:photo.alt})),[media]);
 const position=useRef<{x:number;y:number;focus:HTMLElement|null} | null>(null);
 useEffect(()=>{
  if(!open)return;
  const app=(window as Window & {Telegram?:{WebApp?:{initData?:string;isVerticalSwipesEnabled?:boolean;disableVerticalSwipes?:()=>void;enableVerticalSwipes?:()=>void}}}).Telegram?.WebApp;
  const restoreSwipes=!!app?.initData && app.isVerticalSwipesEnabled===true && !!app.disableVerticalSwipes && !!app.enableVerticalSwipes;
  if(restoreSwipes)app!.disableVerticalSwipes!();
  position.current={x:window.scrollX,y:window.scrollY,focus:document.activeElement instanceof HTMLElement?document.activeElement:null};
  return ()=>{if(restoreSwipes)app!.enableVerticalSwipes!();const saved=position.current;if(saved){saved.focus?.focus({preventScroll:true});window.scrollTo({left:saved.x,top:saved.y,behavior:'instant'});}};
 },[open]);
 return <Lightbox open={open} close={onClose} index={index} slides={slides}
  className="roomlet-lightbox" plugins={[Zoom,Counter]} controller={{aria:true,closeOnBackdropClick:true}}
  labels={{Lightbox:`Фотографии: ${title}`,Carousel:'Галерея',Slide:'Фотография','Photo gallery':'Фотографии изделия','{index} of {total}':'{index} из {total}','Close':'Закрыть галерею','Next':'Следующая фотография','Previous':'Предыдущая фотография','Zoom in':'Увеличить','Zoom out':'Уменьшить'}}
  carousel={{imageFit:'contain',preload:1,padding:0}}
  zoom={{doubleClickMaxStops:1,maxZoomPixelRatio:2}}
  animation={{fade:180,swipe:250,zoom:220}}
  on={{view:({index:next})=>onView(next)}}
  counter={{container:{'aria-label':`${title}: фотография ${index+1} из ${media.length}`}}}
  render={{iconError:()=> <span className="roomlet-lightbox-error"><ImageOff size={28} aria-hidden/>Фото недоступно</span>}}
 />;
}
