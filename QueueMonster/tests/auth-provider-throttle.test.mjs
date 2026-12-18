import test from "node:test";
import assert from "node:assert/strict";
import {formatAuthError} from "../saas/app/auth-errors.js";
test("actual HTTP throttling takes precedence over misleading auth details",()=>{
 for(const op of ["login","signup","reset","line"]){
  assert.equal(formatAuthError({status:429,message:"invalid_credentials"},op),"操作太頻繁，請稍後再試。");
  assert.equal(formatAuthError({httpStatus:"429",message:""},op),"操作太頻繁，請稍後再試。");
 }
 assert.match(formatAuthError({status:401,message:"invalid_credentials"},"login"),/不正確/);
 assert.match(formatAuthError({status:500,message:""},"login"),/登入失敗/);
});
