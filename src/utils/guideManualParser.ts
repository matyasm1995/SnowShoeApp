export type GuideManualCategory = 'routines' | 'safety' | 'gear' | 'trips' | 'general';

export interface GuideManualSection {
  id: string;
  title: string;
  category: GuideManualCategory;
  content: string;
}

export interface GuideManualDocument {
  title: string;
  lastReviewed: string | null;
  updatedAt: string;
  hash: string;
  source: 'bundled' | 'synced';
  sections: GuideManualSection[];
}

export interface GuideManualSearchMatch {
  section: GuideManualSection;
  matchCount: number;
  snippet: string;
}

function normalizeForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/å/g, 'a')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function slugify(value: string): string {
  return normalizeForSearch(value)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function toDisplayTitle(raw: string): string {
  const cleaned = raw.replace(/[.:;\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Section';
  const letters = cleaned.replace(/[^a-zA-ZæøåÆØÅ]/g, '');
  const upperCount = cleaned.replace(/[^A-ZÆØÅ]/g, '').length;
  // Convert ALL CAPS headings to clean Title Case while preserving acronyms like XC, TO, RC, ASSIST
  if (letters.length >= 4 && upperCount / letters.length > 0.78) {
    const keepUpper = new Set(['XC', 'RC', 'ASSIST', 'GPS', '3HR', '113', 'QR', 'VIP', 'HG']);
    const smallWords = new Set(['on', 'in', 'of', 'to', 'for', 'the', 'and', 'or', 'at', 'by', 'as', 'a', 'an', 'with']);
    return cleaned
      .split(' ')
      .map((word, idx) => {
        const bare = word.replace(/[^A-Za-z0-9]/g, '');
        if (keepUpper.has(bare.toUpperCase())) return word.toUpperCase();
        const lower = word.toLowerCase();
        if (idx > 0 && smallWords.has(lower)) return lower;
        return lower.charAt(0).toUpperCase() + lower.slice(1);
      })
      .join(' ');
  }
  return cleaned;
}

export function classifyManualCategory(title: string, content: string): GuideManualCategory {
  const normTitle = normalizeForSearch(title);
  if (
    /\b(easy snowshoe|xc ski|hill hike|fatbike|summer activities|trips by tromso outdoor)\b/.test(
      normTitle
    )
  ) {
    return 'trips';
  }
  if (
    /\b(accident|assist|emergency|first aid|insurance|licensed|safety|weather|avalanche)\b/.test(
      normTitle
    )
  ) {
    return 'safety';
  }
  if (
    /\b(equipment|gear|transport|cars|vehicle|minibus|broken equipment|container|charlottenlund)\b/.test(
      normTitle
    )
  ) {
    return 'gear';
  }
  if (
    /\b(duties|daily routines|timetable|workload|tidsbanken|training|rental centre|food|lefse|meetings|end of the trip|timing|ratio|more than one guide|to do when no trip|preserve)\b/.test(
      normTitle
    )
  ) {
    return 'routines';
  }
  const hay = normalizeForSearch(content.slice(0, 200));
  if (/\b(accident|assist|113|emergency|first aid)\b/.test(hay)) {
    return 'safety';
  }
  return 'general';
}

function isHeadingLine(line: string): boolean {
  const t = line.trim();
  if (!t || t.length < 4 || t.length > 88) return false;
  if (/^[-_=•*#\d\s.]+$/.test(t)) return false;
  if (/^[*•-]\s/.test(t)) return false;
  if (/^https?:\/\//i.test(t)) return false;

  // Explicit major trip / section patterns
  if (
    /^(?:\d+\.\s*)?(?:EASY SNOWSHOE|XC SKI|HILL HIKE|FATBIKE|SUMMER ACTIVITIES)/i.test(t)
  ) {
    return true;
  }

  // Mostly uppercase headings (classic Tromsø Outdoor manual style)
  const letters = t.replace(/[^a-zA-ZæøåÆØÅ]/g, '');
  if (letters.length < 5) return false;
  const upperLetters = letters.replace(/[^A-ZÆØÅ]/g, '');
  const upperRatio = upperLetters.length / letters.length;
  if (upperRatio >= 0.8) {
    // Skip short single-word labels like "WINTER:" or "ASSIST:" so they stay inside their parent section
    if (/^(INDEX|WINTER|SUMMER|ASSIST|NOTE|WARNING|IMPORTANT|NB)\.?[:]?$/i.test(t)) {
      return false;
    }
    return true;
  }
  return false;
}

export function extractLastReviewed(rawText: string): string | null {
  const match = /last\s+reviewed\s+([^\r\n]+)/i.exec(rawText.slice(0, 800));
  return match?.[1]?.trim() || null;
}

export function parseGuideManualText(rawText: string): GuideManualSection[] {
  const cleanText = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const rawLines = cleanText.split('\n');

  const sections: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } | null = null;

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();

    // Skip top index / horizontal divider / last reviewed banner before first heading
    if (!current) {
      if (
        !trimmed ||
        /^INDEX\.?$/i.test(trimmed) ||
        /^[-_=]{6,}$/.test(trimmed) ||
        /^last\s+reviewed/i.test(trimmed)
      ) {
        continue;
      }
    }

    if (/^[-_=]{8,}$/.test(trimmed)) {
      continue;
    }

    if (isHeadingLine(trimmed)) {
      if (current && current.lines.join('\n').trim().length > 0) {
        sections.push(current);
      }
      current = { title: toDisplayTitle(trimmed), lines: [] };
      continue;
    }

    if (!current) {
      current = { title: 'Overview', lines: [] };
    }
    current.lines.push(rawLine.replace(/\s+$/g, ''));
  }

  if (current && current.lines.join('\n').trim().length > 0) {
    sections.push(current);
  }

  // Merge tiny sections (< 60 chars) into next section if heading had only a subtitle (e.g., "TRIPS BY TROMSO OUTDOOR")
  const merged: { title: string; lines: string[] }[] = [];
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i]!;
    const body = sec.lines.join('\n').trim();
    if (body.length < 35 && i + 1 < sections.length) {
      const next = sections[i + 1]!;
      next.lines = [sec.title, ...(body ? [body] : []), '', ...next.lines];
      continue;
    }
    merged.push(sec);
  }

  const usedIds = new Map<string, number>();
  return merged.map((sec) => {
    const content = sec.lines
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const baseId = slugify(sec.title) || 'section';
    const seen = usedIds.get(baseId) ?? 0;
    usedIds.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen + 1}`;
    return {
      id,
      title: sec.title,
      category: classifyManualCategory(sec.title, content),
      content,
    };
  });
}

function buildSnippet(content: string, firstToken: string): string {
  const normContent = normalizeForSearch(content);
  const idx = normContent.indexOf(firstToken);
  if (idx === -1) {
    return content.slice(0, 140).replace(/\s+/g, ' ').trim();
  }
  const start = Math.max(0, idx - 45);
  const end = Math.min(content.length, idx + 115);
  const slice = content.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < content.length ? '…' : ''}`;
}

export function searchGuideManual(
  sections: GuideManualSection[],
  query: string,
  category: GuideManualCategory | 'all' = 'all'
): GuideManualSearchMatch[] {
  const filteredByCat =
    category === 'all' ? sections : sections.filter((s) => s.category === category);

  const tokens = normalizeForSearch(query)
    .split(/\s+/)
    .filter((t) => t.length > 0);

  if (tokens.length === 0) {
    return filteredByCat.map((section) => ({
      section,
      matchCount: 0,
      snippet: section.content.slice(0, 130).replace(/\s+/g, ' ').trim(),
    }));
  }

  const matches: GuideManualSearchMatch[] = [];

  for (const section of filteredByCat) {
    const normTitle = normalizeForSearch(section.title);
    const normContent = normalizeForSearch(section.content);
    const combined = `${normTitle}\n${normContent}`;

    let allPresent = true;
    let totalCount = 0;

    for (const token of tokens) {
      if (!combined.includes(token)) {
        allPresent = false;
        break;
      }
      // Count title matches higher for ranking
      let pos = 0;
      while ((pos = normTitle.indexOf(token, pos)) !== -1) {
        totalCount += 3;
        pos += token.length;
      }
      pos = 0;
      while ((pos = normContent.indexOf(token, pos)) !== -1) {
        totalCount += 1;
        pos += token.length;
      }
    }

    if (allPresent) {
      matches.push({
        section,
        matchCount: totalCount,
        snippet: buildSnippet(section.content, tokens[0]!),
      });
    }
  }

  matches.sort((a, b) => b.matchCount - a.matchCount);
  return matches;
}
