// Existing end-to-end scenarios use an intentional final action. Focused tests
// cover canceling a confirmation and must not register this utility.
export const isPreviewPickupConfirmation=dialog=>dialog.type()==="confirm"&&/^(確認顧客已領取|確定要取消) B\d+？$/.test(dialog.message());
export function acceptPreviewPickupConfirmations(page){
 page.on("dialog",async dialog=>{
  if(isPreviewPickupConfirmation(dialog))await dialog.accept();
  else await dialog.dismiss();
 });
}
