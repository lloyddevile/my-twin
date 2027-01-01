use serde_json::json;

fn main() {
    let model = std::env::args().nth(1).unwrap_or_else(|| mytwin::MODEL.into());
    let profile = json!({"config":{"model":model,"tone":"santai","length":"singkat","emoji":"sesekali"}});
    for text in [
        "akhirnya aku keterima kerja!",
        "niatnya diet malah beli martabak wkwk",
        "lagi sedih, pengen didengerin aja",
        "besok dia bisa jemput jam 8?",
        "sip makasih ya",
    ] {
        println!("{text}\n{}\n", mytwin::personalized(text, true, &profile).unwrap_or_else(|e| e));
    }
}
