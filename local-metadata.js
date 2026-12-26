/* Display existing local detector metadata only. No sound capture in this script. */
(function () {
  const station = document.body.dataset.historyStation;
  if (!["most","kis","jak","hot"].includes(station)) return;
  const put=(id,text)=>{const el=document.getElementById(id);if(el)el.textContent=text;};
  const local=["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  const timeFmt=new Intl.DateTimeFormat("en-GB",{
    timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
  });
  function unavailable(detail) {
    put("detectorStatus","Offline");
    put("backendStatus","Local detector unavailable");
    put("detectorDetail",detail);
    put("songTitle","Local detector unavailable");
    put("artist","No current recognition");
    put("album","Album information unavailable");
    put("lastChecked","--");
    put("recognitionSource","Local FFmpeg / ShazamIO");
  }
  if (!local) {
    unavailable("Now Playing requires the detector PC and its local website. Open 7-day history to see Firebase records on this device.");
    return;
  }
  let timer=null, stopped=false, controller=null;
  async function poll(){
    if(stopped)return;
    controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),4000);
    try {
      const res=await fetch((window.RADIO_LOCAL_BACKEND||"http://127.0.0.1:8765")+"/"+station+"/latest",
        {cache:"no-store",signal:controller.signal});
      if(!res.ok)throw Error("HTTP "+res.status);
      const data=await res.json();
      if(stopped)return;
      if(!data.ok)throw Error("Invalid local metadata");
      put("backendStatus","Local PC connected");
      put("detectorStatus",data.running?"Automatic":"Stopped");
      put("recognitionSource",data.source||"Local FFmpeg / ShazamIO");
      put("songTitle",data.title||"Waiting for recognition...");
      put("artist",data.artist||"No song recognized yet");
      put("album",data.album||"Album information unavailable");
      const date=new Date(data.recognizedAt||"");
      put("lastChecked",Number.isFinite(date.getTime())?timeFmt.format(date)+" WIB":"--");
      put("detectorDetail",data.message||"Local detector is running.");
    } catch(err) {
      if(!stopped)unavailable("Start StartRadioDetector.bat on this PC. Saved history remains available in Firebase.");
    } finally {
      clearTimeout(timeout);
      if(!stopped)timer=setTimeout(poll,5000);
    }
  }
  window.addEventListener("pagehide",e=>{if(!e.persisted){stopped=true;clearTimeout(timer);controller?.abort();}});
  poll();
})();
