const {test,expect}=require('../syncfusion/node_modules/@playwright/test');
const path=require('node:path');
for(const theme of ['light','dark'])for(const width of [1440,390])test(`Settings grouped forms and unchanged saves: ${width} ${theme}`,async({page})=>{
  await page.setViewportSize({width,height:1000});await page.goto(`/tests/regression/dashboard-fixture.html?area=Settings&theme=${theme}`);
  await expect(page.getByRole('spinbutton')).toHaveValue('500');
  await page.getByRole('button',{name:'Save pickup settings',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.__ux03Calls.find(row=>row.thresholdFeet!==undefined)?.thresholdFeet)).toBe(500);
  await page.getByRole('navigation',{name:'Settings sections'}).getByRole('button',{name:'Reservations',exact:true}).click();
  await expect(page.getByRole('group',{name:'Booking rules'})).toBeVisible();
  await expect(page.getByRole('group',{name:'Reminders and reconfirmation'})).toBeVisible();
  expect(await page.locator('.ops-settings-grid').first().evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(width===1440?3:1);
  const section=await page.locator('.ops-content-panel').boundingBox(),heading=await page.getByRole('heading',{name:'Reservation settings'}).boundingBox();expect(heading.y-section.y).toBeLessThan(25);
  await page.getByRole('button',{name:'Save reservation settings'}).click();await expect(page.getByRole('status')).toHaveText('Reservation settings saved.');
  const saved=await page.evaluate(()=>window.__ux03Calls.find(row=>row.settings)?.settings);expect(saved).toEqual({minimumNoticeMinutes:120,bookingHorizonDays:30,bufferMinutes:30,advanceReminderMinutes:120,reconfirmLeadMinutes:60,reconfirmResponseMinutes:15,departureBufferMinutes:15,pickupArrivalBufferMinutes:5,escalationLeadMinutes:30});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  await page.screenshot({path:path.resolve(__dirname,`../../test-results/ux03/settings-${width}-${theme}-after.png`)});
});
for(const theme of ['light','dark'])test(`Readable reliability, diagnostic identifiers and exposure grouping: ${theme}`,async({page})=>{
  await page.setViewportSize({width:1440,height:1000});await page.goto(`/tests/regression/dashboard-fixture.html?area=Reliability&theme=${theme}`);
  await expect(page.getByText('Jordan Driver',{exact:true}).first()).toBeVisible();await expect(page.getByText('Driver cancelled after award',{exact:true})).toBeVisible();await expect(page.getByText('post_award_driver_cancellation',{exact:true})).toHaveCount(0);
  await expect(page.getByText('driver-fixture',{exact:true}).first()).toBeHidden();
  await page.locator('.ops-diagnostic').first().getByText('Technical details',{exact:true}).click();await expect(page.locator('code').first()).toHaveText('driver-fixture');
  await page.screenshot({path:path.resolve(__dirname,`../../test-results/ux03/reliability-1440-${theme}-after.png`)});
  await page.goto(`/tests/regression/dashboard-fixture.html?area=Insurance+Exposure&theme=${theme}`);await expect(page.getByRole('heading',{name:'Transportation activity',exact:true})).toBeVisible();await expect(page.getByText('Gross transportation value',{exact:true}).first()).toBeVisible();await expect(page.getByText('Gross Value Cents',{exact:true})).toHaveCount(0);
  await page.getByText('Data completeness · unavailable measurements',{exact:false}).click();await expect(page.getByText('Measured mileage',{exact:true})).toBeVisible();await expect(page.getByText('Unavailable',{exact:true}).first()).toBeVisible();
});
test('actual admin navigation preserves workspaces and separates user account management',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});await page.goto('/tests/regression/dashboard-fixture.html?full=1');
  const navigation=page.getByRole('navigation',{name:'Administration'});
  for(const group of ['Operations','Analytics','People and Vehicles','Safety and Support','Configuration'])await expect(navigation.getByText(group,{exact:true})).toHaveCount(1);
  await navigation.getByText('Configuration',{exact:true}).click();await navigation.getByRole('button',{name:'Settings',exact:true}).click();await expect(page.getByRole('spinbutton')).toHaveValue('500');
  await page.getByRole('navigation',{name:'Settings sections'}).getByRole('button',{name:'User accounts',exact:true}).click();await expect(page.getByRole('table').getByText('QA Administrator',{exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Pickup verification',exact:true})).toHaveCount(0);
  for(const area of ['Applications','Drivers','Riders','Vehicles','Rides','Reservations','Support','Incidents','Communications','Pricing & Fees']){
    const button=navigation.getByRole('button',{name:area,exact:true,includeHidden:true});await button.locator('xpath=..').locator('summary').evaluate(node=>{node.parentElement.open=true;});await button.click();await expect(page.getByRole('heading',{name:area,exact:true}).first()).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  }
});

test('unresolved accounts use an honest fallback, names are searchable and exports remain available',async({page})=>{
  await page.goto('/tests/regression/dashboard-fixture.html?area=Reliability&missing=1');await expect(page.getByText('Account unavailable',{exact:true}).first()).toBeVisible();await expect(page.locator('code').first()).toBeHidden();
  await page.goto('/tests/regression/dashboard-fixture.html?area=Reliability');await page.getByLabel('Search',{exact:true}).fill('Jordan Driver');await expect(page.getByText('Driver cancelled after award',{exact:true})).toBeVisible();
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Export CSV'}).click();const stream=await(await pending).createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();expect(csv).toContain('driver-fixture');expect(csv).toContain('Vehicle issue');
  expect(await page.evaluate(()=>window.__ux03Calls.filter(row=>row.op==='ratingAdminOverview').length)).toBe(1);
});
for(const theme of ['light','dark'])test(`before screenshots reproduce the shared legacy layout: ${theme}`,async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  for(const area of ['Settings','Marketplace Performance']){
    await page.goto('/tests/regression/dashboard-fixture.html?'+new URLSearchParams({area,theme,legacy:'1'}));const panel=page.locator('section.ops-item').last();expect(await panel.evaluate(node=>getComputedStyle(node).display)).toBe('flex');
    await page.screenshot({path:path.resolve(__dirname,`../../test-results/ux03/${area.replaceAll(' ','-').toLowerCase()}-1440-${theme}-before-reproduction.png`)});
  }
});
test('financial and exposure drilldowns display authoritative names without row requests',async({page})=>{
  await page.goto('/tests/regression/dashboard-fixture.html?area=Financials');await page.getByRole('tab',{name:'Transactions',exact:true}).click();await expect(page.getByText('Jordan Driver',{exact:true}).first()).toBeVisible();await expect(page.getByText('Bakersfield pickup → Bakersfield destination',{exact:true})).toBeVisible();await expect(page.getByText('acct_fixture',{exact:true})).toBeHidden();
  expect(await page.evaluate(()=>window.__ux03Calls.map(row=>row.op).sort())).toEqual(['feeRead','financialOverview']);
  await page.goto('/tests/regression/dashboard-fixture.html?area=Insurance+Exposure');await page.getByRole('tab',{name:'Providers',exact:true}).click();await expect(page.getByRole('cell',{name:'Jordan Driver',exact:false})).toBeVisible();await expect(page.getByRole('cell',{name:'2022 Jeep Wrangler',exact:true})).toBeVisible();expect(await page.evaluate(()=>window.__ux03Calls.length)).toBe(1);
});
