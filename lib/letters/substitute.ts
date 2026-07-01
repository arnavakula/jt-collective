import type { Lead } from '@/types';

export type LetterLead = Pick<Lead,
  'owner_name' | 'confirmed_address' | 'property_type' | 'reported_by'
> & Partial<Pick<Lead, 'heir_name' | 'heir_relationship'>>;

/** Who the letter is addressed to: the IDI-identified heir/contact when present, else the owner. */
export function recipientName(lead: LetterLead): string {
  return lead.heir_name?.trim() || lead.owner_name;
}

export function substituteFields(html: string, lead: LetterLead): string {
  return html
    .replace(/\{Recipient Name\}/g, recipientName(lead))
    .replace(/\{Heir Name\}/g, lead.heir_name ?? '')
    .replace(/\{Relationship\}/g, lead.heir_relationship ?? '')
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
