import {marketingSummary,geographicGroup} from './RecruitmentMarketing';
test('ordinary metrics exclude synthetic prospects and preserve archived acquisition totals',()=>{
  expect(marketingSummary([{isSynthetic:true,testingInterest:true},{archived:true},{testingInterest:true,businessOwner:true}]))
    .toEqual({independent:0,total:2,active:1,archived:1,pilot:1,businesses:1});
});
test('normalizes city and state in geographic grouping',()=>{
  expect(geographicGroup({city:' BAKERSFIELD ',state:'ca'})).toBe('Bakersfield');
  expect(geographicGroup({city:'Shafter',state:'CA'})).toBe('Other identified Kern County');
});
