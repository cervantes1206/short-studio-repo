// PDF text extraction — lets the user attach a reference PDF (notes, articles,
// research) when creating a project, so the script-generation prompt has real
// source material instead of just a one-line "tema". No external API/account
// needed, runs fully local via pdf-parse.
const pdfParse = require('pdf-parse');

const MAX_CHARS = 8000; // keeps the extracted text from blowing up the NVIDIA prompt/context

async function extractPdfText(buffer) {
  const data = await pdfParse(buffer);
  const text = (data.text || '').trim();
  if (!text) return '';
  return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + '…' : text;
}

module.exports = { extractPdfText };
