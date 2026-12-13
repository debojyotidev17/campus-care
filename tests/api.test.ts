import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

let app:Express;
let db:any;
let studentAgent: ReturnType<typeof request.agent>;
let schStaffAgent: ReturnType<typeof request.agent>;
let secStaffAgent: ReturnType<typeof request.agent>;
let accStaffAgent: ReturnType<typeof request.agent>;

beforeAll(async()=>{
 process.env.DATABASE_PATH=':memory:';
 process.env.NODE_ENV='test';
 const server=await import('../server/src/index.js');
 const database=await import('../server/src/db.js');
 process.env.GEMINI_API_KEY='';
 app=server.app;db=database.db;
 studentAgent=request.agent(app);
 await studentAgent.post('/api/auth/login').send({email:'maya.student@northstar.edu',password:'Student@123'}).expect(200);
 schStaffAgent=request.agent(app);
 await schStaffAgent.post('/api/auth/login').send({email:'scholarships.staff@northstar.edu',password:'Staff@123'}).expect(200);
 secStaffAgent=request.agent(app);
 await secStaffAgent.post('/api/auth/login').send({email:'studentsection.staff@northstar.edu',password:'Staff@123'}).expect(200);
 accStaffAgent=request.agent(app);
 await accStaffAgent.post('/api/auth/login').send({email:'accounts.staff@northstar.edu',password:'Staff@123'}).expect(200);
});
beforeEach(()=>{db.exec('DELETE FROM case_events; DELETE FROM case_messages; DELETE FROM cases;');});
const initial={studentId:'STU-TEST-001',description:'My scholarship payment has not arrived and I have a tuition fee deadline tomorrow.',summary:'Scholarship payment has not arrived before an upcoming fee deadline.',category:'Scholarship',issueType:'Scholarship disbursement',urgency:'High',missingInfo:['Scholarship application ID'],departmentId:'scholarships',answers:['My award reference is AW-41.']};

describe('CampusCare REST API',()=>{
 it('serves health and the verified department directory',async()=>{
  expect((await request(app).get('/api/health')).status).toBe(200);
  const list=await request(app).get('/api/departments').expect(200);expect(list.body).toHaveLength(5);
  expect(list.body.map((d:any)=>d.id)).toContain('scholarships');
  expect((await request(app).get('/api/departments/scholarships')).body.email).toContain('@northstar.edu');
  await request(app).get('/api/departments/no-such-team').expect(404);
 });
 it('analyzes student language, asks follow-ups, and evaluates directory routing',async()=>{
  const text='I paid my tuition but the portal still says unpaid.';
  const triage=await request(app).post('/api/ai/analyze').send({description:text}).expect(200);
  expect(triage.body.triage.category).toBe('Finance');
  const questions=await request(app).post('/api/ai/question').send({description:text}).expect(200);
  expect(Array.isArray(questions.body.questions)).toBe(true);
  const evaluated=await request(app).post('/api/triage/evaluate').send({description:text}).expect(200);
  expect(evaluated.body.department.id).toBe('accounts');
  await request(app).post('/api/ai/analyze').send({description:'short'}).expect(400);
  await request(app).post('/api/ai/question').send({description:''}).expect(400);
  await request(app).post('/api/triage/evaluate').send({description:''}).expect(400);
 });
 it('does not assume every new concern is about scholarships',async()=>{
  const general=await request(app).post('/api/ai/analyze').send({description:'I need help finding the right campus office for a transport pass.'}).expect(200);
  expect(general.body.triage.category).toBe('General inquiry');
  expect(general.body.triage.questions.join(' ').toLowerCase()).not.toContain('scholarship');
  const routed=await request(app).post('/api/triage/evaluate').send({description:'I need help finding the right campus office for a transport pass.',triage:general.body.triage}).expect(200);
  expect(routed.body.department.id).toBe('student-section');
  const award=await request(app).post('/api/ai/analyze').send({description:'My scholarship award has not been credited to my account.'}).expect(200);
  expect(award.body.triage.category).toBe('Scholarship');
  expect(award.body.triage.issueType).toBe('Scholarship disbursement');
  expect(award.body.triage.questions).toContain('Do you have your application or award ID?');
  const identified=await request(app).post('/api/ai/analyze').send({description:'My scholarship award has not arrived. Award ID: AW-4182.'}).expect(200);
  expect(identified.body.triage.questions).not.toContain('Do you have your application or award ID?');
 });
 it('creates, lists, tracks, filters, and validates cases',async()=>{
  await studentAgent.post('/api/cases').send({description:'short'}).expect(400);
  const created=await studentAgent.post('/api/cases').send(initial).expect(201);
  expect(created.body.id).toMatch(/^CC-/);expect(created.body.departmentId).toBe('scholarships');expect(created.body.events).toHaveLength(1);expect(created.body.messages).toHaveLength(2);
  await studentAgent.get(`/api/cases/${created.body.id}`).expect(200);
  expect((await studentAgent.get('/api/cases')).body).toHaveLength(1);
  expect((await studentAgent.get('/api/cases').query({status:'In Progress'})).body).toHaveLength(0);
  await studentAgent.get(`/api/cases/${created.body.id}/events`).expect(200);
  await studentAgent.get('/api/cases/CC-NOPE0000').expect(404);
 });
 it('updates status, validates it, accepts updates, and adaptively reroutes with history',async()=>{
  const created=await studentAgent.post('/api/cases').send(initial).expect(201);const id=created.body.id;
  await schStaffAgent.patch(`/api/cases/${id}`).send({status:'Not a status'}).expect(400);
  await schStaffAgent.patch(`/api/cases/${id}`).send({status:'In Progress'}).expect(200);
  await studentAgent.post(`/api/cases/${id}/messages`).send({message:'x'}).expect(400);
  await studentAgent.post(`/api/cases/${id}/messages`).send({message:'I found out my enrollment verification is still pending.'}).expect(201).then(res=>{
   expect(res.body.departmentId).toBe('student-section');expect(res.body.status).toBe('New');expect(res.body.events.some((e:any)=>e.eventType==='reassigned')).toBe(true);
  });
  await secStaffAgent.patch(`/api/cases/${id}/reassign`).send({departmentId:'unknown',reason:'Invalid target'}).expect(400);
  await secStaffAgent.patch(`/api/cases/${id}/reassign`).send({departmentId:'scholarships',reason:'Enrollment is verified.'}).expect(200).then(res=>expect(res.body.departmentId).toBe('scholarships'));
 });
 it('serves staff metrics and department-specific queues',async()=>{
  await studentAgent.post('/api/cases').send(initial).expect(201);
  expect((await schStaffAgent.get('/api/staff/dashboard')).body.total).toBe(1);
  expect((await accStaffAgent.get('/api/staff/dashboard')).body.total).toBe(0);
  expect((await schStaffAgent.get('/api/staff/cases')).body).toHaveLength(1);
 });
});
