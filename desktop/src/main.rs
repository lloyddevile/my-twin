mod whatsapp;

use serde_json::{json, Value};
use whatsapp::WhatsApp;

// The Node service starts this mode over private pipes so that inference
// never blocks status polling, takeover, or WhatsApp connection events.
fn reply_worker() {
    let input: Value = serde_json::from_reader(std::io::stdin().lock()).unwrap_or_default();
    let result = if input["autoSend"] == true {
        mytwin::personalized_auto(input["text"].as_str().unwrap_or(""), true, &input)
    } else {
        mytwin::personalized(input["text"].as_str().unwrap_or(""), true, &input)
    };
    println!("{}", match result {
        Ok(reply) => json!({"reply": reply}),
        Err(error) => json!({"error": error}),
    });
}

#[tauri::command]
async fn assistant(service: tauri::State<'_, WhatsApp>, op: String, data: Value) -> Result<Value, String> {
    service.run(json!({"action":"assistant","op":op,"data":data})).await
}

#[tauri::command]
async fn whatsapp_start(
    service: tauri::State<'_, WhatsApp>,
    number: Option<String>,
) -> Result<Value, String> {
    service.run(json!({"action":"start","number":number.unwrap_or_default()})).await
}

#[tauri::command]
async fn whatsapp_pair(
    service: tauri::State<'_, WhatsApp>,
    number: Option<String>,
    account: String,
) -> Result<Value, String> {
    service.run(json!({"action":"pair","number":number.unwrap_or_default(),"account":account})).await
}

#[tauri::command]
async fn whatsapp_add_contact(
    service: tauri::State<'_, WhatsApp>,
    number: String,
) -> Result<Value, String> {
    service.run(json!({"action":"addContact","number":number})).await
}

#[tauri::command]
async fn whatsapp_remove_contact(
    service: tauri::State<'_, WhatsApp>,
    number: String,
) -> Result<Value, String> {
    service.run(json!({"action":"removeContact","number":number})).await
}

#[tauri::command]
async fn whatsapp_status(service: tauri::State<'_, WhatsApp>) -> Result<Value, String> {
    service.run(json!({"action":"status"})).await
}

#[tauri::command]
async fn whatsapp_stop(service: tauri::State<'_, WhatsApp>) -> Result<Value, String> {
    service.run(json!({"action":"stop"})).await
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--reply") {
        return reply_worker();
    }
    tauri::Builder::default()
        .manage(WhatsApp::default())
        .invoke_handler(tauri::generate_handler![
            assistant, whatsapp_start, whatsapp_add_contact, whatsapp_remove_contact,
            whatsapp_pair, whatsapp_status, whatsapp_stop
        ])
        .run(tauri::generate_context!())
        .expect("Gagal membuka MyTwin");
}
