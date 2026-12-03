import {hasSmallPayment,money,proposalAmounts,smallPaymentHint} from './model';
import {Input} from '@/components/ui';

export function CurrentProposalAmounts({total,percent,paid,currency}:{total:number;percent:number;paid:number;currency:string}){
 const {beforeWork,beforeHandover,overpaid}=proposalAmounts(total,percent,paid);
 return <dl className="order-facts">
  {paid>0&&<div><dt>Учтено за изделие после возвратов</dt><dd>{money(paid,currency)}</dd></div>}
  <div><dt>Внести до изготовления · доля {percent}%</dt><dd>{money(beforeWork,currency)}</dd></div>
  <div><dt>Внести перед передачей</dt><dd>{money(beforeHandover,currency)}</dd></div>
  {overpaid>0&&<div><dt>Переплата</dt><dd>{money(overpaid,currency)}</dd></div>}
 </dl>;
}
export function DepositChoice({percent,onChange,total,currency,paid=0,sandbox=false}:{percent:number;onChange:(value:number)=>void;total:number;currency:string;paid?:number;sandbox?:boolean}){
 return <fieldset className="order-form" data-guide="terms-prepayment"><legend>Предоплата</legend>
  <div className="order-actions">{[0,50,100].map(value=><button key={value} type="button" className="order-percent-choice" aria-pressed={percent===value} onClick={()=>onChange(value)}>{value===0?'Без предоплаты':value+'%'}</button>)}</div>
  <label className="order-form">Доля предоплаты<input type="range" min={0} max={100} step={1} value={percent} onChange={e=>onChange(Number(e.target.value))}/></label>
  <Input label="Точное значение, %" type="number" step={1} required min={0} max={100} value={percent} onChange={e=>onChange(Math.max(0,Math.min(100,Math.trunc(Number(e.target.value)))))}/>
  <CurrentProposalAmounts total={total} paid={paid} percent={percent} currency={currency}/>
  {sandbox&&hasSmallPayment(total,percent,paid)&&<p role="status">{smallPaymentHint}</p>}
 </fieldset>;
}
