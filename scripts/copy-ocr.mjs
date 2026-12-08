// Copies the on-device text recognition engine into public/ocr so the app serves
// it from its own address; nothing is fetched from a third party at run time.
import { cpSync, mkdirSync } from 'node:fs';

const out = 'public/ocr';
mkdirSync(out, { recursive: true });
cpSync('node_modules/tesseract.js/dist/worker.min.js', `${out}/worker.min.js`);
for (const v of ['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm'])
  for (const ext of ['.wasm.js', '.wasm']) cpSync(`node_modules/tesseract.js-core/${v}${ext}`, `${out}/${v}${ext}`);
cpSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', `${out}/eng.traineddata.gz`);
