"use client";
import {useEffect, useMemo, useRef, useState} from 'react';
import Image from 'next/image';
import Lightbox, {useController, type ZoomRef} from 'yet-another-react-lightbox';
import Zoom from 'yet-another-react-lightbox/plugins/zoom';
import Counter from 'yet-another-react-lightbox/plugins/counter';
import {ImageOff, Maximize, ScanSearch, ZoomIn, ZoomOut} from 'lucide-react';
import type {Product} from './products';
import 'yet-another-react-lightbox/styles.css';
import 'yet-another-react-lightbox/plugins/counter.css';
import './lightbox.css';

function Overview({src,view}:{src:string;view:ZoomRef}) {
 const {slideRect} = useController();
 const [size,setSize] = useState<{width:number;height:number}>();
 // The plugin measures offsets in pixels before scaling the fitted image.
 const fit = size ? Math.min(1,slideRect.width/size.width,slideRect.height/size.height) : 0;
 const width = (size?.width ?? 0)*fit, height = (size?.height ?? 0)*fit;
 const region = (viewport:number, image:number, offset:number) => {
   const span = Math.min(1,viewport/(image*view.zoom));
   const start = Math.max(0,Math.min(1-span,(1-span)/2-offset/image));
   return {span:span*100+'%', start:start*100+'%'};
 };
 const x = width && region(slideRect.width,width,view.offsetX);
 const y = height && region(slideRect.height,height,view.offsetY);
 return <span className="gallery-overview" aria-hidden="true">
   <Image src={src} width={80} height={54} unoptimized alt="" draggable={false}
     onLoad={({currentTarget:img})=>setSize({width:img.naturalWidth,height:img.naturalHeight})}/>
   {!!x && !!y && <span style={{left:x.start,top:y.start,width:x.span,height:y.span}}/>}
 </span>;
}

function DetailControls({src,view}:{src:string;view:ZoomRef}) {
 const enlarged = view.zoom > 1;
 return <>
   <button type="button" className="yarl__button" disabled={view.disabled || !enlarged}
     aria-label="Уменьшить" onClick={()=>view.zoomOut()}><ZoomOut size={22}/></button>
   <button type="button" className="yarl__button" disabled={view.disabled || view.zoom>=view.maxZoom}
     aria-label="Увеличить" onClick={()=>view.zoomIn()}><ZoomIn size={22}/></button>
   {!view.disabled && view.maxZoom>1 && <div className="gallery-detail-bar">
     {enlarged && <Overview src={src} view={view}/>}
     <button type="button" onClick={()=>view.changeZoom(enlarged ? 1 : Math.min(2.5,view.maxZoom))}>
       {enlarged ? <><Maximize size={16}/>Целиком</> : <><ScanSearch size={19}/>Рассмотреть детали</>}
     </button>
     {enlarged && <span className="gallery-scale">{Number(view.zoom.toFixed(1)).toLocaleString('ru-RU')}×</span>}
   </div>}
 </>;
}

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
  render={{buttonZoom:view=><DetailControls src={media[index].src} view={view}/>,
    iconError:()=> <span className="roomlet-lightbox-error"><ImageOff size={28} aria-hidden/>Фото недоступно</span>}}
 />;
}
