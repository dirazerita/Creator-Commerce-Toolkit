# Binary sidecar

- `whisper/` — whisper.cpp (`whisper-cli.exe` + DLL) untuk transkripsi lokal. Folder ini tidak di-commit; workflow
  GitHub Actions mengunduh rilis resmi `whisper-bin-x64.zip` dari https://github.com/ggml-org/whisper.cpp/releases
  dan menaruhnya di sini sebelum `electron-builder`. Untuk build lokal, unduh manual lalu ekstrak ke `resources/bin/whisper/`.
- FFmpeg & ffprobe tidak di sini: dipasang lewat paket npm `ffmpeg-static` dan `ffprobe-static`.
- Model whisper **tidak** dibundel; diunduh aplikasi saat pertama dipakai.
