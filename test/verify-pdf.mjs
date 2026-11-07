import fs from 'fs';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';

async function testPdfEditing() {
  console.log('Testing PDF modification logic...');
  const samplePdfPath = '/Users/kalpeshkatariya/.gemini/antigravity/scratch/PROJECT_SPEC_POSTER_STUDIO.pdf';
  
  if (!fs.existsSync(samplePdfPath)) {
    throw new Error('Sample PDF not found at ' + samplePdfPath);
  }

  const existingPdfBytes = fs.readFileSync(samplePdfPath);
  const pdfDoc = await PDFDocument.load(existingPdfBytes);

  const numPages = pdfDoc.getPageCount();
  console.log(`Document loaded successfully. Pages: ${numPages}`);

  const page = pdfDoc.getPage(0);
  const { width, height } = page.getSize();
  console.log(`Page 1 dimensions: ${width}x${height}`);

  // Test whiteout and font embedding
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  
  // Draw whiteout rectangle
  page.drawRectangle({
    x: 50,
    y: height - 100,
    width: 250,
    height: 30,
    color: rgb(1, 1, 1),
  });

  // Draw replacement text matching style
  page.drawText('Sample Replaced Text in Helvetica Bold', {
    x: 50,
    y: height - 100 + 5,
    size: 14,
    font: font,
    color: rgb(0.2, 0.2, 0.8),
  });

  const modifiedBytes = await pdfDoc.save();
  console.log(`Modified PDF generated successfully. Output size: ${modifiedBytes.length} bytes.`);

  // Write to test output
  const testOutputPath = '/Users/kalpeshkatariya/.gemini/antigravity/scratch/pdf-text-editor/test-output.pdf';
  fs.writeFileSync(testOutputPath, modifiedBytes);
  console.log(`Verified output written to: ${testOutputPath}`);

  // Verify reloadability of modified PDF
  const reloadedDoc = await PDFDocument.load(modifiedBytes);
  if (reloadedDoc.getPageCount() !== numPages) {
    throw new Error('Page count mismatch in reloaded PDF');
  }

  console.log('All tests passed successfully!');
}

testPdfEditing().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
