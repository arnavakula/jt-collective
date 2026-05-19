import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export type BatchEntry = {
  recipientName: string;
  templateName: string;
  pdfBytes: Buffer;
};

export async function generateBatchPDF(entries: BatchEntry[], batchDate: Date): Promise<Buffer> {
  if (entries.length === 0) {
    throw new Error('Cannot generate batch PDF with no entries');
  }

  // First pass: load each letter PDF and count pages.
  const loaded = await Promise.all(
    entries.map(async (entry) => {
      const doc = await PDFDocument.load(entry.pdfBytes);
      return { entry, doc, pageCount: doc.getPageCount() };
    })
  );

  const out = await PDFDocument.create();
  const helv = await out.embedFont(StandardFonts.Helvetica);
  const helvBold = await out.embedFont(StandardFonts.HelveticaBold);

  // Pre-compute starting page number for each letter (cover sheet may span multiple pages).
  // Assume single-page cover sheet first; if TOC overflows we extend.
  const coverPageCount = Math.max(1, Math.ceil(loaded.length / 30) + (loaded.length > 28 ? 0 : 0));
  let cursor = coverPageCount + 1;
  const startingPages: number[] = [];
  for (const { pageCount } of loaded) {
    startingPages.push(cursor);
    cursor += pageCount;
  }

  // Build cover page(s)
  const dateStr = batchDate.toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
  });
  const PAGE_W = 612;
  const PAGE_H = 792;
  const MARGIN = 54;

  const entriesPerPage = 30;
  const pages = Math.max(1, Math.ceil(loaded.length / entriesPerPage));
  for (let p = 0; p < pages; p++) {
    const page = out.addPage([PAGE_W, PAGE_H]);
    let y = PAGE_H - MARGIN;

    if (p === 0) {
      page.drawText('JT Collective', {
        x: MARGIN, y, size: 18, font: helvBold, color: rgb(0.07, 0.09, 0.16),
      });
      y -= 22;
      page.drawText(`Print Batch — ${dateStr} — ${loaded.length} letter${loaded.length === 1 ? '' : 's'}`, {
        x: MARGIN, y, size: 11, font: helv, color: rgb(0.3, 0.3, 0.3),
      });
      y -= 26;
      page.drawText('Contents', { x: MARGIN, y, size: 12, font: helvBold });
      y -= 16;
    } else {
      page.drawText(`Contents (continued, page ${p + 1})`, {
        x: MARGIN, y, size: 12, font: helvBold,
      });
      y -= 16;
    }

    const startIdx = p * entriesPerPage;
    const endIdx = Math.min(loaded.length, startIdx + entriesPerPage);
    for (let i = startIdx; i < endIdx; i++) {
      const { entry } = loaded[i]!;
      const startPage = startingPages[i]!;
      const left = `${i + 1}. ${entry.recipientName} — ${entry.templateName}`;
      const right = `p. ${startPage}`;
      page.drawText(left.slice(0, 80), { x: MARGIN, y, size: 10, font: helv });
      const rightWidth = helv.widthOfTextAtSize(right, 10);
      page.drawText(right, { x: PAGE_W - MARGIN - rightWidth, y, size: 10, font: helv });
      y -= 14;
    }
  }

  // Append each letter's pages
  for (const { doc } of loaded) {
    const copied = await out.copyPages(doc, doc.getPageIndices());
    for (const p of copied) out.addPage(p);
  }

  const bytes = await out.save();
  return Buffer.from(bytes);
}
