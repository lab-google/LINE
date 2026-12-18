import {test} from "node:test";
import assert from "node:assert/strict";
import {trialSelectedCallProblem,trialSelectedCallReasonProblem} from "../saas/assets/queue-preview/repair-selected-call.js";
const waiting={number:"R014",status:"WAITING"}, pending={number:"R012",status:"CALLED"};
test("targeted call may not displace an unanswered call even with a good reason",()=>{
 assert.match(trialSelectedCallProblem(waiting,pending,"正常理由"),/先處理 R012/);
 assert.equal(trialSelectedCallProblem(waiting,null,"正常理由"),"");
});
test("targeted call requires a still-visible, waiting ticket and a valid reason",()=>{
 for(const t of [null,{...waiting,deleted_at:"now"},{...waiting,status:"HOLD"},{...waiting,status:"COMPLETED"}])
  assert.match(trialSelectedCallProblem(t,null,"正常理由"),/仍在等候中/);
 for(const reason of [null,"","   ","短","理由\n下一行","０".repeat(201)])
  assert.equal(trialSelectedCallProblem(waiting,null,reason),trialSelectedCallReasonProblem);
 assert.equal(trialSelectedCallProblem(waiting,null," ＡＢ "),"");
 assert.equal(trialSelectedCallProblem(waiting,null,"０".repeat(200)),"");
});
