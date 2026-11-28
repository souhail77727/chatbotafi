import { Injectable } from '@nestjs/common';

export interface TextChunk {
  content: string;
  article: string | null;
  index: number;
}

// Article headings in French ("Art. 50 -", "Article premier -", "Art. 51 (nouveau) -")
// "Article 53 (paragraphe 1, 2 et 3 nouveaux) -", and Arabic ("الفصل 50 -",
// "الفصل الأول -"), at the start of a line or a sentence.
const ARTICLE_HEADING =
  /(?:^|\n|(?<=[.:;]\s))((?:Art(?:icle)?\.?\s*(?:premier|1er|\d+(?:\s*(?:bis|ter|quater))?)(?:\s*\([^()\n]{1,60}\))?)|(?:الفصل\s+(?:الأول|\d+)(?:\s*\(جديد\))?))\s*[-–—:]/g;

// Sentence boundary: punctuation followed by space and a capital/Arabic letter or
// bullet. A digit is excluded so "Art. 50" and "n° 2014-1039" are not split.
const SENTENCE_BOUNDARY = /(?<=[.!?؟؛])\s+(?=[A-ZÀ-Ý«"'\-–•؀-ۿ])/;

// Running headers of the Journal Officiel that pollute PDF text.
const NOISE_LINES = [
  /^\s*Journal Officiel de la République Tunisienne\s*[—-].*$/gim,
  /^\s*الرائد الرسمي للجمهورية التونسية.*$/gm,
  /^\s*N°\s*\d+\s*$/gm,
  /^\s*Page\s+\d+\s*$/gim,
  /^\s*صفحة\s*\d+\s*$/gm,
];

@Injectable()
export class ChunkService {
  /**
   * Legacy splitter kept for compatibility: sentence-based chunks of ~chunkSize chars.
   */
  splitText(text: string, chunkSize: number = 500): string[] {
    return this.splitDocument(text, chunkSize).map((c) => c.content);
  }

  /**
   * Article-aware splitter. Each chunk stays inside one article and carries
   * its article label, so answers can cite "Art. 50" exactly (BF02).
   */
  splitDocument(
    text: string,
    chunkSize: number = 1200,
    overlap: number = 1,
  ): TextChunk[] {
    const clean = this.normalize(text);
    if (!clean) return [];

    const sections: { article: string | null; text: string }[] = [];
    let lastIndex = 0;
    let lastArticle: string | null = null;

    for (const match of clean.matchAll(ARTICLE_HEADING)) {
      const start = match.index! + match[0].indexOf(match[1]);
      if (start > lastIndex) {
        sections.push({
          article: lastArticle,
          text: clean.slice(lastIndex, start),
        });
      }
      lastArticle = this.labelOf(match[1]);
      lastIndex = start;
    }
    sections.push({ article: lastArticle, text: clean.slice(lastIndex) });

    const chunks: TextChunk[] = [];
    for (const section of sections) {
      for (const content of this.packSentences(
        section.text,
        chunkSize,
        overlap,
      )) {
        chunks.push({
          content,
          article: section.article,
          index: chunks.length,
        });
      }
    }
    return chunks;
  }

  private normalize(text: string): string {
    let out = (text || '').replace(/\r\n?|\f|\v/g, '\n');
    for (const pattern of NOISE_LINES) out = out.replace(pattern, '');
    return out
      .replace(/[ \t ]+/g, ' ')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  private labelOf(heading: string): string {
    const h = heading.replace(/\s+/g, ' ').trim();
    if (/^الفصل/.test(h)) return h;
    const num = h.replace(/^Art(?:icle)?\.?\s*/i, '');
    return `Art. ${/^(premier|1er)$/i.test(num) ? '1er' : num}`;
  }

  private packSentences(text: string, size: number, overlap: number): string[] {
    const sentences = text
      .replace(/\n/g, ' ')
      .split(SENTENCE_BOUNDARY)
      .map((s) => s.trim())
      .filter(Boolean)
      // A single oversized "sentence" (tables, lists) is cut hard.
      .flatMap((s) =>
        s.length > size
          ? (s.match(new RegExp(`.{1,${size}}(\\s|$)`, 'g')) ?? [s])
          : [s],
      );

    const chunks: string[] = [];
    let current: string[] = [];
    let length = 0;

    for (const sentence of sentences) {
      if (length + sentence.length > size && current.length > 0) {
        chunks.push(current.join(' ').trim());
        current = overlap > 0 ? current.slice(-overlap) : [];
        length = current.reduce((n, s) => n + s.length + 1, 0);
        if (length + sentence.length > size) {
          current = [];
          length = 0;
        }
      }
      current.push(sentence);
      length += sentence.length + 1;
    }
    if (current.length) chunks.push(current.join(' ').trim());

    return chunks.filter(
      (c) => c.replace(/\W/g, '').length > 20 || /[؀-ۿ]{5,}/.test(c),
    );
  }
}
