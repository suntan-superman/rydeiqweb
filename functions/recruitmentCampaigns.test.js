const test=require('node:test');
const assert=require('node:assert/strict');
const {defaults,validCampaign,target,geography}=require('./recruitmentCampaigns');
test('seed links generate encoded internal attribution and Tim stays inactive',()=>{
  assert.equal(defaults.find(row=>row.slug==='tim').active,false);
  for(const row of defaults){assert.ok(validCampaign(row));const url=new URL(target(row),'https://anyryde.com');assert.equal(url.origin,'https://anyryde.com');assert.equal(url.pathname,'/founding-drivers');assert.equal(url.searchParams.get('campaign_id'),row.slug);assert.equal(url.searchParams.get('utm_campaign'),row.campaign);}
});
test('rejects reserved routes, external destinations and malformed slugs',()=>{
  const base=defaults[1];
  for(const slug of ['admin','founding-drivers','static','../evil','//evil','a?x=1'])assert.equal(validCampaign({...base,slug}),false);
  for(const destination of ['https://evil.example','//evil.example','/founding-drivers/../admin','/admin'])assert.equal(validCampaign({...base,destination}),false);
});
test('normalizes geography without geocoding',()=>{
  assert.equal(geography({city:'  BAKERSFIELD ',state:'ca'}),'Bakersfield');
  assert.equal(geography({city:' Tehachapi ',state:'CA'}),'Other identified Kern County');
  assert.equal(geography({city:'Los Angeles',state:'CA'}),'Other California');
  assert.equal(geography({city:'Denver',state:'CO'}),'Other states');
  assert.equal(geography({city:'',state:''}),'Unclassified');
});
