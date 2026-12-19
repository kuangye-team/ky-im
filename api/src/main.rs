use im_api::{AppState, Config, router};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = Config::from_env()?;
    // Older Compose env files override the image's default STATIC_DIR.
    if config.static_dir == std::path::Path::new("/app/static") && !config.static_dir.exists() {
        config.static_dir = "/app/resources.pak".into();
    }
    let listener = tokio::net::TcpListener::bind(&config.bind_addr).await?;
    println!("Frontend: {}", config.static_dir.display());
    let app = router(AppState::new(config))?;
    println!(
        "Send signaling service listening on http://{}",
        listener.local_addr()?
    );
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .with_graceful_shutdown(shutdown())
    .await?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .expect("install SIGTERM handler");
        tokio::select! { _ = tokio::signal::ctrl_c() => {}, _ = terminate.recv() => {} }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}
