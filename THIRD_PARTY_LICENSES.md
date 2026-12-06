# Third-party licenses

## Reactive Resume

The layouts of the CV templates `card-header`, `rose-sidebar`, `sage-sidebar`, `top-bar`,
`header-band` and `center-timeline` in `src/data/cvTemplates.ts` (rendered by
`src/components/cv-builder/CvRenderer.tsx`) are adapted from the templates of
Reactive Resume (https://github.com/AmruthPillai/Reactive-Resume, reviewed at commit
`649d04bc5e832822f12f6603e1c0ca8187254ea3`). No source code was copied; the layouts were
re-implemented with React and Tailwind CSS.

```
MIT License

Copyright (c) 2026 Amruth Pillai

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## "PDF giữ bố cục gốc" (src/lib/pdfEdit)

These packages are loaded only when a user exports their own PDF with the original layout:

- pdf-lib 1.17.1 — MIT License, https://github.com/Hopding/pdf-lib
- @pdf-lib/fontkit 1.1.1 — MIT License, https://github.com/Hopding/fontkit
- pdfjs-dist 6.5.438 (PDF.js) — Apache License 2.0, https://github.com/mozilla/pdf.js
- Noto Sans and Noto Serif (Regular, Bold), shipped through @expo-google-fonts/noto-sans and
  @expo-google-fonts/noto-serif 0.4.2 (package code MIT). The font files are embedded into the
  user's exported PDF and are licensed under the SIL Open Font License, Version 1.1:
  Copyright 2022 The Noto Project Authors (https://github.com/notofonts/latin-greek-cyrillic).
  Full license text: https://openfontlicense.org/open-font-license-official-text/
- Metric-compatible substitutes for Arial/Helvetica, Times New Roman and Calibri, used only when
  the CV's own embedded font lacks a glyph: Arimo, Tinos and Carlito (Regular, Bold), shipped
  through @expo-google-fonts/arimo 0.4.3, /tinos 0.4.2 and /carlito 0.4.1 (package code MIT).
  Fonts licensed under the SIL Open Font License 1.1: Copyright 2020 The Arimo Project Authors
  (https://github.com/googlefonts/arimo); Copyright 2026 The Tinos Project Authors
  (https://github.com/googlefonts/tinos); Copyright 2013 The Carlito Project Authors
  (https://github.com/googlefonts/carlito).

