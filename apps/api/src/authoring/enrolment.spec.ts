import { describe, expect, it } from 'vitest';
import { parseRoster } from './enrolment';

describe('roster CSV parsing (P2-01)', () => {
  it('reads a plain three-column roster', () => {
    const { rows } = parseRoster(
      'tanvir@uni.test,Tanvir Hasan,CSE-2026-001\nsadia@uni.test,Sadia Islam,CSE-2026-002',
    );
    expect(rows).toEqual([
      { email: 'tanvir@uni.test', name: 'Tanvir Hasan', rollNumber: 'CSE-2026-001' },
      { email: 'sadia@uni.test', name: 'Sadia Islam', rollNumber: 'CSE-2026-002' },
    ]);
  });

  it('skips a header row without reporting it as an error', () => {
    const result = parseRoster('Email,Name,Roll\ntanvir@uni.test,Tanvir,001');
    expect(result.headerSkipped).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rejected).toHaveLength(0);
  });

  it('strips the BOM Excel writes', () => {
    const bom = String.fromCharCode(0xfeff);
    const { rows } = parseRoster(`${bom}tanvir@uni.test,Tanvir,001`);
    expect(rows[0]?.email).toBe('tanvir@uni.test');
  });

  it('honours quotes so a comma in a name survives', () => {
    const { rows } = parseRoster('a@uni.test,"Rahman, Ayesha",007');
    expect(rows[0]?.name).toBe('Rahman, Ayesha');
    expect(rows[0]?.rollNumber).toBe('007');
  });

  it('handles a doubled quote inside a quoted field', () => {
    const { rows } = parseRoster('a@uni.test,"He said ""hi""",007');
    expect(rows[0]?.name).toBe('He said "hi"');
  });

  it('accepts semicolon-delimited exports', () => {
    const { rows } = parseRoster('a@uni.test;Ayesha;007');
    expect(rows[0]).toEqual({ email: 'a@uni.test', name: 'Ayesha', rollNumber: '007' });
  });

  it('accepts tab-delimited exports', () => {
    const { rows } = parseRoster('a@uni.test\tAyesha\t007');
    expect(rows[0]?.name).toBe('Ayesha');
  });

  it('lower-cases the email', () => {
    const { rows } = parseRoster('Tanvir@UNI.test,Tanvir,001');
    expect(rows[0]?.email).toBe('tanvir@uni.test');
  });

  it('falls back to the local part when the name is blank', () => {
    const { rows } = parseRoster('tanvir@uni.test,,001');
    expect(rows[0]?.name).toBe('tanvir');
  });

  it('treats a missing roll number as null, not an empty string', () => {
    const { rows } = parseRoster('tanvir@uni.test,Tanvir');
    expect(rows[0]?.rollNumber).toBeNull();
  });

  it('ignores blank lines', () => {
    const result = parseRoster('a@uni.test,A,1\n\n\nb@uni.test,B,2\n');
    expect(result.rows).toHaveLength(2);
    expect(result.rejected).toHaveLength(0);
  });

  it('rejects a malformed email with the line number', () => {
    const result = parseRoster('a@uni.test,A,1\nnot-an-email,B,2');
    expect(result.rows).toHaveLength(1);
    expect(result.rejected).toEqual([
      { line: 2, reason: '"not-an-email" is not an email address' },
    ]);
  });

  it('rejects a duplicate rather than enrolling twice', () => {
    const result = parseRoster('a@uni.test,A,1\nA@UNI.test,A again,2');
    expect(result.rows).toHaveLength(1);
    expect(result.rejected[0]?.reason).toMatch(/duplicate/);
  });

  it('returns nothing for an empty file', () => {
    expect(parseRoster('\n\n').rows).toHaveLength(0);
  });
});
