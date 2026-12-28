function check(ok,message){if(!ok)throw new BadRequestError(message);}
function data(r){return JSON.parse(r.getString('data')||'{}');}
function find(app,name,id){return app.findRecordsByFilter('crm_kra_'+name,'leadId = {:id}','created,id',1000,0,{id});}
function write(app,name,id,payload,r){r=r||new Record(app.findCollectionByNameOrId('crm_kra_'+name));r.set('leadId',id);r.set('data',payload);r.set('version',r.getInt('version')+1);app.save(r);return r;}
function event(app,u,id,action,details){write(app,'events',id,{action,actorId:u.id,at:new Date().toISOString(),...details});}
function syncLeadKyc(app,lead,status,reason,ref){const current=data(lead);current.kycStatus=status;current.kycReviewedAt=new Date().toISOString();if(reason)current.kycReason=reason;if(ref)current.kraReference=ref;lead.set('data',current);lead.set('version',lead.getInt('version')+1);app.save(lead);}
function get(app,u,lead){const r=find(app,'profiles',lead.id)[0];return {enabled:$os.getenv('CRM_KRA_MODE')==='mock',profile:r?{...data(r),version:r.getInt('version')}:null,history:find(app,'events',lead.id).map(r=>({id:r.id,...data(r)}))};}
function action(app,u,lead,b,provider){
  check($os.getenv('CRM_KRA_MODE')==='mock','KRA integration is not configured. Contact your administrator.');
  const role=u.getString('role');check(['employee','manager','admin','team_leader'].includes(role),'Access denied.');
  check(!data(lead).archived,'Restore the lead before starting KRA review.');
  check(['lookup','confirm','review','return'].includes(b.action),'Unsupported KRA action.');
  check(Object.keys(b).every(k=>['action','pan','version','confirmed','addressConfirmed','autoVerify'].includes(k)),'Unsupported request fields.');
  let r=find(app,'profiles',lead.id)[0], p=r?data(r):{};
  check(Number(b.version||0)===(r?r.getInt('version'):0),'KRA record changed. Refresh before retrying.');
  if(b.action==='lookup'){
    const match=provider.searchByPan(b.pan);
    const fresh=p.record&&p.record.fixture===match.fixture&&Date.now()-Date.parse(p.record.fetchedAt)<900000;
    if(fresh){event(app,u,lead.id,'CACHED_RECORD_REUSED',{reference:p.record.reference});return get(app,u,lead);}
    const record=provider.fetchKycRecord(match);
    const snapshot=write(app,'snapshots',lead.id,record);
    p={record,snapshotId:snapshot.id,status:['REGISTERED','VALIDATED'].includes(record.status)?'REVIEW_REQUIRED':record.status==='NOT_FOUND'?'COLLECTION_REQUIRED':'REMEDIATION_REQUIRED',eligibility:'BLOCKED',makerId:u.id,ruleVersions:['MOCK-REVIEW@1'],simulated:true};
    if(p.status==='REMEDIATION_REQUIRED'){
      syncLeadKyc(app,lead,'Reupload Required','KRA Status: '+record.status,record.reference);
    }
  }else{
    check(!!r,'Look up a record first.');
    check(Date.now()-Date.parse(p.record.fetchedAt)<900000,'KRA evidence expired. Run a fresh lookup.');
    if(b.action==='confirm'){
      check(u.id===p.makerId,'The staff member who initiated this review must confirm the record.');
      check(p.status==='REVIEW_REQUIRED'||p.status==='CHANGES_REQUESTED','This record is not ready for confirmation.');
      check(b.confirmed===true,'Confirm the fetched client details.');
      check(p.record.missing.length===0||b.addressConfirmed===true,'Confirm the missing client address information.');
      p.confirmedAt=new Date().toISOString();p.addressConfirmed=b.addressConfirmed===true;
      if(b.autoVerify===true&&p.record.status==='VALIDATED'&&p.record.missing.length===0){
        p.status='INTERNALLY_APPROVED';p.reviewerId='system-auto-verify';p.eligibility='SIMULATED_ELIGIBLE';
        syncLeadKyc(app,lead,'KYC Verified','Auto-verified via KRA validation ('+p.record.reference+')',p.record.reference);
      }else{
        p.status='MANAGER_REVIEW';
      }
    }else{
      check(['manager','admin'].includes(role)&&u.id!==p.makerId,'A different Manager must review this case.');
      check(p.status==='MANAGER_REVIEW','The employee must confirm the record first.');
      p.status=b.action==='review'?'INTERNALLY_APPROVED':'CHANGES_REQUESTED';p.reviewerId=u.id;
      p.eligibility=b.action==='review'?'SIMULATED_ELIGIBLE':'BLOCKED';
      if(p.status==='INTERNALLY_APPROVED'){
        syncLeadKyc(app,lead,'KYC Verified','KRA manager review approved ('+p.record.reference+')',p.record.reference);
      }
    }
  }
  r=write(app,'profiles',lead.id,p,r);
  event(app,u,lead.id,b.action.toUpperCase(),{status:p.status,reference:p.record.reference,snapshotId:p.snapshotId,ruleVersions:p.ruleVersions,simulated:true});
  return get(app,u,lead);
}
module.exports={get,action};
