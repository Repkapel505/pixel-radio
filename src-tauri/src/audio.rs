//! Слушает то, что идёт в колонки (loopback). Звук никуда не пишется и не отправляется: считаем только громкость полос.
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::f32::consts::PI;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const WINDOW: usize = 2048; // около 40 мс
const RETRY: Duration = Duration::from_secs(3);

/// Простейший частотный фильтр: выделяет из звука одну полосу
struct Filter {
    b: [f32; 3],
    a: [f32; 2],
    x: [f32; 2],
    y: [f32; 2],
}

enum Kind { Low, Band, High }

impl Filter {
    // Формулы из «Audio EQ Cookbook», по ним же работают фильтры в браузере
    fn new(kind: Kind, frequency: f32, q: f32, rate: f32) -> Self {
        let w = 2.0 * PI * frequency / rate;
        let (sin, cos) = w.sin_cos();
        let alpha = sin / (2.0 * q);
        let b = match kind {
            Kind::Low => [(1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0],
            Kind::Band => [alpha, 0.0, -alpha],
            Kind::High => [(1.0 + cos) / 2.0, -(1.0 + cos), (1.0 + cos) / 2.0],
        };
        let a0 = 1.0 + alpha;
        Filter { b: b.map(|v| v / a0), a: [-2.0 * cos / a0, (1.0 - alpha) / a0], x: [0.0; 2], y: [0.0; 2] }
    }

    fn step(&mut self, x: f32) -> f32 {
        let y = self.b[0] * x + self.b[1] * self.x[0] + self.b[2] * self.x[1] - self.a[0] * self.y[0] - self.a[1] * self.y[1];
        self.x = [x, self.x[0]];
        self.y = [y, self.y[0]];
        y
    }
}

pub struct Analyser {
    filters: [Filter; 3],
    recent: Vec<[f32; 3]>, // квадраты последних значений, по кругу
    at: usize,
}

impl Analyser {
    pub fn new(rate: f32) -> Self {
        let filters = [
            Filter::new(Kind::Low, 150.0, 1.122, rate),   // бочка и бас
            Filter::new(Kind::Band, 900.0, 0.5, rate),    // голос, гитары, синты
            Filter::new(Kind::High, 5000.0, 1.122, rate), // тарелки и хэты
        ];
        Analyser { filters, recent: vec![[0.0; 3]; WINDOW], at: 0 }
    }

    pub fn push(&mut self, samples: &[f32], channels: usize) {
        for frame in samples.chunks(channels.max(1)) {
            let mono = frame.iter().sum::<f32>() / frame.len() as f32;
            for (i, filter) in self.filters.iter_mut().enumerate() {
                let value = filter.step(mono);
                self.recent[self.at][i] = value * value;
            }
            self.at = (self.at + 1) % WINDOW;
        }
    }

    /// Средняя громкость каждой полосы за последние 40 мс
    pub fn levels(&self) -> [f32; 3] {
        [0, 1, 2].map(|i| (self.recent.iter().map(|v| v[i]).sum::<f32>() / WINDOW as f32).sqrt())
    }
}

/// Что услышали и когда пришёл последний звук
pub type Heard = Arc<Mutex<Option<(Analyser, Instant)>>>;

/// None: звук недоступен. В тишине Windows ничего не присылает, тогда нули.
/// Считаем здесь, по запросу: звук приходит чаще, чем рисуется кадр
pub fn levels(heard: &Heard) -> Option<[f32; 3]> {
    let heard = heard.lock().unwrap();
    heard.as_ref().map(|(analyser, at)| if at.elapsed() < Duration::from_millis(150) { analyser.levels() } else { [0.0; 3] })
}

fn listen(heard: &Heard) -> Result<(), String> {
    let text = |e: cpal::Error| e.to_string();
    let host = cpal::default_host();
    let device = host.default_output_device().ok_or("нет колонок")?;
    let id = device.id().map_err(text)?;
    let config = device.default_output_config().map_err(text)?;
    if config.sample_format() != cpal::SampleFormat::F32 {
        return Err(format!("непривычный формат звука {}", config.sample_format()));
    }
    let channels = config.channels() as usize;
    let rate = config.sample_rate() as f32;
    let broken = Arc::new(AtomicBool::new(false));
    let (out, failed) = (heard.clone(), broken.clone());
    // Поток на запись у колонок и есть loopback
    let stream = device
        .build_input_stream(
            config.config(),
            move |samples: &[f32], _| {
                if let Some((analyser, at)) = out.lock().unwrap().as_mut() {
                    analyser.push(samples, channels);
                    *at = Instant::now();
                }
            },
            // Сюда приходят и мелочи вроде «чуть опоздал за звуком». Из-за них связь рвать нельзя, иначе радио запинается
            move |error| {
                use cpal::ErrorKind::{DeviceChanged, RealtimeDenied, Xrun};
                if !matches!(error.kind(), Xrun | RealtimeDenied | DeviceChanged) {
                    failed.store(true, Ordering::Relaxed);
                }
            },
            None,
        )
        .map_err(text)?;
    *heard.lock().unwrap() = Some((Analyser::new(rate), Instant::now()));
    stream.play().map_err(text)?;

    // Сменились наушники или колонки: выходим, чтобы подключиться заново
    while !broken.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_secs(1));
        if host.default_output_device().and_then(|d| d.id().ok()).as_ref() != Some(&id) {
            break;
        }
    }
    Ok(())
}

pub fn start() -> Heard {
    let heard = Heard::default();
    let out = heard.clone();
    std::thread::spawn(move || loop {
        let result = listen(&out);
        *out.lock().unwrap() = None;
        match result {
            Ok(()) => std::thread::sleep(Duration::from_millis(300)),
            Err(error) => {
                eprintln!("Радио не слышит звук: {error}");
                std::thread::sleep(RETRY * 5);
            }
        }
    });
    heard
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(frequency: f32) -> [f32; 3] {
        let mut a = Analyser::new(48_000.0);
        let stereo: Vec<f32> = (0..9600).flat_map(|i| [(2.0 * PI * frequency * i as f32 / 48_000.0).sin() * 0.5; 2]).collect();
        a.push(&stereo, 2);
        a.levels()
    }

    #[test]
    fn each_band_hears_its_own_sound() {
        let ([bass, m1, h1], [b2, mid, h2], [b3, m3, high]) = (tone(60.0), tone(900.0), tone(10_000.0));
        assert!(bass > 0.3 && m1 < bass / 2.0 && h1 < 0.01, "{bass} {m1} {h1}");
        assert!(mid > 0.3 && b2 < mid / 5.0 && h2 < mid / 5.0, "{b2} {mid} {h2}");
        assert!(high > 0.3 && b3 < 0.01 && m3 < high / 2.0, "{b3} {m3} {high}");
    }

    #[test]
    fn silence_is_zero() {
        assert_eq!(Analyser::new(48_000.0).levels(), [0.0; 3]);
    }
}
