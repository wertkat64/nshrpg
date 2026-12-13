import { describe, expect, it } from 'vitest';
import esCatalogJson from '../../messages/es.json';
import enCatalogJson from '../../messages/en.json';
import { getLocalizedMarkdownTemplate, m } from '../../src/i18n';
import { setLocale } from '../../src/paraglide/runtime';
import { parseCharacterMarkdown } from '../../src/rules';

type MessageCatalog = Record<string, string>;

function extractPlaceholders(template: string): string[] {
  const matches = template.match(/\{([a-zA-Z0-9_]+)\}/g) ?? [];
  return [...new Set(matches)].sort();
}

describe('i18n message catalog parity & Paraglide smoke check', () => {
  it('maintains exact 1:1 key and placeholder parity between messages/es.json and messages/en.json', () => {
    const esCatalog: MessageCatalog = esCatalogJson;
    const enCatalog: MessageCatalog = enCatalogJson;

    const esKeys = Object.keys(esCatalog)
      .filter((k) => k !== '$schema')
      .sort();
    const enKeys = Object.keys(enCatalog)
      .filter((k) => k !== '$schema')
      .sort();

    expect(esKeys).toEqual(enKeys);

    for (const key of esKeys) {
      const esVal = esCatalog[key]!;
      const enVal = enCatalog[key]!;
      expect(esVal.trim().length, `Empty es value for key: ${key}`).toBeGreaterThan(0);
      expect(enVal.trim().length, `Empty en value for key: ${key}`).toBeGreaterThan(0);
      expect(
        extractPlaceholders(esVal),
        `Placeholder mismatch for key: ${key}`,
      ).toEqual(extractPlaceholders(enVal));
    }
  });

  it('switches Paraglide locale cleanly and produces valid round-trippable Markdown templates in es and en', () => {
    setLocale('es', { reload: false });
    expect(m.tab_editor()).toBe('Calculadora / Ficha');
    const esTemplate = getLocalizedMarkdownTemplate();
    expect(esTemplate).toContain('## Técnicas');
    const esParsed = parseCharacterMarkdown(esTemplate);
    expect(esParsed.ok).toBe(true);
    expect(esParsed.errors).toEqual([]);
    expect(esParsed.warnings).toEqual([]);

    setLocale('en', { reload: false });
    expect(m.tab_editor()).toBe('Calculator / Sheet');
    const enTemplate = getLocalizedMarkdownTemplate();
    expect(enTemplate).toContain('## Techniques');
    const enParsed = parseCharacterMarkdown(enTemplate);
    expect(enParsed.ok).toBe(true);
    expect(enParsed.errors).toEqual([]);
    expect(enParsed.warnings).toEqual([]);

    // Restore base locale
    setLocale('es', { reload: false });
  });
});
