export const leadStates = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
  'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu',
  'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];

const stateKey = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
const aliases = new Map([
  ['ap', 'Andhra Pradesh'], ['andhra', 'Andhra Pradesh'], ['tn', 'Tamil Nadu'], ['ka', 'Karnataka'],
  ['kl', 'Kerala'], ['tg', 'Telangana'], ['ts', 'Telangana'], ['mh', 'Maharashtra'], ['up', 'Uttar Pradesh'],
  ['wb', 'West Bengal'], ['mp', 'Madhya Pradesh'], ['gj', 'Gujarat'], ['gujrat', 'Gujarat'], ['orissa', 'Odisha'],
  ['pondicherry', 'Puducherry'], ['uttaranchal', 'Uttarakhand'], ['newdelhi', 'Delhi'], ['nctofdelhi', 'Delhi'],
  ['jammukashmir', 'Jammu and Kashmir'], ['jk', 'Jammu and Kashmir'],
  ['telengana', 'Telangana'], ['telangna', 'Telangana'], ['andrapradesh', 'Andhra Pradesh'], ['andhrapradhesh', 'Andhra Pradesh'], ['tamilnad', 'Tamil Nadu'], ['thamilnadu', 'Tamil Nadu'], ['karnatka', 'Karnataka'], ['karanataka', 'Karnataka'], ['kerela', 'Kerala'],
  ['maharastra', 'Maharashtra'], ['maharashtara', 'Maharashtra'], ['rajastan', 'Rajasthan'], ['chattisgarh', 'Chhattisgarh'], ['chhatisgarh', 'Chhattisgarh'], ['utterpradesh', 'Uttar Pradesh'], ['uttarpradhesh', 'Uttar Pradesh'], ['madhyapradhesh', 'Madhya Pradesh'],
  ['westbangal', 'West Bengal'], ['hariyana', 'Haryana'], ['panjab', 'Punjab'], ['uttrakhand', 'Uttarakhand'], ['rj', 'Rajasthan'], ['hr', 'Haryana'], ['hp', 'Himachal Pradesh'], ['cg', 'Chhattisgarh'], ['dl', 'Delhi'],
]);

export function normalizeLeadState(value: string) {
  const key = stateKey(value);
  return aliases.get(key) ?? leadStates.find(state => stateKey(state) === key) ?? '';
}


const hindiRoutingStates = new Set([
  'Bihar', 'Chandigarh', 'Chhattisgarh', 'Delhi', 'Haryana', 'Himachal Pradesh',
  'Jammu and Kashmir', 'Jharkhand', 'Ladakh', 'Madhya Pradesh', 'Punjab',
  'Rajasthan', 'Uttar Pradesh', 'Uttarakhand',
]);
const stateRoutingLanguages = new Map([
  ['Andhra Pradesh', 'Telugu'], ['Telangana', 'Telugu'],
  ['Tamil Nadu', 'Tamil'], ['Kerala', 'Malayalam'],
]);
const stateLanguageDefaults = new Map([
  ['Gujarat', 'Hindi'], ['Karnataka', 'Kannada'], ['Maharashtra', 'Marathi'],
  ['Odisha', 'Odia'], ['West Bengal', 'Bengali'], ['Assam', 'Assamese'],
]);

function leadRoutingLanguageForState(state: string) {
  return hindiRoutingStates.has(state) ? 'Hindi' : stateRoutingLanguages.get(state) ?? '';
}

export function leadLanguageForState(state: string) {
  return leadRoutingLanguageForState(state) || stateLanguageDefaults.get(state) || '';
}
