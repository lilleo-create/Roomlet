'use client';
import {orderNumber} from '@/lib/public-number';
import {Photo} from '@/components/Photo';
import Link from 'next/link';
import {useState} from 'react';
import {ChevronRight,Package} from 'lucide-react';
import {Input,Select,EmptyState} from '@/components/ui';
import {money,orderStatuses,orderNext,type Order} from './model';
import './orders.css';
export function OrdersList({orders,studio=false,serverFiltered=false,hasFilter=false}:{orders:Order[];studio?:boolean;serverFiltered?:boolean;hasFilter?:boolean}){
 const [search,setSearch]=useState(''),[status,setStatus]=useState('');
 const filtered=orders.filter(o=>(!status||o.status===status)&&(orderNumber(o.number)+' '+o.number+' '+o.contact.name+' '+o.contact.phone+' '+o.contact.email).toLowerCase().includes(search.trim().toLowerCase()));
 return <div className="orders-stack">{studio&&!serverFiltered&&orders.length>0&&<div className="orders-toolbar"><Input label="Найти заказ" type="search" placeholder="Номер, имя или контакт" value={search} onChange={e=>setSearch(e.target.value)}/><Select label="Статус" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Все заказы</option>{Object.entries(orderStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></div>}
 {filtered.length? <div>{(studio?['attention','waiting','working','completed']:['all']).map(group=>{const rows=filtered.filter(o=>group==='all'||orderNext(o).group===group);return rows.length?<section className="order-group" key={group}>{studio&&<h2 className="order-group-title" data-guide="orders-groups">{{attention:'Требуют внимания',waiting:'Ожидают покупателя',working:'В работе',completed:'Завершённые'}[group]}</h2>}{rows.map(order=><Link className="order-row order-row-compact" data-studio-group={studio?group:undefined}
   key={order.id} href={`${studio?'/studio':'/profile'}/orders/${order.id}`}>
   <div className="order-photo">{order.photo?<Photo photo={order.photo} sizes="80px"/>:<Package size={30} strokeWidth={1} aria-hidden/>}</div>
   <div className="order-row-content">
    <small>{orderNumber(order.number)}{studio?' · '+order.contact.name:''}{order.is_test?' · Тестовый':''}</small>
    <h3>{order.item_titles||'Заказ '+orderNumber(order.number)}</h3>
    <strong>{money(order.total_minor,order.currency)}</strong>
   </div>
   <div className="order-row-step">
    <p data-guide={studio?"orders-next":undefined} className={order.status==='in_progress'?'order-working':''}>{studio?orderNext(order).text:order.proposal_state==='offered'?'Проверьте предложение мастера':order.needs_review?'Мастер проверяет обновлённые условия':({requested:'Мастер рассматривает заказ',confirmed:'Условия согласованы',in_progress:'Изготавливается',ready:'Готов к получению',delivered:'Заказ получен',cancelled:'Заказ отменён'})[order.status]}</p>
    {order.ready_date&&<small>Готовность к {new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(order.ready_date+'T12:00:00Z'))}</small>}
   </div>
   <ChevronRight size={17}/>
  </Link>)}</section>:null;})}</div>:
 <EmptyState variant="orders" title={search||status||hasFilter?'Заказы не найдены':studio?'Первые заказы впереди':'Ваша история только начинается'} description={hasFilter?'Попробуйте другой запрос или выберите все заказы.':studio?'Здесь будут покупки из магазина и индивидуальные проекты.':'Выберите миниатюру из коллекции — мастер подтвердит условия и сроки.'} action={!studio?<Link href="/catalog" className="store-primary-link">Смотреть коллекцию</Link>:undefined}/>}

 </div>;
}
