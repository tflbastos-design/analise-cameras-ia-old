import { createFileRoute } from '@tanstack/react-router';
import { ingestSchema } from '@/features/productivity/domain';
export const Route=createFileRoute('/api/public/productivity-ingest')({server:{handlers:{POST:async({request})=>{
 const secret=process.env['PRESENCE_INGEST_SECRET'];if(!secret)return Response.json({error:'Ingestion not configured'},{status:503});
 const {equalSecret,verifyHmac}=await import('@/features/productivity/security.server');if(!equalSecret(request.headers.get('x-presence-secret')??'',secret))return Response.json({error:'Unauthorized'},{status:401});
 const {supabaseAdmin}=await import('@/integrations/supabase/client.server');
 const {checkIngestRateLimit,positiveLimit}=await import('@/features/productivity/rate-limit.server');
 const withinLimit=await checkIngestRateLimit(request.headers,positiveLimit(process.env['PRESENCE_RATELIMIT_PER_IP'],120),positiveLimit(process.env['PRESENCE_RATELIMIT_GLOBAL'],2000),async input=>{
  const {data,error}=await supabaseAdmin.rpc('productivity_rate_limit_hit',input);if(error)throw error;if(typeof data!=='boolean')throw new Error('Invalid rate limit response');return data;
 });
 if(!withinLimit)return Response.json({error:'Rate limit exceeded'},{status:429,headers:{'Retry-After':'60'}});
 if(Number(request.headers.get('content-length')??0)>150000)return Response.json({error:'Body too large'},{status:413});
 const reader=request.body?.getReader();if(!reader)return Response.json({error:'Invalid body'},{status:400});const chunks:Uint8Array[]=[];let length=0;while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>150000){await reader.cancel();return Response.json({error:'Body too large'},{status:413});}chunks.push(value);}const bytes=new Uint8Array(length);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}const raw=new TextDecoder().decode(bytes);
 const hmac=process.env['PRESENCE_HMAC_SECRET'];if(hmac&&!verifyHmac(hmac,request.headers.get('x-presence-timestamp')??'',request.headers.get('x-presence-signature')??'',raw,Date.now()))return Response.json({error:'Invalid signature'},{status:401});
 let payload;try{payload=ingestSchema.parse(JSON.parse(raw));}catch{return Response.json({error:'Invalid samples; maximum 500 per request'},{status:400});}
 if(payload.samples.some(s=>Date.parse(s.ts)>Date.now()+30000))return Response.json({error:'Future sample'},{status:400});
 let accepted=0;const failures:number[]=[];
 const samples=payload.samples.map((sample,index)=>({sample,index})).sort((a,b)=>Date.parse(a.sample.ts)-Date.parse(b.sample.ts));
 for(const {sample,index} of samples){const {error}=await supabaseAdmin.rpc('productivity_ingest_sample',{p_workstation:sample.workstation_id,p_present:sample.present,p_ts:sample.ts,p_max_gap_seconds:90});if(error)failures.push(index);else accepted++;}
 return Response.json({accepted,failed_indices:failures},{status:failures.length?207:200});
}}}});
