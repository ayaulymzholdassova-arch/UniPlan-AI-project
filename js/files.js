// Turn an uploaded file into something Gemini can read.
// txt/md/csv -> text, docx -> text (mammoth), pdf/images -> inline base64 (Gemini reads them natively, incl. scans).

const MAX_BYTES = 15 * 1024 * 1024;

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export async function readFileForAI(file) {
  if (file.size > MAX_BYTES) throw new Error(`${file.name}: file is larger than 15 MB`);
  const name = file.name.toLowerCase();
  if (/\.(txt|md|csv)$/.test(name)) return { text: await file.text() };
  if (name.endsWith(".docx")) {
    if (!window.mammoth) throw new Error("DOCX reader failed to load");
    const { value } = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return { text: value };
  }
  if (name.endsWith(".pdf")) return { inlineData: { mimeType: "application/pdf", data: await toBase64(file) } };
  if (/\.(png|jpe?g|webp)$/.test(name))
    return { inlineData: { mimeType: file.type || "image/png", data: await toBase64(file) } };
  throw new Error(`${file.name}: unsupported type (use PDF, DOCX, TXT, MD or an image)`);
}
