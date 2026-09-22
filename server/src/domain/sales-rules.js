export const SALES_STAGES = ['LEAD', 'CONTACTED', 'MEETING SCHEDULED', 'DEMO COMPLETED', 'TRIAL', 'FOLLOW-UP', 'WON', 'LOST', 'RENEWAL']
export const SALES_LOST_REASONS = ['Too expensive', 'Already uses software', 'Not interested', 'Needs parent app', 'Needs WhatsApp', 'Owner unavailable', 'Follow up later']

export function validateSalesLead(input) {
  const schoolName = String(input?.schoolName || '').trim()
  const stage = SALES_STAGES.includes(input?.stage) ? input.stage : 'LEAD'
  const lostReason = stage === 'LOST' && SALES_LOST_REASONS.includes(input?.lostReason) ? input.lostReason : ''
  if (!schoolName) return { ok: false, message: 'Every sales lead requires an institution name' }
  if (stage === 'LOST' && !lostReason) return { ok: false, message: `A lost reason is required for ${schoolName}` }
  return { ok: true, stage, lostReason, schoolName }
}
