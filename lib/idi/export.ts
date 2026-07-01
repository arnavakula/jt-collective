import * as XLSX from 'xlsx';

export type IdiExportLead = {
  fl_property_id: string;
  owner_name: string;
  original_address: string | null;
  owner_city?: string | null;
  value: string | number | null;
  property_type: string | null;
  reported_by: string | null;
};

// The column layout we hand to IDI. Header names mirror the JT ops workbook so
// IDI's automation recognizes them; finalize against IDI's real template.
const IDI_COLUMNS = [
  'Account Number',
  'Owner Name',
  'Last Reported Address',
  'Owner City',
  'Amount',
  'Property Type',
  'Reported By',
] as const;

/** Build the IDI-input .xlsx as a Buffer for download. */
export function buildIdiWorkbook(leads: IdiExportLead[]): Buffer {
  const data = leads.map((l) => ({
    'Account Number': l.fl_property_id,
    'Owner Name': l.owner_name,
    'Last Reported Address': l.original_address ?? '',
    'Owner City': l.owner_city ?? '',
    Amount: l.value ?? '',
    'Property Type': l.property_type ?? '',
    'Reported By': l.reported_by ?? '',
  }));

  const ws = XLSX.utils.json_to_sheet(data, { header: IDI_COLUMNS as unknown as string[] });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'IDI Export');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
