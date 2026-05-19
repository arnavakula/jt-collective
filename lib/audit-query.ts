export type AuditFilter = {
  where: string;
  params: unknown[];
};

const VALID_ENTITY_TYPES = new Set([
  'leads',
  'agreements',
  'users',
  'calls',
  'letter_sends',
  'letter_templates',
  'claims',
  'documents',
  'settings',
  'auth',
  'system',
]);

export function buildAuditFilter(searchParams: URLSearchParams): AuditFilter {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const userId = searchParams.get('user_id');
  if (userId) {
    params.push(userId);
    clauses.push(`al.user_id = $${params.length}`);
  }

  const entityType = searchParams.get('entity_type');
  if (entityType && VALID_ENTITY_TYPES.has(entityType)) {
    params.push(entityType);
    clauses.push(`al.entity_type = $${params.length}`);
  }

  const action = searchParams.get('action');
  if (action) {
    params.push(action);
    clauses.push(`al.action = $${params.length}`);
  }

  const fromDate = searchParams.get('from_date');
  if (fromDate) {
    params.push(fromDate);
    clauses.push(`al.timestamp >= $${params.length}`);
  }

  const toDate = searchParams.get('to_date');
  if (toDate) {
    params.push(toDate);
    clauses.push(`al.timestamp <= $${params.length}`);
  }

  const entityId = searchParams.get('entity_id');
  if (entityId) {
    params.push(entityId);
    clauses.push(`al.entity_id = $${params.length}`);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return { where, params };
}
