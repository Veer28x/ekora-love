
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, createUserWithEmailAndPassword,
  signInWithEmailAndPassword, signOut, updateProfile
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

import {
  getFirestore, doc, getDoc, getDocs, setDoc, updateDoc,
  collection, addDoc, deleteDoc, onSnapshot, query,
  serverTimestamp, arrayUnion, writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

import { firebaseConfig } from "./firebase-config.js";

const CLOUDINARY_CLOUD_NAME = "l0zkg5fe";
const CLOUDINARY_UPLOAD_PRESET = "ekora_upload";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);

let user = null;
let coupleId = null;
let coupleData = null;
let userData = {};
let editingNoteId = null;
let noteItems = [];
let memoryItems = [];
let drawingItems = [];
let unsubNotes = null;
let unsubMemories = null;
let unsubDrawings = null;
let noteFilter = "all";
let authMode = "login";
let toastTimer;

let activeStrokeId = null;
let activeStrokePoints = [];
let clearingBoard = false;
let lastStrokeWrite = 0;

const quotes = [
  "You are my favourite place to come home to.",
  "If I had to choose again, I would still find you.",
  "Somewhere between hello and forever, you became my everything.",
  "Even the quiet moments feel beautiful when they are with you.",
  "I don't need a perfect day. I just need a little time with you.",
  "You make ordinary days feel like something worth remembering.",
  "My favourite notification will always be your name.",
  "In every version of tomorrow, I hope I get to love you."
];

const prompts = [
  "What is one tiny thing your person does that makes your day?",
  "What memory of us would you replay for five minutes?",
  "What is one new thing you want us to experience together?",
  "When do you feel most loved by me?",
  "What is one promise we should always keep to each other?"
];

function toast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.disabled = busy;

  if (busy) {
    btn.dataset.old = btn.textContent;
    btn.textContent = label || "Please wait…";
  } else if (btn.dataset.old) {
    btn.textContent = btn.dataset.old;
    delete btn.dataset.old;
  }
}

function friendlyError(err) {
  const code = err?.code || "";

  const map = {
    "auth/invalid-credential": "Email or password is incorrect.",
    "auth/user-not-found": "No account found. Create an account first.",
    "auth/wrong-password": "Email or password is incorrect.",
    "auth/email-already-in-use": "This email is already registered. Log in instead.",
    "auth/weak-password": "Use a password with at least 6 characters.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/network-request-failed": "Network problem. Check your internet and try again.",
    "permission-denied": "Firebase permission denied. Check your Firestore rules.",
    "storage/unauthorized": "Upload permission issue."
  };

  return map[code] || err?.message || "Something went wrong. Please try again.";
}

function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function safeUrl(value = "") {
  try {
    const url = new URL(value, location.href);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function showAuthError(message) {
  if ($("authError")) $("authError").textContent = message;
}

function switchAuth(mode) {
  authMode = mode;

  $("loginTab").classList.toggle("active", mode === "login");
  $("signupTab").classList.toggle("active", mode === "signup");
  $("nameWrap").classList.toggle("hidden", mode !== "signup");

  $("authSubmit").innerHTML = mode === "login"
    ? 'Log in <span>→</span>'
    : 'Create account <span>→</span>';

  $("passwordInput").autocomplete =
    mode === "login" ? "current-password" : "new-password";

  showAuthError("");
}

$("loginTab").onclick = () => switchAuth("login");
$("signupTab").onclick = () => switchAuth("signup");

$("authForm").addEventListener("submit", async e => {
  e.preventDefault();
  showAuthError("");

  const btn = $("authSubmit");
  const email = $("emailInput").value.trim();
  const password = $("passwordInput").value;
  const name = $("nameInput").value.trim();

  setBusy(btn, true, "Connecting…");

  try {
    if (authMode === "signup") {
      const cred = await createUserWithEmailAndPassword(auth, email, password);

      if (name) {
        await updateProfile(cred.user, { displayName: name });
      }

      await setDoc(doc(db, "users", cred.user.uid), {
        name: name || "My love",
        email,
        createdAt: serverTimestamp(),
        coupleId: null
      });
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (err) {
    showAuthError(friendlyError(err));
  } finally {
    setBusy(btn, false);
  }
});

onAuthStateChanged(auth, async current => {
  user = current;

  if (!current) {
    cleanupListeners();
    $("authView").classList.remove("hidden");
    $("appView").classList.add("hidden");
    return;
  }

  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");
  $("settingsEmail").textContent = current.email || "";

  await loadUser();
});

async function loadUser() {
  try {
    const snap = await getDoc(doc(db, "users", user.uid));

    userData = snap.exists()
      ? snap.data()
      : { name: user.displayName || "My love" };

    if (!snap.exists()) {
      await setDoc(doc(db, "users", user.uid), {
        name: user.displayName || "My love",
        email: user.email || "",
        coupleId: null
      }, { merge: true });
    }

    coupleId = userData.coupleId || null;

    if (coupleId) {
      await attachCouple();
    } else {
      showNoCouple();
    }

    renderProfile();
    $("syncStatus").textContent = "● Connected";
  } catch (err) {
    $("syncStatus").textContent = "● Sync issue";
    toast(friendlyError(err));
  }
}

function cleanupListeners() {
  if (unsubNotes) unsubNotes();
  if (unsubMemories) unsubMemories();
  if (unsubDrawings) unsubDrawings();

  unsubNotes = null;
  unsubMemories = null;
  unsubDrawings = null;

  noteItems = [];
  memoryItems = [];
  drawingItems = [];

  activeStrokeId = null;
  activeStrokePoints = [];
  renderCanvas();
}

function showNoCouple() {
  $("coupleSetup").classList.remove("hidden");
  $("inviteStrip").classList.add("hidden");
  $("partnerNameDisplay").textContent = "Your person";
  $("coupleSub").textContent = "Create your shared space to begin.";
  renderCounts();
}

async function attachCouple() {
  cleanupListeners();

  const ref = doc(db, "couples", coupleId);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    coupleId = null;
    await updateDoc(doc(db, "users", user.uid), { coupleId: null });
    showNoCouple();
    return;
  }

  coupleData = snap.data();

  $("coupleSetup").classList.add("hidden");
  $("inviteStrip").classList.remove("hidden");
  $("inviteCodeDisplay").textContent = coupleData.inviteCode || "------";

  renderProfile();

  const notesQ = query(collection(db, "couples", coupleId, "notes"));

  unsubNotes = onSnapshot(notesQ, s => {
    noteItems = s.docs.map(d => ({ id: d.id, ...d.data() }));
    renderNotes();
    renderCounts();
  }, e => toast(friendlyError(e)));

  const memQ = query(collection(db, "couples", coupleId, "memories"));

  unsubMemories = onSnapshot(memQ, s => {
    memoryItems = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));

    renderMemories();
    renderCounts();
  }, e => toast(friendlyError(e)));

  const drawingQ = query(collection(db, "couples", coupleId, "drawings"));

  unsubDrawings = onSnapshot(drawingQ, s => {
    drawingItems = s.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));

    renderCanvas();
  }, e => toast(friendlyError(e)));
}

function renderProfile() {
  const myName = userData.name || user.displayName || "My love";
  const partner = userData.partnerName ||
    coupleData?.partnerNames?.[user.uid] || "Your person";

  $("helloTitle").textContent = `Hello, ${myName}.`;
  $("partnerNameDisplay").textContent = partner;
  $("settingsName").textContent = myName;
  $("settingsPartnerName").textContent = partner;

  $("partnerPhoto").src = safeUrl(userData.partnerPhoto) || "./assets/avatar.svg";
  $("settingsPhoto").src = safeUrl(userData.partnerPhoto) || "./assets/avatar.svg";

  $("myNameInput").value = myName;
  $("partnerNameInput").value = userData.partnerName || "";
  $("partnerPhotoInput").value = userData.partnerPhoto || "";

  $("todayDate").textContent = new Intl.DateTimeFormat("en", {
    weekday: "short",
    month: "short",
    day: "numeric"
  }).format(new Date());

  $("homeQuote").textContent = quotes[new Date().getDate() % quotes.length];

  $("inviteStrip").classList.toggle("hidden", !coupleId);
  $("settingsCopyCode").disabled = !coupleData?.inviteCode;
}

function renderCounts() {
  $("memoryCount").textContent = memoryItems.length;
  $("noteCount").textContent = noteItems.length;
}

const ANNIVERSARY_START = new Date(2026, 4, 27, 0, 0, 0, 0);

function updateAnniversary() {
  const now = new Date();
  let next = new Date(now.getFullYear(), 4, 27, 0, 0, 0, 0);

  const isAnniversaryDay =
    now.getMonth() === 4 && now.getDate() === 27;

  if (!isAnniversaryDay && next < now) {
    next = new Date(now.getFullYear() + 1, 4, 27, 0, 0, 0, 0);
  }

  const days = isAnniversaryDay
    ? 0
    : Math.max(0, Math.ceil((next - now) / 86400000));

  const years = Math.max(1, next.getFullYear() - ANNIVERSARY_START.getFullYear());

  $("anniversaryHeading").textContent =
    isAnniversaryDay ? "Happy Anniversary!" : "Next anniversary";

  $("anniversaryCountdown").textContent =
    isAnniversaryDay ? "Today is our day ♡" : `${days} days to go ♡`;

  $("anniversaryYears").textContent =
    "Celebrating year " + years + " together · 27 May " + next.getFullYear();
}

updateAnniversary();
setInterval(updateAnniversary, 60000);

function randomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";

  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }

  return out;
}

$("createCoupleBtn").onclick = async () => {
  const btn = $("createCoupleBtn");
  setBusy(btn, true, "Creating…");
  $("setupError").textContent = "";

  try {
    const code = randomCode();
    const ref = doc(collection(db, "couples"));
    const name = userData.name || user.displayName || "My love";

    await setDoc(ref, {
      members: [user.uid],
      inviteCode: code,
      createdAt: serverTimestamp(),
      partnerNames: { [user.uid]: name }
    });

    await setDoc(doc(db, "inviteCodes", code), {
      coupleId: ref.id,
      createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "users", user.uid), { coupleId: ref.id });

    userData.coupleId = ref.id;
    coupleId = ref.id;

    await attachCouple();
    toast("Your shared space is ready. ♡");
  } catch (e) {
    $("setupError").textContent = friendlyError(e);
  } finally {
    setBusy(btn, false);
  }
};

$("joinCoupleBtn").onclick = () => $("joinDialog").showModal();

$("confirmJoinBtn").onclick = async () => {
  const btn = $("confirmJoinBtn");
  const code = $("joinCodeInput").value.trim().toUpperCase();

  $("joinError").textContent = "";

  if (code.length !== 6) {
    $("joinError").textContent = "Enter the six-character invite code.";
    return;
  }

  setBusy(btn, true, "Joining…");

  try {
    const inviteSnap = await getDoc(doc(db, "inviteCodes", code));

    if (!inviteSnap.exists()) {
      throw new Error("No shared space found for that code.");
    }

    const targetId = inviteSnap.data().coupleId;
    const targetRef = doc(db, "couples", targetId);

    await updateDoc(targetRef, {
      members: arrayUnion(user.uid),
      [`partnerNames.${user.uid}`]: userData.name || user.displayName || "My love"
    });

    await updateDoc(doc(db, "users", user.uid), { coupleId: targetId });

    coupleId = targetId;
    userData.coupleId = targetId;

    $("joinDialog").close();

    await attachCouple();
    toast("You joined your shared universe. ♡");
  } catch (e) {
    $("joinError").textContent = friendlyError(e);
  } finally {
    setBusy(btn, false);
  }
};

$("copyInviteBtn").onclick = () => copyCode();
$("settingsCopyCode").onclick = () => copyCode();

async function copyCode() {
  if (!coupleData?.inviteCode) {
    toast("Create your shared space first.");
    return;
  }

  try {
    await navigator.clipboard.writeText(coupleData.inviteCode);
    toast("Invite code copied!");
  } catch {
    toast(`Your invite code is ${coupleData.inviteCode}`);
  }
}

function navigate(page) {
  document.querySelectorAll(".page").forEach(p => {
    p.classList.toggle("active", p.id === `page-${page}`);
  });

  document.querySelectorAll(".nav-item").forEach(b => {
    b.classList.toggle("active", b.dataset.page === page);
  });

  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll(".nav-item,[data-page]").forEach(b => {
  b.addEventListener("click", () => navigate(b.dataset.page));
});

$("settingsShortcut").onclick = () => navigate("settings");

$("editProfileBtn").onclick =
$("settingsEditProfile").onclick =
() => $("profileDialog").showModal();

$("saveProfileBtn").onclick = async () => {
  const btn = $("saveProfileBtn");
  setBusy(btn, true, "Saving…");

  try {
    const name = $("myNameInput").value.trim() || "My love";
    const partnerName = $("partnerNameInput").value.trim();
    const photo = $("partnerPhotoInput").value.trim();

    await updateProfile(user, { displayName: name });

    await setDoc(doc(db, "users", user.uid), {
      name,
      partnerName,
      partnerPhoto: photo
    }, { merge: true });

    userData = { ...userData, name, partnerName, partnerPhoto: photo };

    if (coupleId) {
      await updateDoc(doc(db, "couples", coupleId), {
        [`partnerNames.${user.uid}`]: name
      });
    }

    renderProfile();
    $("profileDialog").close();
    toast("Profile updated ♡");
  } catch (e) {
    toast(friendlyError(e));
  } finally {
    setBusy(btn, false);
  }
};

function renderMemories() {
  const root = $("memoryGrid");

  if (!memoryItems.length) {
    root.innerHTML = '<div class="empty-state">Your favourite moments will live here. ♡</div>';
    return;
  }

  root.innerHTML = memoryItems.map(m => `
    <article class="memory-card">
      <img src="${safeUrl(m.imageUrl)}" alt="${escapeHtml(m.title || "Our memory")}" loading="lazy">
      <div class="memory-info">
        <strong>${escapeHtml(m.title || "A beautiful moment")}</strong>
        <small>${escapeHtml(m.caption || "A moment to keep")}</small>
        <div class="memory-actions">
          <button class="text-btn danger-text" data-delete-memory="${m.id}">Delete</button>
        </div>
      </div>
    </article>
  `).join("");

  root.querySelectorAll("[data-delete-memory]").forEach(b => {
    b.onclick = () => deleteMemory(b.dataset.deleteMemory);
  });
}

function renderNotes() {
  const root = $("notesGrid");
  const search = $("noteSearch").value.toLowerCase();

  let items = [...noteItems];

  if (noteFilter === "pinned") items = items.filter(n => n.pinned);
  if (noteFilter === "mine") items = items.filter(n => n.authorId === user.uid);

  if (search) {
    items = items.filter(n =>
      (n.title || "").toLowerCase().includes(search) ||
      (n.body || "").toLowerCase().includes(search)
    );
  }

  items.sort((a, b) =>
    Number(!!b.pinned) - Number(!!a.pinned) ||
    (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
  );

  if (!items.length) {
    root.innerHTML = '<div class="empty-state">No notes found. Write the first little letter. ♡</div>';
    return;
  }

  root.innerHTML = items.map(n => `
    <article class="note-card">
      <span class="note-mood">${escapeHtml(n.mood || "♡ Sweet")} ${n.pinned ? " · PINNED" : ""}</span>
      <h3>${escapeHtml(n.title || "A little note")}</h3>
      <p>${escapeHtml(n.body || "")}</p>
      <div class="note-card-footer">
        <small>${n.authorId === user.uid ? "By you" : "By your person"}</small>
        <div class="note-actions">
          <button class="text-btn" data-edit-note="${n.id}">Edit</button>
          <button class="text-btn danger-text" data-delete-note="${n.id}">Delete</button>
        </div>
      </div>
    </article>
  `).join("");

  root.querySelectorAll("[data-edit-note]").forEach(b => {
    b.onclick = () => editNote(b.dataset.editNote);
  });

  root.querySelectorAll("[data-delete-note]").forEach(b => {
    b.onclick = () => deleteNote(b.dataset.deleteNote);
  });
}

$("noteSearch").addEventListener("input", renderNotes);

document.querySelectorAll(".filter-chip").forEach(b => {
  b.onclick = () => {
    noteFilter = b.dataset.filter;

    document.querySelectorAll(".filter-chip").forEach(x => {
      x.classList.toggle("active", x === b);
    });

    renderNotes();
  };
});

function openNote(note) {
  editingNoteId = note?.id || null;

  $("noteModalTitle").textContent =
    note ? "Edit your love note" : "Write a love note";

  $("noteTitle").value = note?.title || "";
  $("noteBody").value = note?.body || "";
  $("noteMood").value = note?.mood || "♡ Sweet";
  $("notePinned").checked = !!note?.pinned;

  updateCharCount();
  $("noteDialog").showModal();
}

$("newNoteBtn").onclick = () => openNote(null);

$("noteBody").addEventListener("input", updateCharCount);

function updateCharCount() {
  $("noteCharCount").textContent = `${$("noteBody").value.length} / 5000`;
}

function editNote(id) {
  const note = noteItems.find(n => n.id === id);
  if (note) openNote(note);
}

$("saveNoteBtn").onclick = async () => {
  if (!coupleId) {
    toast("Create or join your shared space first.");
    return;
  }

  const body = $("noteBody").value.trim();

  if (!body) {
    toast("Write a little something first.");
    return;
  }

  const btn = $("saveNoteBtn");
  setBusy(btn, true, "Saving…");

  try {
    const payload = {
      title: $("noteTitle").value.trim() || "A little note",
      body,
      mood: $("noteMood").value,
      pinned: $("notePinned").checked,
      updatedAt: serverTimestamp()
    };

    if (editingNoteId) {
      await updateDoc(
        doc(db, "couples", coupleId, "notes", editingNoteId),
        payload
      );
    } else {
      await addDoc(collection(db, "couples", coupleId, "notes"), {
        ...payload,
        authorId: user.uid,
        createdAt: serverTimestamp()
      });
    }

    $("noteDialog").close();
    toast(editingNoteId ? "Love note updated ♡" : "Love note saved ♡");
  } catch (e) {
    toast(friendlyError(e));
  } finally {
    setBusy(btn, false);
  }
};

async function deleteNote(id) {
  if (!confirm("Delete this love note? This cannot be undone.")) return;

  try {
    await deleteDoc(doc(db, "couples", coupleId, "notes", id));
    toast("Love note deleted.");
  } catch (e) {
    toast(friendlyError(e));
  }
}

$("addMemoryBtn").onclick = () => {
  if (!coupleId) {
    toast("Create or join your shared space first.");
    return;
  }

  $("memoryFileInput").click();
};

$("memoryFileInput").onchange = async e => {
  const file = e.target.files?.[0];
  e.target.value = "";

  if (!file) return;

  if (!file.type.startsWith("image/")) {
    toast("Please choose an image.");
    return;
  }

  if (file.size > 10 * 1024 * 1024) {
    toast("Choose an image smaller than 10 MB.");
    return;
  }

  const title = prompt("Give this memory a name:", "Our little moment");
  if (title === null) return;

  const btn = $("addMemoryBtn");
  setBusy(btn, true, "Uploading…");

  try {
    const form = new FormData();
    form.append("file", file);
    form.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
      { method: "POST", body: form }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error?.message ||
        `Cloudinary upload failed (${response.status}). Check cloud name and unsigned preset.`
      );
    }

    if (!data.secure_url) {
      throw new Error("Upload completed but no image URL was returned.");
    }

    await addDoc(collection(db, "couples", coupleId, "memories"), {
      title: title.trim() || "Our little moment",
      imageUrl: data.secure_url,
      caption: "Saved with love",
      createdAt: serverTimestamp(),
      authorId: user.uid
    });

    toast("Memory uploaded successfully ♡");
  } catch (err) {
    toast(`Photo upload failed: ${friendlyError(err)}`);
  } finally {
    setBusy(btn, false);
  }
};

async function deleteMemory(id) {
  if (!confirm("Delete this memory?")) return;

  try {
    await deleteDoc(doc(db, "couples", coupleId, "memories", id));
    toast("Memory deleted.");
  } catch (e) {
    toast(friendlyError(e));
  }
}

/* ================================
   SHARED DRAWING BOARD
================================ */

const canvas = $("coupleCanvas");
const ctx = canvas ? canvas.getContext("2d") : null;

function resizeCanvas() {
  if (!canvas || !ctx) return;

  const rect = canvas.getBoundingClientRect();
  if (!rect.width) return;

  const dpr = Math.max(1, window.devicePixelRatio || 1);

  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(260 * dpr);
  canvas.style.height = "260px";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  renderCanvas();
}

function paintStroke(stroke) {
  const pts = stroke.points || [];
  if (!pts.length || !canvas || !ctx) return;

  const w = canvas.clientWidth || 300;

  ctx.beginPath();
  ctx.strokeStyle = stroke.color || "#f2b8ca";
  ctx.lineWidth = Number(stroke.size) || 5;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  ctx.moveTo(pts[0].x * w, pts[0].y * 260);

  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x * w, pts[i].y * 260);
  }

  if (pts.length === 1) {
    ctx.lineTo(pts[0].x * w + 0.1, pts[0].y * 260 + 0.1);
  }

  ctx.stroke();
}

function renderCanvas() {
  if (!canvas || !ctx) return;

  const w = canvas.clientWidth || 300;
  ctx.clearRect(0, 0, w, 260);

  drawingItems.forEach(paintStroke);

  if (activeStrokePoints.length) {
    paintStroke({
      points: activeStrokePoints,
      color: $("drawColor")?.value || "#f2b8ca",
      size: Number($("drawSize")?.value || 5)
    });
  }
}

function canvasPoint(e) {
  const r = canvas.getBoundingClientRect();

  return {
    x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
    y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
  };
}

if (canvas) {
  canvas.addEventListener("pointerdown", async e => {
    if (!coupleId || clearingBoard) {
      if (!coupleId) toast("Create or join your shared space first.");
      return;
    }

    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);

    activeStrokePoints = [canvasPoint(e)];
    activeStrokeId = null;
    lastStrokeWrite = 0;

    renderCanvas();

    try {
      const ref = await addDoc(
        collection(db, "couples", coupleId, "drawings"),
        {
          points: [...activeStrokePoints],
          color: $("drawColor")?.value || "#f2b8ca",
          size: Number($("drawSize")?.value || 5),
          authorId: user.uid,
          createdAt: serverTimestamp()
        }
      );

      if (clearingBoard) {
        await deleteDoc(ref);
        return;
      }

      activeStrokeId = ref.id;
    } catch (err) {
      toast(friendlyError(err));
      activeStrokePoints = [];
      renderCanvas();
    }
  });

  canvas.addEventListener("pointermove", e => {
    if (!activeStrokePoints.length || clearingBoard) return;

    e.preventDefault();

    activeStrokePoints.push(canvasPoint(e));
    renderCanvas();

    const now = Date.now();

    if (activeStrokeId && now - lastStrokeWrite > 250) {
      lastStrokeWrite = now;

      updateDoc(
        doc(db, "couples", coupleId, "drawings", activeStrokeId),
        { points: [...activeStrokePoints] }
      ).catch(err => toast(friendlyError(err)));
    }
  });

  async function finishStroke() {
    if (!activeStrokePoints.length) return;

    const id = activeStrokeId;
    const points = [...activeStrokePoints];

    activeStrokePoints = [];
    activeStrokeId = null;

    renderCanvas();

    if (id && coupleId && !clearingBoard) {
      try {
        await updateDoc(
          doc(db, "couples", coupleId, "drawings", id),
          { points }
        );
      } catch (err) {
        toast(friendlyError(err));
      }
    }
  }

  canvas.addEventListener("pointerup", finishStroke);
  canvas.addEventListener("pointercancel", finishStroke);
  canvas.addEventListener("lostpointercapture", finishStroke);
}

/* COMPLETE BOARD CLEAR: deletes all Firestore drawing documents */

async function clearDrawingBoard() {
  if (!coupleId || clearingBoard) {
    if (!coupleId) toast("Create or join your shared space first.");
    return;
  }

  if (!confirm("Clear the complete shared drawing board?")) return;

  clearingBoard = true;

  const buttons = document.querySelectorAll(
    "#clearCanvasBtn, #clearDrawingBtn, #clearBoardBtn, [data-clear-drawing]"
  );

  buttons.forEach(btn => btn.disabled = true);

  activeStrokePoints = [];
  activeStrokeId = null;
  renderCanvas();

  try {
    const drawingRef = collection(db, "couples", coupleId, "drawings");
    const snapshot = await getDocs(drawingRef);
    const docs = snapshot.docs;

    for (let i = 0; i < docs.length; i += 450) {
      const batch = writeBatch(db);

      docs.slice(i, i + 450).forEach(d => {
        batch.delete(d.ref);
      });

      await batch.commit();
    }

    drawingItems = [];
    renderCanvas();

    toast("Complete drawing board cleared ♡");
  } catch (err) {
    toast(friendlyError(err));
  } finally {
    clearingBoard = false;
    buttons.forEach(btn => btn.disabled = false);
  }
}

const clearButtons = document.querySelectorAll(
  "#clearCanvasBtn, #clearDrawingBtn, #clearBoardBtn, [data-clear-drawing]"
);

clearButtons.forEach(btn => {
  btn.addEventListener("click", clearDrawingBoard);
});

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

/* ================================
   SETTINGS AND LOGOUT
================================ */

const logoutBtn = $("logoutBtn");

if (logoutBtn) {
  logoutBtn.addEventListener("click", async () => {
    if (!confirm("Are you sure you want to log out?")) return;

    try {
      await signOut(auth);
      toast("Logged out successfully.");
    } catch (err) {
      toast(friendlyError(err));
    }
  });
}

/* Refresh romantic quote every hour */

function refreshRomanticQuote() {
  const quote = quotes[Math.floor(Math.random() * quotes.length)];

  const el = $("romanticQuote");
  if (el) el.textContent = quote;
}

refreshRomanticQuote();
setInterval(refreshRomanticQuote, 60 * 60 * 1000);
