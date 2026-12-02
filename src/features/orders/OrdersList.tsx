'use client';
import Link from 'next/link';
import {useState} from 'react';
import {ChevronRight,Package} from 'lucide-react';
import {Input,Select,EmptyState,StatusTag} from '@/components/ui';
import {money,orderStatuses,type Order} from './model';
import './orders.css';
export function OrdersList({orders,studio=false,serverFiltered=false,hasFilter=false}:{orders:Order[];studio?:boolean;serverFiltered?:boolean;hasFilter?:boolean}){
 const [search,setSearch]=useState(''),[status,setStatus]=useState('');
 const filtered=orders.filter(o=>(!status||o.status===status)&&(o.number+' '+o.contact.name+' '+o.contact.phone+' '+o.contact.email).toLowerCase().includes(search.trim().toLowerCase()));
 return <div className="orders-stack">{studio&&!serverFiltered&&orders.length>0&&<div className="orders-toolbar"><Input label="Найти заказ" type="search" placeholder="Номер, имя или контакт" value={search} onChange={e=>setSearch(e.target.value)}/><Select label="Статус" value={status} onChange={e=>setStatus(e.target.value)}><option value="">Все заказы</option>{Object.entries(orderStatuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></div>}
 {filtered.length? <div>{filtered.map(order=><Link className="order-row" key={order.id} href={`${studio?'/studio':'/profile'}/orders/${order.id}`}><Package size={32} strokeWidth={1} aria-hidden/><div><small>№ {order.number}{studio?' · '+order.contact.name:''}{order.is_test?' · Тестовый':''}</small><h2>{order.item_titles||'Заказ № '+order.number}</h2><StatusTag tone={order.needs_review?'warning':'neutral'}>{order.needs_review?'Требует проверки':orderStatuses[order.status]}</StatusTag><p>{studio?order.contact.name:''} · {new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:order.terms.timezone||'UTC'}).format(new Date(order.created_at))}</p></div><div><strong>{money(order.total_minor,order.currency)}</strong>{studio&&<small className="order-next">{order.needs_review?'Проверить условия':order.status==='requested'?'Рассмотреть заявку':order.status==='confirmed'&&order.paid_minor<order.deposit_minor?'Ожидает предоплаты':order.status==='confirmed'?'Запланировать работу':order.status==='in_progress'?'Завершить изготовление':order.status==='ready'?'Согласовать получение':''}</small>}</div><ChevronRight size={17}/></Link>)}</div>:
 <EmptyState variant="orders" title={search||status||hasFilter?'Заказы не найдены':studio?'Первые заказы впереди':'Ваша история только начинается'} description={hasFilter?'Попробуйте другой запрос или выберите все заказы.':studio?'Здесь будут покупки из магазина и индивидуальные проекты.':'Выберите миниатюру из коллекции — мастер подтвердит условия и сроки.'} action={!studio?<Link href="/catalog" className="store-primary-link">Смотреть коллекцию</Link>:undefined}/>}

 </div>;
}
