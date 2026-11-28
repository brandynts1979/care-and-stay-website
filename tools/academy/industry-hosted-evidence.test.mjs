import assert from 'node:assert/strict';
import test from 'node:test';
import {verifyTeamReport,verifyMediaDenial} from './industry-hosted-evidence.mjs';
import {summarizeTeamProgress} from '../../academy/edge-functions/academy-manager/member-policy.mjs';
const fixture={course_id:'industry',owner:{user_id:'owner'},gm:{user_id:'gm'},learner:{user_id:'learner'}};
const members=[['owner','owner'],['gm','gm'],['learner','manager']].map(([user_id,role])=>({user_id,role,active:true,added_at:'2026-11-28T00:00:00Z'}));
const enrollments=members.map(m=>({id:m.user_id+'-enrollment',user_id:m.user_id,location_id:'fixture',course_id:'industry',status:'active'}));
const lessons=Array.from({length:32},(_,i)=>({id:'lesson-'+i,module_id:'module',published:true}));
function report(){
 const rows=summarizeTeamProgress('fixture',members,enrollments,[{id:'industry',title:'Industry Academy'}],[{id:'module',course_id:'industry'}],lessons,[{enrollment_id:'learner-enrollment',lesson_id:'lesson-1'}]);
 return {status:200,data:{members:rows,page:0,has_more:false}};
}
test('real shared report aggregator matches exact three-member fixture',()=>assert.equal(verifyTeamReport(report(),fixture,'Industry Academy',1),true));
test('reject extra member, duplicates, wrong role, inactive member and pagination',()=>{
 for(const mutate of [x=>x.data.members.push(x.data.members[0]),x=>x.data.members[1]=x.data.members[0],x=>x.data.members[1].role='owner',x=>x.data.members[2].active=false,x=>x.data.has_more=true,x=>x.data.private='leaked',x=>x.status=500]){
  const r=report();mutate(r);assert.throws(()=>verifyTeamReport(r,fixture,'Industry Academy',1));
 }
});
test('reject unrelated courses, stale totals, incorrect completion and private fields',()=>{
 for(const mutate of [x=>x.data.members[2].progress[0].course_id='other',x=>x.data.members[2].progress.push({...x.data.members[2].progress[0]}),x=>x.data.members[2].progress[0].lessons_total=24,x=>x.data.members[2].progress[0].lessons_completed=0,x=>x.data.members[2].reflection='private',x=>x.data.members[2].progress[0].worksheet='private']){
  const r=report();mutate(r);assert.throws(()=>verifyTeamReport(r,fixture,'Industry Academy',1));
 }
});
test('accept the real empty media-list contract and explicit denial, never signed links',()=>{
 const denied={status:403,data:{error:'Unavailable'}};
 assert.equal(verifyMediaDenial({status:200,data:{modules:[]}},denied),true);
 assert.equal(verifyMediaDenial(denied,denied),true);
 for(const list of [{status:200,data:{modules:[{module_id:'foreign'}]}},{status:200,data:{modules:[],url:'private'}},{status:403,data:{modules:[{module_id:'foreign'}]}},{status:403,data:{error:'https://example.invalid/?token=private'}},{status:500,data:null}])assert.throws(()=>verifyMediaDenial(list,denied));
 for(const play of [{status:200,data:{url:'private'}},{status:403,data:{url:'private'}},{status:403,data:{error:'https://example.invalid/?token=private'}},{status:500,data:null}])assert.throws(()=>verifyMediaDenial(denied,play));
});
