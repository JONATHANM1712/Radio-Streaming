/* Local recognition, direct local display, public Firebase metadata on hosted pages.
   This script does not capture audio or access private history. */
(function () {
  const station = document.body.dataset.historyStation;
  if (!["most","kis","jak","hot"].includes(station) || location.protocol==="file:") return;
  const put=(id,text)=>{const el=document.getElementById(id);if(el)el.textContent=text;};
  const local=["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  const fmt=new Intl.DateTimeFormat("en-GB",{
    timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
  });
  const STALE_MS=180000, RECOGNITION_STALE_MS=300000;
  const asDate=v=>{
    if(!v)return null;
    const d=v?.toDate?v.toDate():new Date(v);
    return Number.isFinite(d.getTime())?d:null;
  };
  const displayTime=v=>{const d=asDate(v);return d?fmt.format(d)+" WIB":"--";};
  let timer=null, stopped=false, controller=null, unsubscribe=null, clock=null;
  let retryDelay=10000, generation=0, snapshotData=null, cached=false;
  function unavailable(title,detail,backend="Firebase unavailable") {
    put("detectorStatus","Offline");
    put("backendStatus",backend);
    put("detectorDetail",detail);
    put("songTitle",title);
    put("artist","No current recognition");
    put("album","Album information unavailable");
    put("lastChecked","--");
    put("recognitionSource","Local FFmpeg / ShazamIO");
  }
  function showSong(data) {
    put("songTitle",data.title||"Waiting for recognition…");
    put("artist",data.artist||"No song recognized yet");
    put("album",data.album||"Album information unavailable");
    put("lastChecked",displayTime(data.recognizedAt));
    put("recognitionSource","Local FFmpeg / ShazamIO");
  }
  async function pollLocal(){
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
      showSong(data);
      const recognized=asDate(data.recognizedAt);
      put("detectorDetail",recognized && Date.now()-recognized.getTime()>RECOGNITION_STALE_MS ?
        "Last recognized song; waiting for a fresh match." : data.message||"Local detector is running.");
    } catch(err) {
      if(!stopped)unavailable("Local detector unavailable","Start StartRadioDetector.bat on this PC. Saved history remains in Firebase.","Local detector unavailable");
    } finally {
      clearTimeout(timeout);
      if(!stopped)timer=setTimeout(pollLocal,5000);
    }
  }
  function renderCloud() {
    if(stopped || !snapshotData)return;
    const data=snapshotData, observed=asDate(data.observedAt), published=asDate(data.publishedAt);
    const recent=(date,limit)=>date && Date.now()-date.getTime()<=limit && Date.now()-date.getTime()>=-60000;
    const heartbeat=recent(observed,STALE_MS)&&recent(published,STALE_MS);
    const active=!cached && heartbeat && data.running===true;
    const recognized=asDate(data.recognizedAt);
    showSong(data);
    put("backendStatus",cached?"Firebase cached":heartbeat?"Firebase connected":"Last cloud update stale");
    put("detectorStatus",active?"Automatic":cached?"Cached":heartbeat?"Stopped":"Offline / stale");
    if(!active) {
      put("detectorDetail",cached?"Cached last recognition. Waiting for Firebase to reconnect.":
        heartbeat?"Detector is stopped. Showing the last recognized song.":
        "No recent detector heartbeat. Showing the last known recognition; start the detector PC.");
    } else if(!recent(recognized,RECOGNITION_STALE_MS)||data.status!=="recognized") {
      put("detectorDetail",data.title?"Detector online. Last recognized song; waiting for a fresh match.":"Detector online. Waiting for first recognition.");
    } else {
      put("detectorDetail","Recognition runs on your PC; metadata synchronized through Firebase.");
    }
  }
  function scheduleCloudRetry(detail) {
    if(stopped)return;
    if(snapshotData) {
      cached=true; renderCloud();
      put("detectorDetail",detail+" Showing last known metadata; retrying automatically.");
    } else unavailable("Waiting for Firebase",detail+" Retrying automatically.");
    clearTimeout(timer);
    timer=setTimeout(connectCloud,retryDelay);
    retryDelay=Math.min(60000,retryDelay*2);
  }
  let firebaseAPI=null;
  async function connectCloud() {
    if(stopped)return;
    if(unsubscribe){unsubscribe();unsubscribe=null;}
    const token=++generation;
    try {
      if(!firebaseAPI) {
        const config=window.RADIO_FIREBASE_CONFIG;
        if(!config?.projectId||!config.apiKey)throw Error("Firebase configuration missing");
        const {initializeApp}=await import("https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js");
        const {getFirestore,doc,onSnapshot}=await import("https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js");
        if(stopped||token!==generation)return;
        firebaseAPI={db:getFirestore(initializeApp(config)),doc,onSnapshot};
      }
      const {db,doc,onSnapshot}=firebaseAPI;
      unsubscribe=onSnapshot(doc(db,"radioNowPlaying",station),{includeMetadataChanges:true},snap=>{
        if(stopped||token!==generation)return;
        cached=snap.metadata.fromCache;
        if(!cached)retryDelay=10000;
        if(!snap.exists()){
          snapshotData=null;
          unavailable("Waiting for detector metadata",
            cached?"Checking Firebase…":"No Now Playing document yet. Start the updated detector on your PC.","Firebase connected");
          return;
        }
        const data=snap.data();
        if(data.station!==station){snapshotData=null;unavailable("Invalid station metadata","Check the Firebase Now Playing publisher.");return;}
        snapshotData=data;renderCloud();
      },err=>{
        if(stopped||token!==generation)return;
        // Firebase listeners stop after terminal errors, including permission-denied.
        scheduleCloudRetry(err.code==="permission-denied"?
          "Firebase rules deny Now Playing. Deploy the updated firestore.rules.":
          "Firebase Now Playing connection unavailable.");
      });
    } catch(err) {
      if(!stopped&&token===generation)scheduleCloudRetry("Unable to initialize Firebase Now Playing.");
    }
  }
  window.addEventListener("pagehide",e=>{
    if(!e.persisted){stopped=true;++generation;clearTimeout(timer);clearInterval(clock);controller?.abort();unsubscribe?.();}
  });
  if(local)pollLocal();
  else {
    unavailable("Connecting to Firebase…","Waiting for detector metadata.","Firebase connecting");
    connectCloud();
    clock=setInterval(renderCloud,10000);
  }
})();
