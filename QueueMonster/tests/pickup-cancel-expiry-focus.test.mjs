import {test} from 'node:test';
import assert from 'node:assert/strict';
import {syncPickupCancellationClock} from '../saas/app/pickup-cancel-window.js';

test('pickup expiry hands off focus only from the affected cancellation control',()=>{
 const previous=globalThis.document;
 try{
  for(const inside of [true,false]){
   const button={}, outside={};
   let notice, focusOptions;
   const group={dataset:{pickupGraceUntil:'1'},contains:el=>el===button,closest:()=>null,
     setAttribute(){},removeAttribute(){},replaceChildren(element){
      notice=element;
      if(inside)document.activeElement={}; // Native browser blurs the removed focused control.
     }};
   globalThis.document={activeElement:inside?button:outside,querySelectorAll:()=>[group],
     createElement:()=>({focus(options){focusOptions=options;document.activeElement=this;}})};
   syncPickupCancellationClock();
   assert.match(notice.textContent,/取消期限已結束/);
   if(inside){
    assert.equal(document.activeElement,notice);
    assert.equal(notice.tabIndex,-1);
    assert.deepEqual(focusOptions,{preventScroll:true});
   }else{
    assert.equal(document.activeElement,outside);
    assert.equal(notice.tabIndex,undefined);
   }
  }
 }finally{globalThis.document=previous;}
});
