/* Seven rolling WIB calendar dates. Listen to only the selected day's records. */
const $ = id => document.getElementById(id);
const station = document.body.dataset.historyStation;
const dayParts = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"});
const timeFormat = new Intl.DateTimeFormat("en-GB", {timeZone:"Asia/Jakarta",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const dayLabel = new Intl.DateTimeFormat("en-GB", {timeZone:"UTC",weekday:"short",day:"numeric",month:"short"});
const fullLabel = new Intl.DateTimeFormat("en-GB", {timeZone:"UTC",weekday:"long",day:"numeric",month:"long",year:"numeric"});
const tabLabel = new Intl.DateTimeFormat("en-GB", {timeZone:"UTC",day:"numeric",month:"short"});
const dayWeek = new Intl.DateTimeFormat("en-GB", {timeZone:"UTC",weekday:"short"});
function dateKey(date = new Date()) {
  const x = Object.fromEntries(dayParts.formatToParts(date).map(p=>[p.type,p.value]));
  return x.year+"-"+x.month+"-"+x.day;
}
function dateFromKey(key) { return new Date(key+"T00:00:00Z"); }
function week(today) {
  return Array.from({length:7}, (_,i)=> {
    const d=dateFromKey(today); d.setUTCDate(d.getUTCDate()-i); return d.toISOString().slice(0,10);
  });
}
function time(value) {
  const d=value?.toDate ? value.toDate() : new Date(value);
  return Number.isFinite(d.getTime()) ? timeFormat.format(d) : "--";
}
function status(msg) { $("weeklyCloudStatus").textContent=msg; }
function message(msg) { $("weeklyMessage").hidden=!msg; $("weeklyMessage").textContent=msg; }
let today=dateKey(), days=week(today), selected=days[0], songs=[], currentTotal=0, loaded=false, unsub=null, generation=0;
let api=null, timer=null, authUser=null, authUnsub=null, disposed=false;
let expectedTotal=null, retryAt=0, retryDelay=15000, historyState="loading";
const MAX_OVERFLOW=3;
function resetRetry() {retryAt=0;retryDelay=15000;}
function scheduleRetry() {
  retryAt=Date.now()+retryDelay;
  retryDelay=Math.min(120000,retryDelay*2);
}
function parseSongs(rows,day) {
  const unique=new Map();
  for(const song of rows) {
    if(!song || typeof song.artist!=="string" || !song.artist.trim() ||
       typeof song.title!=="string" || !song.title.trim() ||
       typeof song.detected_at_utc!=="string")continue;
    const parsed=new Date(song.detected_at_utc);
    if(!Number.isFinite(parsed.getTime()) || dateKey(parsed)!==day)continue;
    const key=JSON.stringify([song.detected_at_utc,song.artist.toLowerCase(),song.title.toLowerCase()]);
    unique.set(key,song);
  }
  return [...unique.values()].sort((a,b)=>Date.parse(b.detected_at_utc)-Date.parse(a.detected_at_utc) ||
      b.detected_at_utc.localeCompare(a.detected_at_utc));
}
function daySignature(data) {
  const u=data.updatedAt;
  return JSON.stringify([data.date,data.count,data.overflowCount,data.songs,
    u?.seconds??u??null,u?.nanoseconds??null]);
}
function clearHistory() {
  ++generation; ++snapshotRevision;
  if (unsub) {unsub();unsub=null;}
  songs=[];currentTotal=0;expectedTotal=null;loaded=false;historyState="loading";resetRetry();
  $("weeklyRows").replaceChildren();$("weeklyTable").hidden=true;
  $("weeklySearch").value="";
  $("weeklyCount").textContent="";message("");
}
function authMessage(text) {
  const element=$("weeklyAuthMessage");
  element.hidden=!text;element.textContent=text;
}
function lockHistory(text) {
  authUser=null; clearHistory();
  $("weeklyProtectedContent").hidden=true;
  $("historyLogout").hidden=true;
  $("historyLogin").hidden=false;
  authMessage(text);
}
function drawTabs() {
  $("weeklyDates").replaceChildren();
  days.forEach((day,i)=>{
    const button=document.createElement("button");
    button.type="button"; button.className="weekly-date";
    button.setAttribute("aria-pressed",String(day===selected));
    button.setAttribute("aria-label",fullLabel.format(dateFromKey(day)));
    const sub=document.createElement("small"), label=document.createElement("strong");
    sub.textContent=i===0?"Today":i===1?"Yesterday":dayWeek.format(dateFromKey(day));
    label.textContent=tabLabel.format(dateFromKey(day)); button.append(sub,label);
    button.addEventListener("click",()=>selectDay(day));
    $("weeklyDates").append(button);
  });
  $("weeklyRange").textContent=dayLabel.format(dateFromKey(days[6]))+" – "+dayLabel.format(dateFromKey(today))+" · WIB";
}
function drawRows() {
  if (!authUser || !loaded) return;
  const q=$("weeklySearch").value.trim().toLocaleLowerCase();
  const shown=songs.filter(s=>!q || (String(s.artist)+" "+String(s.title)).toLocaleLowerCase().includes(q));
  $("weeklyCount").textContent=(q ? shown.length+" of "+currentTotal :
    expectedTotal!==null && expectedTotal>currentTotal ? currentTotal+" of "+expectedTotal+" available" :
    currentTotal)+" recorded plays";
  const body=$("weeklyRows"); body.replaceChildren();
  $("weeklyTable").hidden=!shown.length;
  for(const song of shown) {
    const tr=document.createElement("tr");
    for(const value of [time(song.detected_at_utc), song.artist, song.title]) {
      const cell=document.createElement("td"); cell.textContent=value; tr.append(cell);
    }
    body.append(tr);
  }
  message(shown.length?"":q?"No matching songs.":
    historyState==="cached"?"No cached records. Waiting for Firebase…":
    historyState==="incomplete"?"Some history may be missing. Retrying…":
    "No published detections for this date.");
}
function selectDay(day, force=false, retry=false) {
  if (!authUser || disposed || !days.includes(day) || (!force && day===selected && unsub)) return;
  selected=day; drawTabs(); $("weeklySelectedDate").textContent=fullLabel.format(dateFromKey(day));
  if (location.protocol!=="file:") {
    const url=new URL(location.href); url.searchParams.set("date",day);
    history.replaceState(null,"",url);
  }
  if(!retry) {
    resetRetry(); songs=[]; currentTotal=0; expectedTotal=null; loaded=false; historyState="loading";
    $("weeklyRows").replaceChildren(); $("weeklyTable").hidden=true;
    $("weeklyCount").textContent="Loading history…"; message("Waiting for the selected date…");
  }
  if (unsub) {unsub();unsub=null;}
  const token=++generation;
  if (!api) {message("Firebase is not connected yet.");return;}
  const ref=api.doc(api.db,"radioStations",station,"days",day);
  unsub=api.onSnapshot(ref,{includeMetadataChanges:true},async snap=>{
    if (!authUser || token!==generation) return;
    const revision=++snapshotRevision;
    const active=()=>authUser && token===generation && revision===snapshotRevision;
    const data=snap.exists()?snap.data():{};
    const recent=data.date===day && Array.isArray(data.songs)?data.songs:[];
    let cached=snap.metadata.fromCache, incomplete=false, older=[];
    if(snap.exists()) {
      incomplete=data.date!==day || !Array.isArray(data.songs) ||
        !Number.isInteger(data.count) || data.count<0 ||
        !Number.isInteger(data.overflowCount ?? 0) ||
        (data.overflowCount??0)<0 || (data.overflowCount??0)>MAX_OVERFLOW;
    }
    const n=Number.isInteger(data.overflowCount) && data.overflowCount>=0 &&
       data.overflowCount<=MAX_OVERFLOW?data.overflowCount:0;
    try {
      if(n) {
        const chunks=await Promise.all(Array.from({length:n},(_,i)=>
          api.getDoc(api.doc(api.db,"radioStations",station,"days",day,"overflow",String(i)))));
        if(!active())return;
        for(const chunk of chunks) {
          cached=cached||chunk.metadata.fromCache;
          const rows=chunk.exists()?chunk.data().songs:null;
          if(!Array.isArray(rows))incomplete=true;
          else older.push(...rows);
        }
        // Confirm the parent did not change during overflow reads. A late
        // listener callback otherwise can mix two different Firestore revisions.
        const confirm=await api.getDoc(ref);
        if(!active())return;
        cached=cached||confirm.metadata.fromCache;
        if(!confirm.exists() || daySignature(confirm.data())!==daySignature(data)) {
          status("History changed during read · retrying");
          scheduleRetry();return;
        }
      }
    } catch(err) {
      if(!active())return;
      incomplete=true;
      console.warn("History overflow read failed",err.code||err.message);
    }
    if(!active())return;
    const rows=[...recent,...older], valid=parseSongs(rows,day);
    expectedTotal=Number.isInteger(data.count)&&data.count>=0?data.count:null;
    incomplete=incomplete || valid.length!==rows.length ||
      (expectedTotal!==null && expectedTotal!==valid.length);
    // Retain a previously complete view of this date during a partial read.
    if(!loaded || (!cached&&!incomplete) || valid.length>=songs.length) songs=valid;
    currentTotal=songs.length;loaded=true;
    historyState=incomplete?"incomplete":cached?"cached":"complete";
    drawRows();
    if(incomplete) {
      status("Cloud · incomplete history · retrying");
      message("Some records could not be verified. Retrying automatically.");
      scheduleRetry();
    } else if(cached) {
      status("Signed in · cached data");
      // The normal parent snapshot listener reconnects automatically. Overflow
      // documents fetched separately also need a fresh read when online again.
      if(n)scheduleRetry();else resetRetry();
    } else {
      status("Signed in · Firebase synced");
      resetRetry();
    }
  },err=>{
    if(!authUser||token!==generation)return;
    ++snapshotRevision;
    if(unsub){unsub();unsub=null;}
    status("Firebase unavailable · retrying");
    if(!loaded)$("weeklyCount").textContent="History unavailable";
    message("Could not read this date ("+(err.code||"connection error")+"). Retrying; check internet, Firebase rules and Google sign-in.");
    scheduleRetry();
  });
}
let snapshotRevision=0;
function checkMidnight() {
  const next=dateKey();
  if(next===today)return;
  const wasToday=selected===today;
  today=next;days=week(today);
  // If following today, advance automatically; preserve a valid historical selection.
  if(wasToday||!days.includes(selected)) {
    if(authUser) selectDay(today,true); else selected=today;
  } else if(authUser) drawTabs();
}
async function start() {
  const requested=new URLSearchParams(location.search).get("date");
  if(days.includes(requested))selected=requested;
    $("weeklySearch").addEventListener("input",drawRows);
  const config=window.RADIO_FIREBASE_CONFIG;
  if(!["most","kis","jak","hot"].includes(station)||!config?.projectId||!config.apiKey||!config.appId||!config.authDomain||[config.projectId,config.apiKey,config.appId].some(v=>v.startsWith("YOUR_"))) {
    status("Firebase setup required");$("weeklyCount").textContent="Not connected";authMessage("Add your Firebase Web app configuration in firebase-config.js.");return;
  }
  if(location.protocol==="file:") {
    status("HTTP or HTTPS required");authMessage("Open via GitHub Pages or a local web server.");return;
  }
  try {
    const {initializeApp}=await import("https://www.gstatic.com/firebasejs/12.11.0/firebase-app.js");
    const {getFirestore,doc,onSnapshot,getDoc}=await import("https://www.gstatic.com/firebasejs/12.11.0/firebase-firestore.js");
    const {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged}=await import("https://www.gstatic.com/firebasejs/12.11.0/firebase-auth.js");
    if(disposed)return;
    const app=initializeApp(config);
    const auth=getAuth(app);
    api={db:getFirestore(app),doc,onSnapshot,getDoc};
    $("historyLogin").addEventListener("click",async()=>{
      $("historyLogin").disabled=true;
      authMessage("Signing in with Google…");
      try {await signInWithPopup(auth,new GoogleAuthProvider());}
      catch(e){if(!authUser)authMessage("Google sign-in failed ("+(e.code||"unknown error")+"). Check authorized domains and popup permissions, then retry.");}
      finally {$("historyLogin").disabled=false;}
    });
    $("historyLogout").addEventListener("click",async()=>{
      // Hide previous records immediately, even before the auth callback arrives.
      lockHistory("Signing out…");$("historyLogin").hidden=true;
      try {await signOut(auth);}
      catch(e){$("historyLogin").hidden=false;status("Sign-out failed");authMessage("Could not sign out. Sign in again or reload to retry.");}
    });
    authUnsub=onAuthStateChanged(auth,user=>{
      if(disposed)return;
      clearHistory();
      // Only Google sessions are admitted, matching the Firestore rules.
      if(!user || !user.providerData?.some(p=>p.providerId==="google.com")) {
        lockHistory("Sign in with Google to view synchronized seven-day history.");
        status("Sign-in required");return;
      }
      // Refresh the window before enabling Firestore reads.
      authUser=null;checkMidnight();authUser=user;
      $("historyLogin").hidden=true;
      $("historyLogout").hidden=false;
      $("weeklyProtectedContent").hidden=false;
      authMessage("");
      status("Signed in · Connecting to Firebase…");
      selectDay(selected,true);
    },err=>{
      lockHistory("Unable to check Google sign-in. Try again.");
      status("Sign-in unavailable");
    });
    function refresh() {
      checkMidnight();
      if(authUser && retryAt && Date.now()>=retryAt) {
        retryAt=0;selectDay(selected,true,true);
      }
    }
    timer=setInterval(refresh,1000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
  } catch(e) {
    status("Firebase unavailable");authMessage("Connection failed. Check internet access and Firebase configuration.");
  }
}
window.addEventListener("pagehide",e=>{
  if(!e.persisted){
    disposed=true;clearHistory();
    if(authUnsub)authUnsub();
    if(timer)clearInterval(timer);
  }
});
start();
