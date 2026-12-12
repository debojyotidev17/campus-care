import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { z } from 'zod';
import { getDepartment, getDepartments, getRoutingRules, Department } from './db.js';

export const categories = ['Scholarship','Finance','Examination','Technical','Student Administration','General inquiry'] as const;
export type Triage = { category: typeof categories[number]; issueType: string; summary: string; urgency: 'Low'|'Medium'|'High'; missingInfo: string[]; questions: string[]; confidence: number };
const TriageSchema = z.object({ category:z.enum(categories), issueType:z.string().min(2).max(90), summary:z.string().min(4).max(320), urgency:z.enum(['Low','Medium','High']), missingInfo:z.array(z.string()).max(6), questions:z.array(z.string()).max(3), confidence:z.number().min(0).max(1) });

const scholarshipIdLabel='Scholarship application or award ID';
const scholarshipIdQuestion='Do you have your scholarship application or award ID?';
function addRelevantScholarshipQuestion(triage:Triage,text:string):Triage {
  if(triage.category!=='Scholarship')return triage;
  const hasId=/(?:scholarship|award|application)\s+(?:application\s+)?(?:id|number|reference)\s*(?:is|:|#|-)?\s*[a-z0-9][a-z0-9-]{2,}\b/i.test(text)
    ||/(?:id|number|reference)\s*(?:is|:|#|-)?\s*[a-z0-9][a-z0-9-]{2,}.{0,50}(?:scholarship|award|application)/i.test(text);
  const explicitlyUnavailable=/(?:don['’]t|do not|can['’]t|cannot)\s+(?:have|find|remember)|\b(?:lost|missing|forgot)\b/i.test(text)
    && /\b(?:scholarship|award|application)\b/i.test(text) && /\b(?:id|number|reference)\b/i.test(text);
  if(hasId||explicitlyUnavailable)return {
    ...triage,
    missingInfo:triage.missingInfo.filter(item=>!/(scholarship|award).*(id|number|reference)/i.test(item)),
    questions:triage.questions.filter(question=>!/(scholarship|award).*(id|number|reference)/i.test(question)),
  };
  return {
    ...triage,
    missingInfo:[scholarshipIdLabel,...triage.missingInfo.filter(item=>!/(scholarship|award).*(id|number|reference)/i.test(item))].slice(0,6),
    questions:[scholarshipIdQuestion,...triage.questions.filter(question=>!/(scholarship|award).*(id|number|reference)/i.test(question))].slice(0,3),
  };
}

function categoryFor(text: string): Triage['category'] {
  const t=text.toLowerCase();
  if (/scholarship|grant|bursary|award/.test(t)) return 'Scholarship';
  if (/hall ticket|exam|examination|result|grade|test form/.test(t)) return 'Examination';
  if (/fee|tuition|refund|payment|transaction|receipt|paid|deducted/.test(t)) return 'Finance';
  if (/login|log in|portal|website|password|error|technical|account access/.test(t)) return 'Technical';
  if (/enrol|enroll|income certificate|student record|verification|certificate|admission/.test(t)) return 'Student Administration';
  return 'General inquiry';
}
export function routeFor(text: string, category?: Triage['category']): { department: Department; issueType: string; reason: string } {
  const t=text.toLowerCase();
  // A pending enrollment or document verification is a prerequisite for many awards.
  // Deterministic rules keep final assignment under backend control.
  if (/enrol|enroll|income certificate|verification pending|certificate verification/.test(t)) {
    const issueType = /income certificate/.test(t)?'Income certificate verification':'Enrollment verification';
    const rule = getRoutingRules().find(r => r.issueType.toLowerCase() === issueType.toLowerCase());
    const department = (rule ? getDepartment(rule.departmentId) : null) ?? getDepartment('student-section') ?? getDepartments()[0];
    if (department) return {department,issueType,reason:'The request mentions a student record or verification step that this department handles.'};
  }
  const c=category ?? categoryFor(text);
  const map:Record<Triage['category'],string>={Scholarship:'scholarships',Finance:'accounts',Examination:'examinations',Technical:'it-support','Student Administration':'student-section','General inquiry':'student-section'};
  const activeDepts = getDepartments();
  const defaultDept = getDepartment(map[c]) ?? activeDepts[0];
  const matchedIssue = c==='General inquiry'?'General support inquiry':defaultDept.issueTypes.find((it)=>it.toLowerCase().split(' ').some((w)=>w.length>4&&t.includes(w))) ?? defaultDept.issueTypes[0];
  const rule = getRoutingRules().find(r => r.issueType.toLowerCase() === matchedIssue.toLowerCase());
  const department = (rule ? getDepartment(rule.departmentId) : null) ?? defaultDept;
  return {department,issueType:matchedIssue,reason:`${department.name} handles ${department.description.toLowerCase()}`};
}
function fallbackAnalyze(text:string):Triage {
  const category=categoryFor(text), t=text.toLowerCase();
  const route=routeFor(text,category);
  const urgency=/deadline|due today|tomorrow|by tonight|before .* fee|cutoff|expires soon/.test(t)?'High': /not received|pending|failed|cannot|can't|unable|missing/.test(t)?'Medium':'Low';
  const missingInfo:string[]=[];
  if(category==='Finance'&&!/transaction|receipt|reference|payment id/.test(t)) missingInfo.push('Transaction reference or receipt');
  if(category==='Examination'&&!/exam name|course|paper|term|semester/.test(t)) missingInfo.push('Exam name and term');
  if(category==='Technical'&&!/error|screenshot|device|browser|message/.test(t)) missingInfo.push('Error message and device/browser');
  if(category==='Student Administration'&&!/enrol|enroll|certificate|document/.test(t)) missingInfo.push('Relevant certificate or verification document');
  if(category==='General inquiry') missingInfo.push('The campus service or outcome you are trying to reach');
  const questions=missingInfo.slice(0,3).map((m)=>m.includes('ID')||m.includes('reference')?`Do you have your ${m.toLowerCase()}?`:`Could you share your ${m.toLowerCase()}?`);
  return addRelevantScholarshipQuestion({category,issueType:route.issueType,summary:text.trim().slice(0,220),urgency,missingInfo,questions,confidence:text.trim().length>30?0.86:0.58},text);
}

export async function analyze(text:string):Promise<Triage> {
  const fallback=fallbackAnalyze(text);
  if (!process.env.GEMINI_API_KEY) return fallback;
  try {
    const genAI=new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model=genAI.getGenerativeModel({model:process.env.GEMINI_MODEL||'gemini-2.5-flash',generationConfig:{responseMimeType:'application/json',responseSchema:{type:SchemaType.OBJECT,properties:{category:{type:SchemaType.STRING,format:'enum',enum:[...categories]},issueType:{type:SchemaType.STRING},summary:{type:SchemaType.STRING},urgency:{type:SchemaType.STRING,format:'enum',enum:['Low','Medium','High']},missingInfo:{type:SchemaType.ARRAY,items:{type:SchemaType.STRING}},questions:{type:SchemaType.ARRAY,items:{type:SchemaType.STRING}},confidence:{type:SchemaType.NUMBER}},required:['category','issueType','summary','urgency','missingInfo','questions','confidence']}}});
    const result=await model.generateContent(`Classify this college support request only. Return JSON matching the requested schema. Use only these categories: ${categories.join(', ')}. Urgency is an initial administrative indicator only: High means an explicit time-sensitive deadline, Medium means a current service issue, Low means general information. Never diagnose, infer a crisis, decide eligibility, invent policies, or select a department. Ask up to three concise questions only for information genuinely missing. Keep the summary factual. Confidence is between 0 and 1. Student text: ${text.slice(0,2000)}`);
    const parsed=TriageSchema.safeParse(JSON.parse(result.response.text()));
    if(!parsed.success) return fallback;
    return addRelevantScholarshipQuestion({
      ...parsed.data,
      missingInfo: parsed.data.missingInfo.filter(m => !/\bstudent\s*id\b/i.test(m)),
      questions: parsed.data.questions.filter(q => !/\bstudent\s*id\b/i.test(q)),
    },text);
  } catch { return fallback; }
}
export function evaluateTriage(text:string, override?:Partial<Triage>) {
  const base=fallbackAnalyze(text);
  const cleanOverride=Object.fromEntries(Object.entries(override||{}).filter(([,value])=>value!==undefined&&value!==null));
  const triage={...base,...cleanOverride} as Triage;
  const route=routeFor(text,triage.category);
  return {...addRelevantScholarshipQuestion(triage,text),issueType:route.issueType,department:route.department,reason:route.reason};
}
export function nextQuestions(text:string, answers:string[]=[]):string[] {
  const enriched=[text,...answers].join(' ');
  const t=fallbackAnalyze(enriched);
  return t.questions;
}
export function allDirectory(){return getDepartments();}
