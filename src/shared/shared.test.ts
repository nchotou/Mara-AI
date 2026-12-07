import { describe, expect, test } from 'vitest';
import { isInterruption, isLikelyEcho, normalizeWords, overlapRatio } from './echo.ts';
import { DEFAULT_PERSONA_ID, getPersona, isPersonaId, PERSONAS } from './personas.ts';
import { flushSpeakable, LONG_CLAUSE_CHARS, splitSpeakable } from './sentences.ts';
import { encodeSseData, parseSse } from './sse.ts';
import { clampTitle, deriveTitle, UNTITLED } from './title.ts';
import { LIMITS } from './types.ts';

describe('splitSpeakable', () => {
  test('returns complete sentences and keeps the unfinished tail', () => {
    const result = splitSpeakable('Hello there. How are you? I was thin');

    expect(result.sentences).toEqual(['Hello there.', 'How are you?']);
    expect(result.rest).toBe('I was thin');
  });

  test('waits when a sentence end has no following space yet', () => {
    expect(splitSpeakable('Hello there.')).toEqual({ sentences: [], rest: 'Hello there.' });
  });

  test('does not split after an abbreviation or an initial', () => {
    expect(splitSpeakable('I saw Dr. Okafor and J. Lee at noon').sentences).toEqual([]);
  });

  test('keeps a list number with the item it introduces', () => {
    const result = splitSpeakable('1. Breathe in slowly. 2. Hold it');

    expect(result.sentences).toEqual(['1. Breathe in slowly.']);
    expect(result.rest).toBe('2. Hold it');
  });

  test('ends a sentence that finishes on a number or on "I"', () => {
    expect(splitSpeakable('I was born in 1990. So did I. Then more').sentences).toEqual(['I was born in 1990.', 'So did I.']);
  });

  test('keeps closing quotes with their sentence', () => {
    expect(splitSpeakable('She said "go." Then left').sentences).toEqual(['She said "go."']);
  });

  test('treats an ellipsis as a sentence end', () => {
    expect(splitSpeakable('Well... maybe so').sentences).toEqual(['Well...']);
  });

  test('cuts a long run-on at its last clause break', () => {
    const clause = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen';
    const buffer = `${clause}, ${clause} and still going`;

    const result = splitSpeakable(buffer);

    expect(buffer.length).toBeGreaterThan(LONG_CLAUSE_CHARS);
    expect(result.sentences).toEqual([`${clause},`]);
    expect(result.rest).toBe(`${clause} and still going`);
  });

  test('leaves a long run-on alone when it has no usable clause break', () => {
    const buffer = 'word '.repeat(40);

    expect(splitSpeakable(buffer)).toEqual({ sentences: [], rest: buffer });
  });
});

describe('flushSpeakable', () => {
  test('emits the trailing fragment once the stream ends', () => {
    expect(flushSpeakable('First one. And the last bit')).toEqual(['First one.', 'And the last bit']);
  });

  test('emits nothing for whitespace', () => {
    expect(flushSpeakable('  \n ')).toEqual([]);
  });

  test('emits a final sentence that had no trailing space', () => {
    expect(flushSpeakable('All done.')).toEqual(['All done.']);
  });
});

describe('echo detection', () => {
  const spoken = "That sounds like a lovely trip. What would you do first when you get there?";

  test('normalizes case, accents, and punctuation', () => {
    expect(normalizeWords('Café, DÉJÀ-vu!')).toEqual(['cafe', 'deja', 'vu']);
  });

  test('reports zero overlap for empty input', () => {
    expect(overlapRatio('', spoken)).toBe(0);
  });

  test('recognizes the reply being heard back through the speakers', () => {
    expect(isLikelyEcho('what would you do first', spoken)).toBe(true);
    expect(isInterruption('what would you do first', spoken)).toBe(false);
  });

  test('lets genuine speech interrupt', () => {
    expect(isInterruption('hang on, I never said Portugal', spoken)).toBe(true);
  });

  test('ignores a single stray word', () => {
    expect(isInterruption('okay', spoken)).toBe(false);
  });
});

describe('sse framing', () => {
  test('round-trips a payload', () => {
    const framed = encodeSseData('{"type":"delta","text":"hi"}');

    expect(parseSse(framed)).toEqual({ payloads: ['{"type":"delta","text":"hi"}'], rest: '' });
  });

  test('holds back an event that is still arriving', () => {
    const framed = encodeSseData('one') + 'data: tw';

    const first = parseSse(framed);
    const second = parseSse(`${first.rest}o\n\n`);

    expect(first.payloads).toEqual(['one']);
    expect(second.payloads).toEqual(['two']);
  });

  test('joins multi-line data and skips comments and CRLF', () => {
    const result = parseSse(': keep-alive\r\n\r\ndata: a\r\ndata: b\r\n\r\n');

    expect(result.payloads).toEqual(['a\nb']);
  });

  test('encodes newlines as separate data lines', () => {
    expect(encodeSseData('a\nb')).toBe('data: a\ndata: b\n\n');
  });
});

describe('titles', () => {
  test('capitalizes and trims trailing punctuation', () => {
    expect(deriveTitle('  planning a trip to lisbon.  ')).toBe('Planning a trip to lisbon');
  });

  test('falls back when there is nothing to use', () => {
    expect(deriveTitle('   ')).toBe(UNTITLED);
  });

  test('cuts long text at a word boundary', () => {
    const title = deriveTitle('I have been thinking about whether to take the new job or stay where I am for another year');

    expect(title.endsWith('…')).toBe(true);
    expect(title.length).toBeLessThanOrEqual(61);
    expect(title).not.toMatch(/\s…$/);
  });

  test('hard-cuts a single enormous word', () => {
    expect(deriveTitle('x'.repeat(200), 20)).toBe(`X${'x'.repeat(19)}…`);
  });

  test('clamps user-edited titles', () => {
    expect(clampTitle(`  a   b ${'c'.repeat(200)}`).length).toBe(LIMITS.titleMax);
  });
});

describe('personas', () => {
  test('every persona is complete and uniquely identified', () => {
    const ids = PERSONAS.map((persona) => persona.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const persona of PERSONAS) {
      expect(persona.greeting.length).toBeGreaterThan(10);
      expect(persona.voice.preferred.length).toBeGreaterThan(0);
    }
  });

  test('looks up a persona and rejects unknown ids', () => {
    expect(getPersona(DEFAULT_PERSONA_ID).name).toBe('Mara');
    expect(isPersonaId('idris')).toBe(true);
    expect(isPersonaId('emma')).toBe(false);
    expect(() => getPersona('nobody' as never)).toThrow('Unknown persona');
  });
});
