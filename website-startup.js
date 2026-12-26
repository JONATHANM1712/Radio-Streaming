/* Classic script works even if local file:// blocks JavaScript ES modules. */
(function () {
  if (location.protocol !== "file:") return;
  const set = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  const message = "Open StartRadioWebsite.bat or GitHub Pages. Firebase requires HTTP or HTTPS.";
  set("songTitle", "Open through the website");
  set("artist", "The local dashboard must be opened through HTTP.");
  set("detectorDetail", message);
  set("detectorStatus", "HTTP required");
  set("backendStatus", "HTTP required");
  set("recognitionSource", "Local FFmpeg / ShazamIO");
  set("dailyHistoryStatus", message);
  set("weeklyCloudStatus", "HTTP or HTTPS required");
  set("weeklyCount", "Not connected");
  set("weeklyMessage", message);
  set("weeklyAuthMessage", message);
})();
