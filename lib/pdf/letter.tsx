import { createElement } from 'react';
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import type { Lead, LetterTemplate } from '@/types';
import { substituteFields, bodyToParagraphs } from '@/lib/letters/substitute';

const styles = StyleSheet.create({
  page: {
    fontSize: 11,
    fontFamily: 'Helvetica',
    paddingTop: 54,
    paddingBottom: 54,
    paddingHorizontal: 54,
    color: '#111111',
    lineHeight: 1.4,
  },
  header: {
    marginBottom: 24,
  },
  brand: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  brandSub: {
    fontSize: 9,
    color: '#555',
  },
  date: {
    marginTop: 24,
    marginBottom: 24,
    fontSize: 11,
  },
  recipient: {
    alignSelf: 'flex-end',
    textAlign: 'right',
    marginBottom: 24,
    maxWidth: '60%',
  },
  recipientLine: {
    fontSize: 11,
  },
  body: {
    marginBottom: 12,
  },
  paragraph: {
    marginBottom: 10,
  },
  signature: {
    marginTop: 28,
  },
});

function formatLetterDate(d: Date): string {
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function buildLetterDocument(
  lead: Pick<Lead, 'owner_name' | 'confirmed_address' | 'property_type' | 'reported_by'>,
  template: Pick<LetterTemplate, 'body_html'>,
  generatedAt?: Date
) {
  const merged = substituteFields(template.body_html, lead);
  const paragraphs = bodyToParagraphs(merged);
  const addressLines = (lead.confirmed_address ?? '').split(/\n|, /).map((s) => s.trim()).filter(Boolean);
  const dateStr = formatLetterDate(generatedAt ?? new Date());

  return createElement(
    Document,
    null,
    createElement(
      Page,
      { size: 'LETTER', style: styles.page },
      createElement(
        View,
        { style: styles.header },
        createElement(Text, { style: styles.brand }, 'JT Collective'),
        createElement(Text, { style: styles.brandSub }, 'Unclaimed Property Recovery'),
        createElement(Text, { style: styles.brandSub }, 'Florida')
      ),
      createElement(Text, { style: styles.date }, dateStr),
      createElement(
        View,
        { style: styles.recipient },
        createElement(Text, { style: styles.recipientLine }, lead.owner_name),
        ...addressLines.map((line, i) =>
          createElement(Text, { key: i, style: styles.recipientLine }, line)
        )
      ),
      createElement(
        View,
        { style: styles.body },
        ...paragraphs.map((p, i) =>
          createElement(Text, { key: i, style: styles.paragraph }, p)
        )
      ),
      createElement(
        View,
        { style: styles.signature },
        createElement(Text, null, 'Sincerely,'),
        createElement(Text, null, 'JT Collective')
      )
    )
  );
}

export async function generateLetterPDF(
  lead: Pick<Lead, 'owner_name' | 'confirmed_address' | 'property_type' | 'reported_by'>,
  template: Pick<LetterTemplate, 'body_html'>,
  generatedAt?: Date
): Promise<Buffer> {
  return renderToBuffer(buildLetterDocument(lead, template, generatedAt));
}
