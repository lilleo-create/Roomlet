// Pure protocol module. Credentials are supplied exclusively by server-only callers.
export type YooConfig={shopId:string;secret:string;origin:string};
export type ExpectedPayment={id:string;order_id:string;amount_minor:number;currency:string;provider_id:string|null};
type ProviderObject={id:string;status:'pending'|'succeeded'|'canceled';amount:{value:string;currency:string};test?:boolean;paid?:boolean;recipient?:{account_id:string};metadata?:Record<string,string>;payment_id?:string;confirmation?:{type:string;confirmation_url?:string}};
export class YooError extends Error {
 readonly uncertain:boolean;
 constructor(uncertain=true){super(uncertain?'Результат операции уточняется. Новую оплату не создавайте.':'ЮKassa отклонила запрос. Проверьте подключение и условия.');this.uncertain=uncertain;}
}
export function yooConfig(env:Record<string,string|undefined>):YooConfig{
 if(env.YOOKASSA_TEST_MODE!=='true'||env.YOOKASSA_SHOP_ID!=='1548799'||!env.YOOKASSA_SECRET_KEY?.startsWith('test_'))throw Error('Тестовая ЮKassa ещё не подключена.');
 const url=new URL(env.ROOMLET_SITE_URL??'');
 if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw Error('Не настроен HTTPS-адрес магазина.');
 return {shopId:env.YOOKASSA_SHOP_ID,secret:env.YOOKASSA_SECRET_KEY,origin:url.origin};
}
export function amountValue(minor:number){
 if(!Number.isSafeInteger(minor)||minor<1||minor>9000000000000)throw Error('Некорректная сумма.');
 return `${Math.floor(minor/100)}.${String(minor%100).padStart(2,'0')}`;
}
export function confirmationUrl(value:unknown){
 if(typeof value!=='string')throw new YooError();
 const url=new URL(value);
 if(url.protocol!=='https:'||url.username||url.password||!(url.hostname==='yoomoney.ru'||url.hostname.endsWith('.yoomoney.ru')||url.hostname==='yookassa.ru'||url.hostname.endsWith('.yookassa.ru')))throw new YooError();
 return url.href;
}
function verifiedObject(value:unknown,expected:ExpectedPayment):ProviderObject{
 const p=value as ProviderObject;
 if(!p||typeof p.id!=='string'||!p.id||p.id.length>100||expected.provider_id&&expected.provider_id!==p.id||!['pending','succeeded','canceled'].includes(p.status)||p.amount?.value!==amountValue(Number(expected.amount_minor))||p.amount?.currency!==expected.currency)throw new YooError();
 return p;
}
export function verifiedPayment(value:unknown,expected:ExpectedPayment,config:YooConfig){
 const p=verifiedObject(value,expected);
 if(p.test!==true||p.recipient?.account_id!==config.shopId||p.metadata?.request_id!==expected.id||p.metadata?.order_id!==expected.order_id||p.status==='succeeded'&&p.paid!==true)throw new YooError();
 return {id:p.id,status:p.status,confirmation_url:p.confirmation?.confirmation_url?confirmationUrl(p.confirmation.confirmation_url):null};
}
export function verifiedRefund(value:unknown,expected:ExpectedPayment,parentId:string){
 const p=verifiedObject(value,expected);
 if(p.payment_id!==parentId||p.metadata?.request_id!==expected.id||p.metadata?.order_id!==expected.order_id)throw new YooError();
 return {id:p.id,status:p.status,confirmation_url:null};
}
export class YooClient{
 private config:YooConfig;private fetcher:typeof fetch;
 constructor(config:YooConfig,fetcher:typeof fetch=fetch){this.config=config;this.fetcher=fetcher;}
 async request(path:string,body?:unknown,key?:string):Promise<unknown>{
  try{
   const response=await this.fetcher('https://api.yookassa.ru/v3/'+path,{method:body?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(this.config.shopId+':'+this.config.secret).toString('base64'),'Content-Type':'application/json',...(key?{'Idempotence-Key':key}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(12000),cache:'no-store',redirect:'error'});
   if(!response.ok)throw new YooError(![400,401,403,404,422].includes(response.status));
   return await response.json();
  }catch(error){if(error instanceof YooError)throw error;throw new YooError();}
 }
 create(kind:'payments'|'refunds',key:string,body:unknown){return this.request(kind,body,key);}
 get(kind:'payments'|'refunds',id:string){return this.request(kind+'/'+encodeURIComponent(id));}
}
