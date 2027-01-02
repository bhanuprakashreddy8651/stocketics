import { leadLanguages, normalizeLeadLanguage } from './leadLanguages';
import { leadLanguageForState, normalizeLeadState } from './leadStates';

/* Cities by the language most of their leads are called in, for files that name a city but no state or language. */
const cities: Record<string, string> = {
  Telugu: 'hyderabad secunderabad warangal karimnagar khammam nizamabad nalgonda mahbubnagar adilabad siddipet sangareddy suryapet vijayawada visakhapatnam vizag guntur tirupati nellore kurnool rajahmundry kakinada anantapur kadapa ongole eluru srikakulam vizianagaram tenali machilipatnam chittoor amaravati',
  Tamil: 'chennai madras coimbatore madurai trichy tiruchirappalli salem erode tirunelveli vellore thanjavur tiruppur tirupur hosur dindigul thoothukudi tuticorin kanchipuram cuddalore karur nagercoil kumbakonam sivakasi pondicherry namakkal',
  Kannada: 'bangalore bengaluru mysore mysuru mangalore mangaluru hubli hubballi dharwad belgaum belagavi gulbarga kalaburagi davangere davanagere shimoga shivamogga tumkur tumakuru udupi bellary ballari hassan raichur bidar mandya',
  Malayalam: 'kochi cochin ernakulam trivandrum thiruvananthapuram calicut kozhikode thrissur trichur kollam kannur palakkad palghat kottayam alappuzha alleppey malappuram kasaragod',
  Hindi: 'delhi newdelhi noida greaternoida ghaziabad gurgaon gurugram faridabad lucknow kanpur agra varanasi allahabad prayagraj meerut bareilly aligarh moradabad gorakhpur mathura patna gaya muzaffarpur ranchi jamshedpur dhanbad bokaro bhopal indore gwalior jabalpur ujjain raipur bhilai jaipur jodhpur udaipur kota ajmer bikaner dehradun haridwar shimla chandigarh ludhiana amritsar jalandhar ambala panipat karnal rohtak hisar jammu srinagar ahmedabad surat vadodara baroda rajkot gandhinagar jamnagar bhavnagar',
  Marathi: 'mumbai navimumbai bombay pune nagpur nashik thane kolhapur solapur amravati sangli satara jalgaon latur nanded akola ahmednagar',
  Bengali: 'kolkata calcutta howrah durgapur siliguri asansol', Odia: 'bhubaneswar cuttack rourkela sambalpur berhampur', Assamese: 'guwahati dibrugarh silchar jorhat',
};
const byCity = new Map(Object.entries(cities).flatMap(([language, names]) => names.split(' ').map(name => [name, language] as const)));
const key = (v: string) => v.toLowerCase().replace(/[^a-z]/g, '');
/** A cell such as "Flat 2, Hyderabad, Telangana" holds several answers. */
const parts = (v: string) => [v, ...v.split(/[,;/|&()\n-]|\band\b/i)].map(x => x.trim()).filter(Boolean);
const first = (values: string[], read: (v: string) => string) => { for (const v of values) { const found = read(v); if (found) return found; } return ''; };

/** "English, Telugu" is called in Telugu: a language callers speak wins over any other. */
export const languageIn = (v: string) => { const named = parts(v).map(normalizeLeadLanguage).filter(Boolean); return named.find(l => leadLanguages.includes(l)) ?? named[0] ?? ''; };
export const stateIn = (v: string) => first(parts(v), normalizeLeadState);
export const cityLanguage = (v: string) => first(parts(v), x => byCity.get(key(x)) ?? '');
const scripts: [RegExp, string][] = [[/[\u0C00-\u0C7F]/, 'Telugu'], [/[\u0B80-\u0BFF]/, 'Tamil'], [/[\u0C80-\u0CFF]/, 'Kannada'], [/[\u0D00-\u0D7F]/, 'Malayalam']];
/** Telugu, Tamil, Kannada and Malayalam each have their own letters. Hindi shares its letters with Marathi, so they prove nothing. */
export const scriptLanguage = (v: string) => scripts.find(([letters]) => letters.test(v))?.[1] ?? '';
/** A file or sheet called "Telugu leads" or "Kerala". Short codes are ignored, because "as" and "or" are also words. */
export const languageInTitle = (v: string) => first(v.replace(/\.[a-z]+$/i, '').split(/[^\p{L}\p{M}]+/u).filter(w => w.length > 3), w => normalizeLeadLanguage(w) || leadLanguageForState(normalizeLeadState(w)) || (byCity.get(key(w)) ?? ''))
  || leadLanguageForState(stateIn(v.replace(/\.[a-z]+$/i, '').replace(/[_-]/g, ' ').replace(/\bleads?\b|\d+/gi, '').trim()));
