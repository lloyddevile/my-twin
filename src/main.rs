fn main() {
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
