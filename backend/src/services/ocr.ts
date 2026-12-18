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

/** Clean up a phone photo so Tesseract reads it better. */
async function preprocess(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate() // respect EXIF orientation from phones/iPads
    .resize({ width: 2200, withoutEnlargement: false, fit: "inside" })
    .grayscale()
    .normalize()
    .sharpen()
    .png()
    .toBuffer();
}

export async function recognizeText(image: Buffer): Promise<{ text: string; confidence: number }> {
  // Run one recognition at a time on the shared worker.
  const job = queue.then(async () => {
    const worker = await getWorker();
    const prepared = await preprocess(image);
    const { data } = await worker.recognize(prepared);
    return { text: data.text, confidence: data.confidence };
  });
  queue = job.catch(() => undefined);
  return job;
}
