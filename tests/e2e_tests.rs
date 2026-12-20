#![cfg(not(target_arch = "wasm32"))]

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chromiumoxide::browser::{Browser, BrowserConfig};
use chromiumoxide::cdp::browser_protocol::emulation::SetDeviceMetricsOverrideParams;
use chromiumoxide::page::Page;
use futures::StreamExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

const POLL_INTERVAL: Duration = Duration::from_millis(25);
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(12);
const STAT_KEYS: [&str; 8] = ["NIN", "TAI", "GEN", "INT", "FUE", "AGI", "SM", "ESTAMINA"];

// ---------------------------------------------------------------------------
// Minimal built-in static file server for `dist/` (zero Node.js, zero external server)
// ---------------------------------------------------------------------------

fn content_type_for(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") => "application/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("wasm") => "application/wasm",
        Some("json") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    }
}

async fn start_dist_server() -> (SocketAddr, JoinHandle<()>) {
    let dist_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("dist");
    assert!(
        dist_dir.join("index.html").is_file(),
        "dist/index.html not found at {}. Run `trunk build --release` before running E2E tests.",
        dist_dir.display()
    );
    let dist_root = dist_dir.canonicalize().expect("canonicalize dist/");

    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind ephemeral localhost port");
    let addr = listener.local_addr().expect("local addr");

    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut socket, _)) = listener.accept().await else {
                break;
            };
            let root = dist_root.clone();
            tokio::spawn(async move {
                let mut buf = [0u8; 4096];
                let Ok(n) = socket.read(&mut buf).await else {
                    return;
                };
                if n == 0 {
                    return;
                }
                let req = String::from_utf8_lossy(&buf[..n]);
                let raw_path = req
                    .lines()
                    .next()
                    .and_then(|line| line.split_whitespace().nth(1))
                    .unwrap_or("/");
                let clean_path = raw_path.split('?').next().unwrap_or("/");
                let rel = clean_path.trim_start_matches('/');
                let candidate = if rel.is_empty() {
                    root.join("index.html")
                } else {
                    root.join(rel)
                };

                let resolved = candidate.canonicalize().ok().filter(|p| p.starts_with(&root));
                match resolved {
                    Some(file_path) if file_path.is_file() => match tokio::fs::read(&file_path).await {
                        Ok(body) => {
                            let ctype = content_type_for(&file_path);
                            let header = format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                                body.len()
                            );
                            let _ = socket.write_all(header.as_bytes()).await;
                            let _ = socket.write_all(&body).await;
                        }
                        Err(_) => {
                            let _ = socket
                                .write_all(b"HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                                .await;
                        }
                    },
                    _ => {
                        let _ = socket
                            .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .await;
                    }
                }
            });
        }
    });

    (addr, handle)
}

// ---------------------------------------------------------------------------
// Headless Chromium launcher & Playwright-like async page helpers
// ---------------------------------------------------------------------------

fn find_chrome_executable() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("CHROME_PATH") {
        let p = PathBuf::from(explicit);
        if p.is_file() {
            return Some(p);
        }
    }

    for candidate in [
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/snap/bin/chromium",
    ] {
        let p = PathBuf::from(candidate);
        if p.is_file() {
            return Some(p);
        }
    }

    if let Ok(home) = std::env::var("HOME") {
        let pw_cache = PathBuf::from(home).join(".cache/ms-playwright");
        if let Ok(entries) = std::fs::read_dir(pw_cache) {
            for entry in entries.flatten() {
                let p = entry.path().join("chrome-linux64/chrome");
                if p.is_file() {
                    return Some(p);
                }
                let p_alt = entry.path().join("chrome-linux/chrome");
                if p_alt.is_file() {
                    return Some(p_alt);
                }
            }
        }
    }

    None
}

struct E2eContext {
    browser: Browser,
    page: Page,
    base_url: String,
    handler_task: JoinHandle<()>,
    server_task: JoinHandle<()>,
    user_data_dir: PathBuf,
}

impl E2eContext {
    async fn launch() -> Self {
        let (addr, server_task) = start_dist_server().await;
        let base_url = format!("http://{addr}/");

        let unique = format!(
            "nshrpg-e2e-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        );
        let user_data_dir = std::env::temp_dir().join(unique);
        let _ = std::fs::create_dir_all(&user_data_dir);

        let mut builder = BrowserConfig::builder()
            .no_sandbox()
            .arg("--headless=new")
            .arg("--disable-gpu")
            .arg("--disable-dev-shm-usage")
            .arg("--disable-crash-reporter")
            .env("XDG_CONFIG_HOME", user_data_dir.to_string_lossy().to_string())
            .env("XDG_CACHE_HOME", user_data_dir.to_string_lossy().to_string())
            .window_size(1280, 800)
            .user_data_dir(&user_data_dir);

        if let Some(chrome) = find_chrome_executable() {
            builder = builder.chrome_executable(chrome);
        }

        let config = builder
            .build()
            .expect("build chromiumoxide BrowserConfig");

        let (browser, mut handler) = Browser::launch(config)
            .await
            .expect("launch headless Chromium (set CHROME_PATH or install chromium)");

        let handler_task = tokio::spawn(async move {
            while let Some(_event) = handler.next().await {}
        });

        let page = browser.new_page("about:blank").await.expect("open blank page");

        // Capture any uncaught page errors / console.error calls across navigations
        page.evaluate_on_new_document(
            r#"
            window.__e2eErrors = [];
            window.addEventListener('error', (e) => {
                window.__e2eErrors.push('pageerror: ' + (e.message || String(e.error)));
            });
            window.addEventListener('unhandledrejection', (e) => {
                window.__e2eErrors.push('rejection: ' + String(e.reason));
            });
            const origConsoleError = console.error.bind(console);
            console.error = (...args) => {
                window.__e2eErrors.push('console.error: ' + args.map(String).join(' '));
                origConsoleError(...args);
            };
            "#,
        )
        .await
        .expect("install error tracker");

        let ctx = Self {
            browser,
            page,
            base_url,
            handler_task,
            server_task,
            user_data_dir,
        };
        ctx.goto_clean().await;
        ctx
    }

    async fn goto_clean(&self) {
        self.page
            .goto(&self.base_url)
            .await
            .expect("navigate to app");
        self.wait_testid("tab-dashboard").await;
        self.eval_void("window.localStorage.clear()").await;
        self.reload().await;
    }

    async fn reload(&self) {
        self.page.reload().await.expect("reload page");
        self.wait_testid("tab-dashboard").await;
    }

    async fn close(mut self) {
        let _ = self.browser.close().await;
        self.handler_task.abort();
        self.server_task.abort();
        let _ = std::fs::remove_dir_all(&self.user_data_dir);
    }

    async fn eval_string(&self, expr: &str) -> String {
        let wrapped = format!("(() => {{ {expr} }})()");
        self.page
            .evaluate(wrapped)
            .await
            .unwrap_or_else(|e| panic!("eval_string failed for `{expr}`: {e}"))
            .into_value::<String>()
            .unwrap_or_default()
    }

    async fn eval_bool(&self, expr: &str) -> bool {
        let wrapped = format!("(() => {{ return Boolean((() => {{ {expr} }})()); }})()");
        self.page
            .evaluate(wrapped)
            .await
            .unwrap_or_else(|e| panic!("eval_bool failed for `{expr}`: {e}"))
            .into_value::<bool>()
            .unwrap_or(false)
    }

    async fn eval_i64(&self, expr: &str) -> i64 {
        let wrapped = format!("(() => {{ {expr} }})()");
        self.page
            .evaluate(wrapped)
            .await
            .unwrap_or_else(|e| panic!("eval_i64 failed for `{expr}`: {e}"))
            .into_value::<i64>()
            .unwrap_or(0)
    }

    async fn eval_void(&self, expr: &str) {
        let wrapped = format!("(() => {{ {expr} }})()");
        let _ = self
            .page
            .evaluate(wrapped)
            .await
            .unwrap_or_else(|e| panic!("eval_void failed for `{expr}`: {e}"));
    }

    async fn wait_until<F, Fut>(&self, desc: &str, mut predicate: F)
    where
        F: FnMut() -> Fut,
        Fut: std::future::Future<Output = bool>,
    {
        let start = Instant::now();
        while start.elapsed() < DEFAULT_TIMEOUT {
            if predicate().await {
                return;
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
        let body_snippet = self
            .eval_string("return (document.body?.innerText || '').slice(0, 600);")
            .await;
        panic!(
            "Timed out after {:?} waiting for: {desc}\nPage text preview:\n{body_snippet}",
            DEFAULT_TIMEOUT
        );
    }

    async fn wait_selector(&self, selector: &str) {
        let sel_json = serde_json::to_string(selector).unwrap();
        self.wait_until(&format!("selector `{selector}` visible"), || async {
            self.eval_bool(&format!("return document.querySelector({sel_json}) !== null;"))
                .await
        })
        .await;
    }

    async fn wait_testid(&self, testid: &str) {
        self.wait_selector(&format!(r#"[data-testid="{testid}"]"#))
            .await;
    }

    async fn wait_count(&self, selector: &str, expected: i64) {
        let sel_json = serde_json::to_string(selector).unwrap();
        self.wait_until(
            &format!("selector `{selector}` count == {expected}"),
            || async {
                self.eval_i64(&format!(
                    "return document.querySelectorAll({sel_json}).length;"
                ))
                .await
                    == expected
            },
        )
        .await;
    }

    async fn click_selector(&self, selector: &str) {
        self.wait_selector(selector).await;
        let sel_json = serde_json::to_string(selector).unwrap();
        self.eval_void(&format!(
            "const el = document.querySelector({sel_json}); el.scrollIntoView({{block:'center'}}); el.click();"
        ))
        .await;
    }

    async fn click_testid(&self, testid: &str) {
        self.click_selector(&format!(r#"[data-testid="{testid}"]"#))
            .await;
    }

    async fn fill_testid(&self, testid: &str, value: &str) {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        self.wait_selector(&sel).await;
        let sel_json = serde_json::to_string(&sel).unwrap();
        let val_json = serde_json::to_string(value).unwrap();
        self.eval_void(&format!(
            r#"
            const el = document.querySelector({sel_json});
            el.focus();
            const proto = el instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement.prototype
                : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            if (setter) setter.call(el, {val_json});
            else el.value = {val_json};
            el.dispatchEvent(new Event('input', {{ bubbles: true }}));
            el.dispatchEvent(new Event('change', {{ bubbles: true }}));
            "#
        ))
        .await;
    }

    async fn select_testid(&self, testid: &str, value: &str) {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        self.wait_selector(&sel).await;
        let sel_json = serde_json::to_string(&sel).unwrap();
        let val_json = serde_json::to_string(value).unwrap();
        self.eval_void(&format!(
            r#"
            const el = document.querySelector({sel_json});
            el.value = {val_json};
            el.dispatchEvent(new Event('change', {{ bubbles: true }}));
            el.dispatchEvent(new Event('input', {{ bubbles: true }}));
            "#
        ))
        .await;
    }

    async fn press_key_testid(&self, testid: &str, key: &str) {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        self.wait_selector(&sel).await;
        let sel_json = serde_json::to_string(&sel).unwrap();
        let key_json = serde_json::to_string(key).unwrap();
        self.eval_void(&format!(
            r#"
            const el = document.querySelector({sel_json});
            el.focus();
            el.dispatchEvent(new KeyboardEvent('keydown', {{ key: {key_json}, bubbles: true, cancelable: true }}));
            "#
        ))
        .await;
    }

    async fn expect_text_testid(&self, testid: &str, expected: &str) {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        let sel_json = serde_json::to_string(&sel).unwrap();
        self.wait_until(&format!("{testid} text == `{expected}`"), || async {
            let txt = self
                .eval_string(&format!(
                    "return (document.querySelector({sel_json})?.textContent || '').trim();"
                ))
                .await;
            txt == expected
        })
        .await;
    }

    async fn expect_contains_testid(&self, testid: &str, needle: &str) {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        let sel_json = serde_json::to_string(&sel).unwrap();
        self.wait_until(&format!("{testid} contains `{needle}`"), || async {
            let txt = self
                .eval_string(&format!(
                    "return (document.querySelector({sel_json})?.textContent || '').trim();"
                ))
                .await;
            txt.contains(needle)
        })
        .await;
    }

    async fn expect_contains_selector(&self, selector: &str, needle: &str) {
        let sel_json = serde_json::to_string(selector).unwrap();
        self.wait_until(&format!("{selector} contains `{needle}`"), || async {
            let txt = self
                .eval_string(&format!(
                    "return (document.querySelector({sel_json})?.textContent || '').trim();"
                ))
                .await;
            txt.contains(needle)
        })
        .await;
    }

    async fn expect_attr_testid(&self, testid: &str, attr: &str, expected: &str) {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        let sel_json = serde_json::to_string(&sel).unwrap();
        let attr_json = serde_json::to_string(attr).unwrap();
        self.wait_until(&format!("{testid}[{attr}] == `{expected}`"), || async {
            let v = self
                .eval_string(&format!(
                    "return document.querySelector({sel_json})?.getAttribute({attr_json}) ?? '';"
                ))
                .await;
            v == expected
        })
        .await;
    }

    async fn is_disabled_testid(&self, testid: &str) -> bool {
        let sel = format!(r#"[data-testid="{testid}"]"#);
        let sel_json = serde_json::to_string(&sel).unwrap();
        self.eval_bool(&format!(
            "return Boolean(document.querySelector({sel_json})?.disabled);"
        ))
        .await
    }

    async fn set_stat(&self, key: &str, value: f64) {
        self.fill_testid(&format!("stat-slider-{key}"), &format!("{value}"))
            .await;
        self.expect_text_testid(&format!("stat-value-{key}"), &format!("{value:.1}"))
            .await;
    }

    async fn set_stats(&self, values: [f64; 8]) {
        for (k, v) in STAT_KEYS.iter().zip(values) {
            self.set_stat(k, v).await;
        }
    }

    async fn set_viewport(&self, width: i64, height: i64) {
        let params = SetDeviceMetricsOverrideParams::builder()
            .width(width)
            .height(height)
            .device_scale_factor(1.0)
            .mobile(width < 600)
            .build()
            .unwrap();
        self.page
            .execute(params)
            .await
            .expect("set viewport metrics");
    }

    async fn assert_no_horizontal_overflow(&self, label: &str) {
        let overflow = self
            .eval_i64("return document.documentElement.scrollWidth - document.documentElement.clientWidth;")
            .await;
        assert!(
            overflow <= 0,
            "Horizontal overflow detected on {label}: {overflow}px"
        );
    }

    async fn assert_no_runtime_errors(&self) {
        let errs = self
            .eval_string("return (window.__e2eErrors || []).join(' | ');")
            .await;
        assert!(
            errs.is_empty(),
            "Unexpected browser console/page errors: {errs}"
        );
    }
}

// ---------------------------------------------------------------------------
// 1. Calculator E2E: baseline, live sliders/buttons, rank progression, caps, reset, responsive
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_calculator_baseline_ranks_caps_reset_and_responsive() {
    let ctx = E2eContext::launch().await;

    ctx.click_testid("tab-editor").await;
    ctx.wait_testid("rank-badge").await;

    // Baseline state (8 x 0.5 = 4 / 35.5)
    let title = ctx.eval_string("return document.title;").await;
    assert_eq!(title, "NSHRPG — Fichas y Calculadora de STATs");
    for key in STAT_KEYS {
        ctx.expect_text_testid(&format!("stat-value-{key}"), "0.5")
            .await;
        let inc_html = ctx
            .eval_string(&format!(
                r#"return document.querySelector('[data-testid="stat-inc-{key}"]')?.outerHTML || 'MISSING';"#
            ))
            .await;
        assert!(
            ctx.is_disabled_testid(&format!("stat-dec-{key}")).await,
            "expected stat-dec-{key} to be disabled"
        );
        assert!(
            !ctx.is_disabled_testid(&format!("stat-inc-{key}")).await,
            "expected stat-inc-{key} to be enabled, got: {inc_html}"
        );
    }
    ctx.expect_text_testid("total-points", "4 / 35.5").await;
    ctx.expect_text_testid("rank-badge", "Sin rango (Incompleto)")
        .await;
    ctx.expect_text_testid("derived-vit", "1575").await;
    ctx.expect_text_testid("derived-ch", "75").await;
    ctx.expect_text_testid("derived-speed", "5").await;
    ctx.expect_text_testid("derived-res", "0%").await;
    ctx.expect_text_testid("derived-ref", "1").await;
    ctx.expect_text_testid("derived-per", "1").await;
    ctx.expect_attr_testid("special-sm-seals", "data-active", "false")
        .await;

    // Live updates via sliders & + buttons -> Rank D -> Rank S + special effects
    ctx.set_stats([2.0, 2.0, 2.0, 2.0, 0.5, 2.0, 1.5, 1.5])
        .await;
    for _ in 0..3 {
        ctx.click_testid("stat-inc-FUE").await;
    }
    ctx.expect_text_testid("stat-value-FUE", "2.0").await;
    ctx.expect_text_testid("total-points", "15 / 35.5").await;
    ctx.expect_text_testid("rank-badge", "Rango D").await;
    ctx.wait_testid("validation-valid").await;

    // High derived attributes & one-handed seals at SM 5.0
    ctx.set_stat("FUE", 5.0).await;
    assert!(ctx.is_disabled_testid("stat-inc-FUE").await);
    ctx.expect_text_testid("derived-vit", "2250").await;
    ctx.expect_text_testid("derived-res", "25%").await;
    ctx.set_stat("ESTAMINA", 4.0).await;
    ctx.set_stat("SM", 5.0).await;
    ctx.expect_text_testid("derived-ch", "650").await;
    ctx.expect_attr_testid("special-sm-seals", "data-active", "true")
        .await;

    // Rank C forbids 4.5 (CAP_UNDER_RANK_B) -> decrement resolves to valid
    ctx.set_stats([4.5, 1.5, 1.5, 1.5, 1.5, 1.5, 1.5, 2.5])
        .await;
    ctx.expect_text_testid("rank-badge", "Rango C").await;
    ctx.wait_testid("validation-issue-CAP_UNDER_RANK_B").await;
    ctx.click_testid("stat-dec-NIN").await;
    ctx.expect_text_testid("stat-value-NIN", "4.0").await;
    ctx.wait_count(r#"[data-testid="validation-issue-CAP_UNDER_RANK_B"]"#, 0)
        .await;
    ctx.wait_testid("validation-valid").await;

    // Rank B / A / S / OverLimit progression
    ctx.set_stats([2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5, 2.5])
        .await;
    ctx.expect_text_testid("rank-badge", "Rango B").await;
    ctx.expect_contains_testid("promotion-notice", "20*").await;

    ctx.set_stats([4.0, 4.0, 4.0, 4.0, 4.0, 4.0, 4.0, 3.0])
        .await;
    ctx.expect_text_testid("rank-badge", "Rango S").await;
    ctx.wait_testid("validation-valid").await;

    ctx.set_stats([5.0, 5.0, 5.0, 5.0, 4.0, 4.0, 4.0, 4.0])
        .await;
    ctx.expect_text_testid("rank-badge", "Excede máximo").await;
    ctx.wait_testid("validation-issue-TOTAL_ABOVE_MAX").await;

    // Reset returns to baseline
    ctx.click_testid("reset-stats-btn").await;
    ctx.expect_text_testid("total-points", "4 / 35.5").await;
    ctx.expect_text_testid("rank-badge", "Sin rango (Incompleto)")
        .await;

    // Zero horizontal overflow on Desktop & Mobile
    ctx.set_viewport(1280, 800).await;
    ctx.assert_no_horizontal_overflow("calculator desktop").await;
    ctx.set_viewport(390, 844).await;
    ctx.assert_no_horizontal_overflow("calculator mobile").await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 2. Characters E2E: CRUD, STAT*100 formulas, validation, reload persistence
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_characters_crud_formulas_and_reload_persistence() {
    let ctx = E2eContext::launch().await;

    ctx.wait_testid("dashboard-empty").await;
    ctx.click_testid("dashboard-new-btn").await;

    // Empty name triggers inline error
    ctx.click_testid("editor-save-btn").await;
    ctx.wait_testid("profile-name-error").await;

    ctx.fill_testid("profile-name", "Sasuke Uchiha").await;
    ctx.fill_testid("profile-village", "Konohagakure").await;
    ctx.select_testid("profile-ninja-rank", "Chūnin").await;
    ctx.fill_testid("profile-specialty", "Clan Uchiha · Katon")
        .await;

    ctx.set_stats([5.0, 5.0, 3.0, 2.5, 4.0, 2.5, 2.0, 2.0])
        .await;

    // Custom technique 1: (TAI * 0.5) + (FUE * 0.6) => 490
    ctx.click_testid("tech-add-btn").await;
    ctx.fill_testid("tech-input-name", "Patada Giratoria").await;
    ctx.select_testid("tech-input-category", "TAIJUTSU").await;
    ctx.select_testid("tech-input-rank", "D").await;
    ctx.select_testid("tech-input-effect-type", "DAMAGE").await;
    ctx.fill_testid("tech-input-formula", "(TAI * 0.5) + (FUE * 0.6)")
        .await;
    ctx.expect_contains_testid("tech-formula-preview", "490")
        .await;
    ctx.click_testid("tech-save-btn").await;

    // Custom technique 2: NIN * 1,10 => 550 (comma decimal)
    ctx.click_testid("tech-add-btn").await;
    ctx.fill_testid("tech-input-name", "Katon: Gōkakyū").await;
    ctx.select_testid("tech-input-category", "NINJUTSU").await;
    ctx.select_testid("tech-input-rank", "C").await;
    ctx.fill_testid("tech-input-chakra", "150").await;
    ctx.fill_testid("tech-input-formula", "NIN * 1,10").await;
    ctx.expect_contains_testid("tech-formula-preview", "550")
        .await;
    ctx.click_testid("tech-save-btn").await;

    // Invalid formula (division by zero) disables save
    ctx.click_testid("tech-add-btn").await;
    ctx.fill_testid("tech-input-name", "Fórmula Rota").await;
    ctx.fill_testid("tech-input-formula", "NIN / 0").await;
    ctx.wait_testid("tech-formula-error").await;
    assert!(ctx.is_disabled_testid("tech-save-btn").await);
    ctx.click_testid("tech-cancel-btn").await;

    ctx.wait_count(r#"[data-testid^="tech-calc-"]"#, 2).await;

    // Save -> reload -> persisted in localStorage v2
    ctx.click_testid("editor-save-btn").await;
    ctx.click_testid("tab-dashboard").await;
    ctx.wait_count(r#"[data-testid^="character-card-"]"#, 1)
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="character-card-"]"#, "Sasuke Uchiha")
        .await;

    let raw_storage = ctx
        .eval_string(r#"return window.localStorage.getItem('nshrpg.characters.v1') || '';"#)
        .await;
    let parsed_json: serde_json::Value =
        serde_json::from_str(&raw_storage).expect("valid characters storage JSON");
    assert_eq!(parsed_json["version"], 2);

    ctx.reload().await;
    ctx.wait_count(r#"[data-testid^="character-card-"]"#, 1)
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="character-card-"]"#, "Sasuke Uchiha")
        .await;

    // Delete with confirmation restores empty state
    ctx.click_selector(r#"[data-testid^="card-delete-"]"#)
        .await;
    ctx.click_selector(r#"[data-testid^="card-delete-confirm-"]"#)
        .await;
    ctx.wait_testid("dashboard-empty").await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 3. Glossary E2E: lazy fetch (766 techniques), search, filters, requirements, picker modal
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_glossary_lazy_fetch_filters_requirements_and_picker() {
    let ctx = E2eContext::launch().await;

    const MAEGAN_ID: &str = "general/armas/maegan";
    const MIZUAME_ID: &str = "general/ninjutsu-elemental-suiton/suiton-mizuame-nabara";

    // Seed saved character (NIN 4.0 -> 580, INT 2.0 -> misses 3 INT)
    ctx.click_testid("dashboard-new-btn").await;
    ctx.fill_testid("profile-name", "Mei Terumī").await;
    ctx.set_stats([4.0, 2.0, 2.0, 2.0, 2.0, 3.0, 3.0, 2.0])
        .await;
    ctx.click_testid("editor-save-btn").await;

    // Open Glossary -> lazy fetch loads 766 techniques
    ctx.click_testid("tab-glossary").await;
    ctx.wait_testid("glossary-view").await;
    ctx.expect_contains_testid("glossary-results-count", "766")
        .await;

    // Search + Village + Rank filter + expand description
    ctx.fill_testid("glossary-search-input", "jarabe").await;
    ctx.select_testid("glossary-filter-village", "General")
        .await;
    ctx.select_testid("glossary-filter-rank", "C").await;
    ctx.wait_testid(&format!("glossary-card-{MIZUAME_ID}")).await;
    ctx.click_testid(&format!("glossary-expand-{MIZUAME_ID}"))
        .await;
    ctx.expect_contains_testid(
        &format!("glossary-desc-{MIZUAME_ID}"),
        "Uso 1 (Ofensivo)",
    )
    .await;

    // Evaluate Maegan with saved character
    ctx.click_testid("glossary-filter-reset-btn").await;
    ctx.fill_testid("glossary-search-input", "maegan").await;
    ctx.wait_testid(&format!("glossary-card-{MAEGAN_ID}")).await;

    let char_val = ctx
        .eval_string(
            r#"
            const sel = document.querySelector('[data-testid="glossary-character-select"]');
            const opt = Array.from(sel.options).find(o => o.textContent.includes('Mei Terumī'));
            return opt ? opt.value : '';
            "#,
        )
        .await;
    assert!(!char_val.is_empty(), "expected Mei Terumī option in glossary character select");
    ctx.select_testid("glossary-character-select", &char_val)
        .await;

    ctx.expect_contains_testid(&format!("glossary-calc-{MAEGAN_ID}-0"), "580")
        .await;
    ctx.expect_contains_testid(&format!("glossary-req-{MAEGAN_ID}"), "3 NIN ✓")
        .await;
    ctx.expect_contains_testid(&format!("glossary-req-{MAEGAN_ID}"), "3 INT ✗")
        .await;

    // Pick Maegan from Catalog Picker modal inside Editor
    ctx.click_testid("tab-editor").await;
    ctx.click_testid("tech-add-from-catalog-btn").await;
    ctx.wait_testid("catalog-picker-modal").await;
    ctx.fill_testid("catalog-picker-search-input", "maegan")
        .await;
    ctx.click_testid(&format!("catalog-picker-add-{MAEGAN_ID}"))
        .await;
    assert!(
        ctx.is_disabled_testid(&format!("catalog-picker-add-{MAEGAN_ID}"))
            .await
    );
    ctx.click_testid("catalog-picker-close-btn").await;
    ctx.wait_count(r#"[data-testid^="tech-catalog-badge-"]"#, 1)
        .await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 4. i18n E2E: live ES <-> EN switching, document.title/<html lang>, reload persistence, bilingual .md
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_i18n_live_es_en_switching_persistence_and_bilingual_markdown() {
    let ctx = E2eContext::launch().await;

    // Clean default is Spanish
    assert_eq!(
        ctx.eval_string("return document.documentElement.lang;")
            .await,
        "es"
    );
    ctx.expect_attr_testid("locale-es-btn", "aria-pressed", "true")
        .await;
    ctx.expect_text_testid("tab-editor", "Calculadora / Ficha")
        .await;

    // Switch live ES -> EN without reload
    ctx.click_testid("locale-en-btn").await;
    assert_eq!(
        ctx.eval_string("return document.documentElement.lang;")
            .await,
        "en"
    );
    assert_eq!(
        ctx.eval_string("return document.title;").await,
        "NSHRPG — Character Sheets & STATs Calculator"
    );
    ctx.expect_attr_testid("locale-en-btn", "aria-pressed", "true")
        .await;
    ctx.expect_text_testid("tab-editor", "Calculator / Sheet")
        .await;

    // Persists across reload
    ctx.reload().await;
    assert_eq!(
        ctx.eval_string("return document.documentElement.lang;")
            .await,
        "en"
    );
    ctx.expect_text_testid("tab-editor", "Calculator / Sheet")
        .await;

    // Import Spanish Markdown while UI is EN -> 0 warnings, English preview badges
    let spanish_md = "# Zabuza Momochi\n\n- **Aldea:** Kirigakure\n- **Rango Ninja:** Independiente\n\n## STATs\n- **NIN:** 3.5\n- **TAI:** 4.5\n- **GEN:** 2.0\n- **INT:** 3.5\n- **FUE:** 4.5\n- **AGI:** 4.0\n- **SM:** 2.5\n- **ESTAMINA:** 2.0\n\n## Técnicas\n\n### Kubikiribōchō\n- **Categoría:** Armas\n- **Rango:** Especial\n- **Tipo:** Daño\n- **Fórmula:** FUE * 1.0\n";

    ctx.click_testid("dashboard-import-btn").await;
    ctx.fill_testid("md-textarea", spanish_md).await;
    ctx.wait_count(r#"[data-testid="md-warnings"]"#, 0).await;
    ctx.expect_contains_testid("md-preview", "Weapons · Rank Special")
        .await;
    ctx.expect_contains_testid("md-preview", "Damage: 450")
        .await;
    ctx.click_testid("md-load-editor-btn").await;
    assert_eq!(
        ctx.eval_string(r#"return document.querySelector('[data-testid="profile-ninja-rank"]')?.value || '';"#)
            .await,
        "Independent"
    );

    // Switch back to ES and import English Markdown -> Spanish preview badges
    ctx.click_testid("locale-es-btn").await;
    let english_md = "# Tenten\n\n- **Village:** Konohagakure\n- **Ninja Rank:** Independent\n\n## Attributes\n- **Ninjutsu:** 1.5\n- **Taijutsu:** 4.0\n- **Genjutsu:** 1.0\n- **Intelligence:** 3.5\n- **Strength:** 3.0\n- **Agility:** 4.5\n- **Hand Seals:** 1.5\n- **Stamina:** 2.5\n\n## Techniques\n\n### Kunai Barrage\n- **Category:** Weapons\n- **Rank:** Special\n- **Effect Type:** Damage\n- **Formula:** TAI * 1.0\n";

    ctx.click_testid("editor-import-btn").await;
    ctx.fill_testid("md-textarea", english_md).await;
    ctx.wait_count(r#"[data-testid="md-warnings"]"#, 0).await;
    ctx.expect_contains_testid("md-preview", "Armas · Rango Especial")
        .await;
    ctx.expect_contains_testid("md-preview", "Daño: 400").await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 5. Combat E2E: setup from saved char, fast badge composer (*def + Joubu 1xC), accordions, undo
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_combat_fast_badge_composer_accordions_and_undo() {
    let ctx = E2eContext::launch().await;

    // Create a character with passive "Joubu"
    ctx.click_testid("dashboard-new-btn").await;
    ctx.fill_testid("profile-name", "Renji").await;
    ctx.click_testid("tech-add-btn").await;
    ctx.fill_testid("tech-input-name", "Joubu").await;
    ctx.select_testid("tech-input-category", "PASSIVE").await;
    ctx.click_testid("tech-save-btn").await;
    ctx.click_testid("editor-save-btn").await;

    // Send Renji to Combat from Dashboard
    ctx.click_testid("tab-dashboard").await;
    ctx.click_selector(r#"[data-testid^="card-combat-"]"#).await;

    ctx.wait_testid("combat-setup-panel").await;
    ctx.fill_testid("combat-setup-vit-slot-attacker-1", "2500")
        .await;
    ctx.fill_testid("combat-setup-vel-slot-attacker-1", "9")
        .await;
    ctx.click_testid("combat-setup-start").await;

    // Round 1 Turn 1 active, accordions collapsed by default
    ctx.expect_contains_testid("combat-round-badge", "Ronda 1")
        .await;
    ctx.expect_contains_testid("combat-active-turn", "Renji · VEL 9")
        .await;
    ctx.expect_contains_testid("combat-summary-vit-slot-attacker-1", "2500")
        .await;
    ctx.wait_count(
        r#"[data-testid="combat-accordion-body-slot-attacker-1"]"#,
        0,
    )
    .await;

    // Fast badge composer: "*def" -> suggestions appear -> Tab adds badge
    ctx.wait_testid("combat-form-skill-input").await;
    ctx.fill_testid("combat-form-skill-input", "*def").await;
    ctx.wait_testid("combat-form-suggestions").await;
    ctx.press_key_testid("combat-form-skill-input", "Tab").await;
    ctx.wait_count(r#"span[data-testid^="combat-form-token-"]"#, 1)
        .await;

    // Stack passive "Joubu" with Tab, toggle 1xC, press Enter to log
    ctx.fill_testid("combat-form-skill-input", "jou").await;
    ctx.wait_selector(r#"[data-testid^="combat-form-pick-sheet-"]"#)
        .await;
    ctx.press_key_testid("combat-form-skill-input", "Tab").await;
    ctx.click_selector(r#"[data-testid^="combat-form-token-1xc-"]"#)
        .await;
    ctx.press_key_testid("combat-form-skill-input", "Enter")
        .await;

    // Logged entry shows combo badges + NCA didn't consume attacker actions (still 3/3 ACC)
    ctx.wait_count(r#"[data-testid^="combat-log-entry-"]"#, 1)
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="combat-log-entry-"]"#, "Defender / Bloqueo")
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="combat-log-entry-"]"#, "Joubu")
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="combat-log-entry-"]"#, "1xC")
        .await;
    ctx.expect_contains_testid("combat-attacker-actions", "3/3 ACC")
        .await;

    // Expand Renji's accordion -> verify passive tracking
    ctx.click_testid("combat-accordion-toggle-slot-attacker-1")
        .await;
    ctx.wait_testid("combat-accordion-body-slot-attacker-1")
        .await;
    ctx.expect_contains_testid("combat-accordion-body-slot-attacker-1", "Joubu")
        .await;

    // Undo removes the logged entry cleanly
    ctx.click_testid("combat-undo-btn").await;
    ctx.wait_count(r#"[data-testid^="combat-log-entry-"]"#, 0)
        .await;

    // Zero horizontal overflow on desktop & mobile
    ctx.set_viewport(1280, 800).await;
    ctx.assert_no_horizontal_overflow("combat desktop").await;
    ctx.set_viewport(390, 844).await;
    ctx.assert_no_horizontal_overflow("combat mobile").await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 6. Personal Ability Sheet Side Panel E2E: local JSON upload, Habbo <=100 split, CD copy, persistence
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_combat_personal_ability_sheet_search_and_per_line_copy() {
    let ctx = E2eContext::launch().await;

    // Go to Combat tab -> personal ability sheet is absent by default (no private sheet bundled)
    ctx.click_testid("tab-combat").await;
    ctx.wait_testid("ability-sheet-toolbar").await;
    ctx.wait_count(r#"[data-testid="ability-sheet-panel"]"#, 0)
        .await;
    ctx.wait_testid("ability-sheet-import-btn").await;

    // Upload an invalid JSON file -> error notice shown, panel stays closed
    ctx.eval_void(
        r#"
        const input = document.querySelector('[data-testid="ability-sheet-file-input"]');
        const dt = new DataTransfer();
        dt.items.add(new File(['{bad json'], 'broken.json', { type: 'application/json' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        "#,
    )
    .await;
    ctx.wait_testid("app-notice").await;
    ctx.expect_contains_testid("app-notice", "no es válido")
        .await;
    ctx.wait_count(r#"[data-testid="ability-sheet-panel"]"#, 0)
        .await;

    // Upload a valid synthetic personal ability sheet JSON ->
    // 1) side panel appears next to combat calculator
    // 2) character is auto-registered in Dashboard (1) and linked ("Stats ficha")
    // 3) character is auto-added to Combat Setup Attacker 1 (2500 VIT / 775 CH / 9 VEL / 5 INT)
    ctx.eval_void(
        r#"
        const sampleSheet = {
            version: 1,
            profileName: "Shinobi Prueba",
            village: "Konohagakure",
            ninjaRank: "Jounin",
            specialty: "Suiton · Genjutsu",
            vitBonus: 250,
            chBonus: 25,
            armorResBonus: 5,
            defaultStats: { NIN: 5.0, TAI: 0.5, GEN: 4.5, FUE: 5.0, INT: 5.0, AGI: 4.5, ESTAMINA: 5.0, SM: 5.0 },
            defaultWeapons: { shuriken: 290, kunai: 300, senbon: 285, fuumaShuriken: 360, weapon: 375 },
            quickHeaderLines: [
                { id: "hdr-stats", label: "Stats combate", template: "[{{VIT}} VIT, {{CH}} CH, {{VEL}} VEL, {{RES_WITH_ARMOR}} RES, {{PER}} PER, {{REF}} REF]" }
            ],
            tabs: [
                { id: "offensive", label: "Ofensivos" },
                { id: "special", label: "Especiales" }
            ],
            abilities: [
                {
                    id: "offensive-cadenas-prueba",
                    tabId: "offensive",
                    section: "FUUINJUTSU",
                    title: "Cadenas de Sellado",
                    sm: "NRS",
                    classification: "FUUIN",
                    rank: "A",
                    notes: [],
                    lines: [
                        {
                            id: "offensive-cadenas-prueba-l1",
                            isPrimary: true,
                            ch: "[50 CH]",
                            cd: "[1 uso cada 3R]",
                            template: "*Cadenas de Sellado [50 CH] [Alc. 7, A1. Persec.] [Requiere DEF. Todos los Ángulos] (3A Paralizado. Ignora reducciones de masa hasta Rango A. 3 REF)"
                        }
                    ]
                },
                {
                    id: "offensive-ilusion-mental",
                    tabId: "offensive",
                    section: "GENJUTSU",
                    title: "Ilusión Mental",
                    sm: "NRS",
                    classification: "GEN Visual",
                    rank: "B",
                    notes: [],
                    lines: [
                        {
                            id: "offensive-ilusion-mental-l1",
                            isPrimary: true,
                            ch: "[35 CH]",
                            cd: "[1 uso cada 2R]",
                            template: "*Ilusión Mental [35 CH] [Alc. 4] (-{{GEN * 1.4}} daño mental. 3 PER)"
                        }
                    ]
                },
                {
                    id: "special-esfera-espiral",
                    tabId: "special",
                    section: "ESPECIAL",
                    title: "Esfera Espiral",
                    sm: "NRS",
                    classification: "NIN",
                    rank: "S",
                    notes: ["Si el objetivo cae, queda desintegrado."],
                    lines: [
                        {
                            id: "special-esfera-espiral-l1",
                            isPrimary: true,
                            ch: "[55 CH]",
                            cd: "[1 uso cada 4R]",
                            template: "*Esfera Espiral [55 CH] [Alc. 1 o Alc. 6] (-{{round(NIN * 2.15)}} y HEM 15% por 4A. 4 REF)"
                        },
                        {
                            id: "special-esfera-espiral-l2",
                            isPrimary: false,
                            ch: "",
                            cd: "",
                            template: "(3A Desorientado y 4 casillas atrás. Derribado)"
                        }
                    ]
                }
            ]
        };
        const input = document.querySelector('[data-testid="ability-sheet-file-input"]');
        const dt = new DataTransfer();
        dt.items.add(new File([JSON.stringify(sampleSheet)], 'sheet.json', { type: 'application/json' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        "#,
    )
    .await;

    ctx.wait_testid("ability-sheet-panel").await;
    ctx.expect_contains_testid("tab-dashboard", "(1)").await;
    ctx.expect_contains_testid("ability-sheet-panel", "Stats ficha")
        .await;
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="combat-setup-name-slot-attacker-1"]')?.value || '';"#
        )
        .await,
        "Shinobi Prueba"
    );
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="combat-setup-vit-slot-attacker-1"]')?.value || '';"#
        )
        .await,
        "2500"
    );
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="combat-setup-ch-slot-attacker-1"]')?.value || '';"#
        )
        .await,
        "775"
    );
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="combat-setup-vel-slot-attacker-1"]')?.value || '';"#
        )
        .await,
        "9"
    );
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="combat-setup-int-slot-attacker-1"]')?.value || '';"#
        )
        .await,
        "5"
    );
    ctx.expect_contains_testid(
        "ability-sheet-line-text-hdr-stats",
        "[2500 VIT, 775 CH, 9 VEL, 30 RES, 3 PER, 3 REF]",
    )
    .await;

    // Search "cadenas" -> verify Habbo <= 100-char bubble split
    ctx.fill_testid("ability-sheet-search", "cadenas").await;
    ctx.wait_testid("ability-sheet-card-offensive-cadenas-prueba")
        .await;
    ctx.expect_contains_testid(
        "ability-sheet-line-text-offensive-cadenas-prueba-l1",
        "*Cadenas de Sellado [50 CH] [Alc. 7, A1. Persec.] [Requiere DEF. Todos los Ángulos] (3A Paralizado)",
    )
    .await;
    ctx.expect_contains_testid(
        "ability-sheet-line-text-offensive-cadenas-prueba-l1-p2",
        "(Ignora reducciones de masa hasta Rango A. 3 REF)",
    )
    .await;

    // Search "ilusion" -> formula evaluates GEN 4.5 * 1.4 = 630
    ctx.fill_testid("ability-sheet-search", "ilusion").await;
    ctx.wait_testid("ability-sheet-card-offensive-ilusion-mental")
        .await;
    ctx.expect_contains_testid(
        "ability-sheet-line-text-offensive-ilusion-mental-l1",
        "*Ilusión Mental [35 CH] [Alc. 4] (-630 daño mental. 3 PER)",
    )
    .await;

    // Switch to Offensive tab, then search "espiral" -> cross-tab fallback finds it automatically
    ctx.click_testid("ability-sheet-tab-offensive").await;
    ctx.fill_testid("ability-sheet-search", "espiral").await;
    ctx.wait_testid("ability-sheet-cross-tab-hint").await;
    ctx.wait_testid("ability-sheet-card-special-esfera-espiral")
        .await;

    // Spy on navigator.clipboard.writeText so synthetic el.click() captures the exact copied text
    ctx.eval_void(
        r#"
        window.__e2eCopied = [];
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
                writeText: (txt) => {
                    window.__e2eCopied.push(txt);
                    return Promise.resolve();
                }
            }
        });
        "#,
    )
    .await;

    // Copy primary line, continuation line, and bottom CD bubble
    ctx.click_testid("ability-sheet-copy-special-esfera-espiral-l1")
        .await;
    ctx.expect_contains_testid(
        "ability-sheet-copy-special-esfera-espiral-l1",
        "✓ Copiado",
    )
    .await;
    assert_eq!(
        ctx.eval_string("return window.__e2eCopied[0] || '';").await,
        "*Esfera Espiral [55 CH] [Alc. 1 o Alc. 6] (-1075 y HEM 15% por 4A. 4 REF)"
    );

    ctx.click_testid("ability-sheet-copy-special-esfera-espiral-l2")
        .await;
    assert_eq!(
        ctx.eval_string("return window.__e2eCopied[1] || '';").await,
        "(3A Desorientado y 4 casillas atrás. Derribado)"
    );

    ctx.expect_contains_testid(
        "ability-sheet-cd-text-special-esfera-espiral-0",
        "[1 uso cada 4R]",
    )
    .await;
    ctx.click_testid("ability-sheet-cd-copy-special-esfera-espiral-0")
        .await;
    ctx.expect_contains_testid(
        "ability-sheet-cd-copy-special-esfera-espiral-0",
        "✓ Copiado",
    )
    .await;
    assert_eq!(
        ctx.eval_string("return window.__e2eCopied[2] || '';").await,
        "[1 uso cada 4R]"
    );

    // Expand notes ("Aclaraciones")
    ctx.click_testid("ability-sheet-notes-toggle-special-esfera-espiral")
        .await;
    ctx.expect_contains_testid(
        "ability-sheet-card-special-esfera-espiral",
        "desintegrado",
    )
    .await;

    // Reload page -> locally loaded sheet persists in localStorage
    ctx.reload().await;
    // Verify clan vitBonus (+250) and chBonus (+25) are integrated into the character sheet
    // (Dashboard card shows 2500 VIT / 775 CH, Editor shows 2500 VIT / 775 CH and bonus inputs)
    ctx.click_testid("tab-dashboard").await;
    ctx.expect_contains_selector(r#"[data-testid^="character-card-"]"#, "2500")
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="character-card-"]"#, "775")
        .await;
    ctx.click_selector(r#"[data-testid^="card-edit-"]"#).await;
    ctx.expect_text_testid("derived-vit", "2500").await;
    ctx.expect_text_testid("derived-ch", "775").await;
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="profile-vit-bonus"]')?.value || '';"#
        )
        .await,
        "250"
    );
    assert_eq!(
        ctx.eval_string(
            r#"return document.querySelector('[data-testid="profile-ch-bonus"]')?.value || '';"#
        )
        .await,
        "25"
    );

    ctx.click_testid("tab-combat").await;
    ctx.wait_testid("ability-sheet-panel").await;

    // Zero horizontal overflow with side panel open on desktop & mobile
    ctx.set_viewport(1440, 900).await;
    ctx.assert_no_horizontal_overflow("combat with sheet 1440")
        .await;
    ctx.set_viewport(1280, 800).await;
    ctx.assert_no_horizontal_overflow("combat with sheet 1280")
        .await;
    ctx.set_viewport(390, 844).await;
    ctx.assert_no_horizontal_overflow("combat with sheet mobile")
        .await;

    // Remove sheet -> clears localStorage completely even after reload
    ctx.click_testid("ability-sheet-deactivate-btn").await;
    ctx.wait_count(r#"[data-testid="ability-sheet-panel"]"#, 0)
        .await;
    ctx.wait_testid("ability-sheet-import-btn").await;
    ctx.reload().await;
    ctx.click_testid("tab-combat").await;
    ctx.wait_count(r#"[data-testid="ability-sheet-panel"]"#, 0)
        .await;
    ctx.wait_testid("ability-sheet-import-btn").await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 7. Combat Effect Durations E2E: DUR popover (PT & Actions), Anticipation skip,
//    Active Effects bar, exact caster PT expiry, and Post-Effect CD linkage
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_combat_effect_durations_pt_actions_anticipation_and_post_cd() {
    let ctx = E2eContext::launch().await;

    // Go straight to Combat tab and start a 1v1 (Attacker VEL 10 goes first, Defender VEL 6 second)
    ctx.click_testid("tab-combat").await;
    ctx.wait_testid("combat-setup-panel").await;
    ctx.fill_testid("combat-setup-vel-slot-attacker-1", "10")
        .await;
    ctx.fill_testid("combat-setup-vel-slot-defender-1", "6")
        .await;
    ctx.click_testid("combat-setup-start").await;

    // Verify Round + Pass Turn bar is positioned below the scoreboard and right before the combat log
    assert!(
        ctx.eval_bool(
            r#"
            const sb = document.querySelector('[data-testid="combat-scoreboard"]');
            const hdr = document.querySelector('[data-testid="combat-header-bar"]');
            const log = document.querySelector('[data-testid="combat-log-panel"]');
            if (!sb || !hdr || !log) return false;
            const sbBeforeHdr = Boolean(sb.compareDocumentPosition(hdr) & Node.DOCUMENT_POSITION_FOLLOWING);
            const hdrBeforeLog = Boolean(hdr.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING);
            return sbBeforeHdr && hdrBeforeLog;
            "#
        )
        .await,
        "Expected combat-header-bar (Round & PT) between scoreboard and combat log"
    );

    // Lazy 3-char threshold: 2 chars shows lightweight hint (no suggestions), 3 chars opens suggestions
    ctx.wait_testid("combat-form-skill-input").await;
    ctx.fill_testid("combat-form-skill-input", "de").await;
    ctx.wait_testid("combat-form-min-chars-hint").await;
    ctx.wait_count(r#"[data-testid="combat-form-suggestions"]"#, 0)
        .await;
    ctx.fill_testid("combat-form-skill-input", "def").await;
    ctx.wait_testid("combat-form-suggestions").await;
    ctx.fill_testid("combat-form-skill-input", "").await;

    // Attacker creates a Clone token, sets DUR = 1 PT and CD = 3R+ via popovers, then saves
    ctx.click_testid("combat-form-chip-attack").await;
    ctx.wait_count(r#"span[data-testid^="combat-form-token-"]"#, 1)
        .await;

    // Open DUR popover -> set custom value = 1 -> apply PT / R
    ctx.click_selector(r#"[data-testid^="combat-form-token-dur-"]"#)
        .await;
    let first_dur_input_tid = ctx
        .eval_string(
            r#"return document.querySelector('[data-testid^="combat-form-token-dur-input-"]')?.getAttribute('data-testid') || '';"#,
        )
        .await;
    ctx.fill_testid(&first_dur_input_tid, "1").await;
    ctx.click_selector(r#"[data-testid^="combat-form-token-dur-apply-pt-"]"#)
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="combat-form-token-dur-"]"#, "1 PT")
        .await;

    // Open CD popover -> pick 3R+
    ctx.click_selector(r#"[data-testid^="combat-form-token-cd-"]"#)
        .await;
    ctx.eval_void(
        r#"
        const btn = Array.from(document.querySelectorAll('[role="menu"] button'))
            .find((b) => b.textContent.trim() === '3R+');
        if (btn) btn.click();
        "#,
    )
    .await;
    ctx.click_testid("combat-form-submit").await;

    // Active Effects bar shows the effect until R2 PT with +CD 3R
    ctx.wait_testid("combat-active-effects-bar").await;
    ctx.expect_contains_testid("combat-active-effects-bar", "Hasta R2 PT")
        .await;
    ctx.expect_contains_testid("combat-active-effects-bar", "+CD 3R")
        .await;

    // Add a 2-action effect using custom Actions in DUR popover
    ctx.click_testid("combat-form-chip-attack").await;
    ctx.click_selector(r#"[data-testid^="combat-form-token-dur-"]"#)
        .await;
    let dur_input_tid = ctx
        .eval_string(
            r#"return document.querySelector('[data-testid^="combat-form-token-dur-input-"]')?.getAttribute('data-testid') || '';"#,
        )
        .await;
    ctx.fill_testid(&dur_input_tid, "2").await;
    ctx.click_selector(r#"[data-testid^="combat-form-token-dur-apply-act-"]"#)
        .await;
    ctx.click_testid("combat-form-submit").await;
    ctx.expect_contains_testid("combat-active-effects-bar", "2/2 acc")
        .await;

    // Log an Anticipation by Defender -> consumes 1 Defender action, but Burn stays at 2/2 acc!
    ctx.click_testid("combat-form-player-slot-defender-1").await;
    ctx.click_testid("combat-form-chip-attack").await;
    ctx.click_testid("combat-form-mode-anticipation").await;
    ctx.click_testid("combat-form-submit").await;
    ctx.expect_contains_testid("combat-defender-actions", "2/3 ACC")
        .await;
    ctx.expect_contains_testid("combat-active-effects-bar", "2/2 acc")
        .await;

    // Log a normal ACC by Defender -> Burn ticks down to 1/2 acc
    ctx.click_testid("combat-form-player-slot-defender-1").await;
    ctx.click_testid("combat-form-chip-attack").await;
    ctx.click_testid("combat-form-submit").await;
    ctx.expect_contains_testid("combat-active-effects-bar", "1/2 acc")
        .await;

    // Log a 2nd normal ACC -> Burn expires cleanly (only 1 active effect left: the 1 PT skill)
    ctx.click_testid("combat-form-player-slot-defender-1").await;
    ctx.click_testid("combat-form-chip-attack").await;
    ctx.click_testid("combat-form-submit").await;
    ctx.wait_count(r#"[data-testid^="combat-active-effect-"]"#, 1)
        .await;

    // Pass Turn twice -> enters Round 2 (Attacker's turn) -> shows "Expira en este PT (R2)"
    ctx.click_testid("combat-pass-turn-btn").await;
    ctx.click_testid("combat-pass-turn-btn").await;
    ctx.expect_contains_testid("combat-round-badge", "Ronda 2")
        .await;
    ctx.expect_contains_testid("combat-active-effects-bar", "Expira en este PT (R2)")
        .await;

    // Attacker passes turn in R2 -> effect expires immediately and enters CD R1 -> R5!
    ctx.click_testid("combat-pass-turn-btn").await;
    ctx.wait_count(r#"[data-testid="combat-active-effects-bar"]"#, 0)
        .await;
    ctx.click_testid("combat-accordion-toggle-slot-attacker-1")
        .await;
    ctx.expect_contains_testid("combat-accordion-body-slot-attacker-1", "R1 → R5")
        .await;

    // Zero horizontal overflow on desktop & mobile
    ctx.set_viewport(1280, 800).await;
    ctx.assert_no_horizontal_overflow("combat durations desktop")
        .await;
    ctx.set_viewport(390, 844).await;
    ctx.assert_no_horizontal_overflow("combat durations mobile")
        .await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}

// ---------------------------------------------------------------------------
// 8. Combat Starter Badge Selector, Zero-Dropdown Setup, & Forgiving Search E2E
// ---------------------------------------------------------------------------

#[tokio::test]
#[ignore = "Headless Chromium E2E test — build `dist/` with `trunk build --release` first"]
async fn e2e_combat_starter_badges_and_forgiving_search_with_custom_cd() {
    let ctx = E2eContext::launch().await;

    ctx.click_testid("tab-combat").await;
    ctx.wait_testid("combat-setup-panel").await;

    // Setup panel uses 1-click badges instead of <select> dropdowns
    assert!(
        ctx.eval_bool(
            r#"return document.querySelectorAll('[data-testid="combat-setup-panel"] select').length === 0;"#
        )
        .await,
        "Expected zero <select> dropdowns inside Combat Setup"
    );

    // Give Attacker higher VEL (10) than Defender (4), then tap Defender badge to start Round 1
    ctx.fill_testid("combat-setup-vel-slot-attacker-1", "10")
        .await;
    ctx.fill_testid("combat-setup-vel-slot-defender-1", "4")
        .await;
    ctx.click_testid("combat-setup-initiator-slot-defender-1")
        .await;
    ctx.click_testid("combat-setup-start").await;

    // Defender starts Round 1 first despite lower VEL
    ctx.wait_testid("combat-active-turn").await;
    ctx.expect_contains_testid("combat-active-turn", "Defender 1")
        .await;

    // Forgiving search: "doton doro kui" matches "DOTON: DORO KUI..." despite punctuation
    ctx.wait_testid("combat-form-skill-input").await;
    ctx.fill_testid("combat-form-skill-input", "doton doro kui")
        .await;
    ctx.wait_testid("combat-form-suggestions").await;
    ctx.expect_contains_testid("combat-form-suggestions", "DORO KUI")
        .await;

    // Custom / misremembered technique: "doton chekuidan" shows Doton fallback AND custom option
    // Selecting custom option creates a token badge so CD can be assigned immediately
    ctx.fill_testid("combat-form-skill-input", "doton chekuidan")
        .await;
    ctx.wait_testid("combat-form-pick-custom").await;
    ctx.eval_void(
        r#"
        const el = document.querySelector('[data-testid="combat-form-pick-custom"]');
        if (el) el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        "#,
    )
    .await;
    ctx.wait_count(r#"span[data-testid^="combat-form-token-"]"#, 1)
        .await;
    ctx.click_selector(r#"[data-testid^="combat-form-token-cd-"]"#)
        .await;
    ctx.eval_void(
        r#"
        const btn = Array.from(document.querySelectorAll('[role="menu"] button'))
            .find((b) => b.textContent.trim() === '2R');
        if (btn) btn.click();
        "#,
    )
    .await;
    ctx.expect_contains_selector(r#"[data-testid^="combat-form-token-cd-"]"#, "2R")
        .await;
    ctx.click_testid("combat-form-submit").await;
    ctx.wait_count(r#"[data-testid^="combat-log-entry-"]"#, 1)
        .await;
    ctx.expect_contains_selector(r#"[data-testid^="combat-log-entry-"]"#, "doton chekuidan")
        .await;

    // Leaving CH empty on custom technique must NOT count as 0/1 CH (no summary 0/1 CH badge yet)
    ctx.wait_count(
        r#"[data-testid="combat-summary-zero-one-ch-slot-defender-1"]"#,
        0,
    )
    .await;

    // Now log a custom technique with explicit "0" CH in Libre mode:
    // MUST display "0 CH" badge in log AND count toward 0/1 CH (1/2) on collapsed card header!
    ctx.fill_testid("combat-form-skill-input", "tecnica cero")
        .await;
    ctx.wait_testid("combat-form-pick-custom").await;
    ctx.eval_void(
        r#"
        const el = document.querySelector('[data-testid="combat-form-pick-custom"]');
        if (el) el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        "#,
    )
    .await;
    ctx.click_testid("combat-form-mode-free").await;
    ctx.click_testid("combat-form-details-toggle").await;
    // Verify CH input starts empty before user types "0"
    assert_eq!(
        ctx.eval_string(r#"return document.querySelector('[data-testid="combat-form-ch"]')?.value ?? 'missing';"#)
            .await,
        ""
    );
    ctx.fill_testid("combat-form-ch", "0").await;
    ctx.click_testid("combat-form-submit").await;
    ctx.wait_count(r#"[data-testid^="combat-log-entry-"]"#, 2)
        .await;
    ctx.wait_selector(r#"[data-testid^="combat-log-zero-ch-"]"#)
        .await;
    ctx.expect_contains_testid("combat-summary-zero-one-ch-slot-defender-1", "0/1 CH: 1/2")
        .await;

    // Expand Defender card and edit max INT uses directly in active combat (+1 -> 4/4, -1 -> 3/3)
    ctx.click_testid("combat-accordion-toggle-slot-defender-1")
        .await;
    ctx.wait_testid("combat-int-uses-slot-defender-1").await;
    ctx.expect_contains_testid("combat-int-uses-slot-defender-1", "INT: 3/3")
        .await;
    ctx.click_testid("combat-int-inc-slot-defender-1").await;
    ctx.expect_contains_testid("combat-int-uses-slot-defender-1", "INT: 4/4")
        .await;
    ctx.click_testid("combat-int-dec-slot-defender-1").await;
    ctx.expect_contains_testid("combat-int-uses-slot-defender-1", "INT: 3/3")
        .await;

    ctx.assert_no_runtime_errors().await;
    ctx.close().await;
}
