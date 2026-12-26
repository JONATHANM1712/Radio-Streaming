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
function clearHistory() {
  ++generation; ++snapshotRevision;
  if (unsub) {unsub();unsub=null;}
  songs=[];currentTotal=0;loaded=false;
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
  $("weeklyCount").textContent=(q ? shown.length+" of "+currentTotal : currentTotal)+" recorded plays";
  const body=$("weeklyRows"); body.replaceChildren();
  $("weeklyTable").hidden=!shown.length;
  for(const song of shown) {
    const tr=document.createElement("tr");
    for(const value of [time(song.detected_at_utc), song.artist, song.title]) {
      const cell=document.createElement("td"); cell.textContent=value; tr.append(cell);
    }
    body.append(tr);
  }
  message(shown.length?"":q?"No matching songs.": "No published detections for this date.");
}
function selectDay(day, force=false) {
  if (!authUser || disposed || !days.includes(day) || (!force && day===selected && unsub)) return;
  selected=day; drawTabs(); $("weeklySelectedDate").textContent=fullLabel.format(dateFromKey(day));
  if (location.protocol!=="file:") {
    const url=new URL(location.href); url.searchParams.set("date",day);
    history.replaceState(null,"",url);
  }
  songs=[]; currentTotal=0; loaded=false; $("weeklyRows").replaceChildren(); $("weeklyTable").hidden=true;
  $("weeklyCount").textContent="Loading history…"; message("Waiting for the selected date…");
  if (unsub) {unsub();unsub=null;}
  const token=++generation;
  if (!api) {message("Firebase is not connected yet.");return;}
  const ref=api.doc(api.db,"radioStations",station,"days",day);
  unsub=api.onSnapshot(ref,{includeMetadataChanges:true},async snap=>{
    if (!authUser || token!==generation) return;
    const data=snap.exists()?snap.data():{};
    const recent=data.date===day&&Array.isArray(data.songs)?data.songs:[];
    status(snap.metadata.fromCache?"Signed in · cached data":"Signed in · Firebase synced");
    // Older overflow segments are immutable except for late metadata or the growing final segment.
    // Read exact documents together, then render only if the user's selected date is still current.
    const revision=++snapshotRevision;
    try {
      let older=[];
      const n=Math.min(3, Math.max(0, Number(data.overflowCount)||0));
      if (n) {
        const snapshots=await Promise.all(Array.from({length:n},(_,i)=>api.getDoc(api.doc(api.db,"radioStations",station,"days",day,"overflow",String(i)))));
        older=snapshots.flatMap(s=>s.exists()&&Array.isArray(s.data().songs)?s.data().songs:[]);
      }
      if(!authUser||token!==generation||revision!==snapshotRevision)return;
      songs=[...recent,...older].sort((a,b)=>String(b.detected_at_utc).localeCompare(String(a.detected_at_utc)));
      currentTotal=songs.length;loaded=true;drawRows();
      if (Number(data.count)>songs.length) status("Cloud · incomplete history");
    } catch(err) {
      if(!authUser||token!==generation||revision!==snapshotRevision)return;
      songs=recent;currentTotal=recent.length;loaded=true;drawRows();status("Cloud · older entries unavailable");
    }
  },err=>{
    if(!authUser||token!==generation)return;
    clearHistory();status("Firebase unavailable"); $("weeklyCount").textContent="History unavailable";
    message("Could not read this date ("+err.code+"). Check configuration and rules.");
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
    timer=setInterval(checkMidnight,1000);
    document.addEventListener("visibilitychange",()=>{if(!document.hidden)checkMidnight();});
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
