const {test,expect}=require('../syncfusion/node_modules/@playwright/test');
test('recruitment archive/restore preserves workspace and inactive creator campaign stays disabled',async({page})=>{
  await page.goto('/tests/regression/admin-fixture.html');
  await page.getByRole('row').filter({hasText:'QA Genuine'}).getByRole('button',{name:'View details'}).click();
  await page.getByRole('button',{name:'Archive',exact:true}).click();
  await expect(page.getByRole('row').filter({hasText:'QA Genuine'})).toHaveCount(0);
  await page.getByRole('button',{name:'Archived',exact:true}).click();
  await page.getByRole('row').filter({hasText:'QA Genuine'}).getByRole('button',{name:'View details'}).click();
  await page.getByRole('button',{name:'Restore',exact:true}).click();
  await page.getByRole('tab',{name:'Campaign links',exact:true}).click();
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  await expect(page.getByRole('checkbox',{name:'Active',exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>window.__qa02Calls.filter(row=>row.action==='update').map(row=>row.archived))).toEqual([true,false]);
});
test('consented prospect CSV excludes synthetic entries and finance displays missing provider costs',async({page})=>{
  await page.goto('/tests/regression/admin-fixture.html');await page.getByRole('tab',{name:'Acquisition analytics',exact:true}).click();
  const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Consented prospects CSV',exact:true}).click();
  const download=await pending;const stream=await download.createReadStream();let csv='';for await(const chunk of stream)csv+=chunk.toString();
  expect(csv).toContain('QA Genuine');expect(csv).not.toContain('QA Synthetic');
  await page.getByRole('button',{name:'Financials fixture'}).click();
  await expect(page.locator('.ops-financial-metric').filter({hasText:'Verified processing costs'})).toContainText('Unavailable');
  await page.getByRole('tab',{name:'Financial planning',exact:true}).click();
  await expect(page.getByText('Monthly completed rides')).toBeVisible();
  await page.getByLabel('Processing / ride ($)',{exact:true}).fill('4');
  await expect(page.getByText('Not reachable at this margin')).toBeVisible();
});
