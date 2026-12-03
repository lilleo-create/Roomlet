'use client';
import {useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button,ContextNote,Select} from '@/components/ui';
import {createPaymentFixture} from './payment-actions';
export function PaymentAcceptance(){
 const router=useRouter(),attempt=useRef<{kind:string;key:string}|null>(null),[kind,setKind]=useState('made_to_order'),[busy,setBusy]=useState(false),[error,setError]=useState('');
 return <form className="order-form" onSubmit={async e=>{e.preventDefault();if(busy)return;setBusy(true);setError('');if(attempt.current?.kind!==kind)attempt.current={kind,key:crypto.randomUUID()};try{const result=await createPaymentFixture(kind,attempt.current.key);if(result.error)setError(result.error);else router.push('/studio/orders/'+result.id);}catch{setError('Ответ не получен. Повтор использует тот же запрос.');}finally{setBusy(false);}}}><ContextNote title="Закрытая приёмка ЮKassa" description="Создаётся отдельный тестовый заказ на 5 900 ₽ с согласованными условиями и сроком оплаты 24 часа. Реальные изделия и часы не занимаютcя. Для изготовления и проекта предоплата — 2 950 ₽."/><Select label="Сценарий" value={kind} onChange={e=>setKind(e.target.value)}><option value="made_to_order">Изготовление под заказ</option><option value="ready">Готовое изделие</option><option value="custom">Индивидуальный проект</option></Select>{error&&<p role="alert">{error}</p>}<Button type="submit" disabled={busy}>{busy?'Создаём…':'Создать согласованный тестовый заказ'}</Button></form>;
}
