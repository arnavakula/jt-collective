import { createElement } from 'react';
import { Document, Page, Text, View, StyleSheet, renderToBuffer } from '@react-pdf/renderer';
import type { Agreement, Lead } from '@/types';
import type { RepresentativeInfo } from '@/lib/settings';
import { formatCurrency } from '@/lib/format';

const styles = StyleSheet.create({
  page: {
    fontSize: 10,
    fontFamily: 'Helvetica',
    paddingTop: 48,
    paddingBottom: 60,
    paddingHorizontal: 54,
    color: '#111111',
    lineHeight: 1.4,
  },
  draftBanner: {
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    textAlign: 'center',
    fontSize: 9,
    fontFamily: 'Helvetica-Bold',
    padding: 4,
    marginBottom: 12,
    borderRadius: 2,
  },
  title: {
    fontSize: 14,
    fontFamily: 'Helvetica-Bold',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 10,
    color: '#444',
    textAlign: 'center',
    marginTop: 2,
  },
  hr: {
    borderBottomWidth: 1,
    borderBottomColor: '#222',
    marginTop: 10,
    marginBottom: 14,
  },
  sectionHeader: {
    fontSize: 11,
    fontFamily: 'Helvetica-Bold',
    marginTop: 12,
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  row: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  label: {
    width: 280,
    color: '#333',
  },
  value: {
    fontFamily: 'Helvetica-Bold',
  },
  block: {
    marginTop: 4,
    marginBottom: 4,
  },
  body: {
    marginTop: 6,
    marginBottom: 6,
  },
  signatureLine: {
    marginTop: 24,
    fontSize: 11,
  },
  authorize: {
    marginTop: 18,
    fontSize: 10,
    lineHeight: 1.5,
  },
  footer: {
    position: 'absolute',
    bottom: 30,
    left: 54,
    right: 54,
    fontSize: 8,
    color: '#555',
    borderTopWidth: 1,
    borderTopColor: '#ccc',
    paddingTop: 6,
  },
  pageNumber: {
    textAlign: 'right',
    fontSize: 8,
    color: '#777',
    marginTop: 4,
  },
});

function pctString(fee: string | number): string {
  const n = typeof fee === 'string' ? parseFloat(fee) : fee;
  if (!Number.isFinite(n)) return '0%';
  return `${n.toFixed(2)}%`;
}

function buildAgreementDocument(
  agreement: Pick<Agreement, 'claim_amount' | 'fee_percent' | 'fee_amount' | 'net_amount'>,
  lead: Pick<Lead, 'owner_name' | 'fl_property_id' | 'confirmed_address'>,
  rep: RepresentativeInfo,
  claimantSsn: string,
  generatedAt: Date
) {
  const dateStr = generatedAt.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });

  return createElement(
    Document,
    null,
    createElement(
      Page,
      { size: 'LETTER', style: styles.page },
      createElement(
        Text,
        { style: styles.draftBanner },
        'DRAFT — Requires wet signature before filing'
      ),
      createElement(Text, { style: styles.title }, 'FLORIDA UNCLAIMED PROPERTY RECOVERY AGREEMENT'),
      createElement(Text, { style: styles.subtitle }, 'Pursuant to Florida Statute § 717.135'),
      createElement(View, { style: styles.hr }),

      createElement(Text, { style: styles.sectionHeader }, 'Required Disclosures'),
      createElement(
        View,
        { style: styles.row },
        createElement(
          Text,
          { style: styles.label },
          'Total dollar amount of unclaimed property accounts claimed:'
        ),
        createElement(Text, { style: styles.value }, formatCurrency(agreement.claim_amount))
      ),
      createElement(
        View,
        { style: styles.row },
        createElement(Text, { style: styles.label }, 'Total percentage of authorized fees and costs:'),
        createElement(Text, { style: styles.value }, pctString(agreement.fee_percent))
      ),
      createElement(
        View,
        { style: styles.row },
        createElement(Text, { style: styles.label }, 'Total dollar amount of fees and costs:'),
        createElement(Text, { style: styles.value }, formatCurrency(agreement.fee_amount))
      ),
      createElement(
        View,
        { style: styles.row },
        createElement(Text, { style: styles.label }, 'Net dollar amount to be received by claimant:'),
        createElement(Text, { style: styles.value }, formatCurrency(agreement.net_amount))
      ),
      createElement(
        View,
        { style: styles.row },
        createElement(Text, { style: styles.label }, 'Unclaimed property account number:'),
        createElement(Text, { style: styles.value }, lead.fl_property_id)
      ),

      createElement(Text, { style: styles.sectionHeader }, "Claimant's Representative"),
      createElement(
        View,
        { style: styles.block },
        createElement(Text, null, `Name: ${rep.name}`),
        createElement(Text, null, `Address: ${rep.address}`),
        createElement(Text, null, `Email: ${rep.email}`),
        createElement(Text, null, `Phone: ${rep.phone}`),
        createElement(Text, null, `License Number: ${rep.licenseNumber}`),
        createElement(Text, null, `License Type: ${rep.licenseType}`)
      ),

      createElement(Text, { style: styles.sectionHeader }, 'Claimant'),
      createElement(
        View,
        { style: styles.block },
        createElement(Text, null, `Name: ${lead.owner_name}`),
        createElement(Text, null, `SSN / TIN: ${claimantSsn}    (sensitive — handle accordingly)`),
        lead.confirmed_address
          ? createElement(Text, null, `Address: ${lead.confirmed_address}`)
          : null
      ),

      createElement(
        Text,
        { style: styles.authorize },
        `By signing below, I authorize ${rep.name} to file a claim on my behalf with the Florida Department of Financial Services Bureau of Unclaimed Property for the property listed above. I acknowledge the disclosures above and agree to the fee terms.`
      ),

      createElement(
        Text,
        { style: styles.signatureLine },
        'Claimant Signature: _____________________________________   Date: _____________'
      ),
      createElement(
        Text,
        { style: [styles.signatureLine, { marginTop: 12 }] },
        'Printed Name: ___________________________________________'
      ),

      createElement(
        View,
        { style: styles.footer, fixed: true },
        createElement(
          Text,
          null,
          'This agreement is governed by Florida Statute § 717.135. Any fee exceeding 30% of the recovered amount will be reduced to 30% by the Florida Department of Financial Services.'
        ),
        createElement(Text, null, `Generated ${dateStr}`),
        createElement(
          Text,
          {
            style: styles.pageNumber,
            render: ({ pageNumber, totalPages }: { pageNumber: number; totalPages: number }) =>
              `Page ${pageNumber} of ${totalPages}`,
          } as never
        )
      )
    )
  );
}

export async function generateAgreementPDF(
  agreement: Pick<Agreement, 'claim_amount' | 'fee_percent' | 'fee_amount' | 'net_amount'>,
  lead: Pick<Lead, 'owner_name' | 'fl_property_id' | 'confirmed_address'>,
  rep: RepresentativeInfo,
  claimantSsn: string,
  generatedAt: Date = new Date()
): Promise<Buffer> {
  return renderToBuffer(buildAgreementDocument(agreement, lead, rep, claimantSsn, generatedAt));
}
