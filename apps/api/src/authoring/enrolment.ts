/**
 * CSV roster parsing for P2-01.
 *
 * Real rosters come out of a registry system and are messy: BOMs from Excel,
 * quoted fields, a header row that may or may not be there, semicolons instead
 * of commas, and blank lines at the end. Every one of those is a support call
 * on exam day if the parser is strict, so this one is deliberately forgiving
 * about shape and strict only about the email address.
 */

export interface RosterRow {
  email: string;
  name: string;
  rollNumber: string | null;
}

export interface RosterParseResult {
  rows: RosterRow[];
  /** Human-readable reasons, one per rejected line, for the import summary. */
  rejected: { line: number; reason: string }[];
  headerSkipped: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseRoster(csv: string): RosterParseResult {
  // Excel writes a UTF-8 BOM (U+FEFF) that would otherwise corrupt the first
  // header cell. Compared by code point so the source stays plain ASCII.
  const text = csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv;
  const lines = text.split(/\r?\n/);

  const rows: RosterRow[] = [];
  const rejected: { line: number; reason: string }[] = [];
  const seen = new Set<string>();
  let headerSkipped = false;

  for (const [index, raw] of lines.entries()) {
    const lineNumber = index + 1;
    const line = raw.trim();
    if (!line) continue;

    const fields = splitFields(line);
    const [rawEmail, rawName, rawRoll] = fields;

    // A header row is recognised rather than reported as an error.
    if (index === 0 && rawEmail && !EMAIL.test(rawEmail) && /e-?mail/i.test(rawEmail)) {
      headerSkipped = true;
      continue;
    }

    if (!rawEmail) {
      rejected.push({ line: lineNumber, reason: 'empty row' });
      continue;
    }

    const email = rawEmail.toLowerCase();
    if (!EMAIL.test(email)) {
      rejected.push({
        line: lineNumber,
        reason: `"${truncate(rawEmail)}" is not an email address`,
      });
      continue;
    }
    if (seen.has(email)) {
      rejected.push({ line: lineNumber, reason: `duplicate of an earlier row (${email})` });
      continue;
    }

    seen.add(email);
    rows.push({
      email,
      // Falling back to the local part beats importing a blank name.
      name: rawName?.trim() || email.split('@')[0] || email,
      rollNumber: rawRoll?.trim() || null,
    });
  }

  return { rows, rejected, headerSkipped };
}

/**
 * Split one line on comma, semicolon or tab, honouring double quotes so a name
 * like `"Rahman, Ayesha"` survives intact.
 */
function splitFields(line: string): string[] {
  const delimiter = pickDelimiter(line);
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i]!;

    if (char === '"') {
      // A doubled quote inside a quoted field is a literal quote.
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
      continue;
    }

    current += char;
  }
  fields.push(current.trim());
  return fields;
}

function pickDelimiter(line: string): string {
  if (line.includes('\t')) return '\t';
  if (!line.includes(',') && line.includes(';')) return ';';
  return ',';
}

const truncate = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);
