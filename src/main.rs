fn main() {
    if std::env::args().nth(1).as_deref() == Some("--reply") {
        let input: serde_json::Value = serde_json::from_reader(std::io::stdin().lock()).unwrap_or_default();
        let result = if input["autoSend"] == true {
            mytwin::personalized_auto(input["text"].as_str().unwrap_or(""), true, &input)
        } else {
            mytwin::personalized(input["text"].as_str().unwrap_or(""), true, &input)
        };
        println!("{}", match result {
            Ok(reply) => serde_json::json!({"reply": reply}),
            Err(error) => serde_json::json!({"error": error}),
        });
        return;
    }
    eprintln!("Mode sibuk untuk simulasi. Ketik satu pesan lalu tekan Enter.");
    let mut input = String::new();
    std::io::stdin()
        .read_line(&mut input)
        .expect("Gagal membaca pesan");
    match mytwin::simulate(&input, true) {
        Ok(s) => println!("{s}"),
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1)
        }
    }
}
