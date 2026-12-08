use cozy_server::{build_router, config::Config, init_state};

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "cozy_server=info,tower_http=info".into()),
        )
        .init();

    let config = Config::from_env();
    if let Err(e) = config.validate() {
        eprintln!("配置错误: {e}");
        std::process::exit(1);
    }

    let state = match init_state(&config).await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("初始化失败: {e}");
            std::process::exit(1);
        }
    };

    let router = build_router(state, config.web_root.clone());
    let listener = match tokio::net::TcpListener::bind(config.bind).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("绑定 {} 失败: {e}", config.bind);
            std::process::exit(1);
        }
    };

    tracing::info!("cozy-server 监听 http://{}", config.bind);
    if config.auth_token.is_none() {
        tracing::warn!("未配置 COZY_AUTH_TOKEN，仅本机可访问（loopback 绑定）");
    }

    if let Err(e) = axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await
    {
        eprintln!("服务错误: {e}");
        std::process::exit(1);
    }
}

async fn shutdown_signal() {
    let _ = tokio::signal::ctrl_c().await;
    tracing::info!("收到中断信号，正在关闭");
}
