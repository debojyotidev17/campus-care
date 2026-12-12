export type Department={id:string;name:string;description:string;categories:string[];issueTypes:string[];email:string;phone:string;location:string;workingHours:string;requiredDocuments:string[];nextSteps:string[]};
export type Triage={category:string;issueType:string;summary:string;urgency:'Low'|'Medium'|'High';missingInfo:string[];questions:string[];confidence:number;department:Department;reason:string};
export type CaseRecord={id:string;studentId:string;description:string;summary:string;category:string;issueType:string;urgency:'Low'|'Medium'|'High';missingInfo:string[];departmentId:string;department:Department;status:string;createdAt:string;updatedAt:string;events:any[];messages:any[]};
async function request<T>(path:string,init?:RequestInit):Promise<T>{
 const response=await fetch(path,{...init,headers:{'Content-Type':'application/json',...init?.headers}});
 const data=await response.json();if(!response.ok)throw new Error(data.error||'The request could not be completed.');return data as T;
}
export const api={
 departments:()=>request<Department[]>('/api/departments'),
 analyze:(description:string)=>request<{triage:Omit<Triage,'department'|'reason'>;aiMode:string}>('/api/ai/analyze',{method:'POST',body:JSON.stringify({description})}),
 evaluate:(description:string,answers:string[],triage:Partial<Triage>)=>request<Triage>('/api/triage/evaluate',{method:'POST',body:JSON.stringify({description,answers,triage})}),
 createCase:(payload:object)=>request<CaseRecord>('/api/cases',{method:'POST',body:JSON.stringify(payload)}),
 getCase:(id:string)=>request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}`),
 addMessage:(id:string,message:string,sender='Student')=>request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}/messages`,{method:'POST',body:JSON.stringify({message,sender})}),
 updateCase:(id:string,payload:object)=>request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(payload)}),
 reassign:(id:string,departmentId:string,reason:string)=>request<CaseRecord>(`/api/cases/${encodeURIComponent(id)}/reassign`,{method:'PATCH',body:JSON.stringify({departmentId,reason})}),
 staffCases:(params:string)=>request<CaseRecord[]>(`/api/staff/cases${params?`?${params}`:''}`),
 dashboard:(departmentId:string)=>request<any>(`/api/staff/dashboard?departmentId=${encodeURIComponent(departmentId)}`),
};
export function formatDate(date:string){return new Intl.DateTimeFormat('en',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}).format(new Date(date));}
