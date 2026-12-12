import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import { z } from 'zod';
import { getDepartment, getDepartments, getRoutingRules, Department } from './db.js';

export const categories = ['Scholarship', 'Finance', 'Examination', 'Technical', 'Student Administration', 'General inquiry'] as const;
export type Triage = {
  category: typeof categories[number];
  issueType: string;
  summary: string;
  studentSummary: string;
  staffSummary: string;
  urgency: 'Low' | 'Medium' | 'High';
  missingInfo: string[];
  questions: string[];
  confidence: number;
};

const TriageSchema = z.object({
  category: z.enum(categories),
  issueType: z.string().min(2).max(90),
  summary: z.string().min(4).max(320),
  urgency: z.enum(['Low', 'Medium', 'High']),
  missingInfo: z.array(z.string()).max(6),
  questions: z.array(z.string()).max(3),
  confidence: z.number().min(0).max(1),
});

export type AiStatus = {
  online: boolean;
  model: string;
  reason: string | null;
  checkedAt: string;
};

let lastAiStatus: AiStatus = {
  online: false,
  model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  reason: process.env.GEMINI_API_KEY ? 'Not yet checked' : 'No GEMINI_API_KEY configured',
  checkedAt: new Date().toISOString(),
};

export function getAiStatus(): AiStatus {
  return lastAiStatus;
}

export async function probeAiStatus(): Promise<AiStatus> {
  const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    lastAiStatus = {
      online: false,
      model: modelName,
      reason: 'No GEMINI_API_KEY configured',
      checkedAt: new Date().toISOString(),
    };
    return lastAiStatus;
  }
  try {
    const genAI = new GoogleGenerativeAI(key);
    const model = genAI.getGenerativeModel({ model: modelName });
    await model.generateContent('Reply with OK');
    lastAiStatus = { online: true, model: modelName, reason: null, checkedAt: new Date().toISOString() };
  } catch (err: any) {
    lastAiStatus = {
      online: false,
      model: modelName,
      reason: err?.message ? String(err.message).slice(0, 140) : 'Gemini probe failed',
      checkedAt: new Date().toISOString(),
    };
  }
  return lastAiStatus;
}

export function generateSummaries(text: string, issueType: string): { studentSummary: string; staffSummary: string } {
  const clean = text.trim().replace(/\s+/g, ' ').slice(0, 200);
  const ensurePeriod = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

  let stu = clean
    .replace(/\bmy\b/gi, 'your')
    .replace(/\bi'm\b/gi, "you're")
    .replace(/\bi am\b/gi, 'you are')
    .replace(/\bi have\b/gi, 'you have')
    .replace(/\bi can't\b/gi, "you can't")
    .replace(/\bi cannot\b/gi, 'you cannot')
    .replace(/\bi\b/g, 'you');
  stu = stu.charAt(0).toUpperCase() + stu.slice(1);
  if (!/^your\b|^you\b/i.test(stu)) {
    stu = `Your ${issueType.toLowerCase()} request: ${stu.charAt(0).toLowerCase()}${stu.slice(1)}`;
  }

  let stf = clean
    .replace(/\bmy\b/gi, 'their')
    .replace(/\bi'm\b/gi, 'the student is')
    .replace(/\bi am\b/gi, 'the student is')
    .replace(/\bi have\b/gi, 'the student has')
    .replace(/\bi can't\b/gi, 'the student cannot')
    .replace(/\bi cannot\b/gi, 'the student cannot')
    .replace(/\bi\b/g, 'the student');
  stf = stf.charAt(0).toLowerCase() + stf.slice(1);
  const staffSummary = ensurePeriod(`Student reported ${issueType.toLowerCase()}: ${stf}`);
  const studentSummary = ensurePeriod(stu);

  return { studentSummary, staffSummary };
}

export function regenerateSummariesForIssue(issueType: string, latestStudentMessage: string) {
  return generateSummaries(latestStudentMessage, issueType);
}

const scholarshipIdLabel = 'Application or award ID';
const scholarshipIdQuestion = 'Do you have your application or award ID?';

function addRelevantScholarshipQuestion(triage: Triage, text: string): Triage {
  if (triage.category !== 'Scholarship') return triage;
  const hasId =
    /(?:scholarship|award|application)\s+(?:application\s+)?(?:id|number|reference)\s*(?:is|:|#|-)?\s*[a-z0-9][a-z0-9-]{2,}\b/i.test(text) ||
    /(?:id|number|reference)\s*(?:is|:|#|-)?\s*[a-z0-9][a-z0-9-]{2,}.{0,50}(?:scholarship|award|application)/i.test(text);
  const explicitlyUnavailable =
    /(?:don['’]t|do not|can['’]t|cannot)\s+(?:have|find|remember)|\b(?:lost|missing|forgot)\b/i.test(text) &&
    /\b(?:scholarship|award|application)\b/i.test(text) &&
    /\b(?:id|number|reference)\b/i.test(text);
  if (hasId || explicitlyUnavailable) {
    return {
      ...triage,
      missingInfo: triage.missingInfo.filter((item) => !/(scholarship|award|application).*(id|number|reference)/i.test(item)),
      questions: triage.questions.filter((question) => !/(scholarship|award|application).*(id|number|reference)/i.test(question)),
    };
  }
  return {
    ...triage,
    missingInfo: [
      scholarshipIdLabel,
      ...triage.missingInfo.filter((item) => !/(scholarship|award|application).*(id|number|reference)/i.test(item)),
    ].slice(0, 6),
    questions: [
      scholarshipIdQuestion,
      ...triage.questions.filter((question) => !/(scholarship|award|application).*(id|number|reference)/i.test(question)),
    ].slice(0, 3),
  };
}

function matchRoutingRule(text: string) {
  const t = text.toLowerCase();
  const rules = getRoutingRules(false);
  let bestRule: (typeof rules)[number] | null = null;
  let bestLen = 0;

  for (const rule of rules) {
    const dept = getDepartment(rule.departmentId, false);
    if (!dept) continue;
    for (const kw of rule.keywords) {
      const k = kw.trim().toLowerCase();
      if (k && t.includes(k) && k.length > bestLen) {
        bestRule = rule;
        bestLen = k.length;
      }
    }
  }
  if (!bestRule) return null;
  const department = getDepartment(bestRule.departmentId, false);
  return department ? { rule: bestRule, department } : null;
}

function categoryFor(text: string): Triage['category'] {
  const matched = matchRoutingRule(text);
  if (matched && (categories as readonly string[]).includes(matched.rule.category)) {
    return matched.rule.category as Triage['category'];
  }
  const t = text.toLowerCase();
  if (/scholarship|grant|bursary|award/.test(t)) return 'Scholarship';
  if (/hall ticket|exam|examination|result|grade|test form/.test(t)) return 'Examination';
  if (/fee|tuition|refund|payment|transaction|receipt|paid|deducted/.test(t)) return 'Finance';
  if (/login|log in|portal|website|password|error|technical|account access/.test(t)) return 'Technical';
  if (/enrol|enroll|income certificate|student record|verification|certificate|admission/.test(t)) return 'Student Administration';
  return 'General inquiry';
}

export function routeFor(text: string, category?: Triage['category']): { department: Department; issueType: string; reason: string } {
  const t = text.toLowerCase();
  // Deterministic enrollment / verification override
  if (/enrol|enroll|income certificate|verification pending|certificate verification/.test(t)) {
    const issueType = /income certificate/.test(t) ? 'Income certificate verification' : 'Enrollment verification';
    const rule = getRoutingRules(false).find((r) => r.issueType.toLowerCase() === issueType.toLowerCase());
    const department = (rule ? getDepartment(rule.departmentId, false) : null) ?? getDepartment('student-section', false) ?? getDepartments(false)[0];
    if (department) {
      return {
        department,
        issueType,
        reason: 'The request mentions a student record or verification step that this department handles.',
      };
    }
  }

  // Check DB-driven routing rules & keywords
  const matched = matchRoutingRule(text);
  if (matched) {
    return {
      department: matched.department,
      issueType: matched.rule.issueType,
      reason: `${matched.department.name} handles ${matched.department.description.toLowerCase()}`,
    };
  }

  const c = category ?? categoryFor(text);
  const map: Record<Triage['category'], string> = {
    Scholarship: 'scholarships',
    Finance: 'accounts',
    Examination: 'examinations',
    Technical: 'it-support',
    'Student Administration': 'student-section',
    'General inquiry': 'student-section',
  };
  const activeDepts = getDepartments(false);
  const defaultDept = getDepartment(map[c], false) ?? activeDepts[0];
  const issueType =
    c === 'General inquiry'
      ? 'General support inquiry'
      : defaultDept.issueTypes.find((it) => it.toLowerCase().split(' ').some((w) => w.length > 4 && t.includes(w))) ??
        defaultDept.issueTypes[0] ??
        'General support inquiry';

  const ruleForIssue = getRoutingRules(false).find((r) => r.issueType.toLowerCase() === issueType.toLowerCase());
  const department = (ruleForIssue ? getDepartment(ruleForIssue.departmentId, false) : null) ?? defaultDept;

  return {
    department,
    issueType,
    reason: `${department.name} handles ${department.description.toLowerCase()}`,
  };
}

function fallbackAnalyze(text: string): Triage {
  const category = categoryFor(text);
  const t = text.toLowerCase();
  const route = routeFor(text, category);
  const urgency: Triage['urgency'] =
    /\b(?:in\s+\d+\s+days?|deadline|due today|tomorrow|by tonight|before .* fee|cutoff|expires soon)\b/.test(t) ||
    /deducted/.test(t)
      ? 'High'
      : /not received|pending|failed|cannot|can't|unable|missing/.test(t)
        ? 'Medium'
        : 'Low';

  const missingInfo: string[] = [];
  if (category === 'Finance' && !/transaction|receipt|reference|payment id/.test(t)) missingInfo.push('Transaction reference or receipt');
  if (category === 'Examination' && !/exam name|course|paper|term|semester/.test(t)) missingInfo.push('Exam name and term');
  if (category === 'Technical' && !/error|screenshot|device|browser|message/.test(t)) missingInfo.push('Error message and device/browser');
  if (category === 'Student Administration' && !/enrol|enroll|certificate|document/.test(t)) missingInfo.push('Relevant certificate or verification document');
  if (category === 'General inquiry') missingInfo.push('The campus service or outcome you are trying to reach');

  const questions = missingInfo
    .slice(0, 3)
    .map((m) => (m.includes('ID') || m.includes('reference') ? `Do you have your ${m.toLowerCase()}?` : `Could you share your ${m.toLowerCase()}?`));

  const { studentSummary, staffSummary } = generateSummaries(text, route.issueType);

  return addRelevantScholarshipQuestion(
    {
      category,
      issueType: route.issueType,
      summary: studentSummary,
      studentSummary,
      staffSummary,
      urgency,
      missingInfo,
      questions,
      confidence: text.trim().length > 30 ? 0.86 : 0.58,
    },
    text
  );
}

export async function analyze(text: string): Promise<Triage> {
  const fallback = fallbackAnalyze(text);
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return fallback;
  try {
    const modelName = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const genAI = new GoogleGenerativeAI(key);
    const model = genAI.getGenerativeModel({
      model: modelName,
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: SchemaType.OBJECT,
          properties: {
            category: { type: SchemaType.STRING, format: 'enum', enum: [...categories] },
            issueType: { type: SchemaType.STRING },
            summary: { type: SchemaType.STRING },
            urgency: { type: SchemaType.STRING, format: 'enum', enum: ['Low', 'Medium', 'High'] },
            missingInfo: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
            questions: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
            confidence: { type: SchemaType.NUMBER },
          },
          required: ['category', 'issueType', 'summary', 'urgency', 'missingInfo', 'questions', 'confidence'],
        },
      },
    });
    const result = await model.generateContent(
      `Classify this college support request only. Return JSON matching the requested schema. Use only these categories: ${categories.join(', ')}. Urgency is an initial administrative indicator only: High means an explicit time-sensitive deadline, Medium means a current service issue, Low means general information. Never diagnose, infer a crisis, decide eligibility, invent policies, or select a department. Never ask for a student ID. Ask up to three concise questions only for information genuinely missing. Keep the summary factual. Confidence is between 0 and 1. Student text: ${text.slice(0, 2000)}`
    );
    const parsed = TriageSchema.safeParse(JSON.parse(result.response.text()));
    lastAiStatus = { online: true, model: modelName, reason: null, checkedAt: new Date().toISOString() };
    if (!parsed.success) return fallback;
    const { studentSummary, staffSummary } = generateSummaries(text, parsed.data.issueType);
    return addRelevantScholarshipQuestion(
      {
        ...parsed.data,
        summary: studentSummary,
        studentSummary,
        staffSummary,
        missingInfo: parsed.data.missingInfo.filter((m) => !/\bstudent\s*id\b/i.test(m)),
        questions: parsed.data.questions.filter((q) => !/\bstudent\s*id\b/i.test(q)),
      },
      text
    );
  } catch (err: any) {
    lastAiStatus = {
      online: false,
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
      reason: err?.message ? String(err.message).slice(0, 140) : 'Gemini request failed',
      checkedAt: new Date().toISOString(),
    };
    return fallback;
  }
}

export function evaluateTriage(text: string, override?: Partial<Triage>) {
  const base = fallbackAnalyze(text);
  const cleanOverride = Object.fromEntries(Object.entries(override || {}).filter(([, value]) => value !== undefined && value !== null));
  const triage = { ...base, ...cleanOverride } as Triage;
  const route = routeFor(text, triage.category);
  const { studentSummary, staffSummary } = generateSummaries(text, route.issueType);
  return {
    ...addRelevantScholarshipQuestion(triage, text),
    issueType: route.issueType,
    studentSummary: override?.studentSummary || studentSummary,
    staffSummary,
    summary: override?.summary || studentSummary,
    department: route.department,
    reason: route.reason,
  };
}

export function nextQuestions(text: string, answers: string[] = []): string[] {
  const enriched = [text, ...answers].join(' ');
  const t = fallbackAnalyze(enriched);
  return t.questions;
}

export function allDirectory() {
  return getDepartments(false);
}
