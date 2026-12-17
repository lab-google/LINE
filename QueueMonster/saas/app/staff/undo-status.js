import {authState} from "../state/authState.js";
import {routeState} from "../state/routeState.js";
import {serviceUnitsState} from "../state/serviceUnitsState.js";
import {sharedUiState} from "../state/sharedUiState.js";
import {staffState} from "../state/staffState.js";
import {staffSessionCurrent} from "./queue-scope.js";
import {authReady} from "../shared-ui.js";

export function staffQueueActiveSession(sessions){
 const selectedId=serviceUnitsState.unitStaffSession;
 return selectedId ? sessions.find(s=>s.id===selectedId)||null : sessions[0]||null;
}

export function staffUnitCallScope(sessionId){
 const staff=staffState.staff,slug=routeState.slug;
 if(!sessionId||routeState.view!=="staff"||staffState.staffTab!=="queue"||!authReady()||
    !slug||staff?.tenant?.slug!==slug||!staff.role||!serviceUnitsState.unitEnabled())return "";
 const active=(serviceUnitsState.unitConfig?.sessions||[]).filter(s=>staffSessionCurrent(s));
 if(staffQueueActiveSession(active)?.id!==sessionId)return "";
 return JSON.stringify([slug,authState.session.user.id,staff.role,sessionId]);
}

export function staffUndoOperatorScope(){
 const slug=routeState.slug,tab=staffState.staffTab,staff=staffState.staff;
 if(routeState.view!=="staff"||!authReady()||!slug||staff?.tenant?.slug!==slug||
    !staff.role||!["queue","bookings"].includes(tab))return "";
 return JSON.stringify([slug,routeState.day,tab,authState.session.user.id,staff.role]);
}

export function canUndoStaffChange(){
 const previous=sharedUiState.lastStaffChange;
 if(!previous||previous.slug!==routeState.slug)return false;
 if(previous.unitCallScope)return previous.unitCallScope===staffUnitCallScope(previous.sessionId);
 return !!previous.operatorScope&&previous.operatorScope===staffUndoOperatorScope();
}

export function rememberStaffUnitCall(scope,sessionId,receipt){
 if(!scope||scope!==staffUnitCallScope(sessionId)||receipt?.status!=="CALLED"||
    typeof receipt.ticket_id!=="string"||!receipt.ticket_id||typeof receipt.number!=="string"||!receipt.number)return;
 sharedUiState.lastStaffChange={kind:"ticket",id:receipt.ticket_id,label:receipt.number,
   before:"WAITING",after:"CALLED",slug:routeState.slug,sessionId,unitCallScope:scope};
}
