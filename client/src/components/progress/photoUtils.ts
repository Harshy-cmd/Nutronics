export const MAX_PROGRESS_PHOTO_BYTES = 15 * 1024 * 1024;
const ALLOWED_PHOTO_EXT = /\.(jpe?g|png|heic|heif)$/i;

export function validateProgressPhotoClient(file: File): string | null {
  if (!ALLOWED_PHOTO_EXT.test(file.name) && !file.type.startsWith("image/")) {
    return "Wrong file type. Please choose a JPG, PNG, or HEIC photo.";
  }
  if (
    file.type &&
    !["image/jpeg", "image/jpg", "image/png", "image/heic", "image/heif"].includes(
      file.type.toLowerCase()
    ) &&
    !ALLOWED_PHOTO_EXT.test(file.name)
  ) {
    return "Unsupported image format. Please choose JPG, PNG, or HEIC.";
  }
  if (file.size === 0) {
    return "This photo file is empty.";
  }
  if (file.size > MAX_PROGRESS_PHOTO_BYTES) {
    return "Photo is too large (over 15 MB). Please choose a smaller image.";
  }
  return null;
}

export function isHeicFile(file: File): boolean {
  return (
    /\.(heic|heif)$/i.test(file.name) ||
    ["image/heic", "image/heif"].includes((file.type || "").toLowerCase())
  );
}

/**
 * Resizes JPG/PNG photos on a client canvas to max 1600px longest side and re-encodes as JPEG,
 * stripping all EXIF / GPS location metadata before upload.
 * For HEIC files in browsers that cannot decode HEIC on canvas, passes the validated file through
 * for server-side heic-convert + EXIF stripping.
 */
export async function preparePhotoForUpload(file: File): Promise<{
  uploadBlob: Blob;
  uploadFilename: string;
  previewUrl: string | null;
}> {
  if (isHeicFile(file)) {
    // Try browser canvas decode if supported (e.g. Safari); otherwise let server convert HEIC -> JPEG
    try {
      const objUrl = URL.createObjectURL(file);
      const img = await loadImage(objUrl);
      URL.revokeObjectURL(objUrl);
      const jpegBlob = await resizeCanvasToJpeg(img, 1600, 0.85);
      return {
        uploadBlob: jpegBlob,
        uploadFilename: file.name.replace(/\.(heic|heif)$/i, ".jpg"),
        previewUrl: URL.createObjectURL(jpegBlob),
      };
    } catch {
      return {
        uploadBlob: file,
        uploadFilename: file.name,
        previewUrl: null,
      };
    }
  }

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objUrl);
    const jpegBlob = await resizeCanvasToJpeg(img, 1600, 0.85);
    URL.revokeObjectURL(objUrl);
    const outName = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    return {
      uploadBlob: jpegBlob,
      uploadFilename: outName,
      previewUrl: URL.createObjectURL(jpegBlob),
    };
  } catch {
    return {
      uploadBlob: file,
      uploadFilename: file.name,
      previewUrl: objUrl,
    };
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Cannot decode image"));
    img.src = src;
  });
}

function resizeCanvasToJpeg(
  img: HTMLImageElement,
  maxSide: number,
  quality: number
): Promise<Blob> {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 800) * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D unavailable");
  ctx.drawImage(img, 0, 0, w, h);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("JPEG encode failed"))),
      "image/jpeg",
      quality
    );
  });
}
