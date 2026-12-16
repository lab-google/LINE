import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
export const code=readFileSync(new URL('../saas/app/actions/booking-record-actions.js',import.meta.url),'utf8')
 .split('\n').filter(l=>!l.startsWith('import ')).join('\n').replace('export async function','async function');
export async function scenario(code,mode,button=null){
 const route={slug:'shop-a',view:'customer'}, auth={session:{user:{id:'actor-a'}}};
 const booking={id:'reservation-a',status:'CONFIRMED'};
 const customer={customer:{my_reservations:[booking]}};
 const navigations=[],feedback=[];let requests=0,settle,reject;
 const pending=new Promise((yes,no)=>{settle=yes;reject=no});
 const run=new Function('authState','routeState','customerState','lineReplyHandoff','location','showActionFeedback','act',code+'\nreturn handleBookingRecordActions;')(
  auth,route,customer,()=>{requests++;return pending},{assign:url=>navigations.push(url)},(...x)=>feedback.push(x),async fn=>fn());
 const first=run(null,button,'booking-line-reply',booking.id);
 if(mode==='double')await run(null,button,'booking-line-reply',booking.id);
 if(mode==='store')route.slug='shop-b';
 if(mode==='account')auth.session={user:{id:'actor-b'}};
 if(mode==='tab')route.customerTab='directory';
 if(mode==='detail')route.detailId='reservation-b';
 if(mode==='view')route.view='staff';
 if(mode==='cancel')booking.status='CANCELLED';
 if(mode==='failure')reject(Error('blocked by fixture'));else settle({oaMessageUrl:'https://line.me/R/oaMessage/test'});
 await first;
 return {requests,navigations,feedback};
}
for(const mode of ['double','store','account','view','tab','detail','cancel','failure'])test(mode,async()=>{
 const result=await scenario(code,mode);
 assert.equal(result.requests,1);
 assert.equal(result.navigations.length,mode==='double'?1:0);
 assert.equal(result.feedback.length,mode==='failure'?1:0);
});
