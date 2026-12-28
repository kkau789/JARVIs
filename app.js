/* JARVIS client-side application. API keys in localStorage are not secret. */
(() => {
"use strict";
const $=id=>document.getElementById(id), STORE="jarvis.settings.v1";
const SCOPES=["https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/calendar.readonly","https://www.googleapis.com/auth/drive.readonly","https://www.googleapis.com/auth/tasks.readonly","https://www.googleapis.com/auth/contacts.readonly"].join(" ");
const state={handsFree:false,settings:{groqKey:"",fishKey:"",fishModel:"",googleClientId:""},history:[],token:null,tokenClient:null,recognition:null,recognitionRunning:false,listening:false,busy:false,audioUrl:null,noticeUntil:0};
const tools=[
{type:"function",function:{name:"get_local_datetime",description:"Return the current browser-local date, time, timezone and UTC offset. Use this for current time/date questions.",parameters:{type:"object",properties:{},required:[]}}},
{type:"function",function:{name:"gmail_recent_messages",description:"Read recent Gmail messages.",parameters:{type:"object",properties:{maxResults:{type:"integer"}},required:[]}}},
{type:"function",function:{name:"calendar_upcoming_events",description:"Read upcoming Google Calendar events.",parameters:{type:"object",properties:{maxResults:{type:"integer"}},required:[]}}},
{type:"function",function:{name:"drive_search_files",description:"Search Google Drive files by name or full text.",parameters:{type:"object",properties:{query:{type:"string"},maxResults:{type:"integer"}},required:["query"]}}},
{type:"function",function:{name:"tasks_list",description:"Read tasks from the default Google Tasks list.",parameters:{type:"object",properties:{maxResults:{type:"integer"}},required:[]}}},
{type:"function",function:{name:"contacts_search",description:"Search Google Contacts by name or email.",parameters:{type:"object",properties:{query:{type:"string"},maxResults:{type:"integer"}},required:["query"]}}}
];
function localNow(){const d=new Date(),offset=-d.getTimezoneOffset(),sign=offset>=0?"+":"-",abs=Math.abs(offset);return{iso:d.toISOString(),local:new Intl.DateTimeFormat("en-GB",{dateStyle:"full",timeStyle:"long"}).format(d),date:new Intl.DateTimeFormat("en-CA").format(d),time:new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(d),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"Unknown",utcOffset:"UTC"+sign+String(Math.floor(abs/60)).padStart(2,"0")+":"+String(abs%60).padStart(2,"0"),unixMilliseconds:d.getTime()};}
function hudNotice(s,duration=12000){const el=$("hudStatus");if(el){el.textContent=s;el.classList.add("show");clearTimeout(hudNotice.timer);hudNotice.timer=setTimeout(()=>el.classList.remove("show"),duration)}}
function status(s){$("systemStatus").textContent=s;hudNotice(s)}
function voiceState(s,active=false){$("voiceState").textContent=s;$("coreState").textContent=active?"ACTIVE":"STANDBY"}
function updateClock(){const d=new Date();$("clock").textContent=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(d);$("greeting").textContent=d.getHours()<12?"MORNING":d.getHours()<18?"AFTERNOON":"EVENING"}
function addMessage(role,text,error=false){const a=document.createElement("article");a.className="message "+role+(error?" error":"");const l=document.createElement("label");l.textContent=role==="user"?"YOU":"JARVIS";const p=document.createElement("p");p.textContent=text;a.append(l,p);$("messages").append(a);$("messages").scrollTop=$("messages").scrollHeight;return p}
function loadSettings(){try{state.settings={...state.settings,...JSON.parse(localStorage.getItem(STORE)||"{}")}}catch{}$("groqKey").value=state.settings.groqKey;$("fishKey").value=state.settings.fishKey;$("fishModel").value=state.settings.fishModel;$("googleClientId").value=state.settings.googleClientId;updateConnection()}
function updateConnection(){$("connectionStatus").textContent=state.settings.groqKey?"GROQ READY":"GROQ NOT CONFIGURED"}
function saveSettings(e){e.preventDefault();state.settings={groqKey:$("groqKey").value.trim(),fishKey:$("fishKey").value.trim(),fishModel:$("fishModel").value.trim(),googleClientId:$("googleClientId").value.trim()};localStorage.setItem(STORE,JSON.stringify(state.settings));updateConnection();if(state.settings.googleClientId)initGoogle();$("settingsModal").hidden=true;status("SETTINGS SAVED");setTimeout(()=>status("SYSTEM ONLINE"),1500)}
function initGoogle(){if(!state.settings.googleClientId||!window.google?.accounts?.oauth2)return false;state.tokenClient=google.accounts.oauth2.initTokenClient({client_id:state.settings.googleClientId,scope:SCOPES,callback:r=>{if(r.error){$("googleStatus").textContent="Google authorization failed: "+r.error;return}state.token=r.access_token;$("googleStatus").textContent="Google connected for this browser session (read-only scopes).";$("connectionStatus").textContent="GOOGLE CONNECTED"}});return true}
function connectGoogle(){if(!state.settings.googleClientId){$("googleStatus").textContent="Enter and save your Google Client ID first.";return}if(!window.google?.accounts?.oauth2){$("googleStatus").textContent="Google Identity Services is loading. Try again shortly.";return}if(!state.tokenClient)initGoogle();state.tokenClient.requestAccessToken({prompt:state.token?"":"consent"})}
async function googleApi(path){if(!state.token)throw Error("Connect your Google Account in Settings first.");const r=await fetch("https://www.googleapis.com/"+path,{headers:{Authorization:"Bearer "+state.token}}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error?.message||"Google API error "+r.status);return j}
async function runTool(name,args={}){const n=Math.min(10,Math.max(1,Number(args.maxResults)||5));if(name==="get_local_datetime")return localNow();if(name==="gmail_recent_messages"){const x=await googleApi("gmail/v1/users/me/messages?maxResults="+n);const out=[];for(const m of (x.messages||[]).slice(0,n)){const z=await googleApi("gmail/v1/users/me/messages/"+m.id+"?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date");out.push({snippet:z.snippet,headers:z.payload?.headers||[]})}return out}
if(name==="calendar_upcoming_events"){const q=new URLSearchParams({timeMin:new Date().toISOString(),singleEvents:"true",orderBy:"startTime",maxResults:String(n)}),x=await googleApi("calendar/v3/calendars/primary/events?"+q);return(x.items||[]).map(e=>({summary:e.summary,start:e.start,end:e.end,location:e.location,htmlLink:e.htmlLink}))}
if(name==="drive_search_files"){const q=String(args.query).replace(/\\/g,"\\\\").replace(/'/g,"\\'"),p=new URLSearchParams({q:"trashed = false and fullText contains '"+q+"'",pageSize:String(n),fields:"files(id,name,mimeType,modifiedTime,webViewLink)"});return(await googleApi("drive/v3/files?"+p)).files||[]}
if(name==="tasks_list"){const l=await googleApi("tasks/v1/users/@me/lists?maxResults=10"),first=l.items?.[0];if(!first)return[];const x=await googleApi("tasks/v1/lists/"+encodeURIComponent(first.id)+"/tasks?maxResults="+n+"&showCompleted=false");return(x.items||[]).map(t=>({title:t.title,due:t.due,status:t.status,notes:t.notes}))}
if(name==="contacts_search"){const x=await googleApi("people/v1/people/me/connections?pageSize=100&personFields=names,emailAddresses"),q=String(args.query).toLowerCase();return(x.connections||[]).filter(p=>[...(p.names||[]).map(v=>v.displayName),...(p.emailAddresses||[]).map(v=>v.value)].some(v=>v?.toLowerCase().includes(q))).slice(0,n).map(p=>({names:p.names,emailAddresses:p.emailAddresses}))}
throw Error("Unknown tool "+name)}
async function askGroq(text){if(!state.settings.groqKey)throw Error("Add your Groq API Key in Settings first.");const msgs=[{role:"system",content:"You are J.A.R.V.I.S., a concise personal assistant. Use get_local_datetime whenever asked about now/today/current date or time. The browser-local date/time snapshot is "+JSON.stringify(localNow())+". Never claim Google actions succeeded unless the function returned data. Google scopes are read-only; do not attempt changes."},...state.history.slice(-12),{role:"user",content:text}];let answer="";for(let i=0;i<5;i++){const r=await fetch("https://api.groq.com/openai/v1/chat/completions",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+state.settings.groqKey},body:JSON.stringify({model:"openai/gpt-oss-120b",messages:msgs,tools,tool_choice:"auto",temperature:.5,max_tokens:900})}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error?.message||"Groq API error "+r.status);const m=j.choices?.[0]?.message;if(!m)throw Error("Groq returned no message.");msgs.push(m);if(m.tool_calls?.length){for(const c of m.tool_calls){let a={};try{a=JSON.parse(c.function.arguments||"{}")}catch{}let result;try{result=await runTool(c.function.name,a)}catch(e){result={error:e.message}}msgs.push({role:"tool",tool_call_id:c.id,content:JSON.stringify(result)})}continue}answer=m.content||"I could not formulate a response.";break}if(!answer)answer="I reached the function-call limit. Please try a more specific request.";state.history.push({role:"user",content:text},{role:"assistant",content:answer});return answer}
async function speak(text){
if(state.settings.fishKey){
voiceState("FISH AUDIO GENERATING",true);
try{
const payload={text,format:"mp3"};
if(state.settings.fishModel)payload.reference_id=state.settings.fishModel;
const r=await fetch("https://api.fish.audio/v1/tts",{
method:"POST",
headers:{Authorization:"Bearer "+state.settings.fishKey,"Content-Type":"application/json","model":"s3-pro-free"},
body:JSON.stringify(payload)
});
if(!r.ok){
let detail="HTTP "+r.status;
try{const j=await r.json();detail=j.message||j.detail||j.error?.message||detail}catch{}
throw Error(detail);
}
const b=await r.blob();
if(!b.size)throw Error("Fish Audio returned an empty audio file.");
if(state.audioUrl)URL.revokeObjectURL(state.audioUrl);
state.audioUrl=URL.createObjectURL(b);
const a=$("ttsAudio");
a.pause();
a.src=state.audioUrl;
voiceState("FISH AUDIO SPEAKING",true);
// Keep the conversation busy until the entire reply has played. This prevents
// hands-free recognition from reopening and transcribing JARVIS's own voice.
await new Promise((resolve,reject)=>{
const cleanup=()=>{a.removeEventListener("ended",ended);a.removeEventListener("error",failed)};
const ended=()=>{cleanup();resolve()};
const failed=()=>{cleanup();reject(Error("Audio playback failed in this browser."))};
a.addEventListener("ended",ended,{once:true});
a.addEventListener("error",failed,{once:true});
a.play().catch(e=>{cleanup();reject(e)});
});
voiceState("AWAITING INPUT");
return;
}catch(e){
console.error("Fish Audio TTS failed:",e);
hudNotice("FISH AUDIO FAILED: "+e.message+" — SWITCHING TO DEVICE VOICE",18000);
voiceState("SWITCHING TO DEVICE VOICE",true);
// Never leave JARVIS silent when the external TTS service or browser audio playback fails.
if("speechSynthesis"in window){
speechSynthesis.cancel();
await new Promise((resolve,reject)=>{
const u=new SpeechSynthesisUtterance(text),voices=speechSynthesis.getVoices(),v=voices.find(x=>/en-GB/i.test(x.lang)&&/male|daniel|george|ryan/i.test(x.name))||voices.find(x=>/en-GB/i.test(x.lang));
if(v){u.voice=v;u.lang=v.lang}else u.lang="en-GB";
u.rate=.96;u.pitch=.88;
u.onstart=()=>voiceState("DEVICE VOICE SPEAKING",true);
u.onend=()=>{voiceState("AWAITING INPUT");resolve()};
u.onerror=ev=>{voiceState("AUDIO ERROR",false);reject(Error("Device speech failed: "+ev.error))};
speechSynthesis.speak(u);
});
return;
}
voiceState("AUDIO UNAVAILABLE",false);
throw Error("Fish Audio failed: "+e.message+"; device speech is unavailable.");
}
}
if("speechSynthesis"in window){
speechSynthesis.cancel();
await new Promise((resolve,reject)=>{
const u=new SpeechSynthesisUtterance(text),voices=speechSynthesis.getVoices(),v=voices.find(x=>/en-GB/i.test(x.lang)&&/male|daniel|george|ryan/i.test(x.name))||voices.find(x=>/en-GB/i.test(x.lang));
if(v){u.voice=v;u.lang=v.lang}else u.lang="en-GB";
u.rate=.96;u.pitch=.88;
u.onstart=()=>voiceState("DEVICE VOICE SPEAKING",true);
u.onend=()=>{voiceState("AWAITING INPUT");resolve()};
u.onerror=e=>{voiceState("AUDIO ERROR",false);hudNotice("DEVICE SPEECH ERROR: "+e.error);reject(Error("Device speech failed: "+e.error))};
speechSynthesis.speak(u);
});
}else{voiceState("AUDIO UNAVAILABLE",false);hudNotice("THIS BROWSER DOES NOT SUPPORT SPEECH OUTPUT")}
}
async function submit(text){text=text.trim();if(!text||state.busy)return;state.busy=true;if(state.handsFree&&state.recognition){try{state.recognition.stop()}catch(e){console.warn("Could not pause microphone",e)}}hudNotice("HEARD YOU — PROCESSING");addMessage("user",text);$("prompt").value="";$("sendButton").disabled=true;status("PROCESSING");voiceState("PROCESSING",true);const p=addMessage("assistant","Processing…");try{const answer=await askGroq(text);p.textContent=answer;hudNotice(answer,18000);await speak(answer)}catch(e){p.textContent=e.message;p.parentElement.classList.add("error");voiceState("ERROR",false);state.lastError="JARVIS ERROR: "+e.message;console.error(state.lastError,e)}finally{$("sendButton").disabled=false;$("systemStatus").textContent="SYSTEM ONLINE";state.busy=false;if(state.handsFree&&state.recognition)scheduleListeningRestart(500);else if($("ttsAudio").paused)voiceState("AWAITING INPUT");if(state.lastError){const msg=state.lastError;state.lastError="";state.noticeUntil=Date.now()+20000;hudNotice(msg,20000)}}}
function scheduleListeningRestart(delay=450){
clearTimeout(state.restartTimer);
state.restartTimer=setTimeout(()=>{
if(!state.handsFree||state.busy)return;
if(state.recognitionRunning){scheduleListeningRestart(350);return;}
startListening();
},delay);
}
function startListening(){
if(!state.handsFree||!state.recognition||state.busy||state.recognitionRunning)return;
try{
state.recognitionRunning=true;
if(state.handsFree)$("micButton").classList.add("active");
state.recognition.start();
}catch(e){
state.recognitionRunning=false;
if(!state.handsFree)$("micButton").classList.remove("active");
console.warn("Could not start microphone",e);
if(state.handsFree)scheduleListeningRestart(700);
}
}
function initVoice(){
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
if(!SR){$("micButton").disabled=true;$("micButton").title="Speech recognition unavailable in this browser";hudNotice("VOICE INPUT IS NOT SUPPORTED IN THIS BROWSER",18000);return}
state.recognition=new SR();
state.recognition.lang="en-GB";
// Android Chrome is more reliable with one recognition session per utterance.
// We explicitly restart after each completed command and after JARVIS speaks.
state.recognition.continuous=false;
state.recognition.interimResults=false;
state.recognition.onstart=()=>{
clearTimeout(state.micStartWatchdog);
state.recognitionRunning=true;
state.listening=true;
$("micButton").classList.add("active");
if(state.busy){try{state.recognition.stop()}catch{}return}
if(Date.now()>=state.noticeUntil&&!state.lastError)hudNotice("MICROPHONE ACTIVE — SPEAK NOW");
voiceState("LISTENING",true);
};
state.recognition.onresult=e=>{
if(state.busy)return;
const result=e.results?.[e.resultIndex];
if(!result||!result.isFinal)return;
const transcript=result[0]?.transcript?.trim();
if(transcript)submit(transcript);
};
state.recognition.onerror=e=>{
console.warn("Speech recognition error:",e.error);
if(e.error==="no-speech"||e.error==="aborted")return;
clearTimeout(state.micStartWatchdog);
state.recognitionRunning=false;
state.handsFree=false;
state.listening=false;
$("micButton").classList.remove("active");
$("micButton").setAttribute("aria-pressed","false");
voiceState("VOICE INPUT: "+e.error.toUpperCase());
hudNotice("MICROPHONE ERROR: "+e.error.toUpperCase()+" — CHECK SITE MIC PERMISSION AND INTERNET",20000);
};
state.recognition.onend=()=>{
clearTimeout(state.micStartWatchdog);
state.recognitionRunning=false;
state.listening=false;
if(state.handsFree){$("micButton").classList.add("active");if(!state.busy)scheduleListeningRestart(500)}
else{$("micButton").classList.remove("active");$("micButton").setAttribute("aria-pressed","false");}
else if(!state.handsFree&&!state.busy)voiceState("AWAITING INPUT");
};
}
function initWave(){for(let i=0;i<43;i++){const b=document.createElement("i");b.style.setProperty("--height",(7+Math.round(Math.abs(Math.sin(i*.47))*25))+"px");b.style.setProperty("--delay",(-i%9*.11)+"s");$("waveform").append(b)}}
$("openSettings").addEventListener("click",()=>$("settingsModal").hidden=false);$("closeSettings").addEventListener("click",()=>$("settingsModal").hidden=true);$("settingsModal").addEventListener("click",e=>{if(e.target===$("settingsModal"))$("settingsModal").hidden=true});$("settingsForm").addEventListener("submit",saveSettings);$("connectGoogle").addEventListener("click",connectGoogle);$("chatForm").addEventListener("submit",e=>{e.preventDefault();submit($("prompt").value)});$("micButton").addEventListener("click",()=>{if(!state.recognition)return;state.handsFree=!state.handsFree;$("micButton").setAttribute("aria-pressed",String(state.handsFree));if(state.handsFree){hudNotice("STARTING MICROPHONE — WAITING FOR BROWSER",12000);try{clearTimeout(state.restartTimer);startListening();clearTimeout(state.micStartWatchdog);state.micStartWatchdog=setTimeout(()=>{if(state.handsFree&&!state.listening){try{state.recognition.stop()}catch{}state.handsFree=false;$("micButton").classList.remove("active");$("micButton").setAttribute("aria-pressed","false");voiceState("MICROPHONE DID NOT START",false);hudNotice("MICROPHONE DID NOT START. ALLOW MICROPHONE FOR THIS SITE IN CHROME, THEN RELOAD.",22000)}},8000)}catch(e){console.warn(e);hudNotice("MICROPHONE START FAILED: "+e.message,18000);state.handsFree=false;$("micButton").setAttribute("aria-pressed","false")}}else{state.recognition.stop();$("micButton").classList.remove("active");voiceState("LISTENING OFF")}});document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>submit(b.dataset.prompt)));
loadSettings();initWave();initVoice();updateClock();setInterval(updateClock,1000);if(state.settings.googleClientId){const retry=()=>{if(!initGoogle())setTimeout(retry,350)};retry()}window.addEventListener("beforeunload",()=>{if(state.audioUrl)URL.revokeObjectURL(state.audioUrl)});
})();