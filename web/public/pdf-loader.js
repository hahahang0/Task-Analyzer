(() => {
  const ready = import('/vendor/pdfjs/pdf.mjs').then((pdfjsLib) => {
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('/vendor/pdfjs/pdf.worker.mjs', location.href).href;
    window.pdfjsLib = pdfjsLib;
    return pdfjsLib;
  });
  window.pdfjsReady = ready;
  ready.catch((error) => console.error('PDF reader failed to load:', error));
})();
