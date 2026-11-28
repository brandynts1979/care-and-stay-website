// Exact nonsecret evidence checks for the existing industry browser runner.
const memberKeys=['active','added_at','progress','role','user_id'];
const progressKeys=['course_id','course_title','lessons_completed','lessons_total','status'];
const sameKeys=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===keys.join(',');
const check=(ok,label)=>{if(!ok)throw Error(label)};
export function verifyTeamReport(response,fixture,courseTitle,learnerCompleted){
 check(response?.status===200,'Team request failed');
 const data=response.data;
 check(sameKeys(data,['has_more','members','page']),'Unexpected team response fields (privacy gate)');
 check(data?.page===0&&data.has_more===false&&Array.isArray(data.members)&&data.members.length===3,'Exact unpaginated synthetic team required');
 check(Number.isInteger(learnerCompleted)&&learnerCompleted>=1&&learnerCompleted<=32,'Invalid learner completion evidence');
 const expected=new Map([['owner','owner'],['gm','gm'],['learner','manager']].map(([key,role])=>[fixture[key].user_id,{key,role}]));
 const seen=new Set();
 for(const member of data.members){
  check(sameKeys(member,memberKeys),'Unexpected member fields (privacy gate)');
  const target=expected.get(member.user_id);
  check(target&&!seen.has(member.user_id)&&member.active===true&&member.role===target.role,'Incorrect team member or role');
  seen.add(member.user_id);
  check(Array.isArray(member.progress)&&member.progress.length===1,'Extra or missing team course');
  const p=member.progress[0];
  check(sameKeys(p,progressKeys),'Unexpected progress fields (privacy gate)');
  check(p.course_id===fixture.course_id&&p.course_title===courseTitle&&['active','completed'].includes(p.status),'Wrong team course or status');
  check(p.lessons_total===32&&Number.isInteger(p.lessons_completed)&&p.lessons_completed>=0&&p.lessons_completed<=32,'Invalid team progress');
  if(target.key==='learner')check(p.lessons_completed===learnerCompleted,'Team report does not match persisted learner progress');
 }
 return true;
}
export function verifyMediaDenial(list,play){
 const denied=r=>[401,403,404].includes(r?.status)&&(r.data===null||(!!r.data&&typeof r.data==='object'&&!Array.isArray(r.data)&&Object.entries(r.data).every(([k,v])=>['error','code','message','statusCode'].includes(k)&&(['string','number'].includes(typeof v))&&!/https?:\/\/|[?&]token=/i.test(String(v)))));
 check(denied(list)||(list?.status===200&&Array.isArray(list.data?.modules)&&list.data.modules.length===0&&Object.keys(list.data).length===1),'Unauthorized media metadata exposed');
 check(denied(play),'Unauthorized signed playback exposed');
 return true;
}
