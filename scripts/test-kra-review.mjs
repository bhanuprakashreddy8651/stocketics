import {spawn,spawnSync} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomBytes} from 'node:crypto';
import assert from 'node:assert/strict';
import PocketBase from 'pocketbase';
const port=Number(process.env.KRA_TEST_PORT||18094);
const dir=resolve('.crm-test/kra-review-'+Date.now());await mkdir(dir,{recursive:true});
const pass=randomBytes(20).toString('base64url'),args=['--dir',dir,'--migrationsDir',resolve('backend/pb_migrations'),'--hooksDir',resolve('backend/pb_hooks')];
const exe=resolve('backend/pocketbase.exe');
if(spawnSync(exe,['superuser','upsert','test-admin@example.test',pass,...args],{windowsHide:true,stdio:'ignore'}).status!==0)throw Error('Test initialization failed');
const backend=spawn(exe,['serve','--http=127.0.0.1:'+port,...args],{windowsHide:true,stdio:'ignore',env:{...process.env,CRM_KRA_MODE:'mock'}});
let frontend;const stop=()=>{frontend?.kill();backend.kill();};process.on('SIGINT',()=>{stop();process.exit();});
try {
 const p=new PocketBase('http://127.0.0.1:'+port);let ready=false;for(let i=0;i<80;i++){try{await p.health.check();ready=true;break;}catch{await new Promise(r=>setTimeout(r,250));}}if(!ready)throw Error('Test backend unavailable');
 await p.collection('_superusers').authWithPassword('test-admin@example.test',pass);
 const manager=await p.collection('crm_users').create({email:'manager@example.test',password:pass,passwordConfirm:pass,name:'Demo Manager',role:'manager',status:'Active'});
 const leader=await p.collection('crm_users').create({email:'leader@example.test',password:pass,passwordConfirm:pass,name:'Demo Leader',role:'team_leader',status:'Active',managerId:manager.id});
 const employee=await p.collection('crm_users').create({email:'employee@example.test',password:pass,passwordConfirm:pass,name:'Demo Employee',role:'employee',status:'Active',managerId:manager.id,teamLeaderId:leader.id});
 const createLead=name=>p.collection('crm_leads').create({managerId:manager.id,teamLeaderId:leader.id,ownerId:employee.id,version:1,data:{name,phone:'9000000016',email:'synthetic@example.test',status:'New',kycStatus:'Not Started',state:'Karnataka',source:'Website',priority:'Normal'}});
 const l=await createLead('Automated KRA test');
 const e=new PocketBase(p.baseURL),m=new PocketBase(p.baseURL);await e.collection('crm_users').authWithPassword('employee@example.test',pass);await m.collection('crm_users').authWithPassword('manager@example.test',pass);
 const url='/api/crm/kyc/'+l.id;let version=0;
 const act=async(client,action,extra={})=>{const result=await client.send(url,{method:'POST',body:{action,version,...extra}});version=result.profile.version;return result;};
 await assert.rejects(()=>act(e,'lookup',{pan:'real-or-invalid'}));
 let r=await act(e,'lookup',{pan:'ABCDE1234F'});assert.equal(r.profile.record.status,'VALIDATED');assert.equal(r.profile.record.simulated,true);assert.equal(r.profile.record.evidence.length,2);assert.ok(r.profile.record.email.endsWith('@example.test')); 
 const snapshot=r.profile.snapshotId;r=await act(e,'lookup',{pan:'ABCDE1234F'});assert.equal(r.profile.snapshotId,snapshot);
 await assert.rejects(()=>act(e,'review'));
 await assert.rejects(()=>act(m,'confirm',{confirmed:true}));
 r=await act(e,'confirm',{confirmed:true});assert.equal(r.profile.status,'MANAGER_REVIEW');
 await assert.rejects(()=>e.send(url,{method:'POST',body:{action:'confirm',version:1,confirmed:true}}));
 r=await act(m,'review');assert.equal(r.profile.eligibility,'SIMULATED_ELIGIBLE');
 r=await act(e,'lookup',{pan:'ABCDE1234G'});await assert.rejects(()=>act(e,'confirm',{confirmed:true}));
 r=await act(e,'confirm',{confirmed:true,addressConfirmed:true});r=await act(m,'return');assert.equal(r.profile.status,'CHANGES_REQUESTED');
 for(const pan of ['ABCDE1234H','ABCDE1234J','ABCDE1234K','ABCDE1234L']){r=await act(e,'lookup',{pan});await assert.rejects(()=>act(e,'confirm',{confirmed:true}));}
 await assert.rejects(()=>new PocketBase(p.baseURL).send(url,{method:'GET'}));
 assert.ok(!JSON.stringify(r).includes('ABCDE1234'));
 console.log('PASS: PAN validation, cache reuse, employee confirmation, separate manager approval, missing-field check, blocked states, stale revision, authentication and masking.');
 if(process.argv.includes('--serve')){
  await createLead('Synthetic Client - Video Walkthrough');
  await writeFile('.crm-test/recording-login.json',JSON.stringify({password:pass}),{mode:0o600});
  frontend=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5182','--strictPort'],{windowsHide:true,stdio:'ignore',env:{...process.env,VITE_POCKETBASE_URL:p.baseURL}});
  console.log('Video test workspace: http://127.0.0.1:5182/backend-workspace');
 }else stop();
}catch(err){stop();console.error('Test failed:',err.message);process.exitCode=1;}
