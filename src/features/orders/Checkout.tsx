'use client';
import Link from 'next/link';
import {useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {Button,Input,Textarea} from '@/components/ui';
import {DatePicker} from '@/features/booking/DatePicker';
import {todayInStudio} from '@/features/booking/calendar';
import {lineKey,useStore} from '@/features/store/StoreProvider';
import type {Product} from '@/features/store/products';
import {checkoutOrder} from './actions';
import {money,type BuyerContact,type CheckoutSettings} from './model';
import './orders.css';

export function Checkout({products,settings,contact,onOpen}:{products:Product[];settings:CheckoutSettings;contact:BuyerContact|null;onOpen:()=>void}){
 const {cart,removeLine}=useStore();const router=useRouter();
 const [open,setOpen]=useState(false),[method,setMethod]=useState(settings.pickup?'pickup':'courier'),[quantities,setQuantities]=useState<Record<string,number>>({});
 const [saving,setSaving]=useState(false),[error,setError]=useState('');const sending=useRef(false),attempt=useRef<{data:string;key:string}|null>(null);
 const selected=cart.map(line=>({line,product:products.find(p=>p.slug===line.slug),quantity:quantities[lineKey(line)]??1}));
 const testing=settings.test_allowed && selected.length>0 && selected.every(x=>x.product?.demo);
 const unavailable=selected.some(({line,product})=>!product||(product.demo&&!testing)||product.status!=='active'||(line.mode==='ready'?!product.ready:!product.made));
 const currencies=new Set(selected.map(x=>x.product?.currency));const currency=selected[0]?.product?.currency??'RUB';
 const total=selected.reduce((sum,x)=>sum+(x.product?.priceMinor??0)*x.quantity,0);
 const today=todayInStudio(new Date(),settings.timezone);
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(sending.current||unavailable||currencies.size!==1)return;
  const form=new FormData(e.currentTarget);const text=(name:string)=>String(form.get(name)??'').trim();
  const data={test_order:testing,contact:{name:text('name'),phone:text('phone'),email:text('email')},delivery:{method,address:method==='courier'?text('address'):'',comment:text('comment')},desired_date:text('desired_date')||null,
   lines:selected.map(({line,product,quantity})=>({slug:line.slug,mode:line.mode,quantity,expected_price:product!.priceMinor}))};
  const encoded=JSON.stringify(data);if(attempt.current?.data!==encoded)attempt.current={data:encoded,key:crypto.randomUUID()};
  sending.current=true;setSaving(true);setError('');
  try{const result=await checkoutOrder(attempt.current.key,data);if(result.error){setError(result.error);return;}if(result.id){selected.forEach(x=>removeLine(lineKey(x.line)));router.push('/profile/orders/'+result.id);router.refresh();}}
  catch{setError('Не удалось получить ответ. Повторная отправка безопасна.');}finally{sending.current=false;setSaving(false);}
 }
 if(!settings.enabled&&!testing)return <p className="store-small">Приём заказов пока закрыт. Изделия сохранены в корзине.</p>;
 if(!settings.courier&&!settings.pickup)return <p className="order-alert">Мастерская пока не настроила получение заказов. Корзина сохранена.</p>;
 if(unavailable)return <p className="order-alert">В корзине есть тестовые или недоступные изделия. Удалите их перед оформлением.</p>;
 if(currencies.size!==1)return <p className="order-alert">Изделия в разных валютах нужно оформить отдельно.</p>;
 if(!contact)return <Link className="store-primary-link" href="/profile/login?next=%2Fcart">Войти и оформить заказ</Link>;
 if(!open)return <>{testing&&<p className="order-hint">Тестовый заказ для команды. Деньги переводить не нужно. Все операции будут помечены как тестовые.</p>}<Button onClick={()=>{setOpen(true);onOpen();}}>{testing?"Оформить тестовый заказ":"Перейти к оформлению"}</Button></>;
 return <form className="order-form order-step" onSubmit={submit}>
  <h2>{testing?"Тестовый заказ":"Оформление заказа"}</h2>{testing&&<p className="order-hint">Проверка процесса без реальной покупки и перевода денег.</p>}<fieldset disabled={saving}><legend>Количество</legend>{selected.map(({line,product,quantity})=><Input key={lineKey(line)} className="order-quantity" label={product?.title} type="number" min={1} max={20} required value={quantity} onChange={e=>setQuantities({...quantities,[lineKey(line)]:Number(e.target.value)})}/>)}</fieldset>
  <fieldset disabled={saving}><legend>Как с вами связаться</legend><Input name="name" label="Ваше имя" required maxLength={100} defaultValue={contact.name} autoComplete="name"/><Input name="phone" label={method==='courier'?'Телефон для доставки':'Телефон'} type="tel" maxLength={40} defaultValue={contact.phone} required={method==='courier'} autoComplete="tel"/><Input name="email" label="Электронная почта" type="email" maxLength={254} defaultValue={contact.email} autoComplete="email"/><p className="order-hint">{contact.telegram?'Ваш Telegram подключён. Почту можно не указывать.':'Укажите телефон или почту для связи по заказу.'}</p></fieldset>
  <fieldset disabled={saving}><legend>Получение</legend>{settings.pickup&&<label className="order-form-radio"><input type="radio" name="method" checked={method==='pickup'} onChange={()=>setMethod('pickup')}/>Самовывоз</label>}{settings.courier&&<label className="order-form-radio"><input type="radio" name="method" checked={method==='courier'} onChange={()=>setMethod('courier')}/>Курьер</label>}
   {method==='courier'&&<><p className="order-hint">{settings.zone}. Стоимость доставки согласуем перед отправкой. Она оплачивается отдельно.</p><Textarea name="address" label="Адрес доставки" required maxLength={1000} autoComplete="street-address"/></>}
   <Textarea name="comment" label="Комментарий к получению" maxLength={1000}/>
   {selected.some(x=>x.line.mode==='made')&&<><DatePicker name="desired_date" label="Желаемая дата готовности — необязательно" today={today} min={today} timezone={settings.timezone}/><p className="order-hint">Это пожелание. Мастер отдельно подтвердит срок изготовления.</p></>}
  </fieldset>
  <div className="store-total"><span>Изделия</span><strong>{money(total,currency)}</strong></div><p className="order-hint">Упаковка включена. Мастер проверит наличие и подтвердит условия. Сейчас оплачивать ничего не нужно.</p>
  {error&&<p role="alert" className="order-error">{error}</p>}<Button type="submit" disabled={saving||selected.some(x=>!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>20)}>{saving?'Отправляем…':testing?'Отправить тестовый заказ':'Отправить заказ'}</Button>
 </form>;
}
