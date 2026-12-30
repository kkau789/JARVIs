/* JARVIS client-side application. API keys in localStorage are not secret. */
(() => {
"use strict";
const $=id=>document.getElementById(id), STORE="jarvis.settings.v1";
const GOOGLE_CLIENT_ID="912294574318-61vitadopfh46lc7cfssqsautsf6p1o7.apps.googleusercontent.com";
const SCOPES=["openid","email","profile","https://www.googleapis.com/auth/gmail.readonly","https://www.googleapis.com/auth/gmail.send","https://www.googleapis.com/auth/calendar.readonly","https://www.googleapis.com/auth/calendar.events","https://www.googleapis.com/auth/drive.readonly","https://www.googleapis.com/auth/drive.file","https://www.googleapis.com/auth/tasks.readonly","https://www.googleapis.com/auth/tasks","https://www.googleapis.com/auth/contacts.readonly","https://www.googleapis.com/auth/contacts"].join(" ");
const state={handsFree:false,settings:{voiceURI:"",workerUrl:"https://jarvis-backend.guptamanishankar22.workers.dev"},history:[],token:null,tokenClient:null,googleUser:null,recognition:null,recognitionRunning:false,listening:false,busy:false,audioUrl:null,noticeUntil:0};
const tools=[
{type:"function",function:{name:"get_local_datetime",description:"Return the current browser-local date, time, timezone and UTC offset. Use this for current time/date questions.",parameters:{type:"object",properties:{},required:[]}}},
{type:"function",function:{name:"gmail_recent_messages",description:"Read recent Gmail messages.",parameters:{type:"object",properties:{maxResults:{type:"integer"}},required:[]}}},
{type:"function",function:{name:"calendar_upcoming_events",description:"Read upcoming Google Calendar events.",parameters:{type:"object",properties:{maxResults:{type:"integer"}},required:[]}}},
{type:"function",function:{name:"drive_search_files",description:"Search Google Drive files by name or full text.",parameters:{type:"object",properties:{query:{type:"string"},maxResults:{type:"integer"}},required:["query"]}}},
{type:"function",function:{name:"tasks_list",description:"Read tasks from the default Google Tasks list.",parameters:{type:"object",properties:{maxResults:{type:"integer"}},required:[]}}},
{type:"function",function:{name:"contacts_search",description:"Search Google Contacts by name or email.",parameters:{type:"object",properties:{query:{type:"string"},maxResults:{type:"integer"}},required:["query"]}}},
{type:"function",function:{name:"task_create",description:"Create a Google Task. Ask for a title if missing; due date must be ISO 8601 if provided.",parameters:{type:"object",properties:{title:{type:"string"},notes:{type:"string"},due:{type:"string"}},required:["title"]}}},
{type:"function",function:{name:"contact_create",description:"Create a Google Contact with a name and optional email and phone.",parameters:{type:"object",properties:{givenName:{type:"string"},familyName:{type:"string"},email:{type:"string"},phone:{type:"string"}},required:["givenName"]}}},
{type:"function",function:{name:"drive_create_file",description:"Create and upload a plain-text file to Google Drive. Provide a filename and full text content.",parameters:{type:"object",properties:{name:{type:"string"},content:{type:"string"},mimeType:{type:"string"}},required:["name","content"]}}},
{type:"function",function:{name:"email_send",description:"Send an email using Gmail. Never invent recipient, subject or message content; ask for missing details.",parameters:{type:"object",properties:{to:{type:"string"},subject:{type:"string"},body:{type:"string"}},required:["to","subject","body"]}}},
{type:"function",function:{name:"calendar_create_event",description:"Create a Google Calendar event. start and end must be ISO 8601 date-times with timezone offsets; ask for missing details.",parameters:{type:"object",properties:{summary:{type:"string"},start:{type:"string"},end:{type:"string"},description:{type:"string"},location:{type:"string"}},required:["summary","start","end"]}}},
{type:"function",function:{name:"phone_call",description:"Start a phone call to the supplied phone number using this device's dialer. If only a contact name is given, search contacts first.",parameters:{type:"object",properties:{phone:{type:"string"},contactName:{type:"string"}},required:["phone"]}}}
];
function localNow(){const d=new Date(),offset=-d.getTimezoneOffset(),sign=offset>=0?"+":"-",abs=Math.abs(offset);return{iso:d.toISOString(),local:new Intl.DateTimeFormat("en-GB",{dateStyle:"full",timeStyle:"long"}).format(d),date:new Intl.DateTimeFormat("en-CA").format(d),time:new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(d),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||"Unknown",utcOffset:"UTC"+sign+String(Math.floor(abs/60)).padStart(2,"0")+":"+String(abs%60).padStart(2,"0"),unixMilliseconds:d.getTime()};}
function hudNotice(s,duration=12000){const el=$("hudStatus");if(el){el.textContent=s;el.classList.add("show");clearTimeout(hudNotice.timer);hudNotice.timer=setTimeout(()=>el.classList.remove("show"),duration)}}
function status(s){$("systemStatus").textContent=s;hudNotice(s)}
function voiceState(s,active=false){$("voiceState").textContent=s;$("coreState").textContent=active?"ACTIVE":"STANDBY"}
function updateClock(){const d=new Date();$("clock").textContent=new Intl.DateTimeFormat("en-GB",{hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).format(d);$("greeting").textContent=d.getHours()<12?"MORNING":d.getHours()<18?"AFTERNOON":"EVENING"}
function addMessage(role,text,error=false){const a=document.createElement("article");a.className="message "+role+(error?" error":"");const l=document.createElement("label");l.textContent=role==="user"?"YOU":"JARVIS";const p=document.createElement("p");p.textContent=text;a.append(l,p);$("messages").append(a);$("messages").scrollTop=$("messages").scrollHeight;return p}
function loadSettings(){try{const saved=JSON.parse(localStorage.getItem(STORE)||"{}");state.settings={...state.settings,voiceURI:saved.voiceURI||"",workerUrl:saved.workerUrl||state.settings.workerUrl}}catch{}$("workerUrl").value=state.settings.workerUrl;updateConnection();renderGoogleAccount()}
function updateConnection(){$("connectionStatus").textContent=state.settings.workerUrl?"JARVIS BACKEND READY":"BACKEND NOT CONFIGURED"}
function renderGoogleAccount(){$("googleStatus").textContent=state.googleUser?("Connected as "+state.googleUser.email):"Google account not connected.";$("connectGoogle").textContent=state.googleUser?"CHANGE GOOGLE ACCOUNT":"CONNECT GOOGLE ACCOUNT";$("disconnectGoogle").hidden=!state.googleUser}
function saveSettings(e){e.preventDefault();try{const workerUrl=$("workerUrl").value.trim().replace(/\/+$/,"");if(!workerUrl){$("workerUrl").focus();hudNotice("ENTER THE JARVIS BACKEND URL BEFORE SAVING SETTINGS",10000);return}new URL(workerUrl);state.settings={voiceURI:$("voiceSelect").value,workerUrl};localStorage.setItem(STORE,JSON.stringify(state.settings));updateConnection();if(window.google?.accounts?.oauth2)initGoogle();$("settingsModal").hidden=true;status("SETTINGS SAVED");setTimeout(()=>status("SYSTEM ONLINE"),1500)}catch(error){hudNotice("SETTINGS NOT SAVED: "+(error?.message||"CHECK THE BACKEND URL"),15000)}}
function initGoogle(){if(!window.google?.accounts?.oauth2)return false;state.tokenClient=google.accounts.oauth2.initTokenClient({client_id:GOOGLE_CLIENT_ID,scope:SCOPES.join(" "),callback:async r=>{if(r.error){$("googleStatus").textContent="Google authorization failed: "+r.error;return}state.token=r.access_token;try{const response=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:"Bearer "+state.token}});if(!response.ok)throw Error("Google profile could not be verified.");state.googleUser=await response.json();if(!state.googleUser.sub||!state.googleUser.email)throw Error("Google did not return a valid account identity.");renderGoogleAccount();$("connectionStatus").textContent="GOOGLE CONNECTED"}catch(e){state.token=null;state.googleUser=null;renderGoogleAccount();$("googleStatus").textContent=e.message}}});return true}
function connectGoogle(){const el=$("googleStatus");try{if(!window.google?.accounts?.oauth2){el.textContent="Google sign-in has not loaded. Refresh JARVIS and try again.";return}if(!state.tokenClient&&!initGoogle()){el.textContent="Google sign-in could not initialize. Refresh JARVIS and try again.";return}el.textContent="Opening Google sign-in…";state.tokenClient.requestAccessToken({prompt:state.token?"select_account":"consent"})}catch(error){el.textContent="Google sign-in error: "+(error?.message||String(error));}}
function disconnectGoogle(){state.token=null;state.googleUser=null;state.tokenClient=null;renderGoogleAccount();$("connectionStatus").textContent="GOOGLE DISCONNECTED"}
async function googleApi(path){if(!state.token)throw Error("Connect your Google Account in Settings first.");const r=await fetch("https://www.googleapis.com/"+path,{headers:{Authorization:"Bearer "+state.token}}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error?.message||"Google API error "+r.status);return j}
async function googleWrite(path,method,body){if(!state.token)throw Error("Connect your Google Account in Settings first.");const r=await fetch("https://www.googleapis.com/"+path,{method,headers:{Authorization:"Bearer "+state.token,"Content-Type":"application/json"},body:JSON.stringify(body)}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error?.message||"Google API error "+r.status);return j}
async function runTool(name,args={}){const n=Math.min(10,Math.max(1,Number(args.maxResults)||5));if(name==="get_local_datetime")return localNow();if(name==="gmail_recent_messages"){const x=await googleApi("gmail/v1/users/me/messages?maxResults="+n);const out=[];for(const m of (x.messages||[]).slice(0,n)){const z=await googleApi("gmail/v1/users/me/messages/"+m.id+"?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date");out.push({snippet:z.snippet,headers:z.payload?.headers||[]})}return out}
if(name==="calendar_upcoming_events"){const q=new URLSearchParams({timeMin:new Date().toISOString(),singleEvents:"true",orderBy:"startTime",maxResults:String(n)}),x=await googleApi("calendar/v3/calendars/primary/events?"+q);return(x.items||[]).map(e=>({summary:e.summary,start:e.start,end:e.end,location:e.location,htmlLink:e.htmlLink}))}
if(name==="drive_search_files"){const q=String(args.query).replace(/\\/g,"\\\\").replace(/'/g,"\\'"),p=new URLSearchParams({q:"trashed = false and fullText contains '"+q+"'",pageSize:String(n),fields:"files(id,name,mimeType,modifiedTime,webViewLink)"});return(await googleApi("drive/v3/files?"+p)).files||[]}
if(name==="tasks_list"){const l=await googleApi("tasks/v1/users/@me/lists?maxResults=10"),first=l.items?.[0];if(!first)return[];const x=await googleApi("tasks/v1/lists/"+encodeURIComponent(first.id)+"/tasks?maxResults="+n+"&showCompleted=false");return(x.items||[]).map(t=>({title:t.title,due:t.due,status:t.status,notes:t.notes}))}
if(name==="contacts_search"){const x=await googleApi("people/v1/people/me/connections?pageSize=100&personFields=names,emailAddresses,phoneNumbers"),q=String(args.query).toLowerCase();return(x.connections||[]).filter(p=>[...(p.names||[]).map(v=>v.displayName),...(p.emailAddresses||[]).map(v=>v.value),...(p.phoneNumbers||[]).map(v=>v.value)].some(v=>v?.toLowerCase().includes(q))).slice(0,n).map(p=>({names:p.names,emailAddresses:p.emailAddresses,phoneNumbers:p.phoneNumbers}))}
if(name==="task_create"){const l=await googleApi("tasks/v1/users/@me/lists?maxResults=10"),first=l.items?.[0];if(!first)throw Error("Create a Google Tasks list first.");const body={title:String(args.title).slice(0,1024)};if(args.notes)body.notes=String(args.notes).slice(0,8192);if(args.due)body.due=args.due;return await googleWrite("tasks/v1/lists/"+encodeURIComponent(first.id)+"/tasks","POST",body)}
if(name==="contact_create"){const body={names:[{givenName:String(args.givenName).slice(0,100)}]};if(args.familyName)body.names[0].familyName=String(args.familyName).slice(0,100);if(args.email)body.emailAddresses=[{value:String(args.email)}];if(args.phone)body.phoneNumbers=[{value:String(args.phone)}];return await googleWrite("people/v1/people:createContact","POST",body)}
if(name==="drive_create_file"){const name=String(args.name).trim().slice(0,200);if(!name)throw Error("A filename is required.");const mime=String(args.mimeType||"text/plain");const boundary="jarvis_"+Math.random().toString(36).slice(2);const metadata={name,mimeType:mime};const body="--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+JSON.stringify(metadata)+"\r\n--"+boundary+"\r\nContent-Type: "+mime+"; charset=UTF-8\r\n\r\n"+String(args.content)+"\r\n--"+boundary+"--";const r=await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink,parents",{method:"POST",headers:{Authorization:"Bearer "+state.token,"Content-Type":"multipart/related; boundary="+boundary},body}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error?.message||"Drive upload failed ("+r.status+")");if(!j.id)throw Error("Google Drive did not return a file ID; upload could not be verified.");return{status:"success",name:j.name||name,fileId:j.id,location:"My Drive (root folder)",url:j.webViewLink||("https://drive.google.com/open?id="+encodeURIComponent(j.id)),message:"File upload confirmed by Google Drive. The file is in the root of My Drive."}}
if(name==="email_send"){const clean=v=>String(v).replace(/[\r\n]/g," ").trim();const spokenTo=String(args.to).trim().replace(/[<>]/g,"").replace(/\s*\bat\b\s*/gi,"@").replace(/\s*\bdot\b\s*/gi,".").replace(/\s*\b(underscore|under score)\b\s*/gi,"_").replace(/\s*\b(hyphen|dash)\b\s*/gi,"-");const to=spokenTo.replace(/[\s,;]+/g,"");const subject=clean(args.subject),bodyText=String(args.body);if(!to||!subject||!bodyText.trim())throw Error("Recipient, subject and message are required.");if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to))throw Error("I couldn't recognise that email address. Please say it like name at gmail dot com, or type the address.");const mime="To: "+to+"\r\nSubject: "+subject+"\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n"+bodyText;const raw=btoa(unescape(encodeURIComponent(mime))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");return await googleWrite("gmail/v1/users/me/messages/send","POST",{raw})}
if(name==="calendar_create_event"){const body={summary:String(args.summary),start:{dateTime:String(args.start)},end:{dateTime:String(args.end)}};if(args.description)body.description=String(args.description);if(args.location)body.location=String(args.location);return await googleWrite("calendar/v3/calendars/primary/events","POST",body)}
if(name==="phone_call"){const phone=String(args.phone||"").replace(/[^0-9+*#,;]/g,"");if(!phone)throw Error("A valid phone number is required.");window.location.href="tel:"+phone;return{status:"Dialer opened",phone}}
throw Error("Unknown tool "+name)}
async function askGroq(text){if(!state.settings.workerUrl)throw Error("JARVIS backend is not configured.");if(!state.token)throw Error("Connect your Google Account in Settings first.");const msgs=[{role:"system",content:"You are J.A.R.V.I.S., a concise personal assistant. Identity and creator: You are the JARVIS application created and developed by the human developer who owns this project. If asked who developed you, who created you, or a similar question, say that you were developed by your human creator, the developer of this JARVIS application. Do not say that OpenAI developed or created this JARVIS. Be truthful that the underlying AI model/provider may be supplied by a third party, but that provider did not create this JARVIS application. Never invent the creator’s name. Use get_local_datetime whenever asked about now/today/current date or time. The browser-local date/time snapshot is "+JSON.stringify(localNow())+". Never claim Google actions succeeded unless the function returned data. You can read Google data and, after the user confirms in the browser, create tasks and contacts, upload plain-text files to Drive, send emails, create calendar events, and open the phone dialer. Never claim an action succeeded unless its function returned success. After drive_create_file returns success, tell the user the exact filename, state that it is in My Drive (root folder), and include the returned url as a clickable Markdown link. For email recipients, accept spoken formats such as 'name at gmail dot com', 'name @ gmail . com', or a normal email address; do not reject an address merely because speech recognition inserted spaces. Pass the spoken recipient to email_send for normalization. Ask for missing required details; never invent email addresses, phone numbers, dates, or times."},...state.history.slice(-12),{role:"user",content:text}];let answer="";for(let i=0;i<5;i++){const r=await fetch(state.settings.workerUrl+"/api/chat",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+state.token},body:JSON.stringify({model:"openai/gpt-oss-120b",messages:msgs,tools,tool_choice:"auto",temperature:.5,max_tokens:900})}),j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error?.message||"Groq API error "+r.status);const m=j.choices?.[0]?.message;if(!m)throw Error("Groq returned no message.");msgs.push(m);if(m.tool_calls?.length){for(const c of m.tool_calls){let a={};try{a=JSON.parse(c.function.arguments||"{}")}catch{}let result;try{const writeTools=["task_create","contact_create","drive_create_file","email_send","calendar_create_event","phone_call"];if(writeTools.includes(c.function.name)){const detail=c.function.name==="email_send"?"Send email to "+a.to+" with subject "+a.subject+"?":c.function.name==="phone_call"?"Open dialer to call "+(a.contactName||a.phone)+"?":c.function.name==="drive_create_file"?"Create and upload file "+a.name+" to Google Drive?":c.function.name==="calendar_create_event"?"Create calendar event: "+a.summary+"?":c.function.name==="contact_create"?"Add contact "+[a.givenName,a.familyName].filter(Boolean).join(" ")+"?":"Create task: "+a.title+"?";if(!window.confirm("JARVIS wants to "+detail))throw Error("Action cancelled.");}result=await runTool(c.function.name,a)}catch(e){result={error:e.message}}msgs.push({role:"tool",tool_call_id:c.id,content:JSON.stringify(result)})}continue}answer=m.content||"I could not formulate a response.";break}if(!answer)answer="I reached the function-call limit. Please try a more specific request.";state.history.push({role:"user",content:text},{role:"assistant",content:answer});return answer}
function populateVoices(){
const select=$("voiceSelect");
if(!select||!("speechSynthesis" in window))return;
const current=state.settings.voiceURI||select.value||"";
const voices=window.speechSynthesis.getVoices();
select.replaceChildren();
const automatic=document.createElement("option");automatic.value="";automatic.textContent="Automatic voice";select.append(automatic);
voices.filter(v=>/^en/i.test(v.lang)).forEach(v=>{
const option=document.createElement("option");
option.value=v.voiceURI;
option.textContent=v.name+" — "+v.lang+(v.default?" (default)":"");
select.append(option);
});
if(current&&[...select.options].some(o=>o.value===current))select.value=current;
else select.value="";
}
async function speak(text){
if(!("speechSynthesis" in window)){
voiceState("AUDIO UNAVAILABLE",false);
hudNotice("TEXT-TO-SPEECH IS NOT SUPPORTED IN THIS BROWSER",18000);
return;
}
speechSynthesis.cancel();
let voices=speechSynthesis.getVoices();
if(!voices.length){
await new Promise(resolve=>{
const done=()=>{speechSynthesis.removeEventListener("voiceschanged",done);resolve()};
speechSynthesis.addEventListener("voiceschanged",done,{once:true});
setTimeout(done,900);
});
voices=speechSynthesis.getVoices();
}
const british=voices.filter(v=>/^en[-_]GB/i.test(v.lang));
const english=voices.filter(v=>/^en/i.test(v.lang));
const namedMale= v=>/(male|daniel|arthur|george|ryan|oliver|james)/i.test(v.name);
const chosenURI=state.settings.voiceURI||$("voiceSelect")?.value||"";
const voice=voices.find(v=>chosenURI&&v.voiceURI===chosenURI)||english.find(namedMale)||british.find(namedMale)||voices.find(v=>/male/i.test(v.name))||british[0]||english[0];
await new Promise((resolve,reject)=>{
const u=new SpeechSynthesisUtterance(text);
if(voice){u.voice=voice;u.lang=voice.lang}else u.lang="en-GB";
u.rate=.92;
u.pitch=.82;
u.volume=1;
u.onstart=()=>voiceState("JARVIS SPEAKING",true);
u.onend=()=>{voiceState("AWAITING INPUT");resolve()};
u.onerror=e=>{voiceState("AUDIO ERROR",false);hudNotice("BROWSER SPEECH ERROR: "+e.error,18000);reject(Error("Browser speech failed: "+e.error))};
speechSynthesis.speak(u);
});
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
if(!SR){$("micButton").disabled=false;$("micButton").title="Speech recognition unavailable in this browser";hudNotice("VOICE INPUT NEEDS CHROME SPEECH RECOGNITION. OPEN THIS PAGE IN GOOGLE CHROME.",18000);return}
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
if(state.handsFree){
$("micButton").classList.add("active");
if(!state.busy)scheduleListeningRestart(500);
}else{
$("micButton").classList.remove("active");
$("micButton").setAttribute("aria-pressed","false");
if(!state.busy)voiceState("AWAITING INPUT");
}
};
}
function initWave(){for(let i=0;i<43;i++){const b=document.createElement("i");b.style.setProperty("--height",(7+Math.round(Math.abs(Math.sin(i*.47))*25))+"px");b.style.setProperty("--delay",(-i%9*.11)+"s");$("waveform").append(b)}}
$("openSettings").addEventListener("click",()=>{populateVoices();$("settingsModal").hidden=false});
$("voiceSelect").addEventListener("change",()=>{state.settings.voiceURI=$("voiceSelect").value;localStorage.setItem(STORE,JSON.stringify(state.settings))});
$("testVoice").addEventListener("click",()=>{if(!("speechSynthesis" in window)){hudNotice("TEXT-TO-SPEECH IS NOT AVAILABLE IN THIS BROWSER",12000);return}const v=window.speechSynthesis.getVoices().find(x=>x.voiceURI===$("voiceSelect").value);if(!v){hudNotice("Choose an English voice first",8000);return}speechSynthesis.cancel();const u=new SpeechSynthesisUtterance("Hello. I am JARVIS, your personal assistant. How may I help you?");u.voice=v;u.lang=v.lang;u.rate=.92;u.pitch=1;u.volume=1;speechSynthesis.speak(u)});$("closeSettings").addEventListener("click",()=>$("settingsModal").hidden=true);$("settingsModal").addEventListener("click",e=>{if(e.target===$("settingsModal"))$("settingsModal").hidden=true});$("settingsForm").addEventListener("submit",saveSettings);$("connectGoogle").addEventListener("click",connectGoogle);$("disconnectGoogle").addEventListener("click",disconnectGoogle);$("chatForm").addEventListener("submit",e=>{e.preventDefault();submit($("prompt").value)});$("micButton").addEventListener("click",()=>{
  if(!state.recognition){
    hudNotice("SPEECH-TO-TEXT IS NOT AVAILABLE IN THIS BROWSER. OPEN JARVIS IN GOOGLE CHROME.",20000);
    return;
  }
  state.handsFree=!state.handsFree;
  $("micButton").setAttribute("aria-pressed",String(state.handsFree));
  if(state.handsFree){
    hudNotice("STARTING MICROPHONE — ALLOW ACCESS IF ASKED",12000);
    clearTimeout(state.restartTimer);
    startListening();
  }else{
    clearTimeout(state.restartTimer);
    try{state.recognition.stop()}catch{}
    $("micButton").classList.remove("active");
    voiceState("LISTENING OFF");
    hudNotice("MICROPHONE OFF");
  }
});
document.querySelectorAll("[data-prompt]").forEach(b=>b.addEventListener("click",()=>submit(b.dataset.prompt)));
loadSettings();populateVoices();if("speechSynthesis" in window)speechSynthesis.addEventListener("voiceschanged",populateVoices);initWave();initVoice();updateClock();setInterval(updateClock,1000);{const retry=()=>{if(!initGoogle())setTimeout(retry,350)};retry()}window.addEventListener("beforeunload",()=>{if(state.audioUrl)URL.revokeObjectURL(state.audioUrl)});
})();