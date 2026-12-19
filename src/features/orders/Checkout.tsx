'use client';
import Link from 'next/link';
import {useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import {Button,ContextNote,Input,Textarea} from '@/components/ui';
import {lineKey,useStore} from '@/features/store/StoreProvider';
import type {Product} from '@/features/store/products';
import {checkoutOrder} from './actions';
import {deliveryNotice,money,type BuyerContact,type CheckoutSettings} from './model';
import './orders.css';

export function Checkout({products,settings,contact,onOpen,manufacture,ownerSandbox=false}:{products:Product[];settings:CheckoutSettings;contact:BuyerContact|null;onOpen?:()=>void;manufacture?:Product;ownerSandbox?:boolean}){
 const {cart,removeLine}=useStore();const router=useRouter();
 const [open,setOpen]=useState(false),[method,setMethod]=useState(settings.pickup?'pickup':'courier'),[quantities,setQuantities]=useState<Record<string,number>>({});
 const [saving,setSaving]=useState(false),[error,setError]=useState('');const sending=useRef(false),attempt=useRef<{data:string;key:string}|null>(null);
 const lines=manufacture?[{slug:manufacture.slug,mode:"made" as const,window:""}]:cart;
 const selected=lines.map(line=>({line,product:products.find(p=>p.slug===line.slug),quantity:quantities[lineKey(line)]??1}));
 const testing=ownerSandbox || settings.test_allowed && selected.length>0 && selected.every(x=>x.product?.demo);
 const unavailable=selected.some(({line,product})=>!product||(product.demo&&!testing)||product.status!=='active'||(line.mode==='ready'?!product.ready:!product.made));
 const currencies=new Set(selected.map(x=>x.product?.currency));const currency=selected[0]?.product?.currency??'RUB';
 const total=selected.reduce((sum,x)=>sum+(x.product?.priceMinor??0)*x.quantity,0);
 const made=selected.some(x=>x.line.mode==="made");
 async function submit(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(sending.current||unavailable||currencies.size!==1)return;
  const form=new FormData(e.currentTarget);const text=(name:string)=>String(form.get(name)??'').trim();
  const data={test_order:testing,payment_sandbox:ownerSandbox,wishes:text("wishes"),contact:{name:text('name'),phone:text('phone'),email:text('email')},delivery:{method,address:method==='courier'?text('address'):'',comment:text('comment')},desired_date:null,
   lines:selected.map(({line,product,quantity})=>({slug:line.slug,mode:line.mode,quantity,expected_price:product!.priceMinor}))};
  const encoded=JSON.stringify(data);if(attempt.current?.data!==encoded)attempt.current={data:encoded,key:crypto.randomUUID()};
  sending.current=true;setSaving(true);setError('');
  try{const result=await checkoutOrder(attempt.current.key,data);if(result.error){setError(result.error);return;}if(result.id){if(!manufacture)selected.forEach(x=>removeLine(lineKey(x.line)));router.push('/profile/orders/'+result.id);router.refresh();}}
  catch{setError('Не удалось получить ответ. Повторная отправка безопасна.');}finally{sending.current=false;setSaving(false);}
 }
 if(ownerSandbox&&currency!=='RUB')return <p className="store-small">Для закрытой проверки оплаты выберите изделие с ценой в рублях.</p>;
 if((!settings.enabled||made&&settings.made_enabled===false||!made&&settings.ready_enabled===false)&&!testing)return <p className="store-small">{manufacture?'Приём заявок на изготовление пока закрыт.':'Приём заказов пока закрыт. Изделия сохранены в корзине.'}</p>;
 if(!settings.courier&&!settings.pickup)return <p className="order-alert">Получение пока недоступно.{!manufacture&&' Корзина сохранена.'}</p>;
 if(unavailable)return <p className="order-alert">{manufacture?'Изделие сейчас недоступно для изготовления.':'В корзине есть тестовые или недоступные изделия. Удалите их перед оформлением.'}</p>;
 if(currencies.size!==1)return <p className="order-alert">Изделия в разных валютах нужно оформить отдельно.</p>;
 if(made&&selected.some(x=>x.line.mode==="ready"))return <p className="order-alert">Оформите готовые изделия отдельно. Для изготовления откройте карточку изделия и опишите пожелания.</p>;
 if(!contact || !open) return <div className="checkout-start">
  {testing ? <ContextNote title="Тестовый заказ" description="Без покупки, резерва изделий и рабочего времени."/>
   : made ? <ContextNote title="Как заказать изготовление" description={"Опишите пожелания. Мастер предложит цену, срок и условия оплаты." + (manufacture?.requiresSketch ? " Работу начнём после согласования эскиза." : "")}/>
   : <ContextNote title="Сейчас платить не нужно" description={"Мастер подтвердит наличие и срок. " + deliveryNotice(settings)}/>}
  {!contact
    ? <Link className="store-primary-link" href={"/profile/login?next="+encodeURIComponent(manufacture?"/product/"+manufacture.slug:"/cart")}>{made?"Войти и описать пожелания":"Войти и оформить заказ"}</Link>
    : <Button onClick={()=>{setOpen(true);onOpen?.();}}>{manufacture?"Заказать изготовление":testing?"Оформить тестовый заказ":"Перейти к оформлению"}</Button>}
 </div>;
 return <form className="order-form order-step" onSubmit={submit}>
  <h2>{made?"Заявка на изготовление":testing?"Тестовый заказ":"Оформление заказа"}</h2>
  {manufacture?.requiresSketch&&<p className="order-hint">Изготовление начнётся после согласования эскиза.</p>}{made&&<Textarea label="Пожелания к изделию" name="wishes" maxLength={3000} placeholder="Что сохранить или изменить в этой миниатюре?"/>}{testing&&<p className="order-hint">Проверка процесса без реальной покупки и перевода денег.</p>}<fieldset disabled={saving}><legend>Количество</legend>{selected.map(({line,product,quantity})=><Input key={lineKey(line)} className="order-quantity" label={product?.title} type="number" min={1} max={20} required value={quantity} onChange={e=>setQuantities({...quantities,[lineKey(line)]:Number(e.target.value)})}/>)}</fieldset>
  <fieldset disabled={saving}><legend>Как с вами связаться</legend><Input name="name" label="Ваше имя" required maxLength={100} defaultValue={contact.name} autoComplete="name"/><Input name="phone" label={method==='courier'?'Телефон для доставки':'Телефон'} type="tel" maxLength={40} defaultValue={contact.phone} required={method==='courier'} autoComplete="tel"/><Input name="email" label="Электронная почта" type="email" maxLength={254} defaultValue={contact.email} autoComplete="email"/><p className="order-hint">{contact.telegram?'Ваш Telegram подключён. Почту можно не указывать.':'Укажите телефон или почту для связи по заказу.'}</p></fieldset>
  <fieldset disabled={saving}><legend>Получение</legend>
   {settings.pickup && settings.courier ? <><label className="order-form-radio"><input type="radio" name="method" checked={method==='pickup'} onChange={()=>setMethod('pickup')}/>Самовывоз</label><label className="order-form-radio"><input type="radio" name="method" checked={method==='courier'} onChange={()=>setMethod('courier')}/>Курьер</label></> : <strong>{settings.pickup?'Самовывоз':'Курьер'}</strong>}
   {method==='courier'&&<><p className="order-hint">{settings.zone && settings.zone+' · '}Стоимость доставки согласуем перед отправкой. Она оплачивается отдельно.</p><Textarea name="address" label="Адрес доставки" required maxLength={1000} autoComplete="street-address"/></>}
   <Textarea name="comment" label="Комментарий к получению" maxLength={1000}/>

  </fieldset>
  <div className="store-total"><span>{made?"Цена по каталогу":"Изделия"}</span><strong>{money(total,currency)}</strong></div><p className="order-hint">Упаковка включена. {made?'Мастер предложит условия в карточке заказа.':'Мастер проверит наличие и подтвердит условия.'} Сейчас оплачивать ничего не нужно.</p>
  {error&&<p role="alert" className="order-error">{error}</p>}<Button type="submit" disabled={saving||selected.some(x=>!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>20)}>{saving?'Отправляем…':made?'Отправить заявку':testing?'Отправить тестовый заказ':'Отправить заказ'}</Button>
 </form>;
}
