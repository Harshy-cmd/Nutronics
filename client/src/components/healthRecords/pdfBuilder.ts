export interface NormalizedCorner {
  x: number; // 0..1 relative to image width
  y: number; // 0..1 relative to image height
}

export type ScanFilterMode = "original" | "contrast" | "bw";

export interface PdfPageInput {
  jpegBytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * Combines one or more JPEG images into a single valid multi-page PDF 1.4 binary.
 * Zero external dependencies; embeds raw DCTDecode (JPEG) streams directly.
 */
export function buildMultiPagePdfFromJpegs(pages: PdfPageInput[]): Blob {
  if (pages.length === 0) {
    throw new Error("At least one page is required to build a PDF.");
  }

  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0]; // object 0 is always free
  let byteLength = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteLength += bytes.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");

  // Object 1: Catalog
  // Object 2: Pages
  // For each page i (0..n-1):
  //   pageObjId = 3 + i * 3
  //   contentObjId = 4 + i * 3
  //   imageObjId = 5 + i * 3
  const pageObjIds = pages.map((_, i) => 3 + i * 3);

  offsets[1] = byteLength;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets[2] = byteLength;
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`
  );

  pages.forEach((page, i) => {
    const pageId = 3 + i * 3;
    const contentId = 4 + i * 3;
    const imageId = 5 + i * 3;

    // Fit within 595 x 842 pt (A4) while preserving page orientation & aspect ratio
    const maxPt = 842;
    const scale = Math.min(maxPt / Math.max(page.width, 1), maxPt / Math.max(page.height, 1), 1);
    const ptW = Math.max(100, Math.round(page.width * scale));
    const ptH = Math.max(100, Math.round(page.height * scale));

    const contentStream = `q\n${ptW} 0 0 ${ptH} 0 0 cm\n/Im${i} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);

    offsets[pageId] = byteLength;
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW} ${ptH}] /Resources << /XObject << /Im${i} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    offsets[contentId] = byteLength;
    pushStr(`${contentId} 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr("\nendstream\nendobj\n");

    offsets[imageId] = byteLength;
    pushStr(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpegBytes.length} >>\nstream\n`
    );
    pushBytes(page.jpegBytes);
    pushStr("\nendstream\nendobj\n");
  });

  const xrefStart = byteLength;
  const totalObjects = 2 + pages.length * 3;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjects; id++) {
    const off = String(offsets[id] || 0).padStart(10, "0");
    pushStr(`${off} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`
  );

  return new Blob(chunks as unknown as BlobPart[], { type: "application/pdf" });
}

/**
 * Applies rotation, bounding-box crop from the 4 corner handles, and contrast / B&W scan cleanup
 * on a canvas, returning a JPEG Blob + dimensions.
 */
export async function renderCleanedScanPage(params: {
  imageSrc: string;
  corners: [NormalizedCorner, NormalizedCorner, NormalizedCorner, NormalizedCorner];
  rotation: number;
  filter: ScanFilterMode;
}): Promise<{ dataUrl: string; jpegBytes: Uint8Array; width: number; height: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not load page image"));
    el.src = params.imageSrc;
  });

  // 1. Draw rotated source image first
  const rot = ((params.rotation % 360) + 360) % 360;
  const swapDims = rot === 90 || rot === 270;
  const rotW = swapDims ? img.naturalHeight : img.naturalWidth;
  const rotH = swapDims ? img.naturalWidth : img.naturalHeight;

  const rotCanvas = document.createElement("canvas");
  rotCanvas.width = rotW;
  rotCanvas.height = rotH;
  const rotCtx = rotCanvas.getContext("2d");
  if (!rotCtx) throw new Error("Canvas 2D context unavailable");

  rotCtx.translate(rotW / 2, rotH / 2);
  rotCtx.rotate((rot * Math.PI) / 180);
  rotCtx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  // 2. Compute crop rectangle from the 4 corner handles
  const xs = params.corners.map((c) => c.x);
  const ys = params.corners.map((c) => c.y);
  const minX = Math.max(0, Math.min(...xs));
  const maxX = Math.min(1, Math.max(...xs));
  const minY = Math.max(0, Math.min(...ys));
  const maxY = Math.min(1, Math.max(...ys));

  const sx = Math.floor(minX * rotW);
  const sy = Math.floor(minY * rotH);
  const sw = Math.max(40, Math.floor((maxX - minX) * rotW));
  const sh = Math.max(40, Math.floor((maxY - minY) * rotH));

  // Scale down very large camera images to max 1600px on longest side for fast PDF upload
  const maxSide = 1600;
  const outScale = Math.min(1, maxSide / Math.max(sw, sh));
  const outW = Math.max(40, Math.round(sw * outScale));
  const outH = Math.max(40, Math.round(sh * outScale));

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext("2d");
  if (!outCtx) throw new Error("Canvas 2D context unavailable");

  outCtx.drawImage(rotCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

  // 3. Apply auto-contrast or B&W scan filter
  if (params.filter !== "original") {
    const imgData = outCtx.getImageData(0, 0, outW, outH);
    const data = imgData.data;

    if (params.filter === "contrast") {
      // Stretch contrast & lift paper background slightly to reduce shadows
      for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const val = (data[i + c] - 128) * 1.28 + 140;
          data[i + c] = Math.max(0, Math.min(255, val));
        }
      }
    } else if (params.filter === "bw") {
      // Crisp black-and-white document scan mode
      for (let i = 0; i < data.length; i += 4) {
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        const boosted = (lum - 128) * 1.65 + 142;
        const clamped = boosted > 145 ? 255 : boosted < 75 ? 20 : Math.max(0, Math.min(255, boosted));
        data[i] = clamped;
        data[i + 1] = clamped;
        data[i + 2] = clamped;
      }
    }
    outCtx.putImageData(imgData, 0, 0);
  }

  const dataUrl = outCanvas.toDataURL("image/jpeg", 0.85);
  const blob = await new Promise<Blob>((resolve, reject) => {
    outCanvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode JPEG page"))),
      "image/jpeg",
      0.85
    );
  });
  const jpegBytes = new Uint8Array(await blob.arrayBuffer());
  return { dataUrl, jpegBytes, width: outW, height: outH };
}
