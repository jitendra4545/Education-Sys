import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultCalendarEvents, fixedHolidays, holidayRange, indianHolidays, mergeCalendarEvents, parseProviderHolidays } from '../src/services/holiday-service.js'
import { School } from '../src/models/School.js'
const builtIn = async (year) => ({ events: fixedHolidays(year), status: 'built-in' })
const holiday = (name, date, extra = {}) => ({ name, date: { iso: date }, type: ['National holiday'], locations: 'All', ...extra })

test('Sundays are correct across leap February and year boundaries', async () => {
  const leap = await defaultCalendarEvents('2028-02-01', '2028-02-29', builtIn)
  assert.deepEqual(leap.events.map((e) => e.startDate), ['2028-02-06', '2028-02-13', '2028-02-20', '2028-02-27'])
  const boundary = await defaultCalendarEvents('2026-12-27', '2027-01-03', builtIn)
  assert.deepEqual(boundary.events.map((e) => e.startDate), ['2026-12-27', '2027-01-03'])
})
test('fixed national holidays always appear; repeated reads produce stable IDs', async () => {
  const first = await defaultCalendarEvents('2026-01-01', '2026-12-31', builtIn)
  assert.equal(first.events.filter((e) => e.source === 'sunday').length, 52)
  assert.deepEqual(first.events.filter((e) => e.source === 'national').map((e) => e.startDate), ['2026-01-26', '2026-08-15', '2026-10-02'])
  assert.deepEqual(first, await defaultCalendarEvents('2026-01-01', '2026-12-31', builtIn))
  assert.ok(first.events.every((e) => e.isDefault && e.visibility === 'All'))
})
test('invalid, reversed and excessively large ranges are rejected', () => {
  for (const [from,to] of [['2026-02-30','2026-03-01'], ['bad','2026-01-01'], ['2026-02-01','2026-01-01'], ['2026-01-01','2028-01-01']]) assert.throws(() => holidayRange(from,to))
  assert.deepEqual(holidayRange('', '', new Date('2026-09-01')), {from:'2026-01-01',to:'2026-12-31'})
})
test('provider excludes regional holidays, observances, invalid dates and duplicates', () => {
  const payload = { meta:{code:200}, response:{holidays:[holiday('Diwali','2026-11-08'), holiday('Diwali','2026-11-08'), holiday('Regional','2026-11-09',{locations:'Odisha'}), holiday('Optional','2026-11-09',{type:['Observance']}), holiday('Invalid','2026-02-30'), holiday('Wrong year','2027-01-01')]} }
  assert.deepEqual(parseProviderHolidays(payload,2026).map(e=>e.title),['Diwali'])
  assert.throws(()=>parseProviderHolidays({meta:{code:429}},2026))
})
test('no key and network/provider failures preserve built-in holidays', async () => {
  assert.equal((await indianHolidays(2026,{apiKey:''})).status,'built-in')
  for (const fetcher of [async()=>{throw new Error('timeout')}, async()=>({ok:false}), async()=>({ok:true,json:async()=>({meta:{code:200},response:{holidays:[]}})})]) {
    let ttl
    const result = await indianHolidays(2026,{apiKey:'test',fetcher,get:async()=>null,set:async(k,v,t)=>{ttl=t}})
    assert.equal(result.status,'unavailable'); assert.equal(result.events.length,3); assert.equal(ttl,300)
  }
})
test('successful API fetch stays server-side, merges fixed dates and caches for a day', async () => {
  let calls=0; const cache=new Map()
  const options={apiKey:'private-test-key',get:async k=>cache.get(k),set:async(k,v,ttl)=>{assert.equal(ttl,86400);cache.set(k,v)},fetcher:async url=>{
    calls++;const u=new URL(url);assert.equal(u.searchParams.get('country'),'IN');assert.equal(u.searchParams.get('type'),'national')
    return {ok:true,json:async()=>({meta:{code:200},response:{holidays:[holiday('Republic Day','2026-01-26'),holiday('Diwali','2026-11-08')]}})} }}
  const result=await indianHolidays(2026,options)
  assert.equal(result.status,'synced');assert.equal(result.events.length,4)
  assert.equal(JSON.stringify(result).includes('private-test-key'),false)
  await indianHolidays(2026,options);assert.equal(calls,1)
})
test('manual holidays take precedence without removing events or changing manual records', () => {
  const manual=[{id:'manual',title:'Republic Day',type:'Holiday',startDate:'2026-01-26',endDate:'2026-01-26'}, {id:'reminder',title:'Reminder',type:'Reminder',startDate:'2026-01-26',endDate:'2026-01-26'}]
  const before=JSON.stringify(manual);const merged=mergeCalendarEvents(manual,fixedHolidays(2026))
  assert.equal(merged.length,4);assert.equal(merged.filter(e=>e.title==='Republic Day').length,1);assert.equal(JSON.stringify(manual),before)
})
test('all institution types validate while existing School data stays compatible', () => {
  for (const institutionType of ['School','College','Institute','Coaching Centre','Tuition Centre','Other']) {
    const model=new School({appId:'test',name:'Test',code:'TST',adminName:'Admin',adminEmail:'a@example.test',activeAcademicYear:'2026-27',institutionType})
    assert.equal(model.validateSync(),undefined)
  }
})
