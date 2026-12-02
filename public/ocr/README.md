# On-device OCR assets

- Tesseract.js v7.0.0 and Tesseract.js-core v7.0.0, Apache-2.0. The three included WebAssembly builds cover browsers with relaxed SIMD, SIMD, and neither. Their WebAssembly bytes are embedded in the `.wasm.js` files.
- Vietnamese and English 4.0.0 LSTM models, Apache-2.0, sourced from the pinned `@tesseract.js-data/vie@1.0.0` and `@tesseract.js-data/eng@1.0.0` packages under `4.0.0_best_int`.
- The worker, engine and models load from this application. Receipt photos are processed by the worker on the device.
