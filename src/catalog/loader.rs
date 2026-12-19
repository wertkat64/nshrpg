use std::sync::Arc;
use leptos::prelude::*;

use crate::catalog::types::CatalogIndex;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CatalogLoadStatus {
    Idle,
    Loading,
    Ready,
    Error,
}

#[derive(Clone, Copy)]
pub struct CatalogContext {
    pub status: RwSignal<CatalogLoadStatus>,
    pub index: RwSignal<Option<Arc<CatalogIndex>>>,
}

impl CatalogContext {
    pub fn ensure_loaded(&self) {
        let st = self.status.get_untracked();
        if st == CatalogLoadStatus::Ready || st == CatalogLoadStatus::Loading {
            return;
        }
        self.status.set(CatalogLoadStatus::Loading);
        let status_sig = self.status;
        let index_sig = self.index;

        #[cfg(target_arch = "wasm32")]
        {
            use crate::catalog::requirements::build_catalog_index;
            use crate::catalog::types::CatalogDataset;
            use crate::constants::CATALOG_FETCH_URL;
            use wasm_bindgen::JsCast;
            use wasm_bindgen_futures::JsFuture;

            wasm_bindgen_futures::spawn_local(async move {
                let result = async {
                    let window = web_sys::window().ok_or(())?;
                    let resp_val = JsFuture::from(window.fetch_with_str(CATALOG_FETCH_URL))
                        .await
                        .map_err(|_| ())?;
                    let resp: web_sys::Response = resp_val.dyn_into().map_err(|_| ())?;
                    if !resp.ok() {
                        return Err(());
                    }
                    let text_promise = resp.text().map_err(|_| ())?;
                    let text_val = JsFuture::from(text_promise).await.map_err(|_| ())?;
                    let json_str = text_val.as_string().ok_or(())?;
                    let dataset: CatalogDataset =
                        serde_json::from_str(&json_str).map_err(|_| ())?;
                    Ok::<Arc<CatalogIndex>, ()>(Arc::new(build_catalog_index(dataset.techniques)))
                }
                .await;

                match result {
                    Ok(idx) => {
                        index_sig.set(Some(idx));
                        status_sig.set(CatalogLoadStatus::Ready);
                    }
                    Err(()) => {
                        status_sig.set(CatalogLoadStatus::Error);
                    }
                }
            });
        }

        #[cfg(not(target_arch = "wasm32"))]
        {
            let _ = (status_sig, index_sig);
        }
    }
}

pub fn provide_catalog() -> CatalogContext {
    let ctx = CatalogContext {
        status: RwSignal::new(CatalogLoadStatus::Idle),
        index: RwSignal::new(None),
    };
    provide_context(ctx);
    ctx
}

pub fn use_catalog() -> CatalogContext {
    expect_context::<CatalogContext>()
}
