use apikit_ws::{Handle, Options, session};
use serde_json::Value;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tauri::{Manager, State, ipc::Channel};

#[derive(Default, Clone)]
pub struct Sessions(Arc<Mutex<HashMap<String, Handle>>>);

#[tauri::command]
pub fn ws_connect(
    state: State<'_, Sessions>,
    request_id: String,
    session_id: String,
    options: Options,
    on_event: Channel<Value>,
) -> Result<(), String> {
    let sessions = state.inner().0.clone();
    let key = session_id.clone();
    let (handle, worker) = session(options, move |mut event| {
        event["requestId"] = Value::String(request_id.clone());
        event["sessionId"] = Value::String(session_id.clone());
        on_event.send(event).is_ok()
    });
    let mut map = sessions.lock().unwrap();
    if map.contains_key(&key) {
        return Err("Session already registered".into());
    }
    map.insert(key.clone(), handle);
    drop(map);
    tauri::async_runtime::spawn(async move {
        worker.await;
        sessions.lock().unwrap().remove(&key);
    });
    Ok(())
}
#[tauri::command]
pub fn ws_send(state: State<'_, Sessions>, session_id: String, text: String) -> Result<(), String> {
    state
        .inner()
        .0
        .lock()
        .unwrap()
        .get(&session_id)
        .ok_or("Disconnected")?
        .send(text)
}
#[tauri::command]
pub fn ws_ack(state: State<'_, Sessions>, session_id: String, through_seq: u64) {
    if let Some(h) = state.inner().0.lock().unwrap().get(&session_id) {
        h.ack(through_seq)
    }
}
#[tauri::command]
pub fn ws_close(state: State<'_, Sessions>, session_id: String) {
    if let Some(h) = state.inner().0.lock().unwrap().get(&session_id) {
        h.close()
    }
}
pub fn stop_on_exit(app: &tauri::AppHandle) {
    for handle in app.state::<Sessions>().inner().0.lock().unwrap().values() {
        handle.close()
    }
}
