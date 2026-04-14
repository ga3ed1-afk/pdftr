// ── PDFJS SETUP ──────────────────────────────────────────────────
var pdfjsLib = window.pdfjsLib;
if (!pdfjsLib) {
  console.error('pdfjsLib not found. Available globals:', Object.keys(window).filter(k => k.toLowerCase().includes('pdf')));
  alert('فشل تحميل مكتبة PDF. تحقق من الاتصال بالإنترنت.');
}
pdfjsLib.GlobalWorkerOptions.workerSrc =
  'https://unpkg.com/pdfjs-dist@2.16.105/build/pdf.worker.min.js';

// ── API KEY & MODEL ──────────────────────────────────────────────────────
function getApiKey() { return localStorage.getItem('gemini_api_key') || ''; }
function getApiModel() { return localStorage.getItem('gemini_api_model') || 'gemini-2.0-flash'; }
function openSettings() { document.getElementById('settings-modal').classList.add('open'); }

// ── STATE ────────────────────────────────────────────────────────
var pdfDoc = null, pageNum = 1, globalZoom = 1.0;
var isRendering = false, currentText = '', currentTextSize = 16;
var uploadedImage = null;
var originalLayout = [];
var autoFormatMode = 0; // 0: Flow, 1: Absolute, 2: Article

// ── ELEMENTS ─────────────────────────────────────────────────────
var el = {
  uploadTrigger: document.getElementById('btn-upload-trigger'),
  fileUpload:    document.getElementById('file-upload'),
  prevBtn:       document.getElementById('prev-page'),
  nextBtn:       document.getElementById('next-page'),
  pageNum:       document.getElementById('page-num'),
  pageCount:     document.getElementById('page-count'),
  zoomIn:        document.getElementById('zoom-in'),
  zoomOut:       document.getElementById('zoom-out'),
  zoomLevel:     document.getElementById('zoom-level'),
  canvas:        document.getElementById('pdf-canvas'),
  textLayer:     document.getElementById('text-layer'),
  pdfContainer:  document.getElementById('pdf-container'),
  loadingInd:    document.getElementById('loading-indicator'),
  loadingText:   document.getElementById('loading-text'),
  btnTranslate:  document.getElementById('btn-translate-page'),
  btnPrint:      document.getElementById('btn-print'),
  resultContent: document.getElementById('result-content'),
  resultLoadInd: document.getElementById('result-loading-indicator'),
  resultLoadTxt: document.getElementById('result-loading-text'),
  exportMenuBtn: document.getElementById('btn-export-menu'),
  exportMenu:    document.getElementById('export-menu'),
  styleBtns:     document.querySelectorAll('.style-btn'),
  pdfScroll:     document.getElementById('pdf-scroll-area'),
  resultScroll:  document.getElementById('result-scroll-area'),
  btnResetStyle: document.getElementById('btn-reset-style'),
};
var ctx = el.canvas.getContext('2d');

// ── HELPERS ──────────────────────────────────────────────────────
function showLoading(t)       { el.loadingText.textContent = t; el.loadingInd.classList.add('visible'); }
function hideLoading()        { el.loadingInd.classList.remove('visible'); }
function showResultLoading(t) { el.resultLoadTxt.textContent = t; el.resultLoadInd.classList.add('visible'); }
function hideResultLoading()  { el.resultLoadInd.classList.remove('visible'); }

// ── MOBILE TABS ──────────────────────────────────────────────────
var tabOrig = document.getElementById('tab-original');
var tabTrans = document.getElementById('tab-translated');
if (tabOrig && tabTrans) {
  tabOrig.addEventListener('click', function() {
    el.pdfScroll.style.display = 'flex'; el.resultScroll.style.display = 'none';
    tabOrig.style.color = '#4f46e5'; tabOrig.style.borderBottomColor = '#4f46e5';
    tabTrans.style.color = '#64748b'; tabTrans.style.borderBottomColor = 'transparent';
  });
  tabTrans.addEventListener('click', function() {
    el.resultScroll.style.display = 'flex'; el.pdfScroll.style.display = 'none';
    tabTrans.style.color = '#4f46e5'; tabTrans.style.borderBottomColor = '#4f46e5';
    tabOrig.style.color = '#64748b'; tabOrig.style.borderBottomColor = 'transparent';
  });
}

// ── FILE UPLOAD ──────────────────────────────────────────────────
el.uploadTrigger.addEventListener('click', function() { el.fileUpload.click(); });

var phUpload = document.getElementById('btn-placeholder-upload');
if (phUpload) phUpload.addEventListener('click', function() { el.fileUpload.click(); });

var phTranslate = document.getElementById('btn-placeholder-translate');
if (phTranslate) phTranslate.addEventListener('click', handleTranslate);

el.fileUpload.addEventListener('change', function(e) {
  var file = e.target.files[0];
  if (!file) return;
  if (file.type === 'application/pdf') {
    showLoading('جاري تحميل الملف...');
    var reader = new FileReader();
    reader.onload = function(ev) {
      var typedArray = new Uint8Array(ev.target.result);
      pdfjsLib.getDocument(typedArray).promise.then(function(doc) {
        pdfDoc = doc; uploadedImage = null;
        el.pageCount.textContent = doc.numPages;
        pageNum = 1;
        el.pdfContainer.classList.remove('hidden');
        var ph = document.getElementById('pdf-placeholder');
        if (ph) ph.classList.add('hidden');
        var phBtn = document.getElementById('btn-placeholder-translate');
        if (phBtn) phBtn.disabled = false;
        renderPage(pageNum);
      }).catch(function(err) {
        console.error(err);
        alert('حدث خطأ أثناء تحميل الملف: ' + err.message);
        hideLoading();
      });
    };
    reader.onerror = function() { alert('فشل قراءة الملف.'); hideLoading(); };
    reader.readAsArrayBuffer(file);
  } else if (file.type.startsWith('image/')) {
    showLoading('جاري تحميل الصورة...');
    var reader = new FileReader();
    reader.onload = function(ev) {
      var img = new Image();
      img.onload = function() {
        pdfDoc = null; uploadedImage = img;
        pageNum = 1; el.pageCount.textContent = 1;
        el.pdfContainer.classList.remove('hidden');
        var ph = document.getElementById('pdf-placeholder');
        if (ph) ph.classList.add('hidden');
        var phBtn = document.getElementById('btn-placeholder-translate');
        if (phBtn) phBtn.disabled = false;
        el.prevBtn.disabled = true; el.nextBtn.disabled = true;
        renderImage(img);
        hideLoading();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  } else {
    alert('يرجى اختيار ملف PDF أو صورة مدعومة.');
  }
});

// ── PAGINATION ───────────────────────────────────────────────────
el.prevBtn.addEventListener('click', function() {
  if (pageNum > 1 && !isRendering) { pageNum--; renderPage(pageNum); }
});
el.nextBtn.addEventListener('click', function() {
  if (pdfDoc && pageNum < pdfDoc.numPages && !isRendering) { pageNum++; renderPage(pageNum); }
});

// ── ZOOM ─────────────────────────────────────────────────────────
el.zoomIn.addEventListener('click', function() {
  if (!isRendering) { globalZoom = Math.min(3, +(globalZoom + 0.1).toFixed(1)); updateZoom(); }
});
el.zoomOut.addEventListener('click', function() {
  if (globalZoom > 0.5 && !isRendering) { globalZoom = Math.max(0.5, +(globalZoom - 0.1).toFixed(1)); updateZoom(); }
});

function updateZoom() {
  if (pdfDoc) {
    renderPage(pageNum).then(updateContentDimensions);
  } else if (uploadedImage) {
    renderImage(uploadedImage);
    updateContentDimensions();
  }
}

function updateContentDimensions() {
  var cd = document.getElementById('dynamic-content');
  if (cd) {
    cd.style.fontSize = (currentTextSize * globalZoom) + 'px';
    cd.style.width = cd.style.minWidth = cd.style.maxWidth = el.canvas.width + 'px';
    cd.style.height = cd.style.minHeight = cd.style.maxHeight = el.canvas.height + 'px';
    cd.style.padding = (40 * globalZoom) + 'px';
  }
  el.zoomLevel.textContent = Math.round(globalZoom * 100) + '%';
}

window.addEventListener('resize', function() {
  if (window.innerWidth > 768) {
    if (el.pdfScroll) el.pdfScroll.style.display = '';
    if (el.resultScroll) el.resultScroll.style.display = '';
  }
});

function renderImage(img) {
  var viewportWidth = img.width * globalZoom;
  var viewportHeight = img.height * globalZoom;
  el.canvas.width = viewportWidth;
  el.canvas.height = viewportHeight;
  el.pdfContainer.style.width  = viewportWidth  + 'px';
  el.pdfContainer.style.height = viewportHeight + 'px';
  el.zoomLevel.textContent = Math.round(globalZoom * 100) + '%';
  el.pageNum.textContent   = 1;
  
  ctx.clearRect(0, 0, el.canvas.width, el.canvas.height);
  ctx.drawImage(img, 0, 0, viewportWidth, viewportHeight);
  el.textLayer.innerHTML = '';
}

// ── RENDER PAGE ──────────────────────────────────────────────────
function renderPage(num) {
  if (!pdfDoc) return Promise.resolve();
  isRendering = true;
  showLoading('جاري عرض الصفحة...');
  return pdfDoc.getPage(num).then(function(page) {
    var viewport = page.getViewport({ scale: globalZoom });
    el.canvas.height = viewport.height;
    el.canvas.width  = viewport.width;
    el.pdfContainer.style.width  = viewport.width  + 'px';
    el.pdfContainer.style.height = viewport.height + 'px';
    el.zoomLevel.textContent = Math.round(globalZoom * 100) + '%';
    el.pageNum.textContent   = num;
    el.prevBtn.disabled = num <= 1;
    el.nextBtn.disabled = num >= pdfDoc.numPages;

    return page.render({ canvasContext: ctx, viewport: viewport }).promise.then(function() {
      return page.getTextContent();
    }).then(function(textContent) {
      el.textLayer.innerHTML = '';
      el.textLayer.style.width  = viewport.width  + 'px';
      el.textLayer.style.height = viewport.height + 'px';
      // v2.x TextLayer API
      var renderTask = pdfjsLib.renderTextLayer({
        textContent: textContent,
        container: el.textLayer,
        viewport: viewport,
        textDivs: []
      });
      return renderTask.promise;
    });
  }).catch(function(e) {
    console.error('renderPage error:', e);
  }).finally(function() {
    isRendering = false;
    hideLoading();
  });
}

// ── EXTRACT TEXT ─────────────────────────────────────────────────
function extractText(num) {
  return pdfDoc.getPage(num).then(function(page) {
    var viewport = page.getViewport({ scale: 1.0 });
    var pageHeight = viewport.height;
    return page.getTextContent().then(function(tc) {
      var blocks = [];
      var currentBlock = null;
      originalLayout = [];
      
      tc.items.sort(function(a,b) {
         if (Math.abs(b.transform[5] - a.transform[5]) > 5) return b.transform[5] - a.transform[5];
         return a.transform[4] - b.transform[4];
      });

      tc.items.forEach(function(item) {
        var str = item.str;
        if (!str.trim()) return;
        var y = item.transform[5];
        var x = item.transform[4];
        var w = item.width;
        var h = Math.abs(item.transform[3]) || Math.abs(item.transform[0]) || 12;
        
        if (!currentBlock) {
           currentBlock = { text: str, x: x, y: y, maxX: x+w, h: h };
        } else {
           var gapY = Math.abs(currentBlock.y - y);
           var gapX = x - currentBlock.maxX;
           if (gapY < 5 && gapX >= -10 && gapX < 30) {
               currentBlock.text += (gapX > 5 ? ' ' : '') + str;
               currentBlock.maxX = Math.max(currentBlock.maxX, x + w);
               currentBlock.h = Math.max(currentBlock.h, h);
           } else {
               blocks.push(currentBlock);
               currentBlock = { text: str, x: x, y: y, maxX: x+w, h: h };
           }
        }
      });
      if (currentBlock) blocks.push(currentBlock);
      
      originalLayout = blocks.map(function(b) {
         return {
            text: b.text,
            x: b.x,
            y: pageHeight - b.y - b.h,
            width: b.maxX - b.x,
            fontSize: b.h
         };
      });
      
      var textForGemini = originalLayout.map(function(l, i) { return i + '| ' + l.text; }).join('\n');
      return textForGemini;
    });
  });
}

// ── GEMINI API (via fetch) ────────────────────────────────────────
function geminiRequest(text, imgBase64) {
  var key = getApiKey();
  var model = getApiModel();
  if (!key) { openSettings(); return Promise.reject(new Error('يرجى إدخال مفتاح Gemini API أولاً.')); }

  var parts = imgBase64
    ? [
        { text: text },
        { inline_data: { mime_type: 'image/jpeg', data: imgBase64.split(',')[1] } }
      ]
    : [{ text: text }];

  var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + key;

  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: parts }] })
  }).then(function(res) {
    if (!res.ok) return res.json().then(function(d) { throw new Error((d.error && d.error.message) || res.statusText); });
    return res.json();
  }).then(function(data) {
    if (!data.candidates || !data.candidates[0]) throw new Error("استجابة فارغة من النموذج.");
    return data.candidates[0].content.parts[0].text;
  });
}

function withRetry(fn, retries, delay) {
  retries = retries || 3; delay = delay || 2000;
  return fn().catch(function(e) {
    var msg = (e.message || '').toLowerCase();
    var isQuotaZero = msg.includes('limit: 0');
    var isRate = msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota exceeded') || msg.includes('rate limit');
    
    if (isQuotaZero) {
      var qZ = new Error('نفدت الحصة المجانية لمفتاح API الخاص بك (أو غير متاحة مجاناً). يرجى إعداد الفوترة في Google AI Studio أو استخدام مفتاح آخر.');
      qZ.isQuotaError = true;
      throw qZ;
    }

    if (isRate && retries > 0) {
      return new Promise(function(r) { setTimeout(r, delay); })
        .then(function() { return withRetry(fn, retries - 1, delay * 2); });
    }
    
    if (isRate) {
      var q = new Error('تجاوزت الحصة المتاحة (Rate Limit). يرجى الانتظار ثم المحاولة مرة أخرى، أو مراجعة حدود مفتاح API.');
      q.isQuotaError = true;
      throw q;
    }
    
    throw e;
  });
}

// ── TRANSLATE ────────────────────────────────────────────────────
el.btnTranslate.addEventListener('click', handleTranslate);

function handleTranslate() {
  if (!pdfDoc && !uploadedImage) { alert('يرجى رفع ملف PDF أو صورة أولاً.'); return; }
  showResultLoading('جاري الترجمة (Gemini)...');

  var extractPromise = pdfDoc ? extractText(pageNum) : Promise.resolve('');

  extractPromise.then(function(text) {
    if (!text.trim() || text.trim().length < 20) {
      showResultLoading('جاري تحليل الصورة/الصفحة...');
      var b64 = el.canvas.toDataURL('image/jpeg', 0.8);
      return withRetry(function() {
        return geminiRequest('Extract the text from this image and translate it to Arabic. Output ONLY the Arabic translation.', b64);
      });
    } else {
      return withRetry(function() {
        return geminiRequest('Translate the following medical/document text to Arabic. Preserve any dots (.......), dashes, numbers, or tabular spacing exactly as provided in each line output:\n\n' + text);
      });
    }
  }).then(function(translated) {
    currentText = translated;
    el.resultContent.innerHTML = formatResult(translated);
    lucide.createIcons();
  }).catch(function(e) {
    var msg = e.isQuotaError ? e.message : 'حدث خطأ: ' + e.message;
    el.resultContent.innerHTML =
      '<div style="margin:2rem auto;padding:1.5rem;background:#fef2f2;border:1px solid #fee2e2;border-radius:.75rem;text-align:center;max-width:400px">' +
      '<p style="color:#dc2626;font-weight:500;margin-bottom:.5rem">' + msg + '</p>' +
      '<button onclick="location.reload()" style="color:#4f46e5;text-decoration:underline;font-size:.875rem">تحديث الصفحة</button></div>';
    lucide.createIcons();
  }).finally(function() { hideResultLoading(); });
}

// ── FORMAT RESULT ─────────────────────────────────────────────────
function formatResult(content) {
  var lines = content.split('\n');
  var html = lines.map(function(l) {
    var txt = l.trim();
    if (!txt) return '';
    var isHead = txt.length > 0 && txt.length < 60 && !/[.؟!:\.]$/.test(txt) && !/\.{3,}/.test(txt);
    return isHead
      ? '<h3 style="font-weight:bold;font-size:1.2em;margin:1em 0 .5em;line-height:inherit">' + txt + '</h3>'
      : '<p style="margin-bottom:.75em;line-height:inherit;white-space:pre-wrap;">' + txt + '</p>';
  }).join('');
  var font = (document.getElementById('font-selector') || {}).value || 'font-amiri';
  var lh   = (document.getElementById('line-height-selector') || {}).value || 'leading-relaxed';
  var w = el.canvas.width || 600, h = el.canvas.height || 800;
  return '<div id="dynamic-content" contenteditable="true"' +
    ' class="translated-page text-right ' + font + ' ' + lh + '"' +
    ' style="width:' + w + 'px;min-width:' + w + 'px;max-width:' + w + 'px;' +
    'height:' + h + 'px;min-height:' + h + 'px;max-height:' + h + 'px;' +
    'padding:' + (40 * globalZoom) + 'px;font-size:' + (currentTextSize * globalZoom) + 'px;' +
    'overflow:hidden;box-sizing:border-box;color:#1e293b;position:relative">' + html + '</div>';
}

// ── PRINT ─────────────────────────────────────────────────────────
if (el.btnPrint) el.btnPrint.addEventListener('click', function() { window.print(); });

// ── EXPORT MENU ───────────────────────────────────────────────────
el.exportMenuBtn.addEventListener('click', function(e) { e.stopPropagation(); el.exportMenu.classList.toggle('open'); });
document.addEventListener('click', function(e) { if (!el.exportMenu.contains(e.target)) el.exportMenu.classList.remove('open'); });
document.querySelectorAll('.export-opt').forEach(function(btn) {
  btn.addEventListener('click', function(e) { handleExport(e.currentTarget.dataset.type); el.exportMenu.classList.remove('open'); });
});

function handleExport(type) {
  var cd = document.getElementById('dynamic-content');
  if (cd) currentText = cd.innerText;
  if (!currentText) { alert('لا يوجد نص للتصدير. قم بالترجمة أولاً.'); return; }
  showResultLoading('جاري التصدير...');
  var filename = 'LinguistPDF_' + Date.now();
  var p;
  if (type === 'txt') {
    p = Promise.resolve().then(function() {
      var blob = new Blob([currentText], { type: 'text/plain;charset=utf-8' });
      saveAs(blob, filename + '.txt');
    });
  } else if (type === 'word') {
    p = Promise.resolve().then(function() { exportToWord(cd, filename); });
  } else if (type === 'pdf') {
    p = exportToPDF(cd, filename);
  } else if (type === 'epub') {
    p = exportToEPUB(cd, filename);
  } else if (type === 'jpg') {
    p = exportToJPG(cd, filename);
  } else { p = Promise.resolve(); }
  p.catch(function(e) { console.error(e); alert('حدث خطأ أثناء التصدير.'); })
   .finally(function() { hideResultLoading(); });
}

function exportToWord(element, filename) {
  var cs = window.getComputedStyle(element);
  var align = element.classList.contains('text-center') ? 'center' : element.classList.contains('text-left') ? 'left' : 'right';
  var html = '<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40" dir="rtl">' +
    '<head><meta charset="utf-8"><style>' +
    'body { font-family: ' + cs.fontFamily + '; font-size: ' + cs.fontSize + '; line-height: ' + cs.lineHeight + '; color: ' + cs.color + '; background-color: ' + (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : '#fff') + '; direction: rtl; text-align: ' + align + '; margin: 0; padding: 20px; } ' +
    'div, p, h1, h2, h3 { margin: 0; padding: 0; direction: rtl; text-align: ' + align + '; }' +
    '</style></head>' +
    '<body dir="rtl">' + element.innerHTML + '</body></html>';
  var blob = new Blob(['\uFEFF', html], { type: 'application/msword' });
  saveAs(blob, filename + '.doc');
}

function exportToPDF(element, filename) {
  var origH = element.style.height;
  var origMin = element.style.minHeight;
  var origMax = element.style.maxHeight;
  var origOv = element.style.overflow;
  
  element.style.height = 'auto';
  element.style.minHeight = 'auto';
  element.style.maxHeight = 'none';
  element.style.overflow = 'visible';

  return html2canvas(element, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false }).then(function(canvas) {
    element.style.height = origH;
    element.style.minHeight = origMin;
    element.style.maxHeight = origMax;
    element.style.overflow = origOv;

    var imgData = canvas.toDataURL('image/jpeg', 1.0);
    var pdf = new window.jspdf.jsPDF({
      orientation: canvas.width > canvas.height ? 'l' : 'p',
      unit: 'px',
      format: [canvas.width, canvas.height]
    });
    pdf.addImage(imgData, 'JPEG', 0, 0, canvas.width, canvas.height);
    pdf.save(filename + '.pdf');
  }).catch(function(err) {
    element.style.height = origH;
    element.style.minHeight = origMin;
    element.style.maxHeight = origMax;
    element.style.overflow = origOv;
    throw err;
  });
}

function exportToEPUB(element, filename) {
  var cs = window.getComputedStyle(element);
  var align = element.classList.contains('text-center') ? 'center' : element.classList.contains('text-left') ? 'left' : 'right';
  var zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip');
  var uuid = (crypto.randomUUID && crypto.randomUUID()) || Date.now().toString();
  zip.folder('META-INF').file('container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
    '<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  var oebps = zip.folder('OEBPS');
  oebps.file('content.opf',
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" unique-identifier="BookId" version="3.0">' +
    '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + filename + '</dc:title>' +
    '<dc:language>ar</dc:language><dc:identifier id="BookId">urn:uuid:' + uuid + '</dc:identifier></metadata>' +
    '<manifest><item id="content" href="content.xhtml" media-type="application/xhtml+xml"/></manifest>' +
    '<spine><itemref idref="content"/></spine></package>');
  oebps.file('content.xhtml',
    '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ar" dir="rtl">' +
    '<head><title>' + filename + '</title><style>'+
    'body { font-family: ' + cs.fontFamily + '; font-size: ' + cs.fontSize + '; line-height: ' + cs.lineHeight + '; color: ' + cs.color + '; background-color: ' + (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : '#fff') + '; direction: rtl; text-align: ' + align + '; margin: 0; padding: 20px; } ' +
    'div, p, h1, h2, h3 { margin: 0; padding: 0; direction: rtl; text-align: ' + align + '; }' +
    '</style></head><body>' +
    element.innerHTML.replace(/<br>/g, '<br/>') + '</body></html>');
  return zip.generateAsync({ type: 'blob', mimeType: 'application/epub+zip' })
    .then(function(blob) { saveAs(blob, filename + '.epub'); });
}

function exportToJPG(element, filename) {
  return html2canvas(element, { scale: 3, useCORS: true, backgroundColor: '#fff' })
    .then(function(canvas) {
      canvas.toBlob(function(blob) { saveAs(blob, filename + '.jpg'); }, 'image/jpeg', 0.95);
    });
}

// ── STYLING CONTROLS ──────────────────────────────────────────────
el.styleBtns.forEach(function(btn) {
  btn.addEventListener('click', function(e) {
    var style = e.currentTarget.dataset.style;
    var cd = document.getElementById('dynamic-content');
    if (!cd) return;
    if (style === 'bold')   cd.classList.toggle('font-bold');
    if (style === 'italic') cd.classList.toggle('italic');
    if (style === 'align-right' || style === 'align-center' || style === 'align-left') {
      var sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
        var cmd = style === 'align-right' ? 'justifyRight' : style === 'align-center' ? 'justifyCenter' : 'justifyLeft';
        document.execCommand(cmd, false, null);
      } else {
        cd.classList.remove('text-left','text-center','text-right');
        cd.classList.add(style === 'align-center' ? 'text-center' : style === 'align-left' ? 'text-left' : 'text-right');
      }
    }
    if (style === 'text-zoom-in')  { currentTextSize += 2; cd.style.fontSize = (currentTextSize * globalZoom) + 'px'; }
    if (style === 'text-zoom-out') { currentTextSize = Math.max(10, currentTextSize - 2); cd.style.fontSize = (currentTextSize * globalZoom) + 'px'; }
    if (style === 'auto-format') {
      cd.innerHTML = currentText.split('\n').map(function(l) {
        return l.trim() ? '<div style="margin:0 0 0.5em 0; padding:0; text-align:right" dir="rtl">' + l.trim() + '</div>' : '<div style="height:0.5em"></div>';
      }).join('');
      cd.style.position = 'relative';
      cd.style.backgroundImage = 'none';
      cd.classList.remove('text-center', 'text-left', 'text-justify');
      cd.classList.add('text-right');
    }
    
    if (style === 'exact-copy') {
      cd.innerHTML = '<div style="white-space: pre-wrap; line-height: 1.8; text-align: right; direction: rtl;">' + currentText + '</div>';
      cd.style.position = 'relative';
      cd.style.backgroundImage = 'none';
      cd.classList.remove('text-center', 'text-left', 'text-right', 'text-justify');
      cd.classList.add('text-right');
    }
    if (style === 'highlight-text') {
      var colors = ['rgba(255,255,0,.4)','rgba(0,255,0,.3)','rgba(0,100,255,.25)','transparent'];
      var idx = parseInt(e.currentTarget.dataset.hidx || '0');
      var sel2 = window.getSelection();
      if (sel2 && sel2.rangeCount > 0 && !sel2.isCollapsed) {
        document.execCommand('styleWithCSS', false, true);
        document.execCommand('hiliteColor', false, colors[idx % colors.length]);
      }
      e.currentTarget.dataset.hidx = idx + 1;
    }
  });
});

var colorPicker = document.getElementById('text-color-picker');
if (colorPicker) colorPicker.addEventListener('input', function(e) {
  var cd = document.getElementById('dynamic-content');
  var sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
    document.execCommand('styleWithCSS', false, true);
    document.execCommand('foreColor', false, e.target.value);
  } else if (cd) cd.style.color = e.target.value;
});

var fontSel = document.getElementById('font-selector');
if (fontSel) fontSel.addEventListener('change', function(e) {
  var cd = document.getElementById('dynamic-content'); if (!cd) return;
  cd.classList.remove('font-amiri','font-cairo','font-tajawal','font-alyamama','font-changa','font-markazi','font-almarai','font-scheherazade','font-aljazeera','font-sans');
  cd.classList.add(e.target.value);
});

var lhSel = document.getElementById('line-height-selector');
if (lhSel) lhSel.addEventListener('change', function(e) {
  var cd = document.getElementById('dynamic-content'); if (!cd) return;
  cd.classList.remove('leading-tight','leading-normal','leading-relaxed','leading-loose');
  cd.classList.add(e.target.value);
});

if (el.btnResetStyle) el.btnResetStyle.addEventListener('click', function() {
  var cd = document.getElementById('dynamic-content'); if (!cd) return;
  var fs = document.getElementById('font-selector');
  if (fs) { fs.value = 'font-amiri'; cd.classList.remove('font-amiri','font-cairo','font-tajawal','font-alyamama','font-changa','font-markazi','font-almarai','font-scheherazade','font-aljazeera','font-sans'); cd.classList.add('font-amiri'); }
  var lhs = document.getElementById('line-height-selector');
  if (lhs) { lhs.value = 'leading-relaxed'; cd.classList.remove('leading-tight','leading-normal','leading-relaxed','leading-loose'); cd.classList.add('leading-relaxed'); }
  cd.classList.remove('text-left','text-center'); cd.classList.add('text-right');
  cd.style.backgroundImage = 'none';
  currentTextSize = 16; cd.style.fontSize = (16 * globalZoom) + 'px';
  cd.classList.remove('font-bold','italic');
  cd.querySelectorAll('*').forEach(function(e) { e.style.color = ''; e.style.backgroundColor = ''; });
});

// ── SYNC SCROLL ───────────────────────────────────────────────────
var syncL = false, syncR = false;
if (el.pdfScroll && el.resultScroll) {
  el.pdfScroll.addEventListener('scroll', function() {
    if (!syncL) { syncR = true; var pct = this.scrollTop / ((this.scrollHeight - this.clientHeight) || 1); el.resultScroll.scrollTop = pct * (el.resultScroll.scrollHeight - el.resultScroll.clientHeight); }
    syncL = false;
  });
  el.resultScroll.addEventListener('scroll', function() {
    if (!syncR) { syncL = true; var pct = this.scrollTop / ((this.scrollHeight - this.clientHeight) || 1); el.pdfScroll.scrollTop = pct * (el.pdfScroll.scrollHeight - el.pdfScroll.clientHeight); }
    syncR = false;
  });
}

// ── SETTINGS MODAL ────────────────────────────────────────────────
var btnSettings = document.getElementById('btn-settings');
if (btnSettings) btnSettings.addEventListener('click', openSettings);

var modalCancel = document.getElementById('modal-cancel');
if (modalCancel) modalCancel.addEventListener('click', function() { document.getElementById('settings-modal').classList.remove('open'); });

var modalSave = document.getElementById('modal-save');
if (modalSave) modalSave.addEventListener('click', function() {
  var val = (document.getElementById('api-key-input') || {}).value;
  var modelVal = (document.getElementById('api-model-select') || {}).value;
  if (val && val.trim()) {
    localStorage.setItem('gemini_api_key', val.trim());
    if (modelVal) localStorage.setItem('gemini_api_model', modelVal);
    document.getElementById('settings-modal').classList.remove('open');
  } else alert('يرجى إدخال مفتاح API صحيح.');
});

// Pre-fill stored key
var storedKey = getApiKey();
var storedModel = getApiModel();
var keyInput = document.getElementById('api-key-input');
var modelSelect = document.getElementById('api-model-select');
if (keyInput && storedKey) keyInput.value = storedKey;
if (modelSelect && storedModel) {
  var exists = Array.from(modelSelect.options).some(function(o) { return o.value === storedModel; });
  modelSelect.value = exists ? storedModel : modelSelect.options[0].value;
}

// Auto-open settings if no key
if (!storedKey) setTimeout(openSettings, 600);
