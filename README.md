# PDF Style-Match Text Editor

A fast, private, and interactive browser-based PDF text editor that automatically detects and matches the original font family, size, weight, and styling of text elements, allowing you to edit text and download the modified PDF.

## Features

- **Automatic Font Style Matching**:
  - Detects font family: Sans-Serif (Helvetica / Arial), Serif (Times New Roman), Monospace (Courier).
  - Detects exact font size (in points).
  - Detects font weight (Bold / Regular) and style (Italic).
  - Preserves exact baseline coordinates $(x, y)$.
  - Allows custom fine-tuning of font size, color, and styling.
- **In-Place Visual Editing**:
  - Click on any text block on any page of the PDF to edit or erase it.
  - Sidebar with instant search and filtered list of all text blocks.
  - Live preview with whiteout mask and replacement text.
- **Privacy & Speed**:
  - 100% client-side: PDF files are never uploaded to any remote server.
  - Powered by `pdfjs-dist` and `pdf-lib`.
- **Instant Download**:
  - Export and download clean modified PDFs with one click.

## Getting Started

1. Navigate to the project directory:
   ```bash
   cd /Users/kalpeshkatariya/.gemini/antigravity/scratch/pdf-text-editor
   ```

2. Start the local development server:
   ```bash
   npm run dev
   ```

3. Open the provided localhost URL (typically `http://localhost:5173`) in your browser.
4. Upload any PDF file, click on any text block to edit with matching font style, and click **Download PDF**.
