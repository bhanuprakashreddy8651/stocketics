migrate(app=>{
  for(const name of ['profiles','snapshots','events']) {
    const fields=[{name:'leadId',type:'text',required:true},{name:'data',type:'json',maxSize:100000},{name:'version',type:'number',onlyInt:true},{name:'created',type:'autodate',onCreate:true,onUpdate:false}];
    const indexes=[`CREATE INDEX idx_kra_${name}_lead ON crm_kra_${name} (leadId)`];
    if(name==='profiles') indexes.push('CREATE UNIQUE INDEX idx_kra_profile_unique ON crm_kra_profiles (leadId)');
    app.save(new Collection({name:'crm_kra_'+name,type:'base',fields,indexes,listRule:null,viewRule:null,createRule:null,updateRule:null,deleteRule:null}));
  }
},()=>{throw new Error('KRA evidence is retained; rollback requires a reviewed backup.');});
