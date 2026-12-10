// Coordinates existing Node and Jest suites; does not start emulators or invoke providers.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..');
const args=process.argv.slice(2),option=(key,fallback)=>{const index=args.indexOf(key);return index<0?fallback:args[index+1];};
const category=option('--category','all');
const functions=path.resolve(option('--functions',path.resolve(repo,'../RydeIQFunctions/functions')));
const runId='qa02-'+new Date().toISOString().replace(/[:.]/g,'-');
const output=path.resolve(option('--output',path.join(repo,'test-results/anyryde',runId)));
const targets=[
  {id:'core',categories:['core'],files:[path.join(repo,'tests/regression/lifecycle.test.cjs')]},
  {id:'bidding',categories:['bidding'],files:[path.join(repo,'tests/regression/autoBidPrice.test.cjs'),path.join(repo,'tests/regression/automaticBidding.test.cjs'),path.join(functions,'feePolicy.test.js')]},
  {id:'providers',categories:['payments','communications'],files:[path.join(repo,'tests/regression/providers.test.cjs'),path.join(functions,'notificationDelivery.test.js')]},
  {id:'reservations',categories:['reservations'],files:[path.join(functions,'reservations.test.js')]},
  {id:'reliability',categories:['reliability'],files:[path.join(repo,'tests/regression/reputation.test.cjs')]},
  {id:'administration',categories:['administration'],files:[path.join(repo,'tests/regression/operations.test.cjs'),...['financialReconciliation','riskReporting','recruitmentCampaigns','foundingDriversMarketing'].map(name=>path.join(functions,name+'.test.js'))]},
  {id:'economics-and-maps',categories:['core'],files:['intEconomics','localFuel','maps'].map(name=>path.join(functions,name+'.test.js'))},
];
if(!['all','core','bidding','payments','reservations','reliability','communications','administration'].includes(category))throw Error('Unknown category');
if(!fs.existsSync(path.join(functions,'standardRide.js')))throw Error('Canonical Functions source is required; provide --functions explicitly.');
if(process.env.FIRESTORE_EMULATOR_HOST)throw Error('QA-02 does not use emulators; unset FIRESTORE_EMULATOR_HOST.');
fs.mkdirSync(output,{recursive:true});
const env={...process.env,CI:'true',ANYRYDE_FUNCTIONS_ROOT:functions};
const results=[];
for(const target of targets.filter(row=>category==='all'||row.categories.includes(category))){
  const start=Date.now();
  const result=spawnSync(process.execPath,['--test','--test-reporter=junit',...target.files],{cwd:repo,env,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,windowsHide:true});
  const xml=result.stdout||'';fs.writeFileSync(path.join(output,target.id+'.xml'),xml);fs.writeFileSync(path.join(output,target.id+'.stderr.log'),result.stderr||'');
  const tests=(xml.match(/<testcase\b/g)||[]).length,failed=(xml.match(/<failure\b/g)||[]).length,skipped=(xml.match(/<skipped\b/g)||[]).length;
  results.push({category:target.id,kind:'deterministic fixture/provider mock',status:result.status===0?'PASS':'FAIL',tests,passed:tests-failed-skipped,failed,skipped,exitCode:result.status,durationMs:Date.now()-start,error:result.error?.message||null});
  console.log(`${results.at(-1).status} ${target.id}: ${tests-failed-skipped}/${tests} passed, ${failed} failed, ${skipped} skipped`);
}
if(category==='all'||category==='administration'){
  const npmRoot=path.resolve(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  const jsonPath=path.join(output,'web-jest.json');
  const result=spawnSync(process.execPath,[npmRoot,'test','--','--watch=false','--runTestsByPath','src/web/financialPlanning.test.js','src/web/RecruitmentMarketing.test.js','--json','--outputFile='+jsonPath],{cwd:repo,env,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,windowsHide:true});
  fs.writeFileSync(path.join(output,'web-jest.log'),(result.stdout||'')+(result.stderr||''));
  const counts=fs.existsSync(jsonPath)?JSON.parse(fs.readFileSync(jsonPath,'utf8')):{};
  results.push({category:'web-administration',kind:'Jest deterministic calculations',status:result.status===0?'PASS':'FAIL',tests:counts.numTotalTests||0,passed:counts.numPassedTests||0,failed:counts.numFailedTests||0,skipped:counts.numPendingTests||0,exitCode:result.status});console.log(`${results.at(-1).status} web-administration: ${counts.numPassedTests||0}/${counts.numTotalTests||0} passed`);
}
if(category==='all'||category==='administration'){
  const browser=spawnSync(process.execPath,[path.join(repo,'tests/syncfusion/node_modules/@playwright/test/cli.js'),'test','--config',path.join(repo,'tests/regression/playwright.config.cjs')],{cwd:repo,env:{...env,QA02_OUTPUT:output},encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,windowsHide:true});
  fs.writeFileSync(path.join(output,'browser.log'),(browser.stdout||'')+(browser.stderr||''));
  const xmlPath=path.join(output,'browser.xml'),xml=fs.existsSync(xmlPath)?fs.readFileSync(xmlPath,'utf8'):'';
  const tests=(xml.match(/<testcase\b/g)||[]).length,failed=(xml.match(/<failure\b/g)||[]).length,skipped=(xml.match(/<skipped\b/g)||[]).length;
  results.push({category:'browser-administration',kind:'Playwright isolated React fixtures',status:browser.status===0?'PASS':'FAIL',tests,passed:tests-failed-skipped,failed,skipped,exitCode:browser.status});
  console.log(`${results.at(-1).status} browser-administration: ${tests-failed-skipped}/${tests} passed`);
}
const summary={runId,category,startedAt:runId.slice(5),source:functions,productionMutations:false,providerCalls:false,results,
  passed:results.reduce((n,row)=>n+row.passed,0),failed:results.reduce((n,row)=>n+row.failed,0),skipped:results.reduce((n,row)=>n+row.skipped,0),status:results.every(row=>row.status==='PASS')?'PASS':'FAIL'};
fs.writeFileSync(path.join(output,'summary.json'),JSON.stringify(summary,null,2));
fs.writeFileSync(path.join(output,'summary.md'),`# AnyRyde QA-02 ${summary.status}\n\nRun: ${runId}\n\nFixture and mocked-provider tests only; no production traffic or mutations.\n\n| Category | Status | Passed | Failed | Skipped |\n|---|---|---:|---:|---:|\n`+results.map(row=>`| ${row.category} | ${row.status} | ${row.passed} | ${row.failed} | ${row.skipped} |`).join('\n')+'\n');
console.log(`Results: ${output}`);process.exitCode=summary.status==='PASS'?0:1;
