import { PERMISSIONS, ROLES } from '../roles/permissions';

export const categories = ['APPROVAL','REQUEST','REJECTION','SUSPENSION','SETTINGS','OTHER'];
const reasonActions = new Set(['USER_ROLE','USER_STATUS','USER_PERMISSIONS','KYC_REVIEW',
  'KYC_DOCUMENT_REVIEW','ADMIN_PROVISIONED','SESSION_REVOKED','SESSIONS_REVOKED']);

function reasonText(value: string) {
  return value.replace(/https?:\/\/\S+|\S+@\S+|\+?\d(?:[ .()-]*\d){3,}/gi, '[masqué]')
    .replace(/\b(?:password|mot de passe|secret|token|pin|otp|bearer)\b.*$/gis, '[masqué]')
    .slice(0, 500);
}

// Never pass arbitrary JSON, credentials, session identifiers or document locations through.
export function publicDetails(action: string, value: unknown) {
  const result: Record<string, unknown> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  const data = value as Record<string, unknown>;
  if (reasonActions.has(action) && typeof data.reason === 'string')
    result.reason = reasonText(data.reason);
  if (action === 'KYC_REVIEW' || action === 'KYC_DOCUMENT_REVIEW' || action === 'KYC_SUBMITTED') {
    for (const key of ['requestId','documentId']) {
      const id = data[key];
      if (typeof id === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) result[key] = id;
    }
    if (typeof data.decision === 'string' && ['APPROVED','REJECTED','CHANGES_REQUESTED'].includes(data.decision))
      result.decision = data.decision;
  }
  for (const key of ['before','after']) {
    const v = data[key];
    if (action === 'USER_STATUS' && typeof v === 'boolean') result[key] = v;
    if (action === 'USER_ROLE' && ROLES.some(role => role === v)) result[key] = v;
    if (action === 'USER_PERMISSIONS' && Array.isArray(v))
      result[key] = v.filter(item => PERMISSIONS.some(p => p === item));
    if (action === 'ALERT_ACKNOWLEDGED' && (v === 'OPEN' || v === 'ACKNOWLEDGED')) result[key] = v;
    if (action === 'REGISTER_PREFERENCES_UPDATED' && v && typeof v === 'object') {
      const { days, pageSize, currency } = v as Record<string, unknown>;
      if (typeof days === 'number' && typeof pageSize === 'number'
        && typeof currency === 'string' && ['ALL','USD','CDF'].includes(currency))
        result[key] = { days, pageSize, currency };
    }
  }
  if (action === 'REVIEW_MODERATED' && typeof data.hidden === 'boolean') result.hidden = data.hidden;
  if (action.startsWith('SUPPORT_') && Number.isSafeInteger(data.version)) result.version = data.version;
  if (action === 'REGISTER_EXPORTED' && Number.isSafeInteger(data.count)) result.count = data.count;
  return result;
}
