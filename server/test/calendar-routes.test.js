import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import jwt from 'jsonwebtoken'
import { calendarRouter } from '../src/routes/calendar.js'
import { CalendarEvent } from '../src/models/CalendarEvent.js'
import { School } from '../src/models/School.js'
import { User } from '../src/models/User.js'
import { cacheDeletePrefix } from '../src/services/cache-service.js'

test('calendar HTTP routes preserve manual CRUD, authentication and institution permissions alongside defaults', async (t) => {
  const oldKey = process.env.CALENDARIFIC_API_KEY
  process.env.CALENDARIFIC_API_KEY = ''
  t.after(() => { if (oldKey === undefined) delete process.env.CALENDARIFIC_API_KEY; else process.env.CALENDARIFIC_API_KEY = oldKey })
  const users = { admin: { _id:'admin',name:'Admin',role:'School Admin',schoolId:'one',active:true,passwordVersion:0 }, teacher: { _id:'teacher',name:'Teacher',role:'Teacher',schoolId:'one',active:true,passwordVersion:0 }, other: { _id:'other',name:'Other',role:'School Admin',schoolId:'two',active:true,passwordVersion:0 }, platform: { _id:'platform',name:'Platform',role:'Administrator',active:true,passwordVersion:0 } }
  const rows = []
  t.mock.method(User,'findById',id=>({lean:async()=>users[id]}))
  t.mock.method(School,'findOne',()=>({lean:async()=>({active:true,onboardingPaid:true,accessStartsAt:'2020-01-01',accessEndsAt:'2200-12-31'})}))
  t.mock.method(CalendarEvent,'find',query=>({sort:()=>({lean:async()=>{
    const [base,range] = query.$and || [query,{}]
    return rows.filter(row=>(!base.$or || base.$or.some(scope=>Object.entries(scope).every(([key,value])=>row[key]===value))) && (!range.endDate || row.endDate>=range.endDate.$gte) && (!range.startDate || row.startDate<=range.startDate.$lte))
  }})}))
  t.mock.method(CalendarEvent,'create',async data=>{
    const row={...data,save:async()=>{},deleteOne:async()=>{rows.splice(rows.indexOf(row),1)}}
    rows.push(row);return row
  })
  t.mock.method(CalendarEvent,'findOne',async query=>rows.find(row=>row.appId===query.appId))
  await cacheDeletePrefix('calendar:')
  const app=express();app.use(express.json());app.use('/calendar',calendarRouter)
  const server=app.listen(0,'127.0.0.1')
  await new Promise(resolve=>server.once('listening',resolve))
  t.after(()=>new Promise(resolve=>server.close(resolve)))
  const base=`http://127.0.0.1:${server.address().port}/calendar`
  async function request(user,method='GET',path='?from=2026-01-01&to=2026-01-31',body) {
    const headers={'Content-Type':'application/json'}
    if(user) headers.Authorization=`Bearer ${jwt.sign({sub:user,pv:0},process.env.JWT_SECRET || 'development-secret-change-me')}`
    const response=await fetch(base+path,{method,headers,body:body?JSON.stringify(body):undefined})
    return {status:response.status,body:await response.json()}
  }
  assert.equal((await request(null)).status,401)
  const initial=await request('admin');assert.equal(initial.status,200);assert.equal(initial.body.events.length,5)
  assert.equal((await request('admin','GET','?from=bad')).status,400)
  const payload={title:'Assembly',startDate:'2026-01-26',endDate:'2026-01-26',type:'Event',schoolId:'two'}
  assert.equal((await request('teacher','POST','',payload)).status,403)
  const created=await request('admin','POST','',payload);assert.equal(created.status,201);assert.equal(created.body.event.schoolId,'one')
  const id=created.body.event.id
  assert.equal((await request('teacher')).body.events.some(e=>e.id===id),true)
  assert.equal((await request('other')).body.events.some(e=>e.id===id),false)
  assert.equal((await request('other','PUT',`/${id}`,{title:'Wrong'})).status,403)
  assert.equal((await request('teacher','DELETE',`/${id}`)).status,403)
  assert.equal((await request('admin','PUT',`/${id}`,{title:'Updated assembly'})).status,200)
  assert.equal((await request('admin')).body.events.find(e=>e.id===id).title,'Updated assembly')
  const defaultId=encodeURIComponent(initial.body.events[0].id)
  assert.equal((await request('admin','PUT',`/${defaultId}`,{title:'Wrong'})).status,403)
  assert.equal((await request('platform','DELETE',`/${defaultId}`)).status,403)
  assert.equal((await request('admin','DELETE',`/${id}`)).status,200)
  assert.equal((await request('admin')).body.events.length,5)
})
