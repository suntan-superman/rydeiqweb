const {defineConfig}=require('../syncfusion/node_modules/@playwright/test');
const path=require('node:path');
module.exports=defineConfig({testDir:__dirname,testMatch:'admin.spec.cjs',workers:1,retries:0,timeout:30000,
  reporter:[['list'],['junit',{outputFile:path.join(process.env.QA02_OUTPUT||path.resolve(__dirname,'../../test-results/anyryde'),'browser.xml')}]],
  outputDir:path.resolve(__dirname,'../../test-results/anyryde-browser'),
  use:{baseURL:'http://127.0.0.1:4182',headless:true},
  webServer:{command:'node node_modules/vite/bin/vite.js --config vite.config.js',cwd:path.resolve(__dirname,'../syncfusion'),url:'http://127.0.0.1:4182/tests/regression/admin-fixture.html',reuseExistingServer:false,timeout:60000}});
