const draftFields=new Set(["pickup-note","pickup-customer-phone","pickup-customer-local"]);

function sameElement(current,next,ignoreValue=false){
 if(!next||next.localName!==current.localName)return false;
 // A cleared inline style and no style attribute at all are equivalent.
 const relevant=node=>Array.from(node.attributes).filter(({name,value})=>
  !(ignoreValue&&name==="value")&&!(name==="style"&&!value.trim()));
 const attributes=relevant(current);
 return attributes.length===relevant(next).length&&attributes.every(({name,value})=>next.getAttribute(name)===value);
}

// For an unrelated order sync, keep the exact checkout input and its ancestor
// path connected. Refocusing a replacement loses selection and can end IME.
export function updatePickupDraftAroundInput(root,html){
 const doc=root.ownerDocument,active=doc.activeElement;
 if(active?.localName!=="input"||!draftFields.has(active.id)||!root.contains(active))return false;
 const template=doc.createElement("template");
 template.innerHTML=html;
 const incoming=template.content.querySelector("#"+active.id);
 if(!sameElement(active,incoming,true)||incoming.value!==active.value)return false;
 const path=[];
 let current=active,next=incoming;
 while(current!==root){
  path.push([current,next]);
  current=current.parentNode;next=next.parentNode;
  if(current===root?next!==template.content:!sameElement(current,next))return false;
 }
 // Validate the whole path above before changing anything. Replace every sibling
 // branch with its new render, never moving or rewriting the mounted input.
 for(const [kept,rendered] of path){
  while(kept.previousSibling)kept.previousSibling.remove();
  while(kept.nextSibling)kept.nextSibling.remove();
  const before=doc.createDocumentFragment(),after=doc.createDocumentFragment();
  while(rendered.previousSibling)before.prepend(rendered.previousSibling);
  while(rendered.nextSibling)after.append(rendered.nextSibling);
  kept.before(before);kept.after(after);
 }
 return true;
}
