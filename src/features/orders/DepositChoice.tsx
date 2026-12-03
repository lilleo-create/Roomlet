import {money} from './model';
import {Input} from '@/components/ui';

export function DepositChoice({percent,onChange,total,currency}:{percent:number;onChange:(value:number)=>void;total:number;currency:string}){
 const deposit=Math.ceil(total*percent/100);
 return <fieldset className="order-form" data-guide="terms-prepayment"><legend>Предоплата</legend>
  <div className="order-actions">{[0,50,100].map(value=><button key={value} type="button" className="order-percent-choice" aria-pressed={percent===value} onClick={()=>onChange(value)}>{value===0?'Без предоплаты':value+'%'}</button>)}</div>
  <label className="order-form">Доля предоплаты<input type="range" min={0} max={100} step={1} value={percent} onChange={e=>onChange(Number(e.target.value))}/></label>
  <Input label="Точное значение, %" type="number" step={1} required min={0} max={100} value={percent} onChange={e=>onChange(Math.max(0,Math.min(100,Math.trunc(Number(e.target.value)))))}/>
  <p className="order-hint">До изготовления {money(deposit,currency)}. Перед передачей {money(total-deposit,currency)}.</p>
 </fieldset>;
}
