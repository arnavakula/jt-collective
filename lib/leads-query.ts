import { query } from './db';

export const LEAD_PAGE_SIZE = 50;

export const LEAD_SORT_COLUMNS = {
  value: 'value',
  created_at: 'created_at',
  owner_name: 'owner_name',
  status: 'status',
} as const;

export type LeadSortColumn = keyof typeof LEAD_SORT_COLUMNS;
export type LeadOrder = 'asc' | 'desc';

export type LeadListFilters = {
  statuses?: string[];
  confidence?: string;
  batchId?: string;
  search?: string;
  sort?: LeadSortColumn;
  order?: LeadOrder;
  page?: number;
};

export type LeadListRow = {
  id: string;
  fl_property_id: string;
  owner_name: string;
  property_type: string | null;
  reported_by: string | null;
  value: string | null;
  confidence: string | null;
  status: string;
  batch_id: string | null;
  batch_code: string | null;
  created_at: string;
  total_count: string;
};

export type LeadListResult = {
  rows: LeadListRow[];
  total: number;
  page: number;
  pageSize: number;
  pipelineValue: number;
};

function clampPage(p: number | undefined): number {
  if (!p || p < 1) return 1;
  return Math.floor(p);
}

export async function fetchLeads(filters: LeadListFilters): Promise<LeadListResult> {
  const sortKey = filters.sort && LEAD_SORT_COLUMNS[filters.sort] ? filters.sort : 'value';
  const order: LeadOrder = filters.order === 'asc' ? 'asc' : 'desc';
  const page = clampPage(filters.page);
  const offset = (page - 1) * LEAD_PAGE_SIZE;

  const statuses = filters.statuses && filters.statuses.length > 0 ? filters.statuses : null;
  const confidence = filters.confidence ?? null;
  const batchId = filters.batchId ?? null;
  const search = filters.search?.trim() || null;

  const rows = await query<LeadListRow>(
    `SELECT
       l.id, l.fl_property_id, l.owner_name, l.property_type, l.reported_by,
       l.value, l.confidence, l.status, l.batch_id, b.batch_code, l.created_at,
       COUNT(*) OVER() AS total_count
     FROM leads l
     LEFT JOIN batches b ON b.id = l.batch_id
     WHERE ($1::text[] IS NULL OR l.status = ANY($1::text[]))
       AND ($2::text IS NULL OR l.confidence = $2)
       AND ($3::uuid IS NULL OR l.batch_id = $3)
       AND ($4::text IS NULL OR l.owner_name ILIKE '%' || $4 || '%')
     ORDER BY ${LEAD_SORT_COLUMNS[sortKey]} ${order === 'asc' ? 'ASC NULLS LAST' : 'DESC NULLS LAST'}
     LIMIT $5 OFFSET $6`,
    [statuses, confidence, batchId, search, LEAD_PAGE_SIZE, offset]
  );

  const total = rows.length > 0 ? parseInt(rows[0]!.total_count, 10) : 0;

  // Pipeline value for the same filter set (no pagination)
  const sumRow = await query<{ s: string }>(
    `SELECT COALESCE(SUM(value), 0)::text AS s
       FROM leads l
      WHERE ($1::text[] IS NULL OR l.status = ANY($1::text[]))
        AND ($2::text IS NULL OR l.confidence = $2)
        AND ($3::uuid IS NULL OR l.batch_id = $3)
        AND ($4::text IS NULL OR l.owner_name ILIKE '%' || $4 || '%')`,
    [statuses, confidence, batchId, search]
  );

  return {
    rows,
    total,
    page,
    pageSize: LEAD_PAGE_SIZE,
    pipelineValue: parseFloat(sumRow[0]?.s ?? '0') || 0,
  };
}
