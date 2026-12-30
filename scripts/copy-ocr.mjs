/* Copy tesseract.js OCR assets into public/ocr/ so receipt reading
   is served from our own origin — no CDN (the user's phone network
   could not reach jsDelivr/unpkg/cdnjs). Runs automatically before
   `next build` / `next dev` via prebuild/predev in package.json.
   The copied files are generated, not committed (see .gitignore):
   binary assets cannot go through the text-only GitHub push, but
   Vercel installs node_modules and runs this script at build time.
   Only the LSTM core variants are copied (createWorker uses OEM 1);
   the phone downloads just one of simd / non-simd (~1.5 MB gzipped)
   plus eng+ben data (~4.3 MB) the first time, then the service
   worker keeps them cached. Nothing here is in the app bundle. */
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "ocr");
mkdirSync(out, { recursive: true });

const files = [
  ["node_modules/tesseract.js/dist/tesseract.min.js", "tesseract.min.js"],
  ["node_modules/tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
    "tesseract-core-simd-lstm.wasm.js"],
  ["node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js",
    "tesseract-core-lstm.wasm.js"],
  ["node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
    "eng.traineddata.gz"],
  ["node_modules/@tesseract.js-data/ben/4.0.0_best_int/ben.traineddata.gz",
    "ben.traineddata.gz"],
];

for (const [src, name] of files) {
  const from = join(root, src);
  if (!existsSync(from)) {
    console.error(`copy-ocr: missing ${src} — run npm install first`);
    process.exit(1);
  }
  copyFileSync(from, join(out, name));
}
console.log(`copy-ocr: ${files.length} OCR files -> public/ocr/`);
