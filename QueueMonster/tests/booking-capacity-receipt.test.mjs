import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "./helpers/source-fs.mjs";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {runInNewContext} from "node:vm";

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const app=readFileSync(path.join(root,"saas/index.html"),"utf8");
const css=readFileSync(path.join(root,"saas/booking-theme.css"),"utf8");

test("party-size availability compares integer parties against actual remaining capacity",()=>{
 const m=app.match(/function availableForParty\(slot,party=bookingParty\)\{[\s\S]*?\n\}/);
 assert.ok(m,"must retain availability function");
 const check=runInNewContext(m[0]+"\n availableForParty;",{});
 assert.equal(check({available:1},4),false);
 assert.equal(check({available:4},4),true);
 assert.equal(check({available:0},1),false);
 assert.equal(check({available:10},0),false);
 assert.equal(check({available:10},21),false);
 assert.equal(check({available:10},2.5),false);
 assert.equal(check({available:2},2),true);
 assert.equal(check(null,2),false);
});

test("selection and submission both enforce capacity, and count is not reset on render",()=>{
 assert.match(app,/bookingParty=1;\s*queuePartySize=2;\s*bookingContactName=/);
 assert.match(app,/field\("預約人數","customer-party",bookingParty\|\|""/);
 assert.match(app,/!availableForParty\(s\)\?"disabled/);
 assert.match(app,/if\(!availableForParty\(option\)\)/);
 assert.match(app,/if\(!availableForParty\(selected,party\)\)throw Error/);
 assert.match(app,/if\(el\?\.id==="customer-party"\)syncBookingPartyInput\(el\.value\)/);
 assert.match(app,/if\(el\.id==="customer-party"\)\{syncBookingPartyInput\(el\.value\)/);
 // Only a fresh, successful availability result may invalidate the selected draft.
 assert.match(app,/serviceSlotPreview=\{key,slots:[^\n]+\};\s*if\(chosenSlot&&!selectedBookingSlotAvailable\(\)\)\{\s*chosenSlot="";bookingConfirmationKey="";/);
 assert.match(app,/const confirming=needsConfirmation&&slotReady&&bookingConfirmationKey===bookingConfirmationFingerprint\(\)/);
 assert.match(app,/function customerDataDate\(\)\{return customerTab==="queue"\?taipei\(\):day\}/);
 assert.doesNotMatch(app,/if\(nextTab==="queue"\)day=taipei\(\)/);
 assert.match(app,/!menuChoiceReady/);
});

test("customers can view a timestamped current-state proof and print or save it",()=>{
 assert.match(app,/function openBookingReceipt\(bookingId\)/);
 assert.match(app,/customer\?\.my_reservations/);
 assert.match(app,/lineLinkStatus!=="linked"/);
 assert.match(app,/查看／列印預約憑證/);
 assert.match(app,/本憑證為/);
 assert.match(app,/不是即時有效性保證/);
 assert.match(app,/舊截圖及列印內容可能失效/);
 assert.match(app,/if\(a==="receipt-print"\)\{printBookingReceipt\(b\);return true;\}/);
 assert.match(css,/@media print/);
 assert.match(css,/#booking-receipt-overlay/);
 assert.match(css,/\.receipt-warning/);
});

test("unscoped customer portal no longer silently selects the fake demonstration shop",()=>{
 assert.match(app,/isUnscopedCustomer=/);
 assert.match(app,/new URL\("\.\/directory\.html\?mode=search"/);
 assert.match(app,/lineCallbackKeys=\["liff\.state","code","state","access_token","ticket","manage","recover","site_return"\]/);
});

test("booking receipt traps keyboard focus and restores its opener on both close paths without network access",()=>{
 const src=readFileSync(path.join(root,"saas/app/customer-records.js"),"utf8");
 const actions=readFileSync(path.join(root,"saas/app/actions/booking-record-actions.js"),"utf8");
 const start=src.indexOf("export function closeBookingReceipt(");
 assert.notEqual(start,-1,"receipt controller must own dismissal");
 const closeAction=actions.split("\n").find(line=>line.includes('if(a==="receipt-close")'));
 assert.ok(closeAction,"registered click action must invoke the receipt close path");
 let overlay;
 const doc={getElementById:()=>overlay};
 const control=()=>({isConnected:true,focus(){doc.activeElement=this;}});
 const [opener,print,close]=[control(),control(),control()];
 doc.activeElement=opener;
 doc.body={insertAdjacentHTML(){
  overlay={querySelectorAll:()=>[print,close],addEventListener(type,h){this[type]=h;},
   remove(){overlay=null;doc.activeElement=doc.body;}};
 }};
 const customer={tenant:{slug:"receipt-shop"},my_reservations:[{id:"case-1",status:"CONFIRMED",number:"A001"}]};
 const original=JSON.stringify(customer);
 const network=()=>assert.fail("closing a receipt must not call the server");
 const handler=runInNewContext(src.slice(start).replace(/export function/g,"function")+
  "\n({open:openBookingReceipt,click:a=>{"+closeAction+"}})",{
   document:doc,authState:{session:{user:{id:"qa"}}},routeState:{view:"customer",slug:"receipt-shop"},lineState:{lineLinkStatus:"linked"},customerState:{customer},
   showActionFeedback:()=>assert.fail("unexpected receipt warning"), esc:String, formatTaipeiCreated:String,jsStatus:String,selectedItemNames:()=>[],
   btn:()=>"<button></button>", fetch:network,rpc:network
  });
 function press(key,shiftKey=false){
  const e={key,shiftKey,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}};
  overlay.keydown(e);
  return e;
 }
 handler.open("case-1");
 assert.equal(doc.activeElement,close);
 assert.equal(press("Tab").prevented,true);assert.equal(doc.activeElement,print);
 assert.equal(press("Tab",true).prevented,true);assert.equal(doc.activeElement,close);
 assert.equal(press("Escape").stopped,true);
 assert.equal(overlay,null);assert.equal(doc.activeElement,opener);
 handler.open("case-1");
 assert.equal(handler.click("receipt-close"),true);
 assert.equal(overlay,null);assert.equal(doc.activeElement,opener);
 handler.open("case-1");opener.isConnected=false;press("Escape");
 assert.equal(doc.activeElement,doc.body);
 assert.equal(JSON.stringify(customer),original,"receipt closing must not alter the booking");
});

test("contact editor preserves draft but disables direct resending after an unconfirmed update",async()=>{
 const actions=readFileSync(path.join(root,"saas/app/actions/booking-record-actions.js"),"utf8");
 const loading=readFileSync(path.join(root,"saas/app/data-loading.js"),"utf8");
 const act=loading.match(/export async function act\(fn\)\{[\s\S]*?(?=\n\nexport function checked)/);
 assert.ok(act,"exercise the real action locking and rerender implementation");
 const save={disabled:false,dataset:{act:"save-book-contact"}},cancel={disabled:false,dataset:{act:"close-book-contact"}},disabledBefore={disabled:true};
 const alert={hidden:true},name={value:"測試顧客",readOnly:false},phone={value:"0900000000",readOnly:true};
 const modal={
   isConnected:true,contactBookingId:"mock-book",contactScope:{actor:"qa",merchant:"mock-shop"},
   querySelector:()=>alert,
   querySelectorAll:selector=>selector==="input"?[name,phone]:[save,cancel,disabledBefore].filter(x=>!x.disabled),
   remove(){this.isConnected=false;}
 };
 const elements={"contact-edit-name":name,"contact-edit-phone":phone};
 const writes=[],notices=[],feedback=[],globalButton={disabled:false};
 const state={busy:false},bookingState={bookingContactDirty:true};
 const handler=runInNewContext(act[0].replace("export ","")+"\n"+actions.slice(actions.indexOf("export async function handleBookingRecordActions")).replace("export ","")+"\nhandleBookingRecordActions;",{
   document:{
     getElementById:id=>id==="booking-contact-overlay"&&modal.isConnected?modal:null,
     querySelectorAll:()=>[save,cancel,disabledBefore,globalButton],dispatchEvent:()=>{}
   },
   routeState:{slug:"mock-shop"},feedbackState:state,bookingState,
   authState:{session:{user:{id:"qa"}}},customerState:{customer:{my_reservations:[{id:"mock-book",status:"CONFIRMED"}]}},
   closeBookingContact:node=>node.remove(), Event,
   val:id=>elements[id].value,normalizeBookingPhone:String,
   rpc:async(...args)=>{
    writes.push(args);
    assert.equal(save.disabled,true);
    assert.equal(cancel.disabled,true);
    assert.equal(name.readOnly,true);assert.equal(phone.readOnly,true);
    if(writes.length===1)throw Error("mocked failure");
    return {id:"mock-book",changed:true,event_id:"abcdef01-1234-4567-8234-abcdefabcdef"};
   },
   sendLineNotice:async(...args)=>{notices.push(args);return "mocked notification";},
   customerFacingError:e=>e.message,showActionFeedback:(message,kind)=>feedback.push([message,kind]),
   load:async()=>{},render:()=>{globalButton.disabled=false;}
 });
 assert.equal(await handler(null,save,"save-book-contact","mock-book"),true);
 assert.equal(modal.isConnected,true);
 assert.equal(name.readOnly,false);assert.equal(phone.readOnly,true);
 assert.equal(elements["contact-edit-name"].value,"測試顧客");
 assert.equal(elements["contact-edit-phone"].value,"0900000000");
 assert.equal(feedback.at(-1)[1],"error");
 assert.equal(save.disabled,true);
 assert.equal(cancel.disabled,false);
 assert.match(alert.textContent,/不要直接重送/);
 assert.equal(disabledBefore.disabled,true);
 assert.equal(notices.length,0);
 assert.equal(writes.length,1);
 assert.equal(await handler(null,save,"save-book-contact","mock-book"),true);
 assert.equal(writes.length,1, "blocked even if a second click is programmatically delivered");
 // A fresh dialog after the customer re-reads the reservation may try again.
 modal.contactUnconfirmed=false;save.disabled=false;
 assert.equal(await handler(null,save,"save-book-contact","mock-book"),true);
 assert.equal(modal.isConnected,false);
 assert.equal(name.readOnly,false);assert.equal(phone.readOnly,true);
 assert.deepEqual(JSON.parse(JSON.stringify(writes[0])),JSON.parse(JSON.stringify(writes[1])));
 assert.equal(notices.length,1);
});
