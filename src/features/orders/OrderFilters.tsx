'use client';
import {useState} from 'react';
import {Search,SlidersHorizontal} from 'lucide-react';
import {Button,Dialog,Select} from '@/components/ui';
const filters=[['active','Активные'],['completed','Завершённые'],['requested','Нужно рассмотреть'],['confirmed','Условия подтверждены'],['payment','Ожидают оплаты'],['planning','Нужно запланировать изготовление'],['in_progress','В изготовлении'],['ready','Готовы к передаче'],['review','Нужно проверить условия'],['overdue','Срок оплаты прошёл'],['delivered','Переданы покупателям'],['cancelled','Отменённые']];
export function OrderFilters({q,filter,canPlan}:{q:string;filter:string;canPlan:boolean}){
 const [open,setOpen]=useState(false);
 return <><form className="order-search" action="/studio/orders"><label><span className="ui-visually-hidden">Найти заказ</span><Search size={17} aria-hidden/><input name="q" type="search" placeholder="Найти заказ" title="Поиск по изделию, номеру или имени" defaultValue={q} maxLength={100}/></label><input type="hidden" name="filter" value={filter}/><button type="button" className="order-filter-button" aria-label="Дополнительные фильтры" onClick={()=>setOpen(true)}><SlidersHorizontal size={20}/></button><button type="submit" className="ui-visually-hidden">Найти</button></form><Dialog open={open} onClose={()=>setOpen(false)} title="Фильтры заказов"><form className="order-form" action="/studio/orders"><input type="hidden" name="q" value={q}/><Select name="filter" label="Показать" defaultValue={filter}>{filters.filter(([value])=>value!=='planning'||canPlan).map(([v,l])=><option key={v} value={v}>{l}</option>)}</Select><Button type="submit">Показать заказы</Button></form></Dialog></>;
}
