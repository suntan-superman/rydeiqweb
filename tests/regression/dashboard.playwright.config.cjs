const {defineConfig}=require('../syncfusion/node_modules/@playwright/test');const path=require('node:path');
module.exports=defineConfig({testDir:__dirname,testMatch:['dashboard.spec.cjs','usability.spec.cjs'],workers:1,retries:0,timeout:30000,
  reporter:[['list'],['junit',{outputFile:path.resolve(__dirname,'../../test-results/ux03/results.xml')}]],outputDir:path.resolve(__dirname,'../../test-results/ux03/artifacts'),use:{baseURL:'http://127.0.0.1:4182',headless:true},
  webServer:{command:'node node_modules/vite/bin/vite.js --config ../regression/dashboard.vite.config.mjs',cwd:path.resolve(__dirname,'../syncfusion'),url:'http://127.0.0.1:4182/tests/regression/dashboard-fixture.html',reuseExistingServer:false,timeout:60000}});
