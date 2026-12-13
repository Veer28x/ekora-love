import { firebaseConfig } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, collection, addDoc,
  deleteDoc, onSnapshot, query, where, serverTimestamp, getDocs, writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Existing EKORA Firebase project — keep these values unchanged.
const firebaseConfig = {
  apiKey: "AIzaSyBKHalrRVP62b0xrmzPaDRk1iJ6aQXpuwI",
  authDomain: "ekora-62dff.firebaseapp.com",
  projectId: "ekora-62dff",
  storageBucket: "ekora-62dff.firebasestorage.app",
  messagingSenderId: "1097558500730",
  appId: "1:7558500730:web:a5f6de4b3b911250b662c3",
  measurementId: "G-MLN9QRKX5Q"
};
const CLOUDINARY_CLOUD_NAME = "l0zkg5fe";
const CLOUDINARY_UPLOAD_PRESET = "ekora_upload";

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);
const $ = id => document.getElementById(id);
const show = (id, yes=true) => $(id)?.classList.toggle("hidden", !yes);
const setMessage = (id, msg) => { if ($(id)) $(id).textContent = msg || ""; };
const toast = msg => {
  const el = $("toast"); if (!el) return;
  el.textContent = msg; el.classList.add("show");
  clearTimeout(toast.timer); toast.timer = setTimeout(() => el.classList.remove("show"), 2600);
};
const friendlyError = e => {
  const code = e?.code || "";
  const map = {
    "auth/email-already-in-use":"This email is already registered.",
    "auth/invalid-email":"Please enter a valid email.",
    "auth/weak-password":"Use a password with at least 6 characters.",
    "auth/invalid-credential":"Email or password is incorrect.",
    "auth/user-not-found":"No account found for this email.",
    "auth/wrong-password":"Email or password is incorrect.",
    "permission-denied":"Permission denied. Check your Firestore Rules.",
    "storage/unauthorized":"Upload permission denied."
  };
  return map[code] || e?.message || "Something went wrong. Please try again.";
};
let user = null, coupleId = null, coupleData = null;
let unsubCouple = null, unsubMemories = null, unsubNotes = null, unsubDrawings = null;
let drawingItems = [], activeStrokePoints = [], activeStrokeId = null, lastStrokeId = null;
let lastStrokeWrite = 0, isRegister = false, editingNoteId = null, canvasReady = false;
const quotes = [
  "You are my favourite place to be.",
  "In a room full of people, my heart still looks for you.",
  "Every ordinary moment becomes special with you.",
  "I would choose you in every lifetime.",
  "Home is not a place. It is wherever you are.",
  "My favourite notification will always be your name.",
  "With you, even silence feels beautiful.",
  "You make my world feel softer and brighter."
];

function switchPage(pageId) {
  document.querySelectorAll(".page").forEach(p => p.classList.toggle("active-page", p.id === pageId));
  document.querySelectorAll(".nav-item").forEach(b => b.classList.toggle("active", b.dataset.page === pageId));
  if (pageId === "drawingPage") setTimeout(resizeCanvas, 60);
  window.scrollTo({top:0, behavior:"smooth"});
}
document.querySelectorAll("[data-page]").forEach(b => b.addEventListener("click", () => switchPage(b.dataset.page)));
$("settingsBtn").addEventListener("click", () => {
  if (!user) return;
  switchPage("settingsPage");
});

$("loginTab").onclick = () => setAuthMode(false);
$("registerTab").onclick = () => setAuthMode(true);
function setAuthMode(register) {
  isRegister = register;
  $("loginTab").classList.toggle("active", !register);
  $("registerTab").classList.toggle("active", register);
  show("displayNameWrap", register);
  $("authSubmit").textContent = register ? "Create my account" : "Enter EKORA";
  $("authPassword").autocomplete = register ? "new-password" : "current-password";
  setMessage("authMessage", "");
}
$("authForm").addEventListener("submit", async e => {
  e.preventDefault();
  const email = $("authEmail").value.trim(), password = $("authPassword").value;
  const name = $("displayName").value.trim();
  $("authSubmit").disabled = true;
  try {
    if (isRegister) {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, {displayName:name});
      await setDoc(doc(db, "users", cred.user.uid), {uid:cred.user.uid,email,name,createdAt:serverTimestamp()}, {merge:true});
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (err) { setMessage("authMessage", friendlyError(err)); }
  finally { $("authSubmit").disabled = false; }
});

onAuthStateChanged(auth, async currentUser => {
  user = currentUser;
  cleanupListeners();
  if (!user) {
    coupleId = null; coupleData = null;
    show("authView", true); show("setupView", false); show("appView", false); show("bottomNav", false);
    return;
  }
  show("authView", false);
  $("accountEmail").textContent = user.email || "";
  $("profileName").value = user.displayName || "";
  try {
    const userSnap = await getDoc(doc(db,"users",user.uid));
    const savedCouple = userSnap.exists() ? userSnap.data().coupleId : null;
    if (savedCouple) {
      const cSnap = await getDoc(doc(db,"couples",savedCouple));
      if (cSnap.exists() && (cSnap.data().members || []).includes(user.uid)) {
        enterCouple(savedCouple); return;
      }
    }
  } catch (e) { console.error(e); }
  show("setupView", true); show("appView", false); show("bottomNav", false);
});

function cleanupListeners() {
  [unsubCouple,unsubMemories,unsubNotes,unsubDrawings].forEach(fn => { if (typeof fn === "function") fn(); });
  unsubCouple = unsubMemories = unsubNotes = unsubDrawings = null;
}
function makeInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = ""; for(let i=0;i<8;i++) code += chars[Math.floor(Math.random()*chars.length)];
  return code;
}
$("createCoupleBtn").onclick = async () => {
  if (!user) return;
  const partnerName = $("partnerNameCreate").value.trim();
  if (!partnerName) { setMessage("setupMessage","Enter your partner's name first."); return; }
  $("createCoupleBtn").disabled = true;
  try {
    const code = makeInviteCode();
    const ref = await addDoc(collection(db,"couples"), {
      inviteCode:code, members:[user.uid], memberNames:{[user.uid]:user.displayName || "You"},
      partnerNames:{[user.uid]:partnerName}, createdAt:serverTimestamp()
    });
    await setDoc(doc(db,"users",user.uid), {coupleId:ref.id}, {merge:true});
    enterCouple(ref.id);
  } catch(e) { setMessage("setupMessage",friendlyError(e)); }
  finally { $("createCoupleBtn").disabled = false; }
};
$("joinCoupleBtn").onclick = async () => {
  if (!user) return;
  const code = $("inviteCodeInput").value.trim().toUpperCase();
  if (code.length < 6) { setMessage("setupMessage","Enter the invite code."); return; }
  $("joinCoupleBtn").disabled = true;
  try {
    const q = query(collection(db,"couples"),where("inviteCode","==",code));
    const snap = await getDocs(q);
    if (snap.empty) throw new Error("No shared space found for this invite code.");
    const found = snap.docs[0], data = found.data();
    if ((data.members || []).includes(user.uid)) { enterCouple(found.id); return; }
    if ((data.members || []).length >= 2) throw new Error("This shared space already has two members.");
    await updateDoc(doc(db,"couples",found.id), {members:[...(data.members||[]),user.uid],memberNames:{...(data.memberNames||{}),[user.uid]:user.displayName||"Partner"}});
    await setDoc(doc(db,"users",user.uid), {coupleId:found.id}, {merge:true});
    enterCouple(found.id);
  } catch(e) { setMessage("setupMessage",friendlyError(e)); }
  finally { $("joinCoupleBtn").disabled = false; }
};

function enterCouple(id) {
  coupleId = id;
  show("setupView",false); show("appView",true); show("bottomNav",true);
  switchPage("homePage");
  listenCouple(); listenMemories(); listenNotes(); listenDrawings();
  updateAnniversary();
}
function listenCouple() {
  unsubCouple = onSnapshot(doc(db,"couples",coupleId), snap => {
    if (!snap.exists()) return;
    coupleData = snap.data();
    $("inviteCodeDisplay").textContent = coupleData.inviteCode || "--------";
    const names = coupleData.memberNames || {};
    const partnerUid = (coupleData.members || []).find(id => id !== user.uid);
    const partnerName = partnerUid ? (names[partnerUid] || "your partner") : "your partner";
    $("welcomeTitle").innerHTML = `Welcome to <em>EKORA.</em>`;
    $("partnerSubtitle").textContent = partnerUid ? `A shared world with ${partnerName}.` : "Invite your partner to join your world.";
  }, e => toast(friendlyError(e)));
}
$("copyInviteBtn").onclick = async () => {
  try { await navigator.clipboard.writeText($("inviteCodeDisplay").textContent); toast("Invite code copied."); }
  catch { toast("Your invite code is " + $("inviteCodeDisplay").textContent); }
};

function listenMemories() {
  const q = query(collection(db,"couples",coupleId,"memories"));
  unsubMemories = onSnapshot(q, snap => {
    const items = snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    $("memoriesGrid").innerHTML = "";
    items.forEach(item => {
      const card = document.createElement("article"); card.className="memory-card";
      const img = document.createElement("img"); img.src=item.imageUrl; img.alt="Shared memory"; img.loading="lazy";
      const p = document.createElement("p"); p.textContent=item.caption || "A memory together";
      const del = document.createElement("button"); del.className="text-btn"; del.textContent="Delete";
      del.onclick=async()=>{if(confirm("Delete this shared memory?"))try{await deleteDoc(doc(db,"couples",coupleId,"memories",item.id));}catch(e){toast(friendlyError(e));}};
      card.append(img,p,del); $("memoriesGrid").append(card);
    });
  }, e=>toast(friendlyError(e)));
}
$("uploadMemoryBtn").onclick = async () => {
  const file=$("memoryFile").files[0]; if(!file){setMessage("memoryMessage","Choose a photo first.");return;}
  if(!file.type.startsWith("image/")){setMessage("memoryMessage","Please choose an image.");return;}
  $("uploadMemoryBtn").disabled=true; setMessage("memoryMessage","Uploading...");
  try {
    const form=new FormData(); form.append("file",file); form.append("upload_preset",CLOUDINARY_UPLOAD_PRESET);
    const response=await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,{method:"POST",body:form});
    const data=await response.json(); if(!response.ok) throw new Error(data.error?.message || "Photo upload failed.");
    await addDoc(collection(db,"couples",coupleId,"memories"),{imageUrl:data.secure_url,caption:$("memoryCaption").value.trim(),authorId:user.uid,createdAt:serverTimestamp()});
    $("memoryFile").value=""; $("memoryCaption").value=""; setMessage("memoryMessage","Memory shared with your partner ♡");
  } catch(e){setMessage("memoryMessage",friendlyError(e));}
  finally{$("uploadMemoryBtn").disabled=false;}
};

function listenNotes() {
  const q=query(collection(db,"couples",coupleId,"notes"));
  unsubNotes=onSnapshot(q,snap=>{
    const items=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(b.createdAt?.seconds||0)-(a.createdAt?.seconds||0));
    const list=$("notesList"); list.innerHTML="";
    items.forEach(item=>{
      const card=document.createElement("article");card.className="note-card";
      const meta=document.createElement("div");meta.className="note-meta";meta.textContent=item.mood||"LOVE NOTE";
      const title=document.createElement("h3");title.textContent=item.title||"A little note";
      const body=document.createElement("p");body.textContent=item.body||"";
      const edit=document.createElement("button");edit.className="text-btn";edit.textContent="Edit";
      edit.onclick=()=>{editingNoteId=item.id;$("noteTitle").value=item.title||"";$("noteMood").value=item.mood||"Romantic";$("noteBody").value=item.body||"";$("saveNoteBtn").textContent="Update love note";switchPage("notesPage");};
      const del=document.createElement("button");del.className="text-btn";del.textContent="Delete";
      del.onclick=async()=>{if(confirm("Delete this love note?"))try{await deleteDoc(doc(db,"couples",coupleId,"notes",item.id));}catch(e){toast(friendlyError(e));}};
      card.append(meta,title,body,edit,del);list.append(card);
    });
  },e=>toast(friendlyError(e)));
}
$("saveNoteBtn").onclick=async()=>{
  const title=$("noteTitle").value.trim(),body=$("noteBody").value.trim(),mood=$("noteMood").value;
  if(!body){setMessage("noteMessage","Write your note first.");return;}
  try{
    if(editingNoteId){await updateDoc(doc(db,"couples",coupleId,"notes",editingNoteId),{title,body,mood,updatedAt:serverTimestamp()});editingNoteId=null;$("saveNoteBtn").textContent="Save love note";}
    else await addDoc(collection(db,"couples",coupleId,"notes"),{title,body,mood,authorId:user.uid,createdAt:serverTimestamp()});
    $("noteTitle").value="";$("noteBody").value="";setMessage("noteMessage","Your note is saved ♡");
  }catch(e){setMessage("noteMessage",friendlyError(e));}
};

function setQuote() {
  const quote=quotes[Math.floor(Date.now()/3600000)%quotes.length];
  $("quoteText").textContent=quote;$("romanticQuote").textContent=quote;
}
setQuote();setInterval(setQuote,60000);

function updateAnniversary(){
  const anniversary=new Date(2026,4,27,0,0,0);
  const now=new Date();let next=new Date(anniversary);
  while(next<=now) next.setFullYear(next.getFullYear()+1);
  $("anniversaryDate").textContent=next.toLocaleDateString("en-IN",{day:"numeric",month:"long",year:"numeric"});
  const diff=next.getTime()-now.getTime(),days=Math.floor(diff/86400000),hours=Math.floor(diff%86400000/3600000);
  $("anniversaryCountdown").textContent=`${days} days · ${hours} hours`;
}
setInterval(updateAnniversary,60000);

const canvas=$("coupleCanvas"),ctx=canvas.getContext("2d");
function resizeCanvas(){
  if(!canvas)return;
  const rect=canvas.getBoundingClientRect();if(!rect.width)return;
  const dpr=Math.max(1,window.devicePixelRatio||1);
  canvas.width=Math.round(rect.width*dpr);canvas.height=Math.round(rect.height*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);canvasReady=true;renderCanvas();
}
function paintStroke(stroke){
  const pts=stroke.points||[];if(!pts.length)return;
  const w=canvas.clientWidth||300,h=canvas.clientHeight||260;
  ctx.beginPath();ctx.strokeStyle=stroke.color||"#e7a6bd";ctx.lineWidth=Number(stroke.size)||5;
  ctx.lineCap="round";ctx.lineJoin="round";ctx.moveTo(pts[0].x*w,pts[0].y*h);
  for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i].x*w,pts[i].y*h);
  if(pts.length===1){ctx.lineTo(pts[0].x*w+.1,pts[0].y*h+.1);}ctx.stroke();
}
function renderCanvas(){
  if(!canvas||!ctx||!canvasReady)return;
  const w=canvas.clientWidth||300,h=canvas.clientHeight||260;
  ctx.clearRect(0,0,w,h);drawingItems.forEach(paintStroke);
  if(activeStrokePoints.length)paintStroke({points:activeStrokePoints,color:$("drawColor").value,size:Number($("drawSize").value)});
}
function canvasPoint(e){
  const r=canvas.getBoundingClientRect();
  return{x:Math.min(1,Math.max(0,(e.clientX-r.left)/r.width)),y:Math.min(1,Math.max(0,(e.clientY-r.top)/r.height))};
}
function listenDrawings(){
  const q=query(collection(db,"couples",coupleId,"drawings"));
  unsubDrawings=onSnapshot(q,snap=>{
    drawingItems=snap.docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>(a.createdAt?.seconds||0)-(b.createdAt?.seconds||0));
    renderCanvas();
  },e=>{console.error("Drawing listener:",e);toast(friendlyError(e));});
}
canvas.addEventListener("pointerdown",async e=>{
  if(!coupleId||activeStrokePoints.length)return;
  e.preventDefault();canvas.setPointerCapture(e.pointerId);
  activeStrokePoints=[canvasPoint(e)];activeStrokeId=null;lastStrokeWrite=0;renderCanvas();
  try{
    const ref=await addDoc(collection(db,"couples",coupleId,"drawings"),{
      points:activeStrokePoints,color:$("drawColor").value,size:Number($("drawSize").value),
      authorId:user.uid,createdAt:serverTimestamp()
    });
    activeStrokeId=ref.id;lastStrokeId=ref.id;
  }catch(err){activeStrokePoints=[];renderCanvas();toast(friendlyError(err));}
});
canvas.addEventListener("pointermove",e=>{
  if(!activeStrokePoints.length)return;
  e.preventDefault();activeStrokePoints.push(canvasPoint(e));renderCanvas();
  const now=Date.now();
  if(activeStrokeId&&now-lastStrokeWrite>180){
    lastStrokeWrite=now;
    updateDoc(doc(db,"couples",coupleId,"drawings",activeStrokeId),{points:[...activeStrokePoints]}).catch(err=>console.error(err));
  }
});
async function finishStroke(){
  if(!activeStrokePoints.length)return;
  const id=activeStrokeId,points=[...activeStrokePoints];
  activeStrokePoints=[];activeStrokeId=null;renderCanvas();
  if(id)try{await updateDoc(doc(db,"couples",coupleId,"drawings",id),{points});}catch(e){toast(friendlyError(e));}
}
canvas.addEventListener("pointerup",finishStroke);
canvas.addEventListener("pointercancel",finishStroke);
canvas.addEventListener("lostpointercapture",finishStroke);
$("drawColor").addEventListener("input",renderCanvas);
$("drawSize").addEventListener("input",renderCanvas);

$("clearMyDrawing").onclick=async()=>{
  if(!coupleId||!lastStrokeId){toast("Draw a stroke first.");return;}
  const id=lastStrokeId;
  try{await deleteDoc(doc(db,"couples",coupleId,"drawings",id));lastStrokeId=null;toast("Your last stroke was removed.");}
  catch(e){toast(friendlyError(e));}
};
let clearingBoard=false;
$("clearCanvasBtn").onclick=async()=>{
  if(!coupleId||clearingBoard)return;
  if(!confirm("Delete every drawing from both phones? This cannot be undone."))return;
  clearingBoard=true;$("clearCanvasBtn").disabled=true;
  try{
    // Stop an in-progress stroke before deleting the shared collection.
    activeStrokePoints=[];activeStrokeId=null;lastStrokeId=null;renderCanvas();
    const ref=collection(db,"couples",coupleId,"drawings");
    while(true){
      const snap=await getDocs(ref);
      if(snap.empty)break;
      const batch=writeBatch(db);
      snap.docs.slice(0,450).forEach(d=>batch.delete(d.ref));
      await batch.commit();
    }
    drawingItems=[];renderCanvas();toast("The complete shared board is clear ♡");
  }catch(e){console.error("Clear board failed:",e);toast(friendlyError(e));}
  finally{clearingBoard=false;$("clearCanvasBtn").disabled=false;}
};
window.addEventListener("resize",resizeCanvas);
setTimeout(resizeCanvas,200);

$("saveProfileBtn").onclick=async()=>{
  const name=$("profileName").value.trim();
  try{
    await updateProfile(user,{displayName:name});
    await setDoc(doc(db,"users",user.uid),{name,email:user.email}, {merge:true});
    if(coupleId)await updateDoc(doc(db,"couples",coupleId),{[`memberNames.${user.uid}`]:name||"Partner"});
    setMessage("settingsMessage","Profile updated.");
  }catch(e){setMessage("settingsMessage",friendlyError(e));}
};
$("logoutBtn").onclick=async()=>{try{await signOut(auth);}catch(e){toast(friendlyError(e));}};
document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("clearCanvasBtn");

  if (!btn) {
    console.error("Clear button not found");
    return;
  }

  btn.addEventListener("click", async () => {
    if (!coupleId) {
      alert("Shared space not connected");
      return;
    }

    if (!confirm("Delete all drawings?")) return;

    try {
      const ref = collection(db, "couples", coupleId, "drawings");
      const snap = await getDocs(ref);

      const batch = writeBatch(db);
      snap.docs.forEach(item => batch.delete(item.ref));
      await batch.commit();

      drawingItems = [];
      activeStrokePoints = [];
      activeStrokeId = null;
      lastStrokeId = null;

      renderCanvas();
      alert("All drawings cleared ❤️");
    } catch (e) {
      console.error(e);
      alert(e.message);
    }
  });
});
