import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
export function equalSecret(a:string,b:string){return timingSafeEqual(createHash('sha256').update(a).digest(),createHash('sha256').update(b).digest());}
export function verifyHmac(secret:string,timestamp:string,signature:string,raw:string,now:number){if(!/^\d{10}$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>300||!/^[a-f0-9]{64}$/i.test(signature))return false;const expected=createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex');return equalSecret(signature.toLowerCase(),expected);}
