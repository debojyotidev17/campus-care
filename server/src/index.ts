import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { randomUUID } from 'node:crypto';
import { db, getDepartments, getDepartment } from './db.js';
import { analyze, evaluateTriage, routeFor } from './triage.js';
dotenv.config();

export const app=express();
app.use(cors());
app.use(express.json({limit:'32kb'}));
const now=()=>new Date().toISOString();
const getCase=(id:string)=>db.prepare('SELECT * FROM cases WHERE id=?').get(id) as any;
const getEvents=(id:string)=>db.prepare('SELECT * FROM case_events WHERE caseId=? ORDER BY createdAt ASC,id ASC').all(id);
const getMessages=(id:string)=>db.prepare('SELECT * FROM case_messages WHERE caseId=? ORDER BY createdAt ASC,id ASC').all(id);
function caseDetails(id:string) {
 const c=getCase(id); if(!c)return null;
 return {...c,missingInfo:JSON.parse(c.missingInfo),department:getDepartment(c.departmentId),events:getEvents(id),messages:getMessages(id)};
}
function event(caseId:string,eventType:string,description:string,oldDepartmentId:string|null=null,newDepartmentId:string|null=null){
 db.prepare('INSERT INTO case_events(caseId,eventType,description,oldDepartmentId,newDepartmentId,createdAt) VALUES(?,?,?,?,?,?)').run(caseId,eventType,description,oldDepartmentId,newDepartmentId,now());
}
const validStatuses=['New','In Progress','Waiting for Student','Resolved','Closed'];
app.get('/api/health',(_req,res)=>res.json({status:'ok',service:'CampusCare API'}));
app.get('/api/departments',(_req,res)=>res.json(getDepartments()));
app.get('/api/departments/:id',(req,res)=>{const d=getDepartment(req.params.id);return d?res.json(d):res.status(404).json({error:'Department not found'});});

app.post('/api/ai/analyze',async(req,res)=>{
 const text=typeof req.body?.description==='string'?req.body.description.trim():'';
 if(text.length<8)return res.status(400).json({error:'Describe your concern in at least 8 characters.'});
 if(text.length>2000)return res.status(400).json({error:'Please keep your description under 2,000 characters.'});
 const result=await analyze(text); return res.json({triage:result,aiMode:process.env.GEMINI_API_KEY?'gemini-with-fallback':'guided-demo'});
});
app.post('/api/ai/question',(req,res)=>{
 const {description,answers=[]}=req.body??{};
 if(typeof description!=='string'||description.trim().length<8)return res.status(400).json({error:'A problem description is required.'});
 const triage=evaluateTriage([description,...answers].join(' '));
 return res.json({questions:triage.missingInfo.slice(0,3).map((item:string)=>`Could you share your ${item.toLowerCase()}?`),missingInfo:triage.missingInfo});
});
app.post('/api/triage/evaluate',(req,res)=>{
 const {description,answers=[],triage}=req.body??{};
 if(typeof description!=='string'||description.trim().length<8)return res.status(400).json({error:'A problem description is required.'});
 return res.json(evaluateTriage([description,...answers].join(' '),triage));
});

app.post('/api/cases',(req,res)=>{
 const {studentId,description,summary,category,issueType,urgency,missingInfo=[],departmentId,answers=[]}=req.body??{};
 if(typeof description!=='string'||description.trim().length<8)return res.status(400).json({error:'A problem description is required.'});
 if(!Array.isArray(missingInfo)||!Array.isArray(answers))return res.status(400).json({error:'Invalid case details.'});
 const evaluated=evaluateTriage([description,...answers].join(' '),{category,issueType,summary,urgency,missingInfo});
 const department=departmentId?getDepartment(departmentId):evaluated.department;
 if(!department)return res.status(400).json({error:'Choose a valid department.'});
 const id=`CC-${randomUUID().slice(0,8).toUpperCase()}`,createdAt=now();
 db.prepare('INSERT INTO cases(id,studentId,description,summary,category,issueType,urgency,missingInfo,departmentId,status,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(id,String(studentId||'STU-DEMO-104').slice(0,50),description.trim(),String(summary||evaluated.summary),String(category||evaluated.category),String(issueType||evaluated.issueType),['Low','Medium','High'].includes(urgency)?urgency:evaluated.urgency,JSON.stringify(missingInfo),department.id,'New',createdAt,createdAt);
 db.prepare('INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)').run(id,'Student',description.trim(),createdAt);
 for(const answer of answers) if(typeof answer==='string'&&answer.trim())db.prepare('INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)').run(id,'Student',answer.trim(),createdAt);
 event(id,'created',`Request created and routed to ${department.name}.`,null,department.id);
 return res.status(201).json(caseDetails(id));
});
app.get('/api/cases',(req,res)=>{
 const {departmentId,status,urgency}=req.query;
 const where:string[]=[],params:any[]=[];
 if(departmentId){where.push('departmentId=?');params.push(departmentId);}
 if(status){where.push('status=?');params.push(status);}
 if(urgency){where.push('urgency=?');params.push(urgency);}
 const rows=db.prepare(`SELECT * FROM cases ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY updatedAt DESC`).all(...params) as any[];
 return res.json(rows.map((r)=>caseDetails(r.id)));
});
app.get('/api/cases/:id',(req,res)=>{const c=caseDetails(req.params.id);return c?res.json(c):res.status(404).json({error:'We could not find that case. Check the ID and try again.'});});
app.get('/api/cases/:id/events',(req,res)=>{if(!getCase(req.params.id))return res.status(404).json({error:'Case not found'});return res.json(getEvents(req.params.id));});
app.patch('/api/cases/:id', (req,res)=>{
 const c=getCase(req.params.id);if(!c)return res.status(404).json({error:'Case not found'});
 const {status,summary,urgency}=req.body??{};
 if(status&&!validStatuses.includes(status))return res.status(400).json({error:'Choose a valid case status.'});
 if(urgency&&!['Low','Medium','High'].includes(urgency))return res.status(400).json({error:'Choose a valid urgency.'});
 const updated=now();db.prepare('UPDATE cases SET status=COALESCE(?,status),summary=COALESCE(?,summary),urgency=COALESCE(?,urgency),updatedAt=? WHERE id=?').run(status??null,summary??null,urgency??null,updated,req.params.id);
 if(status&&status!==c.status)event(c.id,'status',`Status changed from ${c.status} to ${status}.`);
 return res.json(caseDetails(c.id));
});
app.post('/api/cases/:id/messages',(req,res)=>{
 const c=getCase(req.params.id);if(!c)return res.status(404).json({error:'Case not found'});
 const {sender='Student',message}=req.body??{};
 if(typeof message!=='string'||message.trim().length<2||message.length>2000)return res.status(400).json({error:'Add a message between 2 and 2,000 characters.'});
 if(!['Student','Staff'].includes(sender))return res.status(400).json({error:'Sender must be Student or Staff.'});
 const ts=now();db.prepare('INSERT INTO case_messages(caseId,sender,message,createdAt) VALUES(?,?,?,?)').run(c.id,sender,message.trim(),ts);
 db.prepare('UPDATE cases SET updatedAt=? WHERE id=?').run(ts,c.id);
 event(c.id,sender==='Student'?'student_update':'comment',`${sender} added an update.`);
 if(sender==='Student'&& !['Resolved','Closed'].includes(c.status)){
  if(c.status==='Waiting for Student'){db.prepare('UPDATE cases SET status=?,updatedAt=? WHERE id=?').run('New',now(),c.id);event(c.id,'status','Status changed from Waiting for Student to New after the student added information.');}
  const combined=[c.description,...getMessages(c.id).map((m:any)=>m.message)].join(' ');
  const rec=routeFor(combined);
  if(rec.department.id!==c.departmentId){
   db.prepare('UPDATE cases SET departmentId=?,category=?,issueType=?,status=?,updatedAt=? WHERE id=?').run(rec.department.id,rec.department.categories[0],rec.issueType,'New',now(),c.id);
   event(c.id,'reassigned',`Reassigned to ${rec.department.name}: ${rec.reason}`,c.departmentId,rec.department.id);
  }
 }
 return res.status(201).json(caseDetails(c.id));
});
app.patch('/api/cases/:id/reassign',(req,res)=>{
 const c=getCase(req.params.id);if(!c)return res.status(404).json({error:'Case not found'});
 const {departmentId,reason='Staff reassigned the request.'}=req.body??{};
 const next=getDepartment(departmentId);if(!next)return res.status(400).json({error:'Choose a department from the verified directory.'});
 if(next.id!==c.departmentId){db.prepare('UPDATE cases SET departmentId=?,status=?,updatedAt=? WHERE id=?').run(next.id,'New',now(),c.id);event(c.id,'reassigned',`${reason} Assigned to ${next.name}.`,c.departmentId,next.id);}
 return res.json(caseDetails(c.id));
});
app.get('/api/staff/dashboard',(req,res)=>{
 const departmentId=String(req.query.departmentId||'');
 const count=(status?:string)=>{const row=status?db.prepare("SELECT COUNT(*) n FROM cases WHERE status=? AND (departmentId=? OR ?='')").get(status,departmentId,departmentId) as any:db.prepare("SELECT COUNT(*) n FROM cases WHERE (departmentId=? OR ?='')").get(departmentId,departmentId) as any;return row.n;};
 return res.json({total:count(),new:count('New'),inProgress:count('In Progress'),resolved:count('Resolved'),waiting:count('Waiting for Student'),departments:getDepartments()});
});
app.get('/api/staff/cases',(req,res)=>{
 const {departmentId,status,urgency}=req.query;
 const where:string[]=[],params:any[]=[];
 if(departmentId){where.push('departmentId=?');params.push(departmentId);}
 if(status){where.push('status=?');params.push(status);}
 if(urgency){where.push('urgency=?');params.push(urgency);}
 const rows=db.prepare(`SELECT * FROM cases ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY updatedAt DESC`).all(...params) as any[];
 return res.json(rows.map((r)=>caseDetails(r.id)));
});
app.use((err:any,_req:express.Request,res:express.Response,_next:express.NextFunction)=>{console.error(err);res.status(500).json({error:'Something went wrong. Please try again.'});});
const port=Number(process.env.PORT||3001);
if(process.env.NODE_ENV!=='test')app.listen(port,()=>console.log(`CampusCare API listening on http://localhost:${port}`));
