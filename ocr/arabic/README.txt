These scripts trained the PaddleOCR reader the site used before Waraqa's. The site part (arabic-ocr.js and
models/arabic_rec.onnx, arabic_rec_chars.json, arabic_words.txt) is on the branch archive/arabic-ocr-paddle.

Fine-tuning PaddleOCR's Arabic reader for arabic-ocr.js (December 2026). Scripts expect a work folder S
(set at the top of each script) holding:
  pp/rec5.onnx, pp/rec5.yml   arabic_PP-OCRv5_mobile_rec_onnx from Hugging Face (inference.onnx, inference.yml)
  dl/bible/x/arb-vd_vpl.txt    Van Dyck Bible, ebible.org arb-vd (public domain)
  ln/, text_truth.txt, truth.json   line crops and hand-typed truth from Madedono (private test set, never train on it)
Python: a venv with torch (MPS), onnx, onnx2torch, onnxsim, onnxruntime. onnx2torch's average_pool.py needs
spatial_rank = len(node.attributes['kernel_shape']) instead of len(input_shape) - 2.
Steps:
  conv.py               ONNX -> opset 13, constants to initializers, simplified -> PyTorch (pp/rec5_torch.pt)
  gen.py 100000 synth/train 9 ; gen.py 1000 synth/val 8     synthetic lines (hb-view; font mix in FONTS)
  ft.py 8000 1e-4 ck/c  (PYTORCH_MPS_HIGH_WATERMARK_RATIO=0.5 PYTORCH_MPS_LOW_WATERMARK_RATIO=0.4)   ~50 min on M4 Max
  avg.py ck/c_5000.pt+...+ck/c_8000.pt   score averaged checkpoints on the real lines
  export2.py            write the averaged weights back into the ONNX graph -> pp/rec_ft.onnx = models/arabic_rec.onnx
Lessons: frame synthetic lines like the page reader (band ~2x font size, letters small); the book's face has
ligatures (stacked lam-meem, fa-ya) that the Mac's Times New Roman lacks, so other Naskh faces are mixed in;
fork data-loader workers before torch uses threads; few batch widths or MPS recompiles and eats memory.
Result on 164 Madedono lines: character errors 3.8% -> 0.9%, words 18% -> 5%, numbers 190/251 -> 250/251.
Options added later: gen.py with MIX=naskh (DecoType Naskh 36%); ft.py with INIT=checkpoint (go on from an earlier
run) and DATA=dir+dir; export2.py with CKS=ck/x_1000.pt+... (which checkpoints to average).
Tried (Dec 2026): 1000 steps on 50k MIX=naskh lines from run c. It made things worse (164 lines: words 6.4% -> 7.9% held;
pages 443-446: 5.8% -> 6.4%). The book's stacked ligatures (الّتي read الي, بحسب read بجحسب) come from a Windows Naskh face
that no Mac font matches: the model reads DecoType lines almost perfectly, so more synthetic Naskh does not help.
