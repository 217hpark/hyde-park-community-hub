// In-memory transaction adapter for development only. Not authentication or durable storage.
export class TransactionStore {
 #state; #revision=0; #results=new Map(); #tail=Promise.resolve();
 constructor(initial){this.#state=structuredClone(initial)}
 snapshot(){return {state:structuredClone(this.#state),revision:this.#revision}}
 execute({actor,key,payload},apply){
  if(typeof actor!=='string'||!actor||typeof key!=='string'||!key||key.length>128||typeof apply!=='function')return Promise.reject(Error('Invalid command'));
  const scope=JSON.stringify([actor,key]),fingerprint=canonical(payload);
  const run=async()=>{
   const prior=this.#results.get(scope);
   if(prior){if(prior.fingerprint!==fingerprint)throw Error('Idempotency key reused with different payload');return structuredClone(prior.result)}
   const draft=structuredClone(this.#state);
   const next=await apply(draft);
   if(!next||!Object.hasOwn(next,'state'))throw Error('Invalid transaction result');
   const state=structuredClone(next.state),result=structuredClone({revision:this.#revision+1,value:next.value});
   this.#state=state;this.#revision++;this.#results.set(scope,{fingerprint,result});return structuredClone(result);
  };
  const pending=this.#tail.then(run);this.#tail=pending.catch(()=>{});return pending;
 }
}
function canonical(x){
 if(x===null||typeof x==='string'||typeof x==='boolean'||typeof x==='number'&&Number.isFinite(x))return JSON.stringify(x);
 if(Array.isArray(x))return '['+x.map(canonical).join(',')+']';
 if(x&&Object.getPrototypeOf(x)===Object.prototype)return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
 throw Error('Invalid command payload');
}
