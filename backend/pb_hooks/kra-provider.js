// Fixture-only adapter. No external endpoints or provider contracts are implied.
const fixtures={ABCDE1234F:'VALIDATED',ABCDE1234G:'REGISTERED',ABCDE1234H:'ON_HOLD',ABCDE1234J:'NOT_FOUND',ABCDE1234K:'UNDER_PROCESS',ABCDE1234L:'REJECTED'};
function searchByPan(pan) {
  const normalized=String(pan||'').trim().toUpperCase();
  if(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalized)) throw new BadRequestError('Enter a PAN in the expected format.');
  if(!fixtures[normalized]) throw new BadRequestError('Mock mode accepts only the listed synthetic PAN fixtures. Do not enter real client data.');
  return {fixture:normalized.slice(-1),status:fixtures[normalized],maskedPan:'XXXXX****'+normalized.slice(-1)};
}
function fetchKycRecord(result) {return {...result,provider:'MOCK',simulated:true,reference:'MOCK-RECORD-'+result.fixture,fullName:'Demo Client '+result.fixture,city:'Bengaluru (synthetic)',state:'Karnataka',email:'client-'+result.fixture.toLowerCase()+'@example.test',address:'100 Demo Avenue, Test District',evidence:result.status==='NOT_FOUND'?[]:[{kind:'Identity',reference:'DEMO-ID-'+result.fixture,status:'Simulated match'},{kind:'Address',reference:'DEMO-ADDRESS-'+result.fixture,status:result.status==='REGISTERED'?'Confirmation required':'Simulated match'}],documentAvailability:['Identity evidence','Address evidence'],missing:result.status==='REGISTERED'?['Client address confirmation']:[],fetchedAt:new Date().toISOString()};}
module.exports={searchByPan,fetchKycRecord};
