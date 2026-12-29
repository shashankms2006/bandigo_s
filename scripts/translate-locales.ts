import { config } from 'dotenv';
import fs from 'node:fs/promises';
import path from 'node:path';
import { generateText } from '../lib/ai/gemini';
import { SUPPORTED_LANGUAGES, type LangCode } from '../lib/types';

config({ path: path.resolve(process.cwd(), '.env.local') });
config({ path: path.resolve(process.cwd(), '.env') });

async function translateLocale(
  enData: Record<string, unknown>,
  targetCode: Exclude<LangCode, 'en'>,
  targetEnglishName: string
): Promise<Record<string, unknown>> {
  const prompt = `Translate all string values in the following JSON object from English into ${targetEnglishName} (${targetCode}).
Rules:
1. Keep ALL JSON keys identical.
2. Keep placeholder tokens like {name}, {role}, {phone}, {time}, {truckName} untouched in English curly braces.
3. Keep brand name "BandiGo" and truck code prefix "BG-" in Latin characters.
4. Return ONLY valid JSON matching the exact input shape.

${JSON.stringify(enData, null, 2)}`;

  const raw = await generateText({
    systemInstruction:
      'You are a careful localization engineer. Output valid JSON only, preserving every key and placeholder.',
    userPrompt: prompt,
    temperature: 0.2,
    jsonMode: true,
  });

  return JSON.parse(raw) as Record<string, unknown>;
}

async function main() {
  const localesDir = path.resolve(process.cwd(), 'locales');
  const enRaw = await fs.readFile(path.join(localesDir, 'en.json'), 'utf8');
  const enJson = JSON.parse(enRaw) as Record<string, unknown>;

  const targets = SUPPORTED_LANGUAGES.filter(
    (l): l is { code: Exclude<LangCode, 'en'>; nativeLabel: string; englishName: string } =>
      l.code !== 'en'
  );

  for (const target of targets) {
    console.log(`Translating locales/en.json -> locales/${target.code}.json (${target.englishName})...`);
    const translated = await translateLocale(enJson, target.code, target.englishName);
    const outPath = path.join(localesDir, `${target.code}.json`);
    await fs.writeFile(outPath, `${JSON.stringify(translated, null, 2)}\n`, 'utf8');
    console.log(`Saved ${outPath} for human review.`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Failed to translate locales:', err);
    process.exit(1);
  });
