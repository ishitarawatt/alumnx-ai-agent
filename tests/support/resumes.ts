import { Document, Packer, Paragraph } from "docx";
import { PDFDocument, StandardFonts } from "pdf-lib";

/** A made-up person. The rules allow only your own resume or an invented one. */
export const RESUME_LINES = [
  "Asha Example",
  "asha.example@mail.test | +91 98765 43210 | linkedin.com/in/asha-example",
  "New Delhi, India",
  "Full-stack developer with 1 year of experience building AI products.",
  "Skills: TypeScript, React, Node.js, Python, PostgreSQL, LLM APIs",
  "Junior Developer, Invented Software Pvt Ltd, 2025 to 2026",
  "Built and deployed a RAG chatbot that answers questions from 400 documents.",
  "B.Tech Computer Science, Imaginary Institute of Technology, 2025",
];

export async function resumePdf(lines = RESUME_LINES): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  lines.forEach((line, i) => page.drawText(line, { x: 50, y: 780 - i * 24, size: 11, font }));
  return doc.save();
}

export async function resumeDocx(lines = RESUME_LINES): Promise<Uint8Array> {
  return new Uint8Array(await Packer.toBuffer(new Document({ sections: [{ children: lines.map((l) => new Paragraph(l)) }] })));
}
