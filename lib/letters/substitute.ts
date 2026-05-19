import type { Lead } from '@/types';

export function substituteFields(html: string, lead: Pick<Lead,
  'owner_name' | 'confirmed_address' | 'property_type' | 'reported_by'
>): string {
  return html
    .replace(/\{Owner Name\}/g, lead.owner_name)
    .replace(/\{Confirmed Mailing Address\}/g, lead.confirmed_address ?? '')
    .replace(/\{Property Type\}/g, lead.property_type ?? '')
    .replace(/\{Reported By\}/g, lead.reported_by ?? '');
}

export function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li)>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '\n• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function bodyToParagraphs(html: string): string[] {
  const text = htmlToPlainText(html);
  return text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
}
