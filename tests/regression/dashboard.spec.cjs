const {test,expect}=require('../syncfusion/node_modules/@playwright/test');
const path=require('node:path');
const areas=['Marketplace Performance','System Health','Financials','Insurance Exposure','Founding Drivers','Reliability'];
test('legacy analytics reproducer confirms the shared row-flex conflict',async({page})=>{
  await page.goto('/tests/regression/dashboard-fixture.html?legacy=1');
  const row=page.locator('section.ops-item');
  expect(await row.evaluate(node=>({display:getComputedStyle(node).display,alignment:getComputedStyle(node).alignItems}))).toEqual({display:'flex',alignment:'center'});
});
for(const theme of ['light','dark'])for(const width of [1280,1440,1920,768,390])for(const area of areas){
  test(`${area}: ${width}px ${theme} populated layout`,async({page})=>{
    await page.setViewportSize({width,height:1000});
    const failures=[];page.on('pageerror',error=>{failures.push(error.message);console.log(error.stack);});
    await page.goto('/tests/regression/dashboard-fixture.html?'+new URLSearchParams({area,theme}));
    await expect(page.getByRole('heading',{name:area,exact:true})).toBeVisible();
    const metrics=page.locator(area==='Marketplace Performance'?'.mp-primary > div':area==='System Health'?'.ops-health-summary > div':area==='Founding Drivers'?'.founding-admin-summary > div':area==='Insurance Exposure'?'.ops-exposure-groups > section':'.ops-metrics > div');
    await expect(metrics.first()).toBeVisible();
    const boxes=await metrics.evaluateAll(nodes=>nodes.map(node=>{const b=node.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height};}));
    if(width>=1280){expect(new Set(boxes.map(b=>Math.round(b.x))).size).toBeGreaterThanOrEqual(area==='Insurance Exposure'?2:4);expect(boxes[0].height).toBeLessThan(area==='Insurance Exposure'?330:150);}
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++)expect(boxes[i].x+boxes[i].width<=boxes[j].x+1||boxes[j].x+boxes[j].width<=boxes[i].x+1||boxes[i].y+boxes[i].height<=boxes[j].y+1||boxes[j].y+boxes[j].height<=boxes[i].y+1).toBeTruthy();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
    const overflow=await page.locator('.ops-main main').evaluate(node=>node.scrollWidth>node.clientWidth+1);expect(overflow).toBeFalsy();
    if(area==='Marketplace Performance'){
      await expect(page.getByRole('button',{name:'Apply filters'})).toBeVisible();await expect(page.getByRole('button',{name:'Refresh',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Download CSV'})).toBeVisible();
      const sections=await page.locator('.ops-analytics-section').evaluateAll(nodes=>nodes.map(node=>{const h=node.querySelector('h2').getBoundingClientRect(),b=node.getBoundingClientRect();return {headingOffset:h.top-b.top,height:b.height};}));
      expect(sections.every(s=>s.headingOffset<25)).toBeTruthy();expect(sections[0].height).toBeLessThan(280);
      if(width>=1280)expect(await page.locator('.mp-primary').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(4);
    }
    expect(failures).toEqual([]);
    if(width===1440||width===1920&&area==='Marketplace Performance')await page.screenshot({path:path.resolve(__dirname,`../../test-results/ux03/${area.replaceAll(' ','-').toLowerCase()}-${width}-${theme}.png`)});
  });
}
test('marketplace sections, filters, refresh and complete CSV remain accessible',async({page})=>{
  await page.setViewportSize({width:1440,height:1000});await page.goto('/tests/regression/dashboard-fixture.html');await expect(page.locator('.mp-primary')).toBeVisible();
  for(const name of ['Driver supply','Pricing and bidding','Reservations','Reliability','Driver economics','Geography and demand','Definitions']){await page.getByRole('navigation',{name:'Marketplace metric sections'}).getByRole('button',{name,exact:true}).click();await expect(page.locator('.ops-analytics-section').first()).toBeVisible();}
  await page.getByRole('navigation',{name:'Marketplace metric sections'}).getByRole('button',{name:'Pricing and bidding',exact:true}).click();await expect(page.getByRole('heading',{name:'Passenger-proposed fares',exact:true})).toBeVisible();await expect(page.getByRole('heading',{name:'Bidding',exact:true})).toBeVisible();
  await page.getByLabel('Data mode').selectOption('stripe_test');await page.getByLabel('Period').selectOption('last30');await page.getByRole('button',{name:'Apply filters'}).click();
  await expect.poll(()=>page.evaluate(()=>window.__ux03Calls.at(-1).mode)).toBe('stripe_test');
  await page.getByRole('button',{name:'Refresh',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__ux03Calls.length)).toBe(3);
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download CSV'}).click();const stream=await(await pending).createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();expect(csv).toContain('Suggested fare awarded');expect(csv).toContain('Estimated net per driving hour');expect(csv).toContain('Completed reservations');
});
for(const theme of ['light','dark'])test(`empty and error states stay compact: ${theme}`,async({page})=>{
  await page.goto(`/tests/regression/dashboard-fixture.html?empty=1&theme=${theme}`);await expect(page.getByText('No requests in this reporting period.',{exact:false})).toBeVisible();expect((await page.locator('.mp-primary').boundingBox()).height).toBeLessThan(160);
  await page.goto(`/tests/regression/dashboard-fixture.html?error=1&theme=${theme}`);await expect(page.getByRole('alert')).toHaveText('Fixture report unavailable');await expect(page.getByText('Loading marketplace performance…')).toHaveCount(0);
});
