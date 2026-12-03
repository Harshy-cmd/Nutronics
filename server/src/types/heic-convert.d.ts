declare module "heic-convert" {
  interface HeicConvertOptions {
    buffer: Buffer | Uint8Array;
    format: "JPEG" | "PNG";
    quality?: number;
  }
  const convert: (options: HeicConvertOptions) => Promise<Buffer>;
  export default convert;
}
