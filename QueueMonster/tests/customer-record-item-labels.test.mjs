import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const ui=readFileSync(new URL("../saas/app/shared-ui.js",import.meta.url),"utf8");
const records=readFileSync(new URL("../saas/app/customer-records.js",import.meta.url),"utf8");
const start=ui.indexOf("export function selectedItemNames"),end=ui.indexOf("export function menuModeLabel");
const helpers=vm.runInNewContext(ui.slice(start,end).replaceAll("export function","function")+"({selectedItemNames,selectedItemsHtml})",
 {esc:x=>String(x).replaceAll("<","&lt;").replaceAll(">","&gt;")});
test("missing or malformed legacy items never hide a booking or poison the service label",()=>{
 const historical=[null,0,{}, {name:42,title:" 修車 "},{name:" ",title:"輪胎"}, {name:"<服務>",title:"備用"}];
 assert.deepEqual(Array.from(helpers.selectedItemNames(historical)),["修車","輪胎","<服務>"]);
 assert.match(helpers.selectedItemsHtml(historical),/修車、輪胎、&lt;服務&gt;/);
 assert.equal(helpers.selectedItemsHtml([null,{}, {name:" "}]),"");
 assert.equal(helpers.selectedItemsHtml(null),"");
 assert.match(records,/const services=selectedItemNames\(record.selected_items\)/);
});
