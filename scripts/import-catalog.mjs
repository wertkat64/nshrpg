import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  CATALOG_DATASET_SCHEMA_VERSION,
  CATALOG_OUTPUT_JSON_RELATIVE,
  CATALOG_RAW_DIR_RELATIVE,
  CATALOG_WARNINGS_MD_RELATIVE,
} from '../src/catalog/constants.ts';
import {
  finalizeCatalogTechniques,
  parseCatalogDocument,
} from '../src/catalog/parser.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function resolveInsideRepo(relativePath) {
  const resolved = path.resolve(REPO_ROOT, relativePath);
  const rel = path.relative(REPO_ROOT, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Security error: path escapes repository root: ${relativePath}`);
  }
  return resolved;
}

async function collectPdfFiles(rootDir) {
  const results = [];

  async function walk(currentDir) {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.pdf')) {
        results.push(fullPath);
      }
    }
  }

  await walk(rootDir);
  results.sort((a, b) => a.localeCompare(b, 'en'));
  return results;
}

async function extractPdfLayoutText(pdfPath) {
  try {
    const { stdout } = await execFileAsync('pdftotext', ['-layout', pdfPath, '-'], {
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
    return stdout;
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') {
      console.error(
        'Error: "pdftotext" binary not found. Install poppler-utils (e.g., `sudo apt install poppler-utils`) and re-run `pnpm run catalog:import`.',
      );
      process.exit(1);
    }
    throw error;
  }
}

function formatWarningsMarkdown(totalFiles, techniques, warnings) {
  const evaluableCount = techniques.reduce(
    (sum, t) => sum + t.formulas.filter((f) => f.evaluable).length,
    0,
  );
  const totalFormulas = techniques.reduce((sum, t) => sum + t.formulas.length, 0);

  const byCode = new Map();
  const byFile = new Map();

  for (const warn of warnings) {
    byCode.set(warn.code, (byCode.get(warn.code) ?? 0) + 1);
    const list = byFile.get(warn.sourceFile) ?? [];
    list.push(warn);
    byFile.set(warn.sourceFile, list);
  }

  const lines = [
    '# Catalog Import Warnings Report',
    '',
    '## Summary',
    '',
    `- **PDF files processed:** ${totalFiles}`,
    `- **Techniques extracted:** ${techniques.length}`,
    `- **Formulas extracted:** ${totalFormulas} (${evaluableCount} evaluable, ${totalFormulas - evaluableCount} non-STAT/special)`,
    `- **Total warnings:** ${warnings.length}`,
    '',
  ];

  if (byCode.size > 0) {
    lines.push('## Warnings by Code', '');
    for (const [code, count] of [...byCode.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en'))) {
      lines.push(`- \`${code}\`: ${count}`);
    }
    lines.push('');
  }

  if (byFile.size > 0) {
    lines.push('## Files with Warnings', '');
    for (const [sourceFile, fileWarnings] of [...byFile.entries()].sort((a, b) => a[0].localeCompare(b[0], 'en'))) {
      lines.push(`### ${sourceFile}`, '');
      for (const warn of fileWarnings) {
        const techPart = warn.techniqueName ? ` (${warn.techniqueName})` : '';
        lines.push(`- [\`${warn.code}\`]${techPart}: ${warn.detail}`);
      }
      lines.push('');
    }
  } else {
    lines.push('No warnings reported across all processed PDF files.', '');
  }

  return lines.join('\n');
}

async function main() {
  const rawDir = resolveInsideRepo(CATALOG_RAW_DIR_RELATIVE);
  const outputJsonPath = resolveInsideRepo(CATALOG_OUTPUT_JSON_RELATIVE);
  const warningsMdPath = resolveInsideRepo(CATALOG_WARNINGS_MD_RELATIVE);

  try {
    const stat = await fs.stat(rawDir);
    if (!stat.isDirectory()) {
      console.error(`Error: "${CATALOG_RAW_DIR_RELATIVE}" is not a directory.`);
      process.exit(1);
    }
  } catch {
    console.error(
      `Error: Raw PDF directory "${CATALOG_RAW_DIR_RELATIVE}" not found. Place official PDFs inside it before running \`pnpm run catalog:import\`.`,
    );
    process.exit(1);
  }

  const pdfFiles = await collectPdfFiles(rawDir);
  if (pdfFiles.length === 0) {
    console.error(`Error: No .pdf files found inside "${CATALOG_RAW_DIR_RELATIVE}".`);
    process.exit(1);
  }

  const rawTechniques = [];
  const warnings = [];

  for (const pdfPath of pdfFiles) {
    const relativePosix = path.relative(rawDir, pdfPath).split(path.sep).join('/');
    const rawText = await extractPdfLayoutText(pdfPath);
    const parsed = parseCatalogDocument(rawText, relativePosix);
    rawTechniques.push(...parsed.techniques);
    warnings.push(...parsed.warnings);
  }

  const finalizedTechniques = finalizeCatalogTechniques(rawTechniques, warnings);

  const dataset = {
    schemaVersion: CATALOG_DATASET_SCHEMA_VERSION,
    totalFilesProcessed: pdfFiles.length,
    techniques: finalizedTechniques,
  };

  await fs.mkdir(path.dirname(outputJsonPath), { recursive: true });
  await fs.writeFile(outputJsonPath, `${JSON.stringify(dataset, null, 2)}\n`, 'utf8');

  await fs.mkdir(path.dirname(warningsMdPath), { recursive: true });
  await fs.writeFile(
    warningsMdPath,
    formatWarningsMarkdown(pdfFiles.length, finalizedTechniques, warnings),
    'utf8',
  );

  const evaluableCount = finalizedTechniques.reduce(
    (sum, t) => sum + t.formulas.filter((f) => f.evaluable).length,
    0,
  );
  const totalFormulas = finalizedTechniques.reduce((sum, t) => sum + t.formulas.length, 0);

  console.log(
    `Catalog import complete: ${pdfFiles.length} PDFs processed, ${finalizedTechniques.length} techniques extracted, ${evaluableCount}/${totalFormulas} evaluable formulas, ${warnings.length} warnings.`,
  );
  console.log(`Dataset written to: ${CATALOG_OUTPUT_JSON_RELATIVE}`);
  console.log(`Warnings report written to: ${CATALOG_WARNINGS_MD_RELATIVE}`);
}

main().catch((err) => {
  console.error('Catalog import failed:', err);
  process.exit(1);
});
