use serde_json::Value;
use std::{
    fs::{self, File},
    io::{self, BufRead, BufReader, Write},
    os::fd::OwnedFd,
    os::unix::{fs::PermissionsExt, net::UnixStream},
    path::Path,
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    time::Duration,
};

struct Bridge {
    child: Child,
    channel: BufReader<UnixStream>,
    _lock: File,
}

impl Bridge {
    fn start(dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(dir)
            .and_then(|_| fs::set_permissions(dir, fs::Permissions::from_mode(0o700)))
            .map_err(|_| "Tidak dapat menyiapkan folder sesi.")?;
        let lock = File::create(dir.join("mytwin.lock")).map_err(|_| "Gagal membuka kunci sesi.")?;
        lock.try_lock()
            .map_err(|_| "Sesi sedang dipakai. Tutup jendela MyTwin lain.")?;
        let (parent, child) = UnixStream::pair().map_err(|e| e.to_string())?;
        let timeout = Some(Duration::from_secs(30));
        parent.set_read_timeout(timeout).map_err(|e| e.to_string())?;
        parent.set_write_timeout(timeout).map_err(|e| e.to_string())?;
        let child = Command::new("node")
            .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/whatsapp/server.js"))
            .env("MYTWIN_AUTH_DIR", dir)
            .env("MYTWIN_WORKER", std::env::current_exe().map_err(|e| e.to_string())?)
            .stdin(Stdio::from(OwnedFd::from(child)))
            .stdout(Stdio::null())
            .spawn()
            .map_err(|_| "Node.js tidak dapat dijalankan.")?;
        Ok(Self {
            child,
            channel: BufReader::new(parent),
            _lock: lock,
        })
    }

    fn exchange(&mut self, request: Value) -> io::Result<Value> {
        writeln!(self.channel.get_mut(), "{request}")?;
        let mut line = String::new();
        self.channel.read_line(&mut line)?;
        Ok(serde_json::from_str(&line)?)
    }
}

impl Drop for Bridge {
    fn drop(&mut self) {
        // Let Node finish pending Baileys credential writes before releasing the lock.
        let _ = self.channel.get_ref().shutdown(std::net::Shutdown::Write);
        for _ in 0..100 {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Clone, Default)]
pub struct WhatsApp(Arc<Mutex<Option<Bridge>>>);

impl WhatsApp {
    fn request(&self, request: Value) -> Result<Value, String> {
        let mut slot = self.0.lock().map_err(|_| "Sesi bermasalah.")?;
        if slot.is_none() {
            let home = std::env::var_os("HOME").ok_or("HOME tidak tersedia.")?;
            *slot = Some(Bridge::start(&Path::new(&home).join(".config/mytwin/whatsapp-auth"))?);
        }
        let response = match slot.as_mut().unwrap().exchange(request) {
            Ok(response) => response,
            Err(_) => {
                *slot = None;
                return Err("Layanan WhatsApp terhenti. Periksa Node.js dan dependensi, lalu mulai lagi.".into());
            }
        };
        if let Some(error) = response["error"].as_str() {
            return Err(error.into());
        }
        response.get("result").cloned().ok_or_else(|| "Respons WhatsApp tidak valid.".into())
    }

    pub async fn run(&self, request: Value) -> Result<Value, String> {
        let service = self.clone();
        tauri::async_runtime::spawn_blocking(move || service.request(request))
            .await
            .map_err(|_| "Proses WhatsApp terhenti.".to_string())?
    }

}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn private_channel_without_login() {
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("mytwin-test-{nonce}"));
        fs::create_dir(&dir).unwrap();
        let mut bridge = Bridge::start(&dir).unwrap();
        assert!(Bridge::start(&dir).is_err());
        let status = bridge.exchange(json!({"action":"status"})).unwrap();
        assert_eq!(status["result"]["connection"], "idle");
        assert_eq!(status["result"]["allowedNumber"], "");
        let rejected = bridge.exchange(json!({"action":"send","token":"fake"})).unwrap();
        assert!(rejected["error"].is_string());
        bridge.channel.get_ref().shutdown(std::net::Shutdown::Both).unwrap();
        for _ in 0..100 {
            if bridge.child.try_wait().unwrap().is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(bridge.child.try_wait().unwrap().is_some_and(|exit| exit.success()));
        drop(bridge);
        fs::remove_file(dir.join("mytwin.lock")).unwrap();
        fs::remove_file(dir.join("mytwin.sqlite")).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
