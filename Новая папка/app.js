import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// ==================================================
// 1. FIREBASE SOZLAMALARI (o'zingiznikini kiriting)
// ==================================================
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

// Admin panel paroli (xohlaganingizga o'zgartiring)
const ADMIN_PIN = "1234";
const TOTAL_SLOTS = 128;

// ==================================================
// 2. ILOVA HOLATI (faqat jonli Firestore asosida)
// ==================================================
const state = {
  uid: null,
  teams: {}, // slotNumber -> team object
  solo: [],  // array of solo objects
  mode: "team",
  activeTab: "slots",
  search: "",
  filter: "all"
};

// DOM elementlar
const statusBadge = document.getElementById("statusBadge");
const statusText = document.getElementById("statusText");
const progressBar = document.getElementById("progressBar");
const progressLabel = document.getElementById("progressLabel");
const statTeams = document.getElementById("statTeams");
const statPlayers = document.getElementById("statPlayers");
const registerOpenBtn = document.getElementById("registerOpenBtn");
const slotsList = document.getElementById("slotsList");
const soloList = document.getElementById("soloList");
const bracketWrap = document.getElementById("bracketWrap");
const searchInput = document.getElementById("searchInput");
const filterSelect = document.getElementById("filterSelect");
const controlsBar = document.getElementById("controlsBar");

const registerModal = document.getElementById("registerModal");
const registerForm = document.getElementById("registerForm");
const modeTeamBtn = document.getElementById("modeTeamBtn");
const modeSoloBtn = document.getElementById("modeSoloBtn");
const teamFields = document.getElementById("teamFields");
const soloFields = document.getElementById("soloFields");
const formError = document.getElementById("formError");
const submitRegBtn = document.getElementById("submitRegBtn");

const adminModal = document.getElementById("adminModal");
const adminOpenBtn = document.getElementById("adminOpenBtn");
const adminLockView = document.getElementById("adminLockView");
const adminPanelView = document.getElementById("adminPanelView");
const adminPinInput = document.getElementById("adminPinInput");
const adminLoginBtn = document.getElementById("adminLoginBtn");
const adminError = document.getElementById("adminError");
const adminTeamsList = document.getElementById("adminTeamsList");
const adminSoloList = document.getElementById("adminSoloList");
const toastEl = document.getElementById("toast");

// ==================================================
// 3. YORDAMCHI FUNKSIYALAR
// ==================================================
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove("hidden");
  setTimeout(() => toastEl.classList.add("hidden"), 2800);
}

function setOnlineStatus(isOnline) {
  statusBadge.classList.toggle("online", isOnline);
  statusBadge.classList.toggle("offline", !isOnline);
  statusText.textContent = isOnline ? "ONLINE" : "OFFLINE";
}

function isUserRegistered() {
  if (!state.uid) return false;
  const inTeams = Object.values(state.teams).some((t) => t.ownerUid === state.uid);
  const inSolo = state.solo.some((s) => s.ownerUid === state.uid);
  return inTeams || inSolo;
}

function findNextFreeSlot() {
  for (let i = 1; i <= TOTAL_SLOTS; i++) {
    if (!state.teams[i]) return i;
  }
  return null;
}

function openModal(el) {
  el.classList.remove("hidden");
}

function closeModal(id) {
  document.getElementById(id).classList.add("hidden");
}

// ==================================================
// 4. FIREBASE ULANISH
// ==================================================
let db = null;
let auth = null;

try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);

  onAuthStateChanged(auth, (user) => {
    if (user) {
      state.uid = user.uid;
      renderAll();
    }
  });

  signInAnonymously(auth).catch((err) => {
    console.error("Auth xatosi:", err);
    setOnlineStatus(false);
  });

  // Real-time Teams tinglovchisi
  onSnapshot(
    collection(db, "teams"),
    (snapshot) => {
      const nextTeams = {};
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.slot >= 1 && data.slot <= TOTAL_SLOTS) {
          nextTeams[data.slot] = { id: docSnap.id, ...data };
        }
      });
      state.teams = nextTeams;
      setOnlineStatus(true);
      renderAll();
    },
    (error) => {
      console.error("Teams snapshot xatosi:", error);
      setOnlineStatus(false);
    }
  );

  // Real-time Solo tinglovchisi
  onSnapshot(
    collection(db, "solo"),
    (snapshot) => {
      const nextSolo = [];
      snapshot.forEach((docSnap) => {
        nextSolo.push({ id: docSnap.id, ...docSnap.data() });
      });
      state.solo = nextSolo;
      setOnlineStatus(true);
      renderAll();
    },
    (error) => {
      console.error("Solo snapshot xatosi:", error);
      setOnlineStatus(false);
    }
  );
} catch (err) {
  console.error("Firebase init xatosi:", err);
  setOnlineStatus(false);
  renderAll();
}

// ==================================================
// 5. EKRANNI CHIZISH (RENDER)
// ==================================================
function renderStatsAndButton() {
  const teamCount = Object.keys(state.teams).length;
  const playerCount = teamCount * 3 + state.solo.length;
  const pct = Math.min(100, Math.round((teamCount / TOTAL_SLOTS) * 100));

  progressBar.style.width = `${pct}%`;
  progressLabel.textContent = `${teamCount} / ${TOTAL_SLOTS}`;
  statTeams.textContent = teamCount;
  statPlayers.textContent = playerCount;

  // Jonli tekshiruv: agar slotlar yoki solo ichida bor bo'lsa tugma o'chadi,
  // admin o'chirib tashlasa avtomatik yana yoniq bo'ladi.
  if (isUserRegistered()) {
    registerOpenBtn.disabled = true;
    registerOpenBtn.textContent = "SIZ RO‘YXATDAN O‘TGANSIZ";
  } else {
    registerOpenBtn.disabled = false;
    registerOpenBtn.textContent = "RO‘YXATDAN O‘TISH";
  }
}

function renderSlots() {
  const q = state.search.trim().toLowerCase();
  let html = "";

  for (let i = 1; i <= TOTAL_SLOTS; i++) {
    const team = state.teams[i];
    const isTaken = Boolean(team);
    const isMine = isTaken && state.uid && team.ownerUid === state.uid;

    if (state.filter === "taken" && !isTaken) continue;
    if (state.filter === "free" && isTaken) continue;

    if (q) {
      const hay = isTaken
        ? `#${i} ${team.name} ${team.captain} ${team.player2} ${team.player3}`.toLowerCase()
        : `#${i} bo'sh joy`;
      if (!hay.includes(q)) continue;
    }

    if (isTaken) {
      html += `
        <div class="slot-card taken ${isMine ? "mine" : ""}">
          <div class="slot-left">
            <div class="slot-num">#${i}</div>
            <div class="slot-info">
              <div class="slot-title">${escapeHtml(team.name)}</div>
              <div class="slot-sub">${escapeHtml(team.captain)}, ${escapeHtml(team.player2)}, ${escapeHtml(team.player3)}</div>
            </div>
          </div>
          <span class="badge ${isMine ? "mine" : "taken"}">
            ${isMine ? "SIZNING JAMOANGIZ" : "BAND"}
          </span>
        </div>
      `;
    } else {
      html += `
        <div class="slot-card">
          <div class="slot-left">
            <div class="slot-num">#${i}</div>
            <div class="slot-info">
              <div class="slot-title">Bo‘sh joy</div>
              <div class="slot-sub">Avto-to‘ldirish kutmoqda</div>
            </div>
          </div>
          <span class="badge free">FREE</span>
        </div>
      `;
    }
  }

  slotsList.innerHTML = html || `<p class="muted" style="text-align:center;">Hech narsa topilmadi.</p>`;
}

function renderSolo() {
  const q = state.search.trim().toLowerCase();
  const filtered = state.solo.filter((s) => {
    if (!q) return true;
    return `${s.nick} ${s.contact || ""}`.toLowerCase().includes(q);
  });

  if (!filtered.length) {
    soloList.innerHTML = `<p class="muted" style="text-align:center;">Hozircha solo o‘yinchilar yo‘q.</p>`;
    return;
  }

  soloList.innerHTML = filtered
    .map((s, idx) => {
      const isMine = state.uid && s.ownerUid === state.uid;
      return `
        <div class="slot-card taken ${isMine ? "mine" : ""}">
          <div class="slot-left">
            <div class="slot-num">S${idx + 1}</div>
            <div class="slot-info">
              <div class="slot-title">${escapeHtml(s.nick)}</div>
              <div class="slot-sub">${escapeHtml(s.contact || "Aloqa ko‘rsatilmagan")}</div>
            </div>
          </div>
          <span class="badge ${isMine ? "mine" : "taken"}">${isMine ? "SIZ" : "SOLO"}</span>
        </div>
      `;
    })
    .join("");
}

function renderBracket() {
  let html = "";
  for (let i = 1; i <= TOTAL_SLOTS; i += 2) {
    const t1 = state.teams[i]?.name || `Bo‘sh #${i}`;
    const t2 = state.teams[i + 1]?.name || `Bo‘sh #${i + 1}`;
    html += `
      <div class="match-card">
        <div class="match-title">MATCH ${(i + 1) / 2}</div>
        <div class="match-row"><span>#${i} ${escapeHtml(t1)}</span><span>VS</span></div>
        <div class="match-row"><span>#${i + 1} ${escapeHtml(t2)}</span><span></span></div>
      </div>
    `;
  }
  bracketWrap.innerHTML = html;
}

function renderAdminLists() {
  const teamEntries = Object.values(state.teams).sort((a, b) => a.slot - b.slot);
  adminTeamsList.innerHTML = teamEntries.length
    ? teamEntries
        .map(
          (t) => `
      <div class="admin-item">
        <div>
          <strong>#${t.slot} ${escapeHtml(t.name)}</strong><br/>
          <small class="muted">${escapeHtml(t.captain)}</small>
        </div>
        <button class="delete-btn" data-del-team="${t.id}">O‘chirish</button>
      </div>`
        )
        .join("")
    : `<p class="muted">Band slotlar yo‘q.</p>`;

  adminSoloList.innerHTML = state.solo.length
    ? state.solo
        .map(
          (s) => `
      <div class="admin-item">
        <div>
          <strong>${escapeHtml(s.nick)}</strong><br/>
          <small class="muted">${escapeHtml(s.contact || "")}</small>
        </div>
        <button class="delete-btn" data-del-solo="${s.id}">O‘chirish</button>
      </div>`
        )
        .join("")
    : `<p class="muted">Solo o‘yinchilar yo‘q.</p>`;
}

function renderAll() {
  renderStatsAndButton();
  renderSlots();
  renderSolo();
  renderBracket();
  renderAdminLists();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ==================================================
// 6. HODISALAR (EVENTS)
// ==================================================
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.activeTab = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    document.getElementById(`tab-${state.activeTab}`).classList.add("active");
    controlsBar.classList.toggle("hidden", state.activeTab === "bracket");
  });
});

searchInput.addEventListener("input", (e) => {
  state.search = e.target.value;
  renderSlots();
  renderSolo();
});

filterSelect.addEventListener("change", (e) => {
  state.filter = e.target.value;
  renderSlots();
});

registerOpenBtn.addEventListener("click", () => {
  if (isUserRegistered()) return;
  formError.classList.add("hidden");
  openModal(registerModal);
});

adminOpenBtn.addEventListener("click", () => {
  adminError.classList.add("hidden");
  openModal(adminModal);
});

document.querySelectorAll("[data-close]").forEach((el) => {
  el.addEventListener("click", () => closeModal(el.dataset.close));
});

modeTeamBtn.addEventListener("click", () => {
  state.mode = "team";
  modeTeamBtn.classList.add("active");
  modeSoloBtn.classList.remove("active");
  teamFields.classList.remove("hidden");
  soloFields.classList.add("hidden");
});

modeSoloBtn.addEventListener("click", () => {
  state.mode = "solo";
  modeSoloBtn.classList.add("active");
  modeTeamBtn.classList.remove("active");
  soloFields.classList.remove("hidden");
  teamFields.classList.add("hidden");
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  formError.classList.add("hidden");

  if (!db || !state.uid) {
    formError.textContent = "Bazaga ulanish yo‘q (OFFLINE).";
    formError.classList.remove("hidden");
    return;
  }

  if (isUserRegistered()) {
    formError.textContent = "Siz allaqachon ro‘yxatdan o‘tgansiz.";
    formError.classList.remove("hidden");
    return;
  }

  submitRegBtn.disabled = true;

  try {
    if (state.mode === "team") {
      const name = document.getElementById("teamName").value.trim();
      const captain = document.getElementById("captainNick").value.trim();
      const player2 = document.getElementById("player2Nick").value.trim();
      const player3 = document.getElementById("player3Nick").value.trim();

      if (!name || !captain || !player2 || !player3) {
        throw new Error("Barcha jamoa maydonlarini to‘ldiring.");
      }

      const slot = findNextFreeSlot();
      if (!slot) throw new Error("Barcha 128 ta slot band qilingan.");

      await setDoc(doc(db, "teams", `slot_${slot}`), {
        slot,
        name,
        captain,
        player2,
        player3,
        ownerUid: state.uid,
        createdAt: serverTimestamp()
      });

      showToast(`Jamoangiz #${slot}-slotga qo‘shildi!`);
    } else {
      const nick = document.getElementById("soloNick").value.trim();
      const contact = document.getElementById("soloContact").value.trim();

      if (!nick) throw new Error("O‘yinchi nikini kiriting.");

      await setDoc(doc(db, "solo", state.uid), {
        nick,
        contact,
        ownerUid: state.uid,
        createdAt: serverTimestamp()
      });

      showToast("Solo ro‘yxatiga qo‘shildingiz!");
    }

    registerForm.reset();
    closeModal("registerModal");
  } catch (err) {
    formError.textContent = err.message || "Xatolik yuz berdi.";
    formError.classList.remove("hidden");
  } finally {
    submitRegBtn.disabled = false;
  }
});

adminLoginBtn.addEventListener("click", () => {
  if (adminPinInput.value === ADMIN_PIN) {
    adminLockView.classList.add("hidden");
    adminPanelView.classList.remove("hidden");
    adminError.classList.add("hidden");
  } else {
    adminError.textContent = "Noto‘g‘ri parol.";
    adminError.classList.remove("hidden");
  }
});

adminModal.addEventListener("click", async (e) => {
  const teamId = e.target.dataset.delTeam;
  const soloId = e.target.dataset.delSolo;
  if (!db) return;

  if (teamId) {
    await deleteDoc(doc(db, "teams", teamId));
    showToast("Jamoa o‘chirildi.");
  } else if (soloId) {
    await deleteDoc(doc(db, "solo", soloId));
    showToast("Solo o‘yinchi o‘chirildi.");
  }
});