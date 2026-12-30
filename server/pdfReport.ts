import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { LOGO_DISK_PATH, REPORTS_DIR, ensureStorageDirectories, resolveSafePath } from './config.ts';
import { sha256Buffer } from './security.ts';

export interface PdfReportInput {
  reportId: string;
  evidenceId: string;
  title: string;
  caseReference: string;
  originalFilename: string;
  category: string;
  formatLabel: string;
  detectedMime: string;
  fileSizeBytes: number;
  registeredAt: string;
  ownerName: string;
  ownerEmail: string;
  verifierName: string;
  verifierEmail: string;
  referenceSha256: string;
  computedSha256: string;
  submittedFilename: string;
  submittedSizeBytes: number;
  result: 'MATCH' | 'MISMATCH';
  verifiedAt: string;
  explanation: string;
  metadataFields: Array<{ label: string; value: string }>;
  missingFields: string[];
  custodyEvents: Array<{
    sequenceNumber: number;
    eventId: string;
    action: string;
    actorName: string;
    actorRole: string;
    occurredAt: string;
    eventHash: string;
  }>;
  generatedAt: string;
}

export async function generateVerificationPdf(
  input: PdfReportInput,
): Promise<{ storageKey: string; fileSizeBytes: number; reportSha256: string }> {
  ensureStorageDirectories();

  const pdfBuffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 44,
      info: {
        Title: `EVIDENCE GUARD Verification Report — ${input.reportId}`,
        Author: 'EVIDENCE GUARD / Team TMM',
        Subject: `Digital Evidence Verification for ${input.evidenceId}`,
        Keywords: 'digital forensics, sha-256, evidence guard, chain of custody',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 88;
    const leftX = 44;

    // Header band
    doc.rect(0, 0, pageWidth, 94).fill('#0A0F0C');
    doc.rect(0, 92, pageWidth, 2).fill('#22E574');

    if (fs.existsSync(LOGO_DISK_PATH)) {
      try {
        doc.image(LOGO_DISK_PATH, leftX, 16, { width: 62, height: 62, fit: [62, 62] });
      } catch {
        // skip logo if unreadable
      }
    }

    doc
      .fillColor('#F4FAF6')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text('EVIDENCE GUARD', leftX + 76, 22);
    doc
      .fillColor('#22E574')
      .font('Helvetica')
      .fontSize(9.5)
      .text('Digital Evidence Authenticity Verification Framework  |  Team TMM', leftX + 76, 45);
    doc
      .fillColor('#94A39B')
      .font('Helvetica')
      .fontSize(8.5)
      .text('Zaroorat Se Zidd Tak.', leftX + 76, 60);

    doc
      .fillColor('#E6EDE8')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text('REPORT ID', pageWidth - 190, 26, { width: 146, align: 'right' });
    doc
      .fillColor('#22E574')
      .font('Courier-Bold')
      .fontSize(9.5)
      .text(input.reportId, pageWidth - 190, 40, { width: 146, align: 'right' });
    doc
      .fillColor('#94A39B')
      .font('Helvetica')
      .fontSize(7.5)
      .text(new Date(input.generatedAt).toUTCString(), pageWidth - 220, 56, {
        width: 176,
        align: 'right',
      });

    let y = 114;

    // Report Title
    doc
      .fillColor('#0F1712')
      .font('Helvetica-Bold')
      .fontSize(14)
      .text('Cryptographic Evidence Verification Report', leftX, y);
    y += 24;

    // Verdict banner
    const isMatch = input.result === 'MATCH';
    const bannerFill = isMatch ? '#ECFDF5' : '#FFF1F2';
    const bannerStroke = isMatch ? '#16A34A' : '#E11D48';
    const verdictColor = isMatch ? '#15803D' : '#BE123C';

    doc
      .roundedRect(leftX, y, contentWidth, 56, 4)
      .fillAndStroke(bannerFill, bannerStroke);

    doc
      .fillColor(verdictColor)
      .font('Helvetica-Bold')
      .fontSize(15)
      .text(`VERIFICATION RESULT: ${input.result}`, leftX + 14, y + 10);

    doc
      .fillColor('#1F2937')
      .font('Helvetica')
      .fontSize(8.5)
      .text(
        isMatch
          ? 'The SHA-256 digital fingerprint of the submitted file is identical to the protected reference fingerprint.'
          : 'The SHA-256 digital fingerprint of the submitted file differs from the protected reference fingerprint.',
        leftX + 14,
        y + 32,
        { width: contentWidth - 28 },
      );

    y += 72;

    const sectionTitle = (title: string) => {
      if (y > 700) {
        doc.addPage();
        y = 48;
      }
      doc
        .fillColor('#0F1712')
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(title.toUpperCase(), leftX, y);
      y += 14;
      doc.moveTo(leftX, y).lineTo(leftX + contentWidth, y).strokeColor('#CBD5E1').lineWidth(0.75).stroke();
      y += 9;
    };

    const kvRow = (label: string, value: string, mono = false) => {
      if (y > 740) {
        doc.addPage();
        y = 48;
      }
      doc
        .fillColor('#475569')
        .font('Helvetica-Bold')
        .fontSize(8)
        .text(label, leftX, y, { width: 150 });
      doc
        .fillColor('#0F172A')
        .font(mono ? 'Courier' : 'Helvetica')
        .fontSize(mono ? 7.8 : 8.5)
        .text(value || '—', leftX + 156, y, { width: contentWidth - 156 });
      const textHeight = doc.heightOfString(value || '—', {
        width: contentWidth - 156,
      });
      y += Math.max(14, textHeight + 5);
    };

    // Evidence Identity
    sectionTitle('1. Evidence Footprint & Identity');
    kvRow('Evidence ID', input.evidenceId, true);
    kvRow('Evidence Title', input.title);
    kvRow('Case Reference', input.caseReference || 'Not specified');
    kvRow('Original Filename', input.originalFilename);
    kvRow('Category & Format', `${input.category.toUpperCase()} — ${input.formatLabel} (${input.detectedMime})`);
    kvRow('Original File Size', `${input.fileSizeBytes.toLocaleString('en-US')} bytes`);
    kvRow('Registered At (UTC)', new Date(input.registeredAt).toISOString());
    kvRow('Registered By', `${input.ownerName} (${input.ownerEmail})`);
    y += 6;

    // SHA-256 Comparison
    sectionTitle('2. SHA-256 Digital Fingerprint Comparison');
    kvRow('Verification Timestamp', new Date(input.verifiedAt).toISOString());
    kvRow('Verified By', `${input.verifierName} (${input.verifierEmail})`);
    kvRow('Submitted Filename', input.submittedFilename);
    kvRow('Submitted File Size', `${input.submittedSizeBytes.toLocaleString('en-US')} bytes`);
    kvRow('Reference SHA-256', input.referenceSha256, true);
    kvRow('Computed SHA-256', input.computedSha256, true);
    y += 4;
    doc
      .fillColor('#334155')
      .font('Helvetica')
      .fontSize(8.2)
      .text(input.explanation, leftX, y, { width: contentWidth });
    y += doc.heightOfString(input.explanation, { width: contentWidth }) + 12;

    // Metadata Findings
    sectionTitle('3. Recorded Metadata Findings');
    if (input.metadataFields.length === 0) {
      doc.fillColor('#64748B').font('Helvetica-Oblique').fontSize(8.5).text('No embedded metadata fields were recorded.', leftX, y);
      y += 18;
    } else {
      for (const field of input.metadataFields.slice(0, 14)) {
        kvRow(field.label, field.value);
      }
    }
    if (input.missingFields.length > 0) {
      doc
        .fillColor('#92400E')
        .font('Helvetica')
        .fontSize(7.8)
        .text(`Absent / Missing Indicators: ${input.missingFields.slice(0, 6).join('; ')}`, leftX, y, {
          width: contentWidth,
        });
      y += doc.heightOfString(`Absent / Missing Indicators: ${input.missingFields.slice(0, 6).join('; ')}`, {
        width: contentWidth,
      }) + 10;
    }

    // Chain of Custody Snapshot
    sectionTitle('4. Chain of Custody History (Tamper-Evident Hash Chain)');
    if (input.custodyEvents.length === 0) {
      doc.fillColor('#64748B').font('Helvetica-Oblique').fontSize(8.5).text('No custody events recorded.', leftX, y);
      y += 18;
    } else {
      for (const ev of input.custodyEvents.slice(-12)) {
        if (y > 725) {
          doc.addPage();
          y = 48;
        }
        doc
          .fillColor('#0F172A')
          .font('Helvetica-Bold')
          .fontSize(7.8)
          .text(`#${ev.sequenceNumber}  ${ev.eventId}  —  ${ev.action}`, leftX, y);
        doc
          .fillColor('#475569')
          .font('Helvetica')
          .fontSize(7.4)
          .text(
            `${ev.actorName} (${ev.actorRole})  ·  ${new Date(ev.occurredAt).toISOString()}`,
            leftX,
            y + 10,
          );
        doc
          .fillColor('#64748B')
          .font('Courier')
          .fontSize(6.8)
          .text(`Hash: ${ev.eventHash}`, leftX, y + 20);
        y += 33;
      }
    }

    // Technical Notice & Scope
    if (y > 685) {
      doc.addPage();
      y = 48;
    }
    y += 8;
    doc.rect(leftX, y, contentWidth, 64).fillAndStroke('#F8FAFC', '#CBD5E1');
    doc
      .fillColor('#0F172A')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text('Technical Scope & Evidentiary Notice', leftX + 10, y + 8);
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(7.2)
      .text(
        'A MATCH verdict establishes that the byte content of the submitted file is identical to the protected SHA-256 reference fingerprint recorded at registration. It does not independently establish that the file was authentic prior to registration or that its origin was trustworthy. Audit logs use SHA-256 hash chaining for tamper-evident verification within this database; independent external timestamping/anchoring is required for third-party immutability. This report is generated by EVIDENCE GUARD (Team TMM) as a technical record and does not by itself constitute legal certification.',
        leftX + 10,
        y + 20,
        { width: contentWidth - 20 },
      );

    // Footer
    const footerY = doc.page.height - 34;
    doc
      .fillColor('#64748B')
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        `EVIDENCE GUARD · Team TMM · Report ${input.reportId} · Generated ${new Date(input.generatedAt).toISOString()}`,
        leftX,
        footerY,
        { width: contentWidth, align: 'center' },
      );

    doc.end();
  });

  const storageKey = `${input.reportId}.pdf`;
  const targetPath = resolveSafePath(REPORTS_DIR, storageKey);
  fs.writeFileSync(targetPath, pdfBuffer, { mode: 0o600 });

  return {
    storageKey,
    fileSizeBytes: pdfBuffer.length,
    reportSha256: sha256Buffer(pdfBuffer),
  };
}
