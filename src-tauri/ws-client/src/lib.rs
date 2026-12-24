use futures_util::{SinkExt, StreamExt};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::{
    sync::{mpsc, watch},
    time::timeout,
};
use tokio_tungstenite::{
    connect_async_with_config,
    tungstenite::{
        Error, Message,
        client::IntoClientRequest,
        http::{HeaderName, HeaderValue},
        protocol::{CloseFrame, WebSocketConfig, frame::coding::CloseCode},
    },
};

const MAX: usize = 4 * 1024 * 1024;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    url: String,
    headers: Vec<(String, String)>,
    protocols: Vec<String>,
    timeout_ms: u64,
}

#[derive(Default)]
struct Pending {
    seq: u64,
    bytes: usize,
    queue: VecDeque<(u64, usize)>,
}
impl Pending {
    fn reserve(&mut self, size: usize) -> Result<u64, String> {
        if self.queue.len() >= 1000 || self.bytes + size > 2 * MAX {
            return Err("Receiver overloaded. Some messages were not recorded.".into());
        }
        self.seq += 1;
        self.bytes += size;
        self.queue.push_back((self.seq, size));
        Ok(self.seq)
    }
    fn ack(&mut self, through: u64) {
        while self.queue.front().is_some_and(|(seq, _)| *seq <= through) {
            self.bytes -= self.queue.pop_front().unwrap().1;
        }
    }
}

pub struct Handle {
    tx: mpsc::Sender<String>,
    cancel: watch::Sender<bool>,
    pending: Arc<Mutex<Pending>>,
}
impl Handle {
    pub fn send(&self, text: String) -> Result<(), String> {
        if text.len() > MAX {
            return Err("Message exceeds 4 MiB".into());
        }
        self.tx
            .try_send(text)
            .map_err(|_| "Send queue full or closed".into())
    }
    pub fn close(&self) {
        self.cancel.send_replace(true);
    }
    pub fn ack(&self, seq: u64) {
        self.pending.lock().unwrap().ack(seq)
    }
}

pub fn session(
    opts: Options,
    emit: impl Fn(Value) -> bool + Send + Sync + 'static,
) -> (Handle, impl Future<Output = ()> + Send + 'static) {
    let (tx, rx) = mpsc::channel(8);
    let (cancel, stop) = watch::channel(false);
    let pending = Arc::new(Mutex::new(Pending::default()));
    let handle = Handle {
        tx,
        cancel,
        pending: pending.clone(),
    };
    (handle, async move {
        let terminal = match run(opts, rx, stop, pending, &emit).await {
            Ok(msg) => json!({"type":"closed","text":msg}),
            Err(msg) => json!({"type":"failed","text":msg}),
        };
        emit(terminal);
    })
}

fn describe(e: Error) -> String {
    match e {
        Error::Http(r) => format!("Handshake rejected: {}", r.status()),
        Error::Tls(_) => "TLS verification failed".into(),
        Error::Io(e) if e.kind() == std::io::ErrorKind::InvalidData => {
            "TLS or data validation failed".into()
        }
        Error::Io(e) => format!("Network / DNS error: {:?}", e.kind()),
        _ => "WebSocket protocol error or connection lost".into(),
    }
}

async fn run(
    opts: Options,
    mut rx: mpsc::Receiver<String>,
    mut stop: watch::Receiver<bool>,
    pending: Arc<Mutex<Pending>>,
    emit: &(impl Fn(Value) -> bool + Sync),
) -> Result<String, String> {
    let mut req = opts.url.into_client_request().map_err(describe)?;
    if !matches!(req.uri().scheme_str(), Some("ws" | "wss"))
        || req
            .uri()
            .authority()
            .is_some_and(|a| a.as_str().contains('@'))
    {
        return Err("Invalid WebSocket URL".into());
    }
    for (name, value) in opts.headers {
        let key = HeaderName::from_bytes(name.as_bytes()).map_err(|_| "Invalid header name")?;
        if matches!(
            key.as_str(),
            "host" | "connection" | "upgrade" | "content-length" | "transfer-encoding"
        ) || key.as_str().starts_with("sec-websocket-")
            || (key == "authorization" && req.headers().contains_key(&key))
        {
            return Err("Reserved or duplicate header".into());
        }
        req.headers_mut().append(
            key,
            HeaderValue::from_str(&value).map_err(|_| "Invalid header value")?,
        );
    }
    if !opts.protocols.is_empty() {
        if opts
            .protocols
            .iter()
            .any(|p| HeaderName::from_bytes(p.as_bytes()).is_err())
        {
            return Err("Invalid subprotocol".into());
        }
        req.headers_mut().insert(
            "sec-websocket-protocol",
            HeaderValue::from_str(&opts.protocols.join(", ")).map_err(|_| "Invalid subprotocol")?,
        );
    }
    let names = req
        .headers()
        .keys()
        .map(|k| k.as_str().to_owned())
        .collect::<Vec<_>>();
    let start = Instant::now();
    let config = WebSocketConfig::default()
        .max_frame_size(Some(MAX))
        .max_message_size(Some(MAX));
    let (mut socket, response) = tokio::select! {
        biased;
        _=stop.changed()=>return Ok("Connection cancelled".into()),
        result=timeout(Duration::from_millis(opts.timeout_ms.clamp(1,120000)),connect_async_with_config(req,Some(config),false))=>result.map_err(|_|"Handshake timeout")?.map_err(describe)?,
    };
    let protocol = response
        .headers()
        .get("sec-websocket-protocol")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let details = json!({"status":response.status().as_u16(),"elapsedMs":start.elapsed().as_millis(),"protocol":protocol,"requestHeaders":names,"responseHeaders":response.headers().keys().map(|k|k.as_str()).collect::<Vec<_>>()});
    if !emit(
        json!({"type":"opened","text":format!("101 Switching Protocols · {} ms",start.elapsed().as_millis()),"details":details}),
    ) {
        return Err("Viewer closed".into());
    }
    loop {
        let (kind, text, size) = tokio::select! {
            _=stop.changed()=>{
                let _=timeout(Duration::from_secs(3),async {
                    socket.close(None).await?;
                    while let Some(Ok(message))=socket.next().await{if message.is_close(){break}}
                    Ok::<(),Error>(())
                }).await;
                return Ok("Disconnected locally".into())
            }
            Some(text)=rx.recv()=>{
                tokio::select!{
                    _=stop.changed()=>return Ok("Disconnected locally".into()),
                    result=timeout(Duration::from_secs(10),socket.send(Message::Text(text.clone().into())))=>result.map_err(|_|"Send timeout")?.map_err(describe)?,
                }
                let n=text.len();
                ("sent",text,n)
            }
            frame=socket.next()=>match frame {
                Some(Ok(Message::Text(t)))=>("received",t.to_string(),t.len()),
                Some(Ok(Message::Binary(bytes)))=>{
                    let hex=bytes.iter().take(256).map(|b|format!("{b:02x}")).collect::<Vec<_>>().join(" ");
                    ("binary",hex,bytes.len())
                }
                Some(Ok(Message::Close(reason)))=>{
                    let _=timeout(Duration::from_secs(3),socket.flush()).await;
                    return Ok(reason.map(|f|format!("Closed · {} · {}",u16::from(f.code),f.reason)).unwrap_or_else(||"Closed by peer".into()))
                }
                Some(Ok(_))=>continue,
                Some(Err(Error::Capacity(_)))=>{
                    let _=timeout(Duration::from_secs(3),socket.close(Some(CloseFrame{code:CloseCode::Size,reason:"Message exceeds 4 MiB".into()}))).await;
                    return Err("1009 · Message exceeds 4 MiB".into())
                }
                Some(Err(e))=>return Err(describe(e)),
                None=>return Ok("Disconnected".into()),
            }
        };
        let seq = pending.lock().unwrap().reserve(text.len())?;
        if !emit(json!({"type":kind,"seq":seq,"text":text,"size":size})) {
            return Err("Viewer closed".into());
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;
    #[tokio::test]
    async fn websocket_echo() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let (tcp, _) = listener.accept().await.unwrap();
            let mut peer = tokio_tungstenite::accept_async(tcp).await.unwrap();
            let msg = peer.next().await.unwrap().unwrap();
            peer.send(msg).await.unwrap();
            peer.close(None).await.unwrap();
        });
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let (handle, worker) = session(
            Options {
                url,
                headers: vec![],
                protocols: vec![],
                timeout_ms: 2000,
            },
            move |e| tx.send(e).is_ok(),
        );
        tokio::spawn(worker);
        assert_eq!(rx.recv().await.unwrap()["type"], "opened");
        handle.send("hello".into()).unwrap();
        assert_eq!(rx.recv().await.unwrap()["type"], "sent");
        assert_eq!(rx.recv().await.unwrap()["text"], "hello");
        assert_eq!(rx.recv().await.unwrap()["type"], "closed");
    }
}

#[cfg(test)]
mod limits {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn pending_limit_and_cumulative_ack() {
        let mut pending = Pending::default();
        pending.reserve(MAX).unwrap();
        pending.reserve(MAX).unwrap();
        assert!(pending.reserve(1).is_err());
        pending.ack(1);
        pending.ack(1);
        assert_eq!(pending.bytes, MAX);
        pending.ack(2);
        for _ in 0..1000 {
            pending.reserve(0).unwrap();
        }
        assert!(pending.reserve(0).is_err());
    }

    fn options(url: String) -> Options {
        Options {
            url,
            headers: vec![("Authorization".into(), "Bearer secret".into())],
            protocols: vec![],
            timeout_ms: 100,
        }
    }

    #[tokio::test]
    async fn cancel_and_timeout() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        for cancel in [false, true] {
            let (tx, mut rx) = mpsc::unbounded_channel();
            let (handle, worker) = session(
                options(format!("ws://{}", listener.local_addr().unwrap())),
                move |e| tx.send(e).is_ok(),
            );
            if cancel {
                handle.close();
                handle.close();
            }
            timeout(Duration::from_secs(2), worker).await.unwrap();
            let event = rx.recv().await.unwrap();
            assert_eq!(event["type"], if cancel { "closed" } else { "failed" });
            assert!(rx.recv().await.is_none());
        }
    }

    #[tokio::test]
    async fn rejection_does_not_leak_response_or_request_secrets() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut config = options(format!(
            "ws://{}/?key=secret",
            listener.local_addr().unwrap()
        ));
        config.timeout_ms = 3000;
        tokio::spawn(async move {
            let (mut tcp, _) = listener.accept().await.unwrap();
            let mut buf = [0; 4096];
            let n = tcp.read(&mut buf).await.unwrap();
            assert!(String::from_utf8_lossy(&buf[..n]).contains("Bearer secret"));
            tcp.write_all(
                b"HTTP/1.1 401 Unauthorized\r\nSet-Cookie: secret\r\nContent-Length: 0\r\n\r\n",
            )
            .await
            .unwrap();
        });
        let (tx, mut rx) = mpsc::unbounded_channel();
        let (_handle, worker) = session(config, move |e| tx.send(e).is_ok());
        worker.await;
        let event = rx.recv().await.unwrap().to_string();
        assert!(event.contains("401"));
        assert!(!event.contains("secret"));
    }
}

#[cfg(test)]
mod push_tests {
    use super::*;
    use tokio::net::TcpListener;
    use tokio_tungstenite::tungstenite::handshake::server::{Request, Response};

    #[tokio::test]
    async fn isolates_two_connections_and_previews_binary_push() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("ws://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            for index in 0..2 {
                let (tcp, _) = listener.accept().await.unwrap();
                let mut peer = tokio_tungstenite::accept_hdr_async(
                    tcp,
                    |req: &Request, mut response: Response| {
                        assert_eq!(req.headers()["sec-websocket-protocol"], "events");
                        response
                            .headers_mut()
                            .insert("sec-websocket-protocol", "events".parse().unwrap());
                        Ok(response)
                    },
                )
                .await
                .unwrap();
                tokio::spawn(async move {
                    peer.send(Message::Binary(vec![index; 300].into()))
                        .await
                        .unwrap();
                    peer.send(Message::Ping(vec![1].into())).await.unwrap();
                    assert!(peer.next().await.unwrap().unwrap().is_pong());
                    peer.close(None).await.unwrap();
                });
            }
        });
        let mut clients = Vec::new();
        for _ in 0..2 {
            let (tx, mut rx) = mpsc::unbounded_channel();
            let (handle, worker) = session(
                Options {
                    url: url.clone(),
                    headers: vec![],
                    protocols: vec!["events".into()],
                    timeout_ms: 5000,
                },
                move |e| tx.send(e).is_ok(),
            );
            tokio::spawn(worker);
            assert_eq!(rx.recv().await.unwrap()["details"]["protocol"], "events");
            clients.push((handle, rx));
        }
        for (index, (_handle, mut rx)) in clients.into_iter().enumerate() {
            let evt = rx.recv().await.unwrap();
            assert_eq!(evt["size"], 300);
            assert_eq!(evt["text"], vec![format!("{index:02x}"); 256].join(" "));
            assert_eq!(
                timeout(Duration::from_secs(5), rx.recv())
                    .await
                    .unwrap()
                    .unwrap()["type"],
                "closed"
            );
        }
    }
}
