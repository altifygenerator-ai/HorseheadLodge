// Fixture only. No calls to providers, including key verification.
const real=globalThis.fetch;
globalThis.fetch=(input,init)=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 if(!['127.0.0.1','localhost'].includes(url.hostname))throw Error('External network prohibited in public-shadow fixture');
 return real(input,init);
};
