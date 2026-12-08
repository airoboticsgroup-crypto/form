"use strict";
const assert = require("node:assert/strict");
const B = require("./budget-core.js");
const A = "TEST-CP-001",C="TEST-CP-002";
assert.equal(B.canonicalCode("회의비"),"MEETING");
assert.equal(B.canonicalCode("교육(교과) TA 인건비"),"TA_COURSE");
assert.equal(B.canonicalCode("교육(실습)TA 인건비"),"TA_PRACTICE");
assert.equal(B.canonicalCode("소프트웨어활용비"),"SOFTWARE");
assert.equal(B.canonicalCode("소프트웨어사용비"),"SOFTWARE");
assert.equal(B.canonicalCode("외부전문가 활용비(특강·자문·원고비 등)"),"EXTERNAL_EXPERT");
assert.equal(B.canonicalCode("내부 참여교원 전문가활용비(강사비)"),"INTERNAL_EXPERT");
assert.equal(B.canonicalCode("내부 원고비"),"INTERNAL_MANUSCRIPT");
assert.equal(B.canonicalCode("전문가활용비"),null);
const approved=[
 {label:"회의비",amount:2000000},
 {label:"소프트웨어활용비",amount:1000000},
 {label:"연구인력지원비",amount:500000,subItems:[{name:"학회",amount:300000},{name:"논문",amount:200000}]}
];
const expenses=[
 {id:"E-11111111111111111111111111111111",receipt:A,category:"회의비",amount:150000,state:"접수"},
 {id:"E-22222222222222222222222222222222",receipt:A,category:"회의비",amount:200000,state:"보완요청"},
 {id:"E-33333333333333333333333333333333",receipt:A,category:"회의비",amount:100000,state:"산단집행확정"},
 {id:"E-44444444444444444444444444444444",receipt:A,category:"회의비",amount:80000,state:"취소"},
 {id:"E-55555555555555555555555555555555",receipt:C,category:"회의비",amount:900000,state:"접수"}
];
let snap=B.snapshot(A,approved,expenses);
assert.equal(snap.approved,3500000);
assert.equal(snap.reserved,350000);
assert.equal(snap.confirmed,100000);
assert.equal(snap.remaining,3050000);
const meeting=snap.budgets.find(x=>x.code==="MEETING");
assert.equal(meeting.approved,2000000);
assert.equal(meeting.remaining,1550000);
assert.equal(B.canReserve({receipt:A,approvedCase:true,code:"회의비",amount:1550000,current:snap}).ok,true);
assert.equal(B.canReserve({receipt:A,approvedCase:true,code:"회의비",amount:1550001,current:snap}).ok,false);
assert.equal(B.canReserve({receipt:A,approvedCase:false,code:"회의비",amount:1000,current:snap}).ok,false);
assert.equal(B.canReserve({receipt:C,approvedCase:true,code:"회의비",amount:1000,current:snap}).ok,false);
assert.equal(B.snapshot(C,approved,expenses).budgets.find(x=>x.code==="MEETING").remaining,1100000);
assert.throws(()=>B.snapshot(A,[{label:"회의비",amount:200},{label:"회의비",amount:100}],[]),/중복/);
assert.throws(()=>B.snapshot(A,[{label:"연구인력지원비",amount:900,subItems:[{amount:500}]}],[]),/불일치/);
assert.equal(B.documentKey({receipt:A,expenseId:"E-11111111111111111111111111111111",docType:"양식 14 회의록"}),A+"|E-11111111111111111111111111111111|양식 14 회의록");
assert.throws(()=>B.documentKey({receipt:A,expenseId:"GENERAL",docType:"회의록"}),/집행번호/);
console.log("PASS: category normalization, project isolation, repeated meeting expense, reserved vs confirmed, cancellation, over-budget, unique document link");
