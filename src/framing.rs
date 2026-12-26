use std::{io::Read, sync::mpsc, thread, time::Duration};
use tao::event_loop::EventLoopProxy;
use windows::{
    core::{Interface, Result, HSTRING},
    Graphics::Imaging::{
        BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat, BitmapTransform, ColorManagementMode,
        ExifOrientationMode,
    },
    Storage::Streams::{DataWriter, InMemoryRandomAccessStream, RandomAccessStreamReference},
    Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    AI::MachineLearning::{LearningModel, LearningModelBinding, LearningModelSession, TensorFloat},
};

const SIDE: usize = 320;
const MAX_BYTES: u64 = 4 * 1024 * 1024;
pub type Point = [f32; 2];

pub struct Request {
    pub token: String,
    url: url::Url,
    hint: f32,
}

impl Request {
    pub fn parse(message: &str) -> Option<Self> {
        let mut parts = message.strip_prefix("frame-art ")?.splitn(3, ' ');
        let token = parts.next()?;
        if token.len() != 32 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        let hint = parts.next()?.parse::<f32>().ok()?;
        let raw = parts.next()?;
        if raw.len() > 3000 || !(0.0..=1.0).contains(&hint) {
            return None;
        }
        let url = url::Url::parse(raw).ok()?;
        let host = url.host_str()?;
        if url.scheme() != "https"
            || url.port().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
            || ![".nflxso.net", ".nflximg.net", ".nflximg.com", ".nflxso.com"]
                .iter()
                .any(|end| host.ends_with(end))
            || !url.path().starts_with("/dnm/")
        {
            return None;
        }
        Some(Self {
            token: token.to_owned(),
            url,
            hint,
        })
    }
}

pub fn worker(events: EventLoopProxy<super::Action>) -> mpsc::SyncSender<Request> {
    let (tx, rx) = mpsc::sync_channel::<Request>(3);
    thread::spawn(move || {
        let initialized = unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_ok();
        let mut model = std::cell::OnceCell::new();
        let client = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout(Duration::from_secs(8))
            .build();
        loop {
            // Reuse the large WinML arena across a burst of nearby posters.
            // Release it promptly once the visible row is framed.
            let job = if model.get().is_some() {
                match rx.recv_timeout(Duration::from_secs(3)) {
                    Ok(job) => job,
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        model.take();
                        continue;
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            } else {
                match rx.recv() {
                    Ok(job) => job,
                    Err(_) => break,
                }
            };
            let point = (|| {
                if !initialized || matches!(model.get(), Some(None)) {
                    return None;
                }
                let response = client.get(job.url.as_str()).call().ok()?;
                let mut bytes = Vec::new();
                response
                    .into_reader()
                    .take(MAX_BYTES + 1)
                    .read_to_end(&mut bytes)
                    .ok()?;
                if bytes.is_empty() || bytes.len() as u64 > MAX_BYTES {
                    return None;
                }
                let detector = model.get_or_init(|| Detector::new().ok()).as_ref()?;
                detector.locate(&bytes, job.hint).ok().flatten()
            })();
            if events
                .send_event(super::Action::Framed(job.token, point))
                .is_err()
            {
                break;
            }
        }
        drop(model);
        if initialized {
            unsafe { RoUninitialize() };
        }
    });
    tx
}

fn stream(data: &[u8]) -> Result<InMemoryRandomAccessStream> {
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0)?)?;
    writer.WriteBytes(data)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    stream.Seek(0)?;
    Ok(stream)
}

struct Detector {
    session: LearningModelSession,
    input: HSTRING,
    output: HSTRING,
}
impl Detector {
    fn new() -> Result<Self> {
        let data = stream(include_bytes!("framing/u2netp.onnx"))?;
        let model =
            LearningModel::LoadFromStream(&RandomAccessStreamReference::CreateFromStream(&data)?)?;
        Ok(Self {
            input: model.InputFeatures()?.GetAt(0)?.Name()?,
            output: model.OutputFeatures()?.GetAt(0)?.Name()?,
            session: LearningModelSession::CreateFromModel(&model)?,
        })
    }
    fn locate(&self, bytes: &[u8], hint: f32) -> Result<Option<Point>> {
        let decoder = BitmapDecoder::CreateAsync(&stream(bytes)?)?.join()?;
        let (width, height) = (decoder.PixelWidth()?, decoder.PixelHeight()?);
        if width == 0 || height == 0 || width > 4096 || height > 4096 {
            return Ok(None);
        }
        let transform = BitmapTransform::new()?;
        transform.SetScaledWidth(SIDE as u32)?;
        transform.SetScaledHeight(SIDE as u32)?;
        let rgba = decoder
            .GetPixelDataTransformedAsync(
                BitmapPixelFormat::Rgba8,
                BitmapAlphaMode::Ignore,
                &transform,
                ExifOrientationMode::IgnoreExifOrientation,
                ColorManagementMode::DoNotColorManage,
            )?
            .join()?
            .DetachPixelData()?;
        let area = SIDE * SIDE;
        if rgba.len() != area * 4 {
            return Ok(None);
        }
        let peak = rgba
            .chunks_exact(4)
            .flat_map(|p| p[..3].iter().copied())
            .max()
            .unwrap_or(1)
            .max(1) as f32;
        let mut channels = vec![0.0; area * 3];
        for (i, pixel) in rgba.chunks_exact(4).enumerate() {
            for c in 0..3 {
                channels[c * area + i] =
                    (pixel[c] as f32 / peak - [0.485, 0.456, 0.406][c]) / [0.229, 0.224, 0.225][c];
            }
        }
        let tensor = TensorFloat::CreateFromShapeArrayAndDataArray(
            &[1, 3, SIDE as i64, SIDE as i64],
            &channels,
        )?;
        let binding = LearningModelBinding::CreateFromSession(&self.session)?;
        binding.Bind(&self.input, &tensor)?;
        let result = self.session.Evaluate(&binding, &HSTRING::new())?;
        if !result.Succeeded()? {
            return Ok(None);
        }
        let mask: TensorFloat = result.Outputs()?.Lookup(&self.output)?.cast()?;
        let mut pixels = vec![0.0; area];
        if mask.GetAsVectorView()?.GetMany(0, &mut pixels)? as usize != area {
            return Ok(None);
        }
        Ok(subject_center(&pixels, hint, width as f32 / height as f32))
    }
}

// Score a portrait-width band rather than averaging all foreground. Two characters
// at opposite edges can otherwise put the crop in the empty space between them.
fn subject_center(mask: &[f32], hint: f32, aspect: f32) -> Option<Point> {
    let mut mass = [0.0; SIDE];
    let mut moments = [0.0; SIDE];
    let (mut min_confidence, mut max_confidence) = (1.0_f32, 0.0_f32);
    for (y, row) in mask.chunks_exact(SIDE).enumerate() {
        for (x, &p) in row.iter().enumerate() {
            min_confidence = min_confidence.min(p);
            max_confidence = max_confidence.max(p);
            let w = (p - 0.35).max(0.0);
            mass[x] += w;
            moments[x] += w * (y as f32 + 0.5);
        }
    }
    let total: f32 = mass.iter().sum();
    if max_confidence - min_confidence < 0.2
        || total < 0.003 * (SIDE * SIDE) as f32
        || total > 0.59 * (SIDE * SIDE) as f32
    {
        return None;
    }
    let radius = (SIDE as f32 * 0.66 / aspect / 2.0).clamp(12.0, SIDE as f32 / 2.0);
    let mut best = 0.0;
    let mut point = None;
    for center in (0..SIDE).step_by(2) {
        let mut weight = 0.0;
        let mut sx = 0.0;
        let mut sy = 0.0;
        for x in center.saturating_sub(radius.ceil() as usize)
            ..(center + radius.ceil() as usize + 1).min(SIDE)
        {
            let kernel = (1.0 - (x as f32 - center as f32).abs() / radius).max(0.0);
            let w = mass[x] * kernel;
            weight += w;
            sx += w * (x as f32 + 0.5);
            sy += moments[x] * kernel;
        }
        let score = weight * (1.0 - 0.22 * (center as f32 / SIDE as f32 - hint).abs());
        if score > best {
            best = score;
            point = Some([sx / (weight * SIDE as f32), sy / (weight * SIDE as f32)]);
        }
    }
    point
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_subjects_choose_a_character_instead_of_the_gap() {
        let mut mask = vec![0.0; SIDE * SIDE];
        for row in mask.chunks_exact_mut(SIDE).skip(25).take(225) {
            row[24..72].fill(1.0);
            row[248..296].fill(1.0);
        }
        let [left, y] = subject_center(&mask, 0.2, 16.0 / 9.0).unwrap();
        let [right, _] = subject_center(&mask, 0.8, 16.0 / 9.0).unwrap();
        assert!((0.12..0.18).contains(&left) && (0.82..0.88).contains(&right));
        assert!((0.40..0.46).contains(&y));
    }
    #[test]
    fn blank_or_uniform_art_defers_to_the_finished_cover() {
        for fill in [0.0, 0.6, 1.0] {
            assert!(subject_center(&vec![fill; SIDE * SIDE], 0.5, 1.8).is_none());
        }
    }
}
