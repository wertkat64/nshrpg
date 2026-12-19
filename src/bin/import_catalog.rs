#[cfg(target_arch = "wasm32")]
fn main() {}

#[cfg(not(target_arch = "wasm32"))]
fn main() {
    use std::collections::BTreeMap;
    use std::fs;
    use std::path::{Path, PathBuf};
    use std::process::{self, Command};

    use nshrpg::catalog::constants::{
        CATALOG_DATASET_SCHEMA_VERSION, CATALOG_OUTPUT_JSON_RELATIVE, CATALOG_RAW_DIR_RELATIVE,
        CATALOG_WARNINGS_MD_RELATIVE,
    };
    use nshrpg::catalog::parser::{finalize_catalog_techniques, parse_catalog_document};
    use nshrpg::catalog::types::{CatalogDataset, CatalogParseWarning, CatalogTechnique};

    let repo_root = std::env::current_dir().unwrap_or_else(|e| {
        eprintln!("Failed to determine current directory: {e}");
        process::exit(1);
    });

    let resolve_inside_repo = |rel: &str| -> PathBuf {
        let candidate = repo_root.join(rel);
        if rel.starts_with('/') || rel.split('/').any(|p| p == "..") {
            eprintln!("Security error: path escapes repository root: {rel}");
            process::exit(1);
        }
        candidate
    };

    fn collect_pdfs(dir: &Path, out: &mut Vec<PathBuf>) -> std::io::Result<()> {
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let path = entry.path();
            if path.is_dir() {
                collect_pdfs(&path, out)?;
            } else if path.is_file()
                && path
                    .extension()
                    .and_then(|e| e.to_str())
                    .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
            {
                out.push(path);
            }
        }
        Ok(())
    }

    let raw_dir = resolve_inside_repo(CATALOG_RAW_DIR_RELATIVE);
    let output_json_path = resolve_inside_repo(CATALOG_OUTPUT_JSON_RELATIVE);
    let warnings_md_path = resolve_inside_repo(CATALOG_WARNINGS_MD_RELATIVE);

    if !raw_dir.is_dir() {
        eprintln!(
            "Error: Raw PDF directory \"{CATALOG_RAW_DIR_RELATIVE}\" not found. Place official PDFs inside it before running `cargo run --bin import-catalog`."
        );
        process::exit(1);
    }

    let mut pdf_files = Vec::new();
    if let Err(err) = collect_pdfs(&raw_dir, &mut pdf_files) {
        eprintln!("Error scanning \"{CATALOG_RAW_DIR_RELATIVE}\": {err}");
        process::exit(1);
    }
    pdf_files.sort();

    if pdf_files.is_empty() {
        eprintln!("Error: No .pdf files found inside \"{CATALOG_RAW_DIR_RELATIVE}\".");
        process::exit(1);
    }

    let mut raw_techniques: Vec<CatalogTechnique> = Vec::new();
    let mut warnings: Vec<CatalogParseWarning> = Vec::new();

    for pdf_path in &pdf_files {
        let rel_posix = pdf_path
            .strip_prefix(&raw_dir)
            .unwrap_or(pdf_path)
            .to_string_lossy()
            .replace('\\', "/");

        let output = match Command::new("pdftotext")
            .arg("-layout")
            .arg(pdf_path)
            .arg("-")
            .output()
        {
            Ok(out) => out,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                eprintln!(
                    "Error: \"pdftotext\" binary not found. Install poppler-utils (e.g., `sudo apt install poppler-utils`) and re-run `cargo run --bin import-catalog`."
                );
                process::exit(1);
            }
            Err(err) => {
                eprintln!("Failed to execute pdftotext on {}: {err}", pdf_path.display());
                process::exit(1);
            }
        };

        if !output.status.success() {
            eprintln!(
                "pdftotext exited with status {} on {}",
                output.status,
                pdf_path.display()
            );
            process::exit(1);
        }

        let raw_text = String::from_utf8_lossy(&output.stdout);
        let parsed = parse_catalog_document(&raw_text, &rel_posix);
        raw_techniques.extend(parsed.techniques);
        warnings.extend(parsed.warnings);
    }

    let finalized = finalize_catalog_techniques(raw_techniques, &mut warnings);
    let evaluable_count: usize = finalized
        .iter()
        .map(|t| t.formulas.iter().filter(|f| f.evaluable).count())
        .sum();
    let total_formulas: usize = finalized.iter().map(|t| t.formulas.len()).sum();

    let dataset = CatalogDataset {
        schema_version: CATALOG_DATASET_SCHEMA_VERSION,
        total_files_processed: pdf_files.len(),
        techniques: finalized,
    };

    if let Some(parent) = output_json_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let json_text = serde_json::to_string_pretty(&dataset).unwrap_or_else(|e| {
        eprintln!("Failed to serialize catalog JSON: {e}");
        process::exit(1);
    });
    fs::write(&output_json_path, format!("{json_text}\n")).unwrap_or_else(|e| {
        eprintln!("Failed to write {}: {e}", output_json_path.display());
        process::exit(1);
    });

    // Format warnings markdown report
    let mut by_code: BTreeMap<&str, usize> = BTreeMap::new();
    let mut by_file: BTreeMap<&str, Vec<&CatalogParseWarning>> = BTreeMap::new();
    for w in &warnings {
        *by_code.entry(w.code.as_str()).or_insert(0) += 1;
        by_file.entry(&w.source_file).or_default().push(w);
    }

    let mut lines = vec![
        "# Catalog Import Warnings Report".to_string(),
        String::new(),
        "## Summary".to_string(),
        String::new(),
        format!("- **PDF files processed:** {}", pdf_files.len()),
        format!("- **Techniques extracted:** {}", dataset.techniques.len()),
        format!(
            "- **Formulas extracted:** {} ({} evaluable, {} non-STAT/special)",
            total_formulas,
            evaluable_count,
            total_formulas.saturating_sub(evaluable_count)
        ),
        format!("- **Total warnings:** {}", warnings.len()),
        String::new(),
    ];

    if !by_code.is_empty() {
        lines.push("## Warnings by Code".to_string());
        lines.push(String::new());
        for (code, count) in by_code {
            lines.push(format!("- `{code}`: {count}"));
        }
        lines.push(String::new());
    }

    if !by_file.is_empty() {
        lines.push("## Files with Warnings".to_string());
        lines.push(String::new());
        for (source_file, file_warnings) in by_file {
            lines.push(format!("### {source_file}"));
            lines.push(String::new());
            for warn in file_warnings {
                let tech_part = warn
                    .technique_name
                    .as_deref()
                    .map(|n| format!(" ({n})"))
                    .unwrap_or_default();
                lines.push(format!("- [`{}`]{tech_part}: {}", warn.code.as_str(), warn.detail));
            }
            lines.push(String::new());
        }
    } else {
        lines.push("No warnings reported across all processed PDF files.".to_string());
        lines.push(String::new());
    }

    if let Some(parent) = warnings_md_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&warnings_md_path, lines.join("\n")).unwrap_or_else(|e| {
        eprintln!("Failed to write {}: {e}", warnings_md_path.display());
        process::exit(1);
    });

    println!(
        "Catalog import complete: {} PDFs processed, {} techniques extracted, {}/{} evaluable formulas, {} warnings.",
        pdf_files.len(),
        dataset.techniques.len(),
        evaluable_count,
        total_formulas,
        warnings.len()
    );
    println!("Dataset written to: {CATALOG_OUTPUT_JSON_RELATIVE}");
    println!("Warnings report written to: {CATALOG_WARNINGS_MD_RELATIVE}");
}
