const LS_USER = 'kairi-user-id';
export interface PlanInfo { id: string; title: string; price_usdt: number; duration_days: number }
export interface PlansResponse { plans: PlanInfo[]; payTo: string; trialDays: number }
export interface SubState { active: boolean; plan?: string; planTitle?: string; expiresAt?: number; pending?: string; pendingTitle?: string }
export function getUserId(): string | null { try { return localStorage.getItem(LS_USER); } catch { return null; } }
export function setUserId(id: string): void { try { localStorage.setItem(LS_USER, id); } catch { /* приватный режим */ } }
function apiToken(): string {
  try {
    return (document.querySelector('meta[name="kairi-api-token"]')?.getAttribute('content') || document.querySelector('meta[name="kairi-journal-token"]')?.getAttribute('content') || '').trim();
  } catch { return ''; }
}
export function hasBackend(): boolean {
  try { return typeof document !== 'undefined' && Boolean(document.querySelector('meta[name="kairi-api-token"], meta[name="kairi-journal-token"]')); } catch { return false; }
}
async function req(path: string, init: RequestInit = {}): Promise<any> {
  const token = apiToken();
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { 'X-Kairi-Key': token } : {}), ...(init.headers || {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.detail || `HTTP ${res.status}`);
  return body;
}
export async function fetchPlans(): Promise<PlansResponse> { const body = await req('/api/plans'); return { plans: body.plans ?? [], payTo: body.payTo ?? '', trialDays: body.trialDays ?? 0 }; }
export async function registerAccount(email?: string): Promise<{ user_id: string } & SubState> { const body = await req('/api/register', { method: 'POST', body: JSON.stringify(email ? { email } : {}) }); if (body.user_id) setUserId(body.user_id); return body; }
export async function fetchSubscription(): Promise<SubState> { const uid = getUserId(); return uid ? req(`/api/subscriptions/${encodeURIComponent(uid)}`) : { active: false }; }
export async function requestSubscription(planId: string, paymentTx?: string): Promise<SubState & { payTo?: string; amountUsdt?: number }> { const uid = getUserId(); if (!uid) throw new Error('not registered'); return req('/api/subscriptions', { method: 'POST', body: JSON.stringify({ user_id: uid, plan_id: planId, payment_tx: paymentTx || '' }) }); }
