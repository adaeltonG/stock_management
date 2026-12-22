import fs from "node:fs";
import sharp from "sharp";
import { createWorker, type Worker } from "tesseract.js";
import { config } from "../config.js";

/**
 * Local OCR with Tesseract (no external API).
 * The English language model is downloaded once on first use and cached in TESSDATA_DIR.
 */
let workerPromise: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    fs.mkdirSync(config.tessdataDir, { recursive: true });
    workerPromise = createWorker("eng", 1, { cachePath: config.tessdataDir }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/**
 * Clean up a phone photo so Tesseract reads it better.
 * "flat" also evens out shadows and creases (divides by a blurred copy of the page), which
 * often rescues faint or shaded parts such as the totals box, at some cost to sharp text.
 */
async function preprocess(input: Buffer, mode: OcrMode): Promise<Buffer> {
  const gray = sharp(input)
    .rotate() // respect EXIF orientation from phones/iPads
    .resize({ width: 2200, withoutEnlargement: false, fit: "inside" })
    .grayscale();
  if (mode === "standard") return gray.normalize().sharpen().png().toBuffer();
  const page = await gray.png().toBuffer();
  const shade = await sharp(page).blur(25).negate().png().toBuffer();
  return sharp(page).composite([{ input: shade, blend: "colour-dodge" }]).normalize().sharpen().png().toBuffer();
}

export type OcrMode = "standard" | "flat";

/** Where the readable text sits, as fractions of the photo (0-1). */
export type TextArea = { left: number; top: number; width: number; height: number };

export async function recognizeText(
  image: Buffer,
  mode: OcrMode = "standard",
): Promise<{ text: string; confidence: number; textArea: TextArea | null }> {
  // Run one recognition at a time on the shared worker.
  const job = queue.then(async () => {
    const worker = await getWorker();
    const prepared = await preprocess(image, mode);
    const { width = 1, height = 1 } = await sharp(prepared).metadata();
    const { data } = await worker.recognize(prepared, {}, { text: true, blocks: true });
    // Bounding box of the words read with some confidence (ignores specks and table edges).
    const words = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
    const good = words.filter((w) => w.confidence >= 60 && /[A-Za-z0-9]{2}/.test(w.text));
    let textArea: TextArea | null = null;
    if (good.length >= 8) {
      const x0 = Math.min(...good.map((w) => w.bbox.x0));
      const y0 = Math.min(...good.map((w) => w.bbox.y0));
      const x1 = Math.max(...good.map((w) => w.bbox.x1));
      const y1 = Math.max(...good.map((w) => w.bbox.y1));
      textArea = { left: x0 / width, top: y0 / height, width: (x1 - x0) / width, height: (y1 - y0) / height };
    }
    return { text: data.text, confidence: data.confidence, textArea };
  });
  queue = job.catch(() => undefined);
  return job;
}

/**
 * The part of the photo with the text, plus a margin, when it is small enough that zooming in
 * helps (an invoice photographed from far away). Null when the text already fills the photo.
 */
export async function cropToText(image: Buffer, area: TextArea | null): Promise<Buffer | null> {
  if (!area || area.width * area.height > 0.45) return null;
  const { width = 0, height = 0 } = await sharp(image).metadata();
  const m = 0.04;
  const left = Math.max(0, Math.floor((area.left - m) * width));
  const top = Math.max(0, Math.floor((area.top - m) * height));
  const right = Math.min(width, Math.ceil((area.left + area.width + m) * width));
  const bottom = Math.min(height, Math.ceil((area.top + area.height + m) * height));
  if (right - left < 200 || bottom - top < 200) return null;
  return sharp(image).extract({ left, top, width: right - left, height: bottom - top }).toBuffer();
}
