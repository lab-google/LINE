// Other trials deliberately cancel as part of setting up their target path.
export function acceptPreviewSalonCancellations(page){
 page.on("dialog",dialog=>dialog.type()==="confirm"&&dialog.message().startsWith("確定取消試用預約 ")?dialog.accept():dialog.dismiss());
}
