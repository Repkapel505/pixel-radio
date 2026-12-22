//! Самопроверка для автосборки: радио пишет в файл, что видит его окно. Включается только переменной PIXEL_RADIO_REPORT.
use std::time::Duration;
use tauri::{AppHandle, Manager};

// Холст 3D пустеет сразу после кадра, поэтому считаем закрашенные точки сразу за каждой отрисовкой.
// Своим requestAnimationFrame нельзя: радио рисует не в каждом кадре экрана, и мы смотрели бы на пустой холст
const WATCH: &str = "(() => {
  const scene = document.getElementById('scene');
  const copy = new OffscreenCanvas(scene.width, scene.height).getContext('2d', { willReadFrequently: true });
  window.drawn = 0;
  const next = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (draw) => next((time) => {
    draw(time);
    copy.clearRect(0, 0, scene.width, scene.height);
    copy.drawImage(scene, 0, 0);
    const pixels = copy.getImageData(0, 0, scene.width, scene.height).data;
    let count = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) count++;
    window.drawn = Math.max(window.drawn, count);
  });
})()";

const ASK: &str = "({
  text: document.getElementById('text').textContent,
  heading: document.getElementById('heading').textContent,
  font: document.fonts.check(\"16px 'Tiny5'\"),
  mac: document.body.classList.contains('mac'),
  accent: document.documentElement.style.getPropertyValue('--accent'),
  drawn: window.drawn,
})";

pub fn start(app: &AppHandle) {
    let Some(file) = std::env::var_os("PIXEL_RADIO_REPORT") else { return };
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(6));
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.eval(WATCH);
            std::thread::sleep(Duration::from_secs(2));
            let _ = window.eval_with_callback(ASK, move |answer| {
                let _ = std::fs::write(&file, answer);
            });
        }
    });
}
