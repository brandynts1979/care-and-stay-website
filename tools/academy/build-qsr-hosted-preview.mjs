// Release-only isolated static preview; no production deployment or credentials.
// Before publishing: disable public Auth signup in staging, verify staging CORS, and authorize destination. UI hiding/noindex are not access controls.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from "node:fs";
import {dirname,join} from "node:path";
import {createHash} from "node:crypto";
import {Script} from "node:vm";
function buildPreview(src,key,locked){
 if(locked&&key)throw Error("Locked preview must not receive a key");
 if(!locked&&!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key))throw Error("Staging publishable key required; secret/legacy keys rejected");
 const output={};
 for(const path of ["styles.css","academy/learn/index.html","academy/learn/app.js","academy/learn/goal-maps.js","academy/learn/abd-toolkit-ui.mjs","academy/learn/abd-toolkit-math.mjs","academy/learn/abd-manual-planner.mjs"]){
  if(typeof src[path]!=="string"||!src[path].length)throw Error("Missing expected input "+path);
  if(/seaxmxrnblivtjmlmtsn|sb_secret_[A-Za-z0-9_-]{20,}|(?:sk|rk)_live_[A-Za-z0-9]{16,}/.test(src[path]))throw Error("Production or privileged config value in "+path);
  output[path]=src[path];
 }
 // Preview-only commercial safeguards; leave shared application sources untouched.
 // Do not expose a standalone price or a usable billing portal when QA billing is off.
 const previewAppPath="academy/learn/app.js";
 new Script(output[previewAppPath],{filename:"ABD locked preview app.js"});
 if(!output[previewAppPath].includes("https://dvdvjzqiiekakxzkhora.supabase.co")||!output[previewAppPath].includes("Administrative actions unavailable in synthetic preview."))throw Error("Staging adapter missing");
 const path="academy/learn/index.html";
 const h=output[path];
 if(!h.includes('id="register"')||!h.includes('id="reset"')||!h.includes("<head>"))throw Error("Expected learner markup changed");
 output[path]=h.replace("<head>",'<head><meta name="robots" content="noindex,nofollow"><style>#register,#reset{display:none!important}</style>').replace(/<body([^>]*)>/,'<body$1><div role="status" style="padding:12px;background:#fff4d8;color:#342600;text-align:center">QA PREVIEW — synthetic accounts only. No real customer data or payments.</div>').replace('href="/academy/"','href="/"');
 if(locked)output[path]=output[path].replace("QA PREVIEW — synthetic accounts only. No real customer data or payments.","QA PREVIEW — sign-in locked pending staging security configuration. No real customer data or payments.");
 if(!output[path].includes("QA PREVIEW"))throw Error("Missing preview banner");
 output["academy/learn/config.js"]="// Staging publishable configuration only. Billing disabled.\nwindow.CARE_STAY_ACADEMY_CONFIG=Object.freeze("+JSON.stringify({supabaseUrl:locked?"":"https://dvdvjzqiiekakxzkhora.supabase.co",publishableKey:locked?"":key,billingEnabled:false,sportsOnlyPreview:true})+");\n";
 output["index.html"]='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Care &amp; Stay — QA preview</title><link rel="stylesheet" href="/styles.css"></head><body><main class="container" style="padding:3rem 1rem"><h1>QSR Academy — QA preview</h1><p>Authorized synthetic test accounts only. Do not enter real customer data. Payments are disabled.</p><p><a href="/academy/learn/">Open the learner portal</a></p></main></body></html>';
 if(locked)output["index.html"]=output["index.html"].replace("Authorized synthetic test accounts only.","Sign-in is temporarily locked pending staging security configuration.");
 return output;
}
const files=["styles.css","academy/learn/index.html","academy/learn/app.js","academy/learn/goal-maps.js","academy/learn/abd-toolkit-ui.mjs","academy/learn/abd-toolkit-math.mjs","academy/learn/abd-manual-planner.mjs"];
const sources=Object.fromEntries(files.map(p=>[p,readFileSync(p,"utf8")]));
// Default is locked. Activation requires a fresh, independently authorized Central QA lease.
const mode=process.env.SPORTS_PREVIEW_MODE||"locked";
if(!["locked","locked-rehearsal","activate"].includes(mode))throw Error("Invalid Sports preview mode");
const locked=mode!=="activate";
const lease=process.env.ACADEMY_PREVIEW_LEASE_ID||"";
const cutoff=Date.parse(process.env.ACADEMY_PREVIEW_ACTIVATION_CUTOFF||"");
const expiry=Date.parse(process.env.ACADEMY_PREVIEW_LEASE_EXPIRES_AT||"");
const key=locked?"":(process.env.QSR_STAGING_PUBLISHABLE_KEY||"");
function assertLiveLease(){
 if(locked)return;
 const now=Date.now();
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(lease))throw Error("Exact protected lease required");
 if(!Number.isFinite(cutoff)||!Number.isFinite(expiry)||cutoff<=now||expiry-cutoff<30000||expiry-now<240000||expiry-now>1200000)throw Error("Insufficient or invalid protected activation runway");
 if(!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key))throw Error("Existing staging publishable key required");
}
assertLiveLease();
async function verifyStagingActivation(key,request=fetch,timeout=()=>AbortSignal.timeout(12000)){
 const base="https://dvdvjzqiiekakxzkhora.supabase.co";
 const origin="https://care-and-stay-qsr-staging.onrender.com";
 if(!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(key))throw Error("Staging publishable key required");
 const safe=(url,options={})=>request(url,{...options,redirect:"error",signal:timeout()});
 const [settings,allowed,foreign,denied]=await Promise.all([
  safe(base+"/auth/v1/settings",{headers:{apikey:key}}),
  safe(base+"/functions/v1/academy-manager",{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,apikey,content-type"}}),
  safe(base+"/functions/v1/academy-manager",{method:"OPTIONS",headers:{Origin:"https://example.com","Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"authorization,apikey,content-type"}}),
  safe(base+"/functions/v1/academy-manager",{method:"POST",headers:{Origin:origin,apikey:key,"content-type":"application/json"},body:JSON.stringify({action:"list_locations"})})
 ]);
 if(!settings.ok)throw Error("Staging Auth settings endpoint unavailable");
 const config=await settings.json();
 if(config.disable_signup!==true)throw Error("Staging Auth has not verified disabled public signup");
 if(!allowed.ok||allowed.headers.get("access-control-allow-origin")!==origin)throw Error("Staging manager exact-origin preflight failed");
 if(foreign.headers.get("access-control-allow-origin")!==origin&&foreign.headers.get("access-control-allow-origin")!==null)throw Error("Staging manager allowed an unexpected origin");
 if(![401,403].includes(denied.status))throw Error("Staging manager did not reject anonymous request");
 // Independent operator acceptance against the hosted preview that is already live.
 // No synthetic passwords, secret keys or user writes are involved.
 const page=await safe(origin+"/academy/learn/");
 if(!page.ok)throw Error("Existing hosted preview unavailable");
 const html=await page.text();
 if(!/noindex,nofollow/i.test(html)||!/sign-in locked pending staging security configuration/i.test(html))throw Error("Exact hosted locked preview required");
 const hosted=await safe(origin+"/academy/learn/config.js");
 if(!hosted.ok)throw Error("Existing hosted config unavailable");
 const hostedText=await hosted.text();
 const configMatch=hostedText.match(/Object\.freeze\((\{[^\r\n]+\})\)/);
 if(!configMatch)throw Error("Unexpected hosted configuration");
 const previous=JSON.parse(configMatch[1]);
 if(previous.supabaseUrl!==""||previous.publishableKey!==""||previous.billingEnabled!==false||previous.sportsOnlyPreview!==true)throw Error("Existing hosted locked configuration differs");
 if(createHash("sha256").update(hostedText).digest("hex")!=="3fc4dd6142f12ce7953534df9fc96b178a793200259208948cdec6ceddd20e65")throw Error("Exact locked configuration hash differs");
 const payload={enrollment_id:"00000000-0000-4000-8000-000000000001",module_id:"00000000-0000-4000-8000-000000000001",location_id:"00000000-0000-4000-8000-000000000001"};
 const actions=["create_checkout","list_module_media","play_module_media"];
 const results=await Promise.all(actions.map(action=>safe(base+"/functions/v1/academy-manager",{method:"POST",headers:{Origin:origin,apikey:key,"content-type":"application/json"},body:JSON.stringify({...payload,action})})));
 for(let i=0;i<actions.length;i++){
  if(![401,403].includes(results[i].status))throw Error("Anonymous request not denied: "+actions[i]);
  console.log("Hosted anonymous denial verified: "+actions[i]);
 }
 for(const [name,signature] of [["unsigned",null],["forged","t=1,v1=invalid"]]){
  const headers={"content-type":"application/json"};if(signature)headers["stripe-signature"]=signature;
  const response=await safe(base+"/functions/v1/academy-stripe-webhook",{method:"POST",headers,body:JSON.stringify({type:"checkout.session.completed",livemode:false})});
  if(response.status!==400)throw Error("Unexpected webhook rejection status: "+name+" "+response.status);
  console.log("Hosted webhook denial verified: "+name);
 }
 console.log("Existing hosted preview config and five independent public denial checks verified.");
 return true;
}
const lockedOut=buildPreview(sources,"",true);
const out=locked?{...lockedOut}:buildPreview(sources,key,false);
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const blobHash=bytes=>createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
const pinned={"academy/learn/app.js":"13327a087a9f3e52e6eecdb74ca45664f8fca95e","academy/learn/goal-maps.js":"ae17540ce7c5a34a3442c0ac150f0311cbd18e9d"};
for(const [p,h] of Object.entries(pinned))if(blobHash(Buffer.from(out[p]))!==h)throw Error("Candidate asset mismatch: "+p);
if(digest(lockedOut["academy/learn/config.js"])!=="3fc4dd6142f12ce7953534df9fc96b178a793200259208948cdec6ceddd20e65")throw Error("Known locked rollback config mismatch");
const cfg=JSON.parse(out["academy/learn/config.js"].match(/Object\.freeze\((\{[^\r\n]+\})\)/)[1]);
if(cfg.billingEnabled!==false||cfg.sportsOnlyPreview!==true||(locked&&(cfg.supabaseUrl!==""||cfg.publishableKey!=="")))throw Error("Preview config mismatch");
if(mode==="locked-rehearsal"){
 // Distinguishable, harmless locked-state artifact; never supplies backend config.
 out["academy/learn/config.js"]+="// LOCKED_ROLLBACK_REHEARSAL_V1\n";
}
if(!locked){
 await verifyStagingActivation(key);
 assertLiveLease();
}
// Activation checks exact locked baseline; relock deliberately does not depend on
// an active config or reachable prior site. This is a fail-closed rollback build.
if(mode!=="locked"||process.env.SPORTS_PREVIEW_VERIFY_RELOCK==="true"){
 for(const [path,expected] of Object.entries(lockedOut)){
  const route=path==="index.html"?"/":path==="academy/learn/index.html"?"/academy/learn/":"/"+path;
  const response=await fetch("https://care-and-stay-qsr-staging.onrender.com"+route+"?verify=sports-lock-v2",{redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Cache-Control":"no-cache"}});
  if(!response.ok||digest(Buffer.from(await response.arrayBuffer()))!==digest(Buffer.from(expected)))throw Error("Exact locked baseline mismatch: "+path);
  if(process.env.SPORTS_PREVIEW_VERIFY_RELOCK==="true")console.log("SPORTS_RELOCK_HTTP_VERIFIED "+path+" SHA256 "+digest(Buffer.from(expected)));
 }
}
assertLiveLease();
const root=".qsr-preview-dist";
if(existsSync(root))throw Error("Refusing to overwrite an existing output directory; use a clean checkout");
for(const [p,content] of Object.entries(out)){const target=join(root,p);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,content,{flag:"wx"});}
console.log("SPORTS_CONTROLLED_PREVIEW_BUILD "+JSON.stringify({mode,files:Object.keys(out).length,locked,billing:false,sportsOnlyPreview:true,appBlob:blobHash(Buffer.from(out["academy/learn/app.js"])),goalBlob:blobHash(Buffer.from(out["academy/learn/goal-maps.js"])),configSha256:digest(out["academy/learn/config.js"])}));
