import test from 'node:test';
import assert from 'node:assert/strict';
import { matchPolicies } from '../server/rules.js';

const find = (profile,id) => matchPolicies(profile).find(result=>result.id===id);
const work = {intent:'work',residency:'mainland',nationalityGroup:'regular',education:'bachelor',jobOffer:'yes',jobRelevant:'yes',marketSalary:'yes',localTalentGap:'yes'};

test('student flow shows only study and keeps unknown conditions pending',()=>{
  const results=matchPolicies({intent:'study',nationalityGroup:'regular',admissionOffer:'yes',eligibleCourse:'yes',sponsor:'yes',financialProof:'unknown'});
  assert.equal(results.length,1);
  assert.equal(results[0].status,'needs_info');
  assert.equal(results[0].checks.find(c=>c.label==='可提供经济能力证明').status,'unknown');
});

test('confirmed mainland employment is preliminary; editing offer changes result',()=>{
  assert.equal(find(work,'asmtp').status,'preliminary');
  assert.equal(find({...work,jobOffer:'no'},'asmtp').status,'ineligible');
  assert.equal(find(work,'gep').status,'ineligible');
});

test('IANG recent graduates do not need an offer; non-recent graduates do',()=>{
  const now=new Date();
  const recent=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-2,5)).toISOString().slice(0,10);
  const older=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-10,5)).toISOString().slice(0,10);
  const profile={intent:'stay',nationalityGroup:'regular',nonLocalStudent:'yes',hkAccredited:'yes',courseYear:'yes',education:'master',jobOffer:'no',graduationDate:recent};
  assert.equal(find(profile,'iang').status,'preliminary');
  assert.equal(find({...profile,graduationDate:older},'iang').status,'ineligible');
});

test('restricted nationality cannot be marked preliminarily eligible for IANG or TTPS',()=>{
  const p={intent:'stay',nationalityGroup:'restricted',nonLocalStudent:'yes',hkAccredited:'yes',courseYear:'yes',education:'master',graduationDate:'2026-10-01',income:3000000};
  assert.equal(find(p,'iang').status,'ineligible');
  assert.equal(find(p,'ttps').status,'ineligible');
});

test('TTPS B can be preliminary; C remains pending on annual quota',()=>{
  const p={intent:'work',nationalityGroup:'regular',jobOffer:'no',eligibleUniversity:'yes',experienceYears:4,income:100000};
  assert.equal(find(p,'ttps').route.startsWith('B'),true);
  assert.equal(find(p,'ttps').status,'preliminary');
  const c={...p,experienceYears:1,recentBachelor:'yes',hkBachelor:'no'};
  assert.equal(find(c,'ttps').status,'needs_info');
  assert.equal(find(c,'ttps').route.startsWith('C'),true);
});

test('all clearly unmet paths are represented as ineligible',()=>{
  const p={intent:'study',admissionOffer:'no',eligibleCourse:'no',sponsor:'no',financialProof:'no'};
  assert.equal(matchPolicies(p).every(x=>x.status==='ineligible'),true);
});

test('special nationality and alternate qualifications stay pending',()=>{
  const study={intent:'study',nationalityGroup:'special',admissionOffer:'yes',eligibleCourse:'yes',sponsor:'yes',financialProof:'yes'};
  assert.equal(find(study,'study').status,'needs_info');
  const iang={intent:'stay',nationalityGroup:'regular',nonLocalStudent:'yes',hkAccredited:'yes',courseYear:'yes',education:'other',graduationDate:'2026-10-01'};
  assert.equal(find(iang,'iang').status,'needs_info');
});

test('non-recent IANG needs degree-level job evidence',()=>{
  const p={intent:'stay',nationalityGroup:'regular',nonLocalStudent:'yes',hkAccredited:'yes',courseYear:'yes',education:'master',graduationDate:'2024-01-01',jobOffer:'yes',marketSalary:'yes'};
  assert.equal(find(p,'iang').status,'needs_info');
  assert.equal(find({...p,jobDegreeLevel:'yes'},'iang').status,'preliminary');
});
