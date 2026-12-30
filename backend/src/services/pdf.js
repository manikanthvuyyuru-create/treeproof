import PDFDocument from "pdfkit";

// Generates a clean PDF report buffer from a title, metadata object and row array.
export function buildPdfBuffer(title, meta = {}, rows = []) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 36 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fillColor("#176B3A").fontSize(18).text("TreeProof", { continued: false });
    doc.fillColor("#1F2937").fontSize(13).text(title, { underline: true });
    doc.moveDown(0.4);
    doc.fontSize(9).fillColor("#4B5563").text(`Generated: ${new Date().toISOString()}`);

    doc.moveDown(0.5);
    const metaEntries = Object.entries(meta || {});
    if (metaEntries.length) {
      doc.fillColor("#1F2937").fontSize(10).text("Summary");
      for (const [k, v] of metaEntries) {
        doc.fontSize(9).text(`${k}: ${v ?? "-"}`);
      }
      doc.moveDown(0.6);
    }

    const clean = (v) => {
      if (v === null || v === undefined) return "-";
      if (typeof v === "object") return JSON.stringify(v);
      return String(v);
    };

    const headers = rows.length ? Object.keys(rows[0]).slice(0, 7) : [];
    if (headers.length) {
      doc.fontSize(10).fillColor("#176B3A").text(headers.map(h => `${h}`).join("  |  "));
      doc.moveTo(36, doc.y + 2).lineTo(559, doc.y + 2).strokeColor("#A3D977").stroke();
      doc.moveDown(0.3);
      doc.fontSize(8).fillColor("#1F2937");
      for (const row of rows.slice(0, 500)) {
        const line = headers.map(h => clean(row[h]).slice(0, 40)).join("  |  ");
        if (doc.y > 780) doc.addPage();
        doc.text(line, { width: 520 });
      }
      if (rows.length > 500) {
        doc.moveDown().text(`(Showing first 500 of ${rows.length} rows in PDF. Use CSV for full export.)`);
      }
    } else {
      doc.fontSize(10).text("No records found for this report.");
    }
    doc.end();
  });
}
