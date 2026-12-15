pdfjs-dist 6.5.438, the **legacy** build (it carries polyfills for older Safari
and Chrome), from the npm package. `pdf.min.mjs` and `pdf.worker.min.mjs` are
renamed to `.js` so every host serves them as JavaScript.

`wasm/`, `standard_fonts/`, `cmaps/` and `iccs/` are copied unchanged. setup.html
passes their URLs to `getDocument`; without `wasm/`, scanned PDFs (JBIG2,
JPEG 2000) render with their pictures missing. The QuickJS scripting files
are left out on purpose: PDF scripting stays off.
