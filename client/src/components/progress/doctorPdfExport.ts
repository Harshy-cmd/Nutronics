import {
  evaluateConcerningCheckIn,
  formatGlucoseDisplay,
  formatWeightDisplay,
  type GlucoseUnit,
  type ProgressEntry,
  type ProgressGoals,
  type ProgressSummary,
  type WeightUnit,
} from "./types";

export interface SelectedPhotoForPdf {
  photoDate: string;
  category: string;
  note: string;
  jpegBytes: Uint8Array;
  width: number;
  height: number;
}

function escapePdfText(input: string): string {
  // Strip non-Latin1 characters cleanly to keep standard Type1 Helvetica valid
  const ascii = input.replace(/[^\x20-\x7E]/g, "-");
  return ascii
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapLine(text: string, maxChars = 84): string[] {
  if (text.length <= maxChars) return [text];
  const words = text.split(/\s+/);
  const out: string[] = [];
  let current = "";
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current += ` ${w}`;
    } else {
      out.push(current);
      current = w;
    }
  }
  if (current) out.push(current);
  return out;
}

export function extractJpegDimensions(bytes: Uint8Array): {
  width: number;
  height: number;
} {
  // Scan JPEG SOF markers (0xC0..0xC3) for width & height
  let i = 2;
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xc3) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      if (width > 0 && height > 0) return { width, height };
    }
    const len = (bytes[i + 2] << 8) | bytes[i + 3];
    if (len < 2) break;
    i += 2 + len;
  }
  return { width: 800, height: 800 };
}

/**
 * Generates a multi-page A4 PDF summary of patient progress for their doctor,
 * including date range, averages, trends, flagged readings, notes, and optional photos.
 */
export function buildProgressDoctorPdf(params: {
  patientName?: string;
  from: string;
  to: string;
  entries: ProgressEntry[];
  summary: ProgressSummary | null;
  goals: ProgressGoals;
  weightUnit: WeightUnit;
  glucoseUnit: GlucoseUnit;
  includeNotes: boolean;
  photos: SelectedPhotoForPdf[];
  disclaimer: string;
}): Blob {
  const {
    patientName,
    from,
    to,
    entries,
    summary,
    goals,
    weightUnit,
    glucoseUnit,
    includeNotes,
    photos,
    disclaimer,
  } = params;

  const filtered = entries
    .filter((e) => e.date >= from && e.date <= to)
    .sort((a, b) => b.date.localeCompare(a.date));

  interface TextLine {
    text: string;
    bold?: boolean;
    size?: number;
  }

  const lines: TextLine[] = [
    { text: "NUTRONICS - PATIENT PROGRESS SUMMARY FOR CLINICIAN", bold: true, size: 13 },
    {
      text: `${patientName ? `Patient: ${patientName}  |  ` : ""}Period: ${from} to ${to}  |  Entries: ${filtered.length}`,
      size: 9.5,
    },
    { text: "--------------------------------------------------------------------------------", size: 9 },
    { text: "AVERAGES & PERIOD TRENDS", bold: true, size: 11 },
  ];

  const avgs = summary?.averages;
  const deltas = summary?.deltas;
  const fmtDelta = (d: number | null | undefined, unit: string) =>
    d == null ? "" : ` (${d > 0 ? "+" : ""}${d} ${unit} vs prior period)`;

  lines.push({
    text: `Weight: ${formatWeightDisplay(avgs?.weight ?? null, weightUnit)}${fmtDelta(deltas?.weight, "kg")}  |  Target: ${formatWeightDisplay(goals.weightTargetKg, weightUnit)}`,
    size: 9.5,
  });
  lines.push({
    text: `Blood Pressure: ${avgs?.systolic != null && avgs?.diastolic != null ? `${Math.round(avgs.systolic)}/${Math.round(avgs.diastolic)} mmHg` : "-"}  |  Target: <= ${goals.systolicMax}/${goals.diastolicMax} mmHg`,
    size: 9.5,
  });
  lines.push({
    text: `Fasting Glucose: ${formatGlucoseDisplay(avgs?.glucose ?? null, glucoseUnit)}${fmtDelta(deltas?.glucose, "mg/dL")}  |  Target: ${formatGlucoseDisplay(goals.glucoseMin, glucoseUnit)} - ${formatGlucoseDisplay(goals.glucoseMax, glucoseUnit)}`,
    size: 9.5,
  });
  lines.push({
    text: `Water: ${avgs?.water != null ? `${Math.round(avgs.water)} ml/day` : "-"} (goal ${goals.waterTargetMl} ml)  |  Calories: ${avgs?.calories != null ? `${Math.round(avgs.calories)} kcal/day` : "-"} (goal ${goals.caloriesTarget} kcal)`,
    size: 9.5,
  });
  lines.push({
    text: `Check-in Streak: ${summary?.streakDays ?? 0} days  |  Avg Adherence: ${avgs?.adherence != null ? `${Math.round(avgs.adherence)}%` : "-"}`,
    size: 9.5,
  });

  if (summary?.insights && summary.insights.length > 0) {
    lines.push({ text: "", size: 6 });
    lines.push({ text: "PATTERNS NOTICED", bold: true, size: 11 });
    for (const ins of summary.insights) {
      for (const wrapped of wrapLine(`- ${ins}`)) {
        lines.push({ text: wrapped, size: 9.5 });
      }
    }
  }

  // Flagged readings (outside personal goals or concerning red flags)
  const flagged: string[] = [];
  for (const e of filtered) {
    const flags: string[] = [];
    if (e.systolic != null && e.diastolic != null) {
      if (e.systolic > goals.systolicMax || e.diastolic > goals.diastolicMax) {
        flags.push(`BP ${e.systolic}/${e.diastolic} mmHg`);
      }
    }
    if (e.glucose != null && (e.glucose < goals.glucoseMin || e.glucose > goals.glucoseMax)) {
      flags.push(`Glucose ${formatGlucoseDisplay(e.glucose, glucoseUnit)}`);
    }
    const safety = evaluateConcerningCheckIn({
      systolic: e.systolic,
      diastolic: e.diastolic,
      glucose: e.glucose,
      symptomChips: e.symptomChips,
      notes: e.notes,
    });
    if (safety.concerning) {
      flags.push("Concerning reading/symptom noted");
    }
    if (flags.length > 0) {
      flagged.push(`${e.date}: ${flags.join(", ")}`);
    }
  }

  lines.push({ text: "", size: 6 });
  lines.push({ text: "FLAGGED READINGS", bold: true, size: 11 });
  if (flagged.length === 0) {
    lines.push({ text: "No readings outside target thresholds in this date range.", size: 9.5 });
  } else {
    for (const f of flagged.slice(0, 20)) {
      for (const wrapped of wrapLine(`* ${f}`)) {
        lines.push({ text: wrapped, size: 9.5 });
      }
    }
  }

  lines.push({ text: "", size: 6 });
  lines.push({ text: "DAILY ENTRIES", bold: true, size: 11 });
  if (filtered.length === 0) {
    lines.push({ text: "No entries logged in this date range.", size: 9.5 });
  } else {
    for (const e of filtered.slice(0, 45)) {
      const parts = [
        e.weight != null ? `Wt ${formatWeightDisplay(e.weight, weightUnit)}` : null,
        e.water != null ? `Water ${e.water}ml` : null,
        e.calories != null ? `Cal ${e.calories}` : null,
        e.systolic != null && e.diastolic != null ? `BP ${e.systolic}/${e.diastolic}` : null,
        e.glucose != null ? `Glu ${formatGlucoseDisplay(e.glucose, glucoseUnit)}` : null,
      ].filter(Boolean);
      const lineStr = `${e.date}: ${parts.join(" | ") || "Check-in logged"}`;
      for (const wrapped of wrapLine(lineStr)) {
        lines.push({ text: wrapped, size: 9 });
      }
      if (includeNotes) {
        const noteText = [
          e.symptomChips.length > 0 ? `Symptoms: ${e.symptomChips.join(", ")}` : "",
          e.notes || "",
        ]
          .filter(Boolean)
          .join(" - ");
        if (noteText) {
          for (const wrapped of wrapLine(`  Note: ${noteText}`)) {
            lines.push({ text: wrapped, size: 8.5 });
          }
        }
      }
    }
  }

  lines.push({ text: "", size: 6 });
  lines.push({ text: disclaimer, size: 8.5 });

  // Paginate text lines across A4 pages (595 x 842 pt)
  const textPages: TextLine[][] = [];
  let current: TextLine[] = [];
  let y = 795;
  for (const l of lines) {
    const step = (l.size ?? 10) + 5;
    if (y - step < 48 && current.length > 0) {
      textPages.push(current);
      current = [];
      y = 795;
    }
    current.push(l);
    y -= step;
  }
  if (current.length > 0) textPages.push(current);

  // Build PDF 1.4 binary
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteLength = 0;

  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    byteLength += b.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  // Reserve: 1=Catalog, 2=Pages, 3=Helvetica, 4=Helvetica-Bold
  let nextId = 5;
  const pageIds: number[] = [];
  const pageObjects: Array<{ id: number; body: Uint8Array }> = [];

  for (const pg of textPages) {
    const streamCmds: string[] = ["BT"];
    let curY = 795;
    for (const l of pg) {
      const font = l.bold ? "/F2" : "/F1";
      const size = l.size ?? 10;
      streamCmds.push(`${font} ${size} Tf`);
      streamCmds.push(`1 0 0 1 42 ${curY} Tm (${escapePdfText(l.text)}) Tj`);
      curY -= size + 5;
    }
    streamCmds.push("ET");
    const streamBytes = encoder.encode(streamCmds.join("\n"));

    const contentId = nextId++;
    const pageId = nextId++;
    pageIds.push(pageId);

    pageObjects.push({
      id: contentId,
      body: encoder.encode(
        `<< /Length ${streamBytes.length} >>\nstream\n${streamCmds.join("\n")}\nendstream`
      ),
    });
    pageObjects.push({
      id: pageId,
      body: encoder.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`
      ),
    });
  }

  for (let idx = 0; idx < photos.length; idx++) {
    const p = photos[idx];
    const imageId = nextId++;
    const contentId = nextId++;
    const pageId = nextId++;
    pageIds.push(pageId);

    const maxW = 511;
    const maxH = 660;
    const scale = Math.min(maxW / Math.max(1, p.width), maxH / Math.max(1, p.height));
    const drawW = Math.round(p.width * scale);
    const drawH = Math.round(p.height * scale);
    const x = Math.round((595 - drawW) / 2);
    const imgY = Math.round(740 - drawH);

    const caption = `Progress Photo (${p.category.toUpperCase()}) - ${p.photoDate}${p.note ? ` - ${p.note}` : ""}`;
    const contentStr = `BT\n/F2 11 Tf\n1 0 0 1 42 785 Tm (${escapePdfText(caption)}) Tj\nET\nq\n${drawW} 0 0 ${drawH} ${x} ${imgY} cm\n/Im${idx} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStr);

    const imgHeader = encoder.encode(
      `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`
    );
    const imgFooter = encoder.encode("\nendstream");
    const imgBody = new Uint8Array(imgHeader.length + p.jpegBytes.length + imgFooter.length);
    imgBody.set(imgHeader, 0);
    imgBody.set(p.jpegBytes, imgHeader.length);
    imgBody.set(imgFooter, imgHeader.length + p.jpegBytes.length);

    pageObjects.push({ id: imageId, body: imgBody });
    pageObjects.push({
      id: contentId,
      body: encoder.encode(
        `<< /Length ${contentBytes.length} >>\nstream\n${contentStr}\nendstream`
      ),
    });
    pageObjects.push({
      id: pageId,
      body: encoder.encode(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im${idx} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`
      ),
    });
  }

  // Write object 1..4
  offsets[1] = byteLength;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets[2] = byteLength;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>\nendobj\n`
  );

  offsets[3] = byteLength;
  pushStr("3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n");

  offsets[4] = byteLength;
  pushStr("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n");

  for (const obj of pageObjects) {
    offsets[obj.id] = byteLength;
    pushStr(`${obj.id} 0 obj\n`);
    pushBytes(obj.body);
    pushStr("\nendobj\n");
  }

  const xrefStart = byteLength;
  const totalObjs = nextId - 1;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let i = 1; i <= totalObjs; i++) {
    pushStr(`${String(offsets[i] || 0).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`);

  return new Blob(chunks as unknown as BlobPart[], { type: "application/pdf" });
}
