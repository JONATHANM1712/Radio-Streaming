
const STREAM_URL =
  "https://wz.mari.co.id:1936/web_hotfm/hotfm/playlist.m3u8";

const STATION_NAME = "HOT 93.2 FM";

document.addEventListener("DOMContentLoaded", () => {

  const audio = document.getElementById("radioPlayer");
  const status = document.getElementById("playerStatus");
  const playButton = document.getElementById("playPauseButton");
  const volumeButton = document.getElementById("volumeButton");
  const volumeSlider = document.getElementById("volumeSlider");

  if (!audio || !status || !playButton ||
      !volumeButton || !volumeSlider) {
    console.error("HOT FM player elements missing.");
    return;
  }

  audio.removeAttribute("src");
  audio.querySelectorAll("source").forEach(s => s.remove());

  audio.volume = 0.40;
  volumeSlider.value = "40";

  let hls = null;
  let previousVolume = 0.40;

  status.textContent = "Connecting to HOT 93.2 FM...";

  // HLS playback
  if (window.Hls && Hls.isSupported()) {

    hls = new Hls({
      enableWorker: true
    });

    hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      hls.loadSource(STREAM_URL);
    });

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      status.textContent =
        `${STATION_NAME} live stream ready.`;
    });

    hls.on(Hls.Events.ERROR, (_, data) => {

      console.error("HOT FM HLS error:", data);

      if (!data.fatal) return;

      if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {

        status.textContent =
          "HOT FM network error. Retrying...";

        setTimeout(() => hls.startLoad(), 3000);

      } else if (
        data.type === Hls.ErrorTypes.MEDIA_ERROR
      ) {

        status.textContent =
          "Recovering HOT FM playback...";

        hls.recoverMediaError();

      } else {

        status.textContent =
          "HOT FM stream connection failed.";

      }

    });

    hls.attachMedia(audio);

  } else if (
    audio.canPlayType("application/vnd.apple.mpegurl")
  ) {

    audio.src = STREAM_URL;

    status.textContent =
      `${STATION_NAME} live stream ready.`;

  } else {

    status.textContent =
      "HLS is not supported in this browser.";

  }

  // Play and pause
  playButton.addEventListener("click", async () => {

    if (audio.paused) {

      try {

        status.textContent =
          `Starting ${STATION_NAME}...`;

        await audio.play();

      } catch (error) {

        console.error("HOT FM playback error:", error);

        status.textContent =
          "Unable to play HOT FM live stream.";

      }

    } else {

      audio.pause();

    }

  });

  audio.addEventListener("playing", () => {

    playButton.textContent = "■";

    status.textContent =
      `${STATION_NAME} live stream playing.`;

  });

  audio.addEventListener("pause", () => {

    playButton.textContent = "▶";

    status.textContent =
      `${STATION_NAME} paused.`;

  });

  // Volume controls
  function updateVolumeIcon() {

    if (audio.muted || audio.volume === 0) {

      volumeButton.textContent = "🔇";

    } else if (audio.volume < 0.5) {

      volumeButton.textContent = "🔉";

    } else {

      volumeButton.textContent = "🔊";

    }

  }

  volumeSlider.addEventListener("input", () => {

    audio.volume = Number(volumeSlider.value) / 100;

    audio.muted = false;

    if (audio.volume > 0) {
      previousVolume = audio.volume;
    }

    updateVolumeIcon();

  });

  volumeButton.addEventListener("click", () => {

    if (audio.muted || audio.volume === 0) {

      audio.muted = false;
      audio.volume = previousVolume || 0.40;

      volumeSlider.value =
        Math.round(audio.volume * 100);

    } else {

      previousVolume = audio.volume;
      audio.muted = true;

    }

    updateVolumeIcon();

  });

  updateVolumeIcon();

});
