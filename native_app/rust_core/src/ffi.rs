use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::sync::{Mutex, OnceLock};

use serde::Deserialize;

use crate::hwr_onnx::OfflineHwrEngine;
use crate::ink_engine::{px_to_unit, unit_to_px};
use crate::math_eval::{sample_cartesian, sample_polar};
use crate::models::{InkStroke, MeasurementUnit, NotebookDocument, StylusSettings, ThemeId};
use crate::storage::LocalStore;

struct CoreState {
    store: LocalStore,
    hwr: OfflineHwrEngine,
}

static CORE: OnceLock<Mutex<CoreState>> = OnceLock::new();

fn to_c_string(s: String) -> *mut c_char {
    CString::new(s).unwrap_or_else(|_| CString::new("{}").unwrap()).into_raw()
}

fn ok_json<T: serde::Serialize>(val: &T) -> *mut c_char {
    to_c_string(serde_json::to_string(val).unwrap_or_else(|_| "{}".to_string()))
}

fn err_json(msg: &str) -> *mut c_char {
    let payload = serde_json::json!({ "error": msg });
    to_c_string(payload.to_string())
}

unsafe fn read_c_str(ptr: *const c_char) -> Result<String, String> {
    if ptr.is_null() {
        return Err("Null string pointer passed to FFI".to_string());
    }
    CStr::from_ptr(ptr)
        .to_str()
        .map(|s| s.to_string())
        .map_err(|e| e.to_string())
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_free_string(ptr: *mut c_char) {
    if !ptr.is_null() {
        let _ = CString::from_raw(ptr);
    }
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_init(
    db_path_ptr: *const c_char,
    models_dir_ptr: *const c_char,
) -> *mut c_char {
    let db_path = match read_c_str(db_path_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let models_dir = match read_c_str(models_dir_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };

    if let Some(existing) = CORE.get() {
        if let Ok(guard) = existing.lock() {
            return ok_json(&guard.hwr.status());
        }
        return err_json("Failed to lock core state");
    }

    let store = match LocalStore::open(db_path) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let hwr = OfflineHwrEngine::new(models_dir);
    let status = hwr.status();
    let _ = CORE.set(Mutex::new(CoreState { store, hwr }));
    ok_json(&status)
}

#[no_mangle]
pub extern "C" fn eulerpad_hwr_status() -> *mut c_char {
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    ok_json(&guard.hwr.status())
}

#[no_mangle]
pub extern "C" fn eulerpad_list_notebooks() -> *mut c_char {
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    match guard.store.list_notebooks() {
        Ok(list) => ok_json(&list),
        Err(e) => err_json(&e),
    }
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_upsert_notebook(json_ptr: *const c_char) -> *mut c_char {
    let raw = match read_c_str(json_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let nb: NotebookDocument = match serde_json::from_str(&raw) {
        Ok(n) => n,
        Err(e) => return err_json(&e.to_string()),
    };
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    match guard.store.upsert_notebook(&nb) {
        Ok(()) => to_c_string("{\"ok\":true}".to_string()),
        Err(e) => err_json(&e),
    }
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_delete_notebook(id_ptr: *const c_char) -> *mut c_char {
    let id = match read_c_str(id_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    match guard.store.delete_notebook(&id) {
        Ok(()) => to_c_string("{\"ok\":true}".to_string()),
        Err(e) => err_json(&e),
    }
}

#[derive(serde::Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PrefsPayload {
    theme: ThemeId,
    stylus: StylusSettings,
}

#[no_mangle]
pub extern "C" fn eulerpad_load_prefs() -> *mut c_char {
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    let (theme, stylus) = guard.store.load_preferences();
    ok_json(&PrefsPayload { theme, stylus })
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_save_prefs(json_ptr: *const c_char) -> *mut c_char {
    let raw = match read_c_str(json_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let prefs: PrefsPayload = match serde_json::from_str(&raw) {
        Ok(p) => p,
        Err(e) => return err_json(&e.to_string()),
    };
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    match guard.store.save_preferences(prefs.theme, &prefs.stylus) {
        Ok(()) => to_c_string("{\"ok\":true}".to_string()),
        Err(e) => err_json(&e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecognizeRequest {
    strokes: Vec<InkStroke>,
    domain: String,
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_recognize_strokes(json_ptr: *const c_char) -> *mut c_char {
    let raw = match read_c_str(json_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let req: RecognizeRequest = match serde_json::from_str(&raw) {
        Ok(r) => r,
        Err(e) => return err_json(&e.to_string()),
    };
    let Some(lock) = CORE.get() else {
        return err_json("Core not initialized");
    };
    let Ok(mut guard) = lock.lock() else {
        return err_json("Lock poisoned");
    };
    let res = guard.hwr.recognize(&req.strokes, &req.domain);
    ok_json(&res)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlotRequest {
    expression: String,
    mode: String,
    min: f64,
    max: f64,
    samples: usize,
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_sample_plot(json_ptr: *const c_char) -> *mut c_char {
    let raw = match read_c_str(json_ptr) {
        Ok(s) => s,
        Err(e) => return err_json(&e),
    };
    let req: PlotRequest = match serde_json::from_str(&raw) {
        Ok(r) => r,
        Err(e) => return err_json(&e.to_string()),
    };
    let res = if req.mode == "polar" {
        sample_polar(&req.expression, req.min, req.max, req.samples)
    } else {
        sample_cartesian(&req.expression, req.min, req.max, req.samples)
    };
    match res {
        Ok(points) => ok_json(&points),
        Err(e) => err_json(&e),
    }
}

#[no_mangle]
pub unsafe extern "C" fn eulerpad_convert_unit(
    value: f64,
    from_ptr: *const c_char,
    to_ptr: *const c_char,
) -> f64 {
    let Ok(from_str) = read_c_str(from_ptr) else {
        return value;
    };
    let Ok(to_str) = read_c_str(to_ptr) else {
        return value;
    };
    let parse_unit = |s: &str| match s {
        "mm" => MeasurementUnit::Mm,
        "cm" => MeasurementUnit::Cm,
        "pt" => MeasurementUnit::Pt,
        _ => MeasurementUnit::Px,
    };
    let px = unit_to_px(value, parse_unit(&from_str));
    px_to_unit(px, parse_unit(&to_str))
}
