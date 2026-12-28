// Reads barcodes from the camera's pictures, on the device: no picture is ever sent anywhere.

/** Reads the barcode in front of the camera now, or null. */
export type FrameReader = (video: HTMLVideoElement) => Promise<string | null>;

// The browser's own reader (Chrome on Android), missing from TypeScript's DOM types.
type NativeDetector = { detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type NativeDetectorClass = { new (options: { formats: string[] }): NativeDetector; getSupportedFormats(): Promise<string[]> };

const NATIVE_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128"];
const LONGEST_SIDE = 1280;

async function nativeReader(): Promise<FrameReader | null> {
  const Detector = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (!Detector) return null;
  try {
    const supported = await Detector.getSupportedFormats();
    if (!supported.includes("ean_13")) return null;
    const detector = new Detector({ formats: NATIVE_FORMATS.filter((f) => supported.includes(f)) });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

/** For browsers without one (Safari on iPhone): ZXing, compiled to WebAssembly and served by us, not by a CDN. */
async function zxingReader(): Promise<FrameReader> {
  const { prepareZXingModule, readBarcodes } = await import("zxing-wasm/reader");
  const wasm = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).href;
  await prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? wasm : prefix + path) }, fireImmediately: true });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  return async (video) => {
    if (!context || !video.videoWidth) return null;
    const scale = Math.min(1, LONGEST_SIDE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const found = await readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height),
      { formats: ["EAN13", "EAN8", "UPCA", "UPCE", "Code128"], tryHarder: true, maxNumberOfSymbols: 1 });
    return found.find((r) => r.isValid)?.text ?? null;
  };
}

let reader: Promise<FrameReader> | null = null;

/** The reader of this browser, prepared once: call it ahead of time so the first scan does not wait for it. */
export function barcodeReader(): Promise<FrameReader> {
  reader ??= nativeReader().then((native) => native ?? zxingReader()).catch((e) => {
    reader = null; // the network failed: try again next time
    throw e;
  });
  return reader;
}
