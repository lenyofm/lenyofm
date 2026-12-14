// LenyOFM — Espace Accompagnement
// Firebase Auth (connexion) + Realtime Database (données en temps réel).
// Les règles de sécurité sont dans database.rules.json.

import { initializeApp, deleteApp } from 'https://www.gstatic.com/firebasejs/11.8.1/firebase-app.js';
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  createUserWithEmailAndPassword, sendPasswordResetEmail, updatePassword,
  reauthenticateWithCredential, EmailAuthProvider, verifyBeforeUpdateEmail
} from 'https://www.gstatic.com/firebasejs/11.8.1/firebase-auth.js';
import {
  getDatabase, ref, get, set, update, push, remove, onValue
} from 'https://www.gstatic.com/firebasejs/11.8.1/firebase-database.js';

const FB_CONFIG = {
  apiKey: 'AIzaSyDxAIYaBrinNfTU5qfgSrFqpYYeKmwrA2I',
  authDomain: 'lenyofm-platform.firebaseapp.com',
  databaseURL: 'https://lenyofm-platform-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'lenyofm-platform',
  storageBucket: 'lenyofm-platform.firebasestorage.app',
  messagingSenderId: '689448677602',
  appId: '1:689448677602:web:9126d1204f41530c452ebb'
};

const app = initializeApp(FB_CONFIG);
const auth = getAuth(app);
const db = getDatabase(app);

// ══════════════ CONSTANTES ══════════════
const GL = { admin: 99, closer: 50, elite: 3, pro: 2, starter: 1 };
const GLABEL = { admin: 'Admin', closer: 'Closer', elite: 'Elite', pro: 'Pro', starter: 'Starter' };
const STUDENT_GRADES = ['elite', 'pro', 'starter'];
const DEFAULT_QUOTA = { elite: 2, pro: 0, starter: 0 };
const TZ = {
  'Europe/Paris': 'France', 'Asia/Dubai': 'Dubaï', 'Asia/Makassar': 'Bali',
  'America/Toronto': 'Québec', 'Indian/Reunion': 'La Réunion', 'Africa/Casablanca': 'Maroc'
};
const MONTHS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const MONTHS_S = ['JAN','FÉV','MAR','AVR','MAI','JUIN','JUIL','AOÛT','SEPT','OCT','NOV','DÉC'];
const DAYS = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
const SITE_URL = location.origin + location.pathname;

// ══════════════ ÉTAT ══════════════
let ME = null;            // profil de l'utilisateur connecté
let PAGE = 'dashboard';
const S = {
  users: {}, calls: {}, redifs: {}, sop: {}, invites: {},
  priv: {}, looms: {}, requests: {}, todos: {}, metrics: {}, payments: {}, notifs: {}, wins: {}
};
let unsubs = [];
let calCursor = new Date(); calCursor.setDate(1);
let todoPrio = 'low';
let pendingInvite = null;
let winFilter = 'all';

// ══════════════ OUTILS ══════════════
const $ = id => document.getElementById(id);
const val = id => ($(id)?.value || '').trim();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(String(u || '').trim()) ? esc(String(u).trim()) : '';
const isStaff = () => ME && (ME.grade === 'admin' || ME.grade === 'closer');
const isAdmin = () => ME && ME.grade === 'admin';
const level = g => GL[g] || 0;
const canAccess = (access, grade = ME?.grade) => {
  if (level(grade) >= 50) return true;
  if (!access || access === 'all') return true;
  return level(grade) >= level(access);
};
const todayStr = () => { const d = new Date(); return ymd(d); };
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = s => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? new Date(y, (m || 1) - 1, d || 1) : null; };
const fmtDate = s => { const d = parseDay(s); return d ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) : '—'; };
const fmtShort = s => { const d = parseDay(s); return d ? d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '—'; };
const fmtAgo = ts => {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24); if (d < 30) return `il y a ${d} j`;
  return new Date(ts).toLocaleDateString('fr-FR');
};
const money = n => (Number(n) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 0 }) + ' $';
const list = obj => Object.entries(obj || {}).map(([id, v]) => ({ ...v, id }));
const flat = nested => Object.entries(nested || {}).flatMap(([uid, items]) => list(items).map(x => ({ ...x, uid })));
const students = () => list(S.users).filter(u => STUDENT_GRADES.includes(u.grade));
const userName = uid => S.users[uid]?.name || (ME && uid === ME.id ? ME.name : 'Élève');
const isExpired = u => !!(u.expiresAt && u.expiresAt < todayStr());
const randomPass = () => { const c = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; const a = new Uint32Array(10); crypto.getRandomValues(a); return Array.from(a, x => c[x % c.length]).join(''); };
const randomCode = () => { const a = new Uint32Array(3); crypto.getRandomValues(a); return Array.from(a, x => x.toString(36)).join('').slice(0, 12); };
const empty = (txt, icon = 'inbox') => `<div class="empty"><div class="empty-icon"><i data-lucide="${icon}"></i></div>${esc(txt)}</div>`;
const lockBox = (title, desc) => `<div class="lock-box"><div class="lock-icon"><i data-lucide="lock"></i></div><div class="lock-title">${esc(title)}</div><div class="lock-desc">${esc(desc)}</div></div>`;
const pill = (status) => {
  const m = { pending: ['sp-pending', 'En attente'], approved: ['sp-approved', 'Accepté'], done: ['sp-done', 'Répondu'], rejected: ['sp-rejected', 'Refusé'], counter: ['sp-counter', 'Contre-prop'] };
  const [c, t] = m[status] || ['sp-pending', status];
  return `<span class="status-pill ${c}">${t}</span>`;
};
const gradeTag = a => a === 'elite' ? '<span class="vtag vtag-elite">ELITE</span>' : a === 'pro' ? '<span class="vtag vtag-pro">PRO+</span>' : '<span class="vtag vtag-all">TOUS</span>';
const icons = () => { try { window.lucide?.createIcons(); } catch (e) { /* icônes optionnelles */ } };

function toast(msg, isErr) {
  const t = $('toast'); if (!t) return;
  t.textContent = msg;
  t.style.borderColor = isErr ? 'rgba(255,68,85,0.4)' : '';
  t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3200);
}

function fbError(e) {
  const c = e?.code || '';
  const m = {
    'auth/invalid-credential': 'Email ou mot de passe incorrect',
    'auth/wrong-password': 'Mot de passe incorrect',
    'auth/user-not-found': 'Aucun compte avec cet email',
    'auth/invalid-email': 'Email invalide',
    'auth/email-already-in-use': 'Un compte existe déjà avec cet email',
    'auth/weak-password': 'Mot de passe trop court (6 caractères minimum)',
    'auth/too-many-requests': 'Trop de tentatives — réessaie dans quelques minutes',
    'auth/network-request-failed': 'Pas de connexion internet',
    'auth/requires-recent-login': 'Reconnecte-toi puis réessaie',
    'PERMISSION_DENIED': "Action non autorisée pour ton compte"
  };
  return m[c] || (String(e?.message || '').includes('PERMISSION_DENIED') ? m.PERMISSION_DENIED : (e?.message || 'Erreur inattendue'));
}

// ── Modale générique ──
function modal(html, { wide = false } = {}) {
  closeModal();
  const o = document.createElement('div');
  o.className = 'modal-overlay'; o.id = 'modal-root';
  o.innerHTML = `<div class="modal" style="${wide ? 'width:640px;' : ''}max-height:90vh;overflow-y:auto;"><button class="modal-close" onclick="closeModal()" aria-label="Fermer"><i data-lucide="x"></i></button>${html}</div>`;
  o.addEventListener('click', e => { if (e.target === o) closeModal(); });
  document.body.appendChild(o);
  icons();
  return o;
}
function closeModal() { $('modal-root')?.remove(); }
function confirmBox(title, text, okLabel, onOk, danger = true) {
  modal(`<div class="modal-title">${esc(title)}</div><div class="modal-sub" style="margin-bottom:20px;">${esc(text)}</div>
    <div class="modal-actions" style="display:flex;gap:10px;justify-content:flex-end;">
      <button class="btn btn-ghost" onclick="closeModal()">Annuler</button>
      <button class="btn ${danger ? 'btn-red' : 'btn-cyan'}" id="confirm-ok">${esc(okLabel)}</button></div>`);
  $('confirm-ok').onclick = async () => { closeModal(); await onOk(); };
}
function copyText(id) {
  const el = $(id); if (!el) return;
  const txt = el.value ?? el.textContent;
  (navigator.clipboard?.writeText(txt) || Promise.reject()).then(() => toast('Copié')).catch(() => { el.select?.(); toast('Sélectionne et copie le texte'); });
}

// ══════════════ BASE DE DONNÉES ══════════════
const W = {
  set: (p, v) => set(ref(db, p), v),
  update: (p, v) => update(ref(db, p), v),
  push: (p, v) => push(ref(db, p), v),
  remove: p => remove(ref(db, p)),
  get: async p => (await get(ref(db, p))).val()
};
async function safe(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); return true; }
  catch (e) { console.error(e); toast(fbError(e), true); return false; }
}
async function notify(uid, title, body, type = 'info') {
  if (!uid) return;
  try { await W.push(`notifications/${uid}`, { title, body, type, read: false, createdAt: Date.now() }); } catch (e) { console.warn('notif', e); }
}
async function notifyAdmins(title, body) {
  // Les élèves ne voient pas la liste des comptes : la liste des admins est publiée dans meta/admins
  const admins = S.adminIds || [];
  await Promise.all(admins.map(a => notify(a, title, body, 'admin')));
}

function listen(path, key, { nested = false } = {}) {
  const r = ref(db, path);
  const u = onValue(r, snap => {
    const v = snap.val() || {};
    if (key === 'users' && !nested) S.users = v;
    else if (nested === 'self') S[key] = { [ME.id]: v };
    else S[key] = v;
    scheduleRender();
  }, err => console.warn('lecture', path, err.message));
  unsubs.push(u);
}

function startListeners() {
  unsubs.forEach(u => { try { u(); } catch (e) { /* déjà arrêté */ } }); unsubs = [];
  const uid = ME.id;
  listen('calls', 'calls');
  listen('redifs', 'redifs');
  listen('sop', 'sop');
  listen('wins', 'wins');
  listen(`notifications/${uid}`, 'notifs', { nested: 'self' });
  unsubs.push(onValue(ref(db, 'meta/admins'), s => { S.adminIds = Object.keys(s.val() || {}); }));
  if (isStaff()) {
    listen('users', 'users');
    ['priv:privateRedifs', 'looms:looms', 'requests:requests', 'todos:todos', 'metrics:metrics', 'payments:payments']
      .forEach(x => { const [k, p] = x.split(':'); listen(p, k); });
    if (isAdmin()) listen('invites', 'invites');
  } else {
    unsubs.push(onValue(ref(db, `users/${uid}`), s => { const v = s.val(); if (v) { ME = { ...v, id: uid }; S.users = { [uid]: v }; scheduleRender(); } }));
    ['priv:privateRedifs', 'looms:looms', 'requests:requests', 'todos:todos', 'metrics:metrics', 'payments:payments']
      .forEach(x => { const [k, p] = x.split(':'); listen(`${p}/${uid}`, k, { nested: 'self' }); });
  }
}

let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return; renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderAll(); });
}

// ══════════════ AUTH ══════════════
function hideLoader() {
  const l = $('page-loader');
  if (l && l.style.display !== 'none') { l.classList.add('fade-out'); setTimeout(() => { l.style.display = 'none'; }, 600); }
}
function showScreen(name) {
  $('login-screen')?.classList.toggle('hidden', name !== 'login');
  $('invite-screen')?.classList.toggle('hidden', name !== 'invite');
  $('app')?.classList.toggle('hidden', name !== 'app');
  if (name === 'invite') $('invite-screen').style.display = 'flex'; else if ($('invite-screen')) $('invite-screen').style.display = 'none';
}

async function loginWith(email, pass) {
  const err = $('login-error');
  email = String(email || '').trim(); pass = String(pass || '');
  if (!email || !pass) { err.style.color = ''; err.textContent = 'Remplis tous les champs'; return; }
  err.textContent = '';
  const btn = document.querySelector('#login-screen .btn-cyan');
  if (btn) { btn.disabled = true; btn.textContent = 'Connexion…'; }
  try { await signInWithEmailAndPassword(auth, email, pass); }
  catch (e) { err.style.color = ''; err.textContent = fbError(e); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Se connecter '; } }
}

async function forgotPassword() {
  const email = val('login-email');
  const err = $('login-error');
  if (!email) { err.style.color = ''; err.textContent = "Entre ton email d'abord"; return; }
  try {
    await sendPasswordResetEmail(auth, email);
    err.style.color = 'var(--green)'; err.textContent = ' Email envoyé — regarde aussi dans tes spams';
  } catch (e) { err.style.color = ''; err.textContent = fbError(e); }
}

async function logout() {
  closeModal(); $('tour-overlay')?.classList.add('hidden');
  history.replaceState(null, '', location.pathname);
  unsubs.forEach(u => { try { u(); } catch (e) { /* ok */ } }); unsubs = [];
  await signOut(auth);
}

onAuthStateChanged(auth, async user => {
  if (!user) {
    ME = null; hideLoader(); closeModal(); $('tour-overlay')?.classList.add('hidden');
    S.users = {}; S.notifs = {};
    if (pendingInvite) showScreen('invite'); else showScreen('login');
    return;
  }
  try {
    const prof = await W.get(`users/${user.uid}`);
    if (!prof) {
      // Compte Auth sans profil (ex : ancien compte de test)  pas d'accès
      await signOut(auth);
      $('login-error').textContent = "Ce compte n'a pas encore accès à l'espace. Contacte Leny.";
      return;
    }
    if (prof.suspended) {
      await signOut(auth);
      $('login-error').textContent = 'Ton accès est suspendu. Contacte Leny.';
      return;
    }
    ME = { ...prof, id: user.uid, email: user.email || prof.email };
    if (prof.email !== user.email && user.email) W.update(`users/${user.uid}`, { email: user.email }).catch(() => {});
    W.update(`users/${user.uid}`, { lastSeen: Date.now() }).catch(() => {});
    if (pendingInvite) { pendingInvite = null; history.replaceState(null, '', location.pathname); }
    hideLoader();
    showScreen('app');
    initApp();
  } catch (e) {
    console.error(e);
    hideLoader(); showScreen('login');
    $('login-error').textContent = 'Connexion à la base impossible : ' + fbError(e);
  }
});

// ── Invitations ──
async function checkInvite() {
  const m = location.hash.match(/^#invite-([a-z0-9]+)$/i);
  if (!m) return;
  try {
    const inv = await W.get(`invites/${m[1]}`);
    if (!inv || inv.used) {
      $('login-error').textContent = 'Ce lien d\'invitation n\'est plus valide.';
      return;
    }
    pendingInvite = { code: m[1], ...inv };
    $('invite-grade-banner').innerHTML = `<span class="grade-pill grade-${esc(inv.grade)}">${esc(GLABEL[inv.grade] || inv.grade)}</span>`;
    if (inv.email) $('inv-email').value = inv.email;
    if (inv.name) $('inv-name').value = inv.name;
    if (!auth.currentUser) showScreen('invite');
  } catch (e) { console.warn('invite', e); }
}
async function registerInvite() {
  const name = val('inv-name'), email = val('inv-email'), p1 = $('inv-pass').value, p2 = $('inv-pass2').value;
  const err = $('inv-error');
  const fail = t => { err.textContent = t; err.classList.remove('hidden'); };
  if (!pendingInvite) return fail('Lien d\'invitation invalide');
  if (!name || !email || !p1) return fail('Remplis tous les champs');
  if (p1.length < 6) return fail('Mot de passe : 6 caractères minimum');
  if (p1 !== p2) return fail('Les mots de passe ne correspondent pas');
  err.classList.add('hidden');
  const inv = pendingInvite;
  try {
    const cred = await createUserWithEmailAndPassword(auth, email, p1);
    const uid = cred.user.uid;
    await W.set(`users/${uid}`, {
      name, email, grade: inv.grade, invite: inv.code, ca: 0, suspended: false,
      joinedAt: todayStr(), createdAt: Date.now(), callQuota: DEFAULT_QUOTA[inv.grade] ?? 0,
      expiresAt: inv.expiresAt || ''
    });
    await W.set(`invites/${inv.code}/used`, true);
    await W.set(`invites/${inv.code}/usedBy`, uid);
    await notifyAdmins('Nouvel élève inscrit', `${name} a rejoint l'espace (${GLABEL[inv.grade]})`);
    pendingInvite = null;
    history.replaceState(null, '', location.pathname);
    // Recharge le profil (créé après la connexion automatique)
    await W.update(`users/${uid}`, { lastSeen: Date.now() });
    ME = { ...(await W.get(`users/${uid}`)), id: uid };
    showScreen('app'); initApp();
  } catch (e) { fail(fbError(e)); }
}
function showLoginFromInvite() { pendingInvite = null; history.replaceState(null, '', location.pathname); showScreen('login'); }

// Création d'un compte par un admin / closer sans le déconnecter
async function createAccount(email, pass) {
  const sec = initializeApp(FB_CONFIG, 'create-' + Date.now());
  const a2 = getAuth(sec);
  try {
    const c = await createUserWithEmailAndPassword(a2, email, pass);
    return c.user.uid;
  } finally {
    await signOut(a2).catch(() => {});
    await deleteApp(sec).catch(() => {});
  }
}
async function createStudent({ name, email, pass, grade, ca = 0, joinedAt, notes = '', expiresAt = '' }) {
  const password = pass || randomPass();
  const uid = await createAccount(email, password);
  await W.set(`users/${uid}`, {
    name, email, grade, ca: Number(ca) || 0, joinedAt: joinedAt || todayStr(),
    suspended: false, notes, createdAt: Date.now(), createdBy: ME.id,
    callQuota: DEFAULT_QUOTA[grade] ?? 0, expiresAt
  });
  if (STUDENT_GRADES.includes(grade)) await notify(uid, 'Bienvenue dans l\'accompagnement', 'Ton espace est prêt. Commence par le tutoriel et ajoute tes premières tâches.', 'success');
  return { uid, password };
}
function showCredentials(name, email, password) {
  const msg = `Salut ${name} ! Ton accès à l'espace LenyOFM est prêt\n\nLien : ${SITE_URL}\nEmail : ${email}\nMot de passe : ${password}\n\nTu pourras changer ton mot de passe dans Paramètres.`;
  modal(`<div class="modal-title">Compte créé</div>
    <div class="modal-sub" style="margin-bottom:14px;">Envoie ce message à ${esc(name)} (WhatsApp, Telegram…).</div>
    <textarea class="form-textarea" id="cred-msg" style="min-height:170px;" readonly>${esc(msg)}</textarea>
    <div class="modal-actions" style="display:flex;gap:10px;justify-content:flex-end;">
      <button class="btn btn-ghost" onclick="closeModal()">Fermer</button>
      <button class="btn btn-cyan" onclick="copyText('cred-msg')">Copier le message</button></div>`);
}

// ══════════════ INIT / NAVIGATION ══════════════
function initApp() {
  $('sb-name').textContent = ME.name || ME.email;
  const gp = $('sb-grade');
  gp.textContent = GLABEL[ME.grade] || ME.grade;
  gp.className = `grade-pill grade-${ME.grade}`;
  $('admin-nav').classList.toggle('hidden', !isAdmin());
  $('closer-nav').classList.toggle('hidden', !isStaff());
  // Le closer n'a pas besoin des pages élèves
  const studentPages = ['dashboard', 'wins', 'rediffusions', 'calendar', 'sop', 'looms'];
  document.querySelectorAll('.sidebar-nav .nav-item').forEach(n => {
    if (ME.grade === 'closer' && studentPages.includes(n.dataset.page)) n.style.display = 'none';
    else n.style.display = '';
  });
  document.querySelectorAll('.sidebar-nav > .nav-section').forEach(s => {
    if (ME.grade === 'closer' && ['Général', 'Contenu', 'Ressources'].includes(s.textContent.trim())) s.style.display = 'none';
    else s.style.display = '';
  });
  startListeners();
  const fromHash = location.hash.replace('#', '');
  const start = fromHash && $('p-' + fromHash) && allowedPage(fromHash) ? fromHash
    : ME.grade === 'closer' ? 'closer-dash' : isAdmin() ? 'admin-dash' : 'dashboard';
  nav(start);
  if (!isStaff() && !ME.tourDone) { const who = ME.id; setTimeout(() => { if (ME && ME.id === who && !ME.tourDone) startTour(); }, 900); }
}
function allowedPage(p) {
  if (p.startsWith('admin-')) return isAdmin();
  if (p.startsWith('closer-')) return isStaff();
  return true;
}
function nav(page) {
  if (!allowedPage(page) || !$('p-' + page)) page = 'dashboard';
  PAGE = page;
  document.querySelectorAll('.main > div[id^="p-"]').forEach(d => d.classList.add('hidden'));
  $('p-' + page).classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.page === page));
  if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page);
  document.body.classList.remove('nav-open');
  window.scrollTo(0, 0);
  if (page === 'notifs') markNotifsRead();
  renderAll();
}

function renderAll() {
  if (!ME) return;
  try {
    renderBadges();
    const r = RENDER[PAGE]; if (r) r();
  } catch (e) { console.error('Rendu', PAGE, e); }
  icons();
}

function badge(id, n) { const b = $(id); if (!b) return; b.textContent = n; b.classList.toggle('hidden', !n); }
function renderBadges() {
  const unread = list(S.notifs[ME.id]).filter(n => !n.read).length;
  badge('badge-notif', unread);
  const myReqs = list(S.requests[ME.id]).filter(r => r.status === 'counter').length;
  badge('badge-cal', myReqs);
  if (isAdmin()) badge('badge-req', flat(S.requests).filter(r => r.status === 'pending').length);
  if (isStaff()) badge('badge-pay', overdueList().length);
}

// ══════════════ DASHBOARD ÉLÈVE ══════════════
function upcomingCalls() { const t = todayStr(); return list(S.calls).filter(c => c.date >= t).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)); }
function myRedifs() { return list(S.redifs).filter(r => canAccess(r.access)).sort((a, b) => (b.date || '').localeCompare(a.date || '')); }
function myPriv() { return list(S.priv[ME.id]).sort((a, b) => (b.date || '').localeCompare(a.date || '')); }

function callItem(c, extra = '') {
  const d = parseDay(c.date);
  const link = safeUrl(c.link);
  return `<div class="call-item"><div class="call-date-box"><div class="call-day">${d ? d.getDate() : '?'}</div><div class="call-month">${d ? MONTHS_S[d.getMonth()] : ''}</div></div>
    <div class="call-info"><div class="call-title">${esc(c.title)}</div><div class="call-time">${esc(fmtDate(c.date))} · ${esc(c.time || '')}</div></div>
    ${link ? `<a class="btn btn-ghost btn-sm" href="${link}" target="_blank" rel="noopener">Rejoindre</a>` : ''}${extra}</div>`;
}

// ── Lecteur intégré (YouTube, Loom, Vimeo, Drive, Fathom) ──
function embedUrl(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch (e) { return ''; }
  const h = u.hostname.replace(/^www\./, ''), p = u.pathname;
  let m;
  if (h === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${p.slice(1).split('/')[0]}?rel=0`;
  if (h.endsWith('youtube.com')) {
    const id = u.searchParams.get('v') || ((m = p.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)) && m[1]);
    return id ? `https://www.youtube-nocookie.com/embed/${id}?rel=0` : '';
  }
  if (h.endsWith('loom.com') && (m = p.match(/\/(?:share|embed)\/([\w-]+)/))) return `https://www.loom.com/embed/${m[1]}`;
  if (h === 'vimeo.com' && (m = p.match(/^\/(\d+)(?:\/(\w+))?/))) return `https://player.vimeo.com/video/${m[1]}${m[2] ? '?h=' + m[2] : ''}`;
  if (h === 'player.vimeo.com') return u.href;
  if (h === 'drive.google.com' && (m = p.match(/\/file\/d\/([\w-]+)/))) return `https://drive.google.com/file/d/${m[1]}/preview`;
  if (h === 'drive.google.com' && u.searchParams.get('id')) return `https://drive.google.com/file/d/${u.searchParams.get('id')}/preview`;
  if (h === 'docs.google.com' && (m = p.match(/^\/(document|presentation|spreadsheets)\/d\/([\w-]+)/))) return `https://docs.google.com/${m[1]}/d/${m[2]}/preview`;
  if (h.endsWith('fathom.video') && (m = p.match(/\/(?:share|embed)\/([\w-]+)/))) return `https://fathom.video/embed/${m[1]}`;
  return '';
}
function playVid(el) { openPlayer(el.dataset.url, el.dataset.title, el.dataset.doc === '1'); }
function openPlayer(url, title, doc = false) {
  const link = safeUrl(url); if (!link) return;
  const src = embedUrl(url);
  if (!src) { window.open(String(url).trim(), '_blank', 'noopener'); return; }
  const o = modal(`<div class="modal-title">${esc(title || '')}</div>
    <div class="player ${doc ? 'player-doc' : ''}"><iframe src="${esc(src)}" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
    <a class="player-ext" href="${link}" target="_blank" rel="noopener">Ouvrir dans un nouvel onglet</a>`, { wide: true });
  o.querySelector('.modal').classList.add('modal-player');
}
const vidAttrs = (url, title, doc) => `data-url="${esc(url || '')}" data-title="${esc(title || '')}" data-doc="${doc ? 1 : 0}" onclick="playVid(this)"`;
function videoItem(v, extra = '') {
  const url = safeUrl(v.url);
  return `<div class="video-item" ${url ? vidAttrs(v.url, v.title) : ''} style="cursor:${url ? 'pointer' : 'default'}">
    <div class="video-thumb"><i data-lucide="play"></i></div>
    <div class="video-info"><div class="video-title">${esc(v.title)}</div><div class="video-meta">${esc(fmtDate(v.date))} ${v.note ? '· ' + esc(v.note) : ''} ${v.access ? gradeTag(v.access) : ''}</div></div>${extra}</div>`;
}

function renderDashboard() {
  $('dash-title').textContent = `Bonjour ${ME.name || ''}`;
  const days = ME.joinedAt ? Math.max(0, Math.round((Date.now() - parseDay(ME.joinedAt)) / 86400000)) : 0;
  let desc = `${GLABEL[ME.grade] || ''} · Jour ${days + 1} de ton accompagnement`;
  if (ME.expiresAt) desc += isExpired(ME) ? ' · accompagnement terminé (SOP, rediffusions et calls groupés toujours accessibles)' : ` · accompagnement jusqu'au ${fmtDate(ME.expiresAt)}`;
  $('dash-desc').textContent = desc;
  const calls = upcomingCalls();
  $('s-videos').textContent = myRedifs().length + myPriv().length;
  $('s-calls').textContent = calls.length;
  $('s-looms').textContent = list(S.looms[ME.id]).filter(l => l.status === 'pending').length;
  $('d-nextcall').innerHTML = calls[0] ? callItem(calls[0]) : empty('Aucun call groupé programmé pour le moment', 'calendar');
  const vids = [...myPriv().map(v => ({ ...v, access: '' })), ...myRedifs()].sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, 3);
  $('d-videos').innerHTML = vids.length ? vids.map(v => videoItem(v)).join('') : empty('Les rediffusions arriveront ici', 'play-circle');
  renderTodos();
  renderMetrics();
  const ms = list(S.metrics[ME.id]).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const last = ms[ms.length - 1], prev = ms[ms.length - 2];
  $('hero-ca').textContent = last ? money(last.ca) : money(ME.ca || 0);
  const d = last && prev ? (Number(last.ca) || 0) - (Number(prev.ca) || 0) : null;
  $('hero-delta').innerHTML = d === null ? 'Mets à jour tes chiffres chaque semaine pour suivre ta courbe'
    : `<span style="color:${d >= 0 ? 'var(--green)' : 'var(--red)'}">${d >= 0 ? '+' : '−'}${esc(money(Math.abs(d)))}</span> depuis la dernière mise à jour`;
}

// ── Tâches ──
function selectPrio(p) {
  todoPrio = p;
  ['low', 'med', 'high'].forEach(x => $('prio-' + x)?.classList.toggle('sel-' + x, x === p));
}
function addTodo() {
  const text = val('todo-input'); if (!text) return;
  $('todo-input').value = '';
  safe(() => W.push(`todos/${ME.id}`, { text, prio: todoPrio, done: false, byAdmin: false, createdAt: Date.now() }));
}
function toggleTodo(uid, id) {
  const t = S.todos[uid]?.[id]; if (!t) return;
  safe(async () => {
    await W.update(`todos/${uid}/${id}`, { done: !t.done, doneAt: !t.done ? Date.now() : null });
    if (!t.done && t.byAdmin && uid === ME.id) await notifyAdmins('Tâche terminée', `${ME.name} a terminé : ${t.text}`);
  });
}
function delTodo(uid, id) { safe(() => W.remove(`todos/${uid}/${id}`)); }
function todoHtml(t, uid, canDel = true) {
  const dot = { high: 'todo-dot-high', med: 'todo-dot-med', low: 'todo-dot-low' }[t.prio] || 'todo-dot-low';
  return `<div class="todo-item ${t.done ? 'done' : ''}">
    <div class="todo-check" onclick="toggleTodo('${uid}','${t.id}')" style="cursor:pointer"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"></polyline></svg></div>
    <span class="${dot}" style="width:8px;height:8px;border-radius:50%;flex-shrink:0;display:inline-block;"></span>
    <div class="todo-text" style="flex:1;cursor:pointer" onclick="toggleTodo('${uid}','${t.id}')">${esc(t.text)}</div>
    ${t.byAdmin ? '<span class="todo-tag todo-tag-admin">Leny</span>' : ''}
    ${canDel ? `<button class="todo-del" onclick="delTodo('${uid}','${t.id}')" aria-label="Supprimer"></button>` : ''}</div>`;
}
function sortTodos(arr) { const pr = { high: 0, med: 1, low: 2 }; return arr.sort((a, b) => (a.done - b.done) || ((pr[a.prio] ?? 2) - (pr[b.prio] ?? 2)) || (b.createdAt || 0) - (a.createdAt || 0)); }
function renderTodos() {
  const todos = sortTodos(list(S.todos[ME.id]));
  const done = todos.filter(t => t.done).length;
  $('todo-count').textContent = todos.length ? `${done}/${todos.length}` : '';
  $('todo-progress').style.width = todos.length ? `${Math.round(done / todos.length * 100)}%` : '0%';
  $('todo-list').innerHTML = todos.length ? todos.map(t => todoHtml(t, ME.id, !t.byAdmin || isAdmin())).join('') : empty('Ajoute ta première tâche', 'check-square');
}

// ── Progression business ──
function renderMetrics() {
  const ms = list(S.metrics[ME.id]).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const last = ms[ms.length - 1], prev = ms[ms.length - 2];
  const delta = (k) => { if (!last || !prev) return ''; const d = (Number(last[k]) || 0) - (Number(prev[k]) || 0); return d ? `<span style="color:${d > 0 ? 'var(--green)' : 'var(--red)'};font-size:11px;margin-left:6px;">${d > 0 ? '+' : ''}${k === 'ca' ? money(d) : d}</span>` : ''; };
  const recent = ms.slice(-8);
  const max = Math.max(1, ...recent.map(m => Number(m.ca) || 0));
  const bars = recent.map(m => `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0;">
      <div title="${esc(money(m.ca))}" style="width:100%;max-width:26px;height:${Math.max(3, Math.round((Number(m.ca) || 0) / max * 90))}px;background:linear-gradient(180deg,#e9edf2,rgba(195,202,212,0.25));border-radius:6px 6px 2px 2px;"></div>
      <div style="font-size:9px;color:var(--muted);white-space:nowrap;">${esc(fmtShort(m.date))}</div></div>`).join('');
  $('dash-week-stats').innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:14px;">
      <div><div style="font-size:12px;color:var(--muted);">CA / mois</div><div style="font-size:19px;font-weight:600;letter-spacing:-.4px;">${last ? esc(money(last.ca)) : '—'}${delta('ca')}</div></div>
      <div><div style="font-size:12px;color:var(--muted);">Modèles</div><div style="font-size:19px;font-weight:600;letter-spacing:-.4px;">${last ? esc(last.models ?? 0) : '—'}${delta('models')}</div></div>
      <div><div style="font-size:12px;color:var(--muted);">Chatteurs</div><div style="font-size:19px;font-weight:600;letter-spacing:-.4px;">${last ? esc(last.chatters ?? 0) : '—'}${delta('chatters')}</div></div>
    </div>
    ${recent.length ? `<div style="display:flex;align-items:flex-end;gap:6px;height:112px;margin-bottom:14px;">${bars}</div>` : '<div style="font-size:12px;color:var(--muted);margin-bottom:14px;">Mets à jour tes chiffres chaque semaine pour suivre ta progression.</div>'}
    <button class="btn btn-ghost btn-sm" style="width:100%;" onclick="openMetricModal()">Mettre à jour mes chiffres</button>`;
}
function openMetricModal() {
  const last = list(S.metrics[ME.id]).sort((a, b) => (a.date || '').localeCompare(b.date || '')).pop() || {};
  modal(`<div class="modal-title">Mes chiffres</div><div class="modal-sub" style="margin-bottom:16px;">Une mise à jour par semaine suffit.</div>
    <div class="fg"><label class="form-label">CA mensuel actuel ($)</label><input class="form-input" id="m-ca" type="number" min="0" value="${esc(last.ca ?? '')}"></div>
    <div class="form-row col2"><div class="fg"><label class="form-label">Modèles</label><input class="form-input" id="m-models" type="number" min="0" value="${esc(last.models ?? '')}"></div>
    <div class="fg"><label class="form-label">Chatteurs</label><input class="form-input" id="m-chatters" type="number" min="0" value="${esc(last.chatters ?? '')}"></div></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" onclick="saveMetric()">Enregistrer</button></div>`);
}
async function saveMetric() {
  const ca = Number(val('m-ca')) || 0, models = Number(val('m-models')) || 0, chatters = Number(val('m-chatters')) || 0;
  const date = todayStr();
  // une entrée par jour max : on écrase celle du jour
  const existing = list(S.metrics[ME.id]).find(m => m.date === date);
  const ok = await safe(async () => {
    if (existing) await W.update(`metrics/${ME.id}/${existing.id}`, { ca, models, chatters });
    else await W.push(`metrics/${ME.id}`, { date, ca, models, chatters, createdAt: Date.now() });
    await W.update(`users/${ME.id}`, { ca });
  }, 'Chiffres enregistrés');
  if (ok) closeModal();
}

// ══════════════ CALENDRIER ══════════════
function calMove(d) { calCursor.setMonth(calCursor.getMonth() + d); renderCalendar(); icons(); }
// Calls 1-1 : illimités en Elite, 1 toutes les 3 semaines pour les autres offres
const CALL_GAP_DAYS = 21;
function quotaInfo(uid = ME.id) {
  const u = uid === ME.id ? ME : S.users[uid] || {};
  if (u.grade === 'elite') return { unlimited: true, ok: true, label: 'Illimité (Elite)' };
  const last = list(S.requests[uid]).filter(r => r.status !== 'rejected').map(r => r.createdAt || 0).sort((a, b) => b - a)[0];
  const next = last ? new Date(last + CALL_GAP_DAYS * 86400000) : null;
  const ok = !next || next <= new Date();
  return { unlimited: false, ok, next, label: ok ? '1 call toutes les 3 semaines · disponible' : `Prochain call possible le ${next.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` };
}
function renderCalendar() {
  const y = calCursor.getFullYear(), mo = calCursor.getMonth();
  $('cal-title').textContent = `${MONTHS[mo]} ${y}`;
  $('cal-labels').innerHTML = DAYS.map(d => `<div class="cal-label">${d}</div>`).join('');
  const first = (new Date(y, mo, 1).getDay() + 6) % 7;
  const nDays = new Date(y, mo + 1, 0).getDate();
  const t = todayStr();
  const reqs = isAdmin() ? flat(S.requests) : list(S.requests[ME.id]);
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<div class="cal-cell empty"></div>';
  for (let d = 1; d <= nDays; d++) {
    const ds = ymd(new Date(y, mo, d));
    const evs = list(S.calls).filter(c => c.date === ds).map(c => `<div class="cal-ev ev-official" title="${esc(c.title)}">${esc(c.time || '')} ${esc(c.title)}</div>`);
    reqs.filter(r => (r.status === 'counter' ? r.counterDate : r.date) === ds && r.status !== 'rejected').forEach(r => {
      evs.push(`<div class="cal-ev ev-${r.status === 'counter' ? 'counter' : r.status}">${esc(r.status === 'counter' ? r.counterTime : r.time)} ${isAdmin() ? esc(userName(r.uid)) : '1-1'}</div>`);
    });
    cells += `<div class="cal-cell ${ds === t ? 'today' : ''} ${ds < t ? 'past' : ''}" onclick="calClick('${ds}')"><div class="cal-num">${d}</div>${evs.join('')}</div>`;
  }
  $('cal-cells').innerHTML = cells;
  const calls = upcomingCalls();
  $('cal-official-list').innerHTML = calls.length ? calls.map(c => callItem(c)).join('') : empty('Aucun call groupé programmé', 'calendar');

  const qi = isStaff() ? null : quotaInfo();
  $('cal-quota-badge').textContent = qi ? (isExpired(ME) ? 'Calls 1-1 terminés' : qi.label) : '';
  $('cal-desc').textContent = isStaff() ? 'Consulte le planning des calls' : 'Clique sur un jour pour demander un call 1-1';
  if (isStaff()) { $('cal-reqs').innerHTML = `<div style="font-size:13px;color:var(--muted);">Les demandes des élèves se gèrent dans <a href="#admin-requests" onclick="nav('admin-requests');return false;" style="color:var(--cyan)">Demandes calls</a>.</div>`; return; }
  const mine = list(S.requests[ME.id]).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  $('cal-reqs').innerHTML = mine.length ? mine.map(r => reqItem(r, false)).join('') : empty('Aucune demande — clique sur un jour du calendrier', 'calendar-plus');
}
function tzLine(date, time, tz) {
  // Convertit une heure locale (tz) vers Paris et Dubaï pour l'affichage
  try {
    const [h, m] = String(time || '').split(':').map(Number);
    const d = parseDay(date); if (!d || isNaN(h)) return '';
    const guess = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), h, m || 0);
    const offset = (zone, ts) => { const p = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ts)); const g = k => Number(p.find(x => x.type === k).value); return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')) - ts; };
    const ts = guess - offset(tz || 'Europe/Paris', guess);
    const f = zone => new Intl.DateTimeFormat('fr-FR', { timeZone: zone, hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
    return `Paris ${f('Europe/Paris')} · Dubaï ${f('Asia/Dubai')}`;
  } catch (e) { return ''; }
}
function reqItem(r, adminView) {
  const isCounter = r.status === 'counter';
  let actions = '';
  if (!adminView && isCounter) actions = `<div class="btn-row" style="margin-top:10px;display:flex;gap:8px;"><button class="btn btn-green btn-sm" onclick="answerCounter('${r.id}',true)">Accepter le nouveau créneau</button><button class="btn btn-ghost btn-sm" onclick="answerCounter('${r.id}',false)">Refuser</button></div>`;
  if (!adminView && r.status === 'pending') actions = `<div style="margin-top:10px;"><button class="btn btn-ghost btn-sm" onclick="cancelRequest('${r.id}')">Annuler la demande</button></div>`;
  if (adminView && r.status === 'pending') actions = `<div class="btn-row" style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-green btn-sm" onclick="decideRequest('${r.uid}','${r.id}','approved')">Accepter</button><button class="btn btn-purple btn-sm" onclick="openCounter('${r.uid}','${r.id}')">Proposer un autre créneau</button><button class="btn btn-red btn-sm" onclick="decideRequest('${r.uid}','${r.id}','rejected')">Refuser</button></div>`;
  if (adminView && r.status === 'approved') actions = `<div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap;"><button class="btn btn-ghost btn-sm" onclick="openMeetLink('${r.uid}','${r.id}')">${r.link ? 'Modifier le lien' : 'Ajouter le lien du call'}</button></div>`;
  const link = safeUrl(r.link);
  return `<div class="loom-item"><div class="loom-header" style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;">
      <div><strong>${adminView ? esc(userName(r.uid)) + ' — ' : ''}${esc(fmtDate(r.date))} à ${esc(r.time)}</strong> <span style="font-size:11px;color:var(--muted);">(${esc(TZ[r.tz] || 'France')})</span></div>${pill(r.status)}</div>
    <div style="font-size:11px;color:var(--muted);margin-top:4px;">${esc(tzLine(r.date, r.time, r.tz))}</div>
    ${r.topic ? `<div class="loom-q" style="margin-top:8px;">${esc(r.topic)}</div>` : ''}
    ${isCounter ? `<div class="loom-reply" style="margin-top:8px;">Nouveau créneau proposé : <strong>${esc(fmtDate(r.counterDate))} à ${esc(r.counterTime)}</strong> (heure France)${r.adminNote ? ' — ' + esc(r.adminNote) : ''}</div>` : ''}
    ${r.status === 'rejected' && r.adminNote ? `<div class="loom-reply" style="margin-top:8px;">${esc(r.adminNote)}</div>` : ''}
    ${link ? `<div style="margin-top:8px;"><a class="btn btn-cyan btn-sm" href="${link}" target="_blank" rel="noopener">Rejoindre le call</a></div>` : ''}
    ${actions}</div>`;
}
function calClick(ds) {
  if (isStaff()) return;
  if (ds < todayStr()) return toast('Choisis une date à venir');
  if (isExpired(ME)) return toast('Ton accompagnement est terminé : les calls 1-1 ne sont plus disponibles. Tu gardes l\'accès aux SOP, aux rediffusions et aux calls groupés.', true);
  const qi = quotaInfo();
  if (!qi.ok) return toast(`${qi.label} (offre ${GLABEL[ME.grade].split(' ')[0]} : 1 call toutes les 3 semaines, illimité en Elite)`, true);
  modal(`<div class="modal-title">Demander un call 1-1</div><div class="modal-sub" style="margin-bottom:16px;">${esc(fmtDate(ds))} · ${qi.unlimited ? 'calls illimités avec Elite' : 'ton offre inclut 1 call toutes les 3 semaines'}</div>
    <div class="form-row col2"><div class="fg"><label class="form-label">Heure</label><input class="form-input" id="rq-time" type="time" value="14:00"></div>
    <div class="fg"><label class="form-label">Ton fuseau</label><select class="form-select" id="rq-tz">${Object.entries(TZ).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
    <div id="rq-conv" style="font-size:12px;color:var(--muted);margin:-4px 0 12px;"></div>
    <div class="fg"><label class="form-label">Sujet du call</label><textarea class="form-textarea" id="rq-topic" placeholder="Sur quoi tu veux bosser ?"></textarea></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" id="rq-send">Envoyer la demande</button></div>`);
  const conv = () => { $('rq-conv').textContent = tzLine(ds, $('rq-time').value, $('rq-tz').value); };
  $('rq-time').oninput = conv; $('rq-tz').onchange = conv; conv();
  $('rq-send').onclick = async () => {
    const time = $('rq-time').value; if (!time) return toast('Choisis une heure');
    const ok = await safe(async () => {
      await W.push(`requests/${ME.id}`, { date: ds, time, tz: $('rq-tz').value, topic: val('rq-topic'), status: 'pending', createdAt: Date.now(), createdMonth: todayStr().slice(0, 7) });
      await notifyAdmins('Nouvelle demande de call', `${ME.name} — ${fmtDate(ds)} à ${time}`);
    }, 'Demande envoyée');
    if (ok) closeModal();
  };
}
function cancelRequest(id) { confirmBox('Annuler la demande ?', 'Ta demande de call sera supprimée.', 'Annuler la demande', () => safe(() => W.remove(`requests/${ME.id}/${id}`), 'Demande annulée')); }
function answerCounter(id, accept) {
  const r = S.requests[ME.id]?.[id]; if (!r) return;
  safe(async () => {
    if (accept) await W.update(`requests/${ME.id}/${id}`, { status: 'approved', date: r.counterDate, time: r.counterTime, tz: 'Europe/Paris' });
    else await W.update(`requests/${ME.id}/${id}`, { status: 'rejected', adminNote: 'Créneau refusé par l\'élève' });
    await notifyAdmins(accept ? 'Contre-proposition acceptée' : 'Contre-proposition refusée', `${ME.name} — ${fmtDate(r.counterDate)} à ${r.counterTime}`);
  }, accept ? 'Call confirmé' : 'Réponse envoyée');
}

// ══════════════ REDIFFUSIONS ══════════════
function renderRedifs() {
  const priv = myPriv();
  $('redif-private-card').classList.toggle('hidden', !priv.length && !isStaff());
  $('redif-private-list').innerHTML = isStaff() && !priv.length
    ? '<div style="font-size:13px;color:var(--muted);">Les redifs privées s\'ajoutent dans « Ajouter contenu ». Chaque élève ne voit que les siennes.</div>'
    : priv.map(v => videoItem(v)).join('');
  const all = list(S.redifs).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  $('redif-groupe-list').innerHTML = all.length ? all.map(v => canAccess(v.access) ? videoItem(v)
    : `<div class="video-item" style="opacity:0.5;"><div class="video-thumb"><i data-lucide="lock"></i></div><div class="video-info"><div class="video-title">${esc(v.title)}</div><div class="video-meta">${gradeTag(v.access)} · réservé à une offre supérieure</div></div></div>`).join('')
    : empty('Aucune rediffusion pour le moment', 'play-circle');
}

// ══════════════ SOP ══════════════
function sopOpen(id) {
  const s = S.sop[id]; if (!s || !canAccess(s.access)) return;
  if (s.type === 'text') {
    modal(`<div class="modal-title">${esc(s.title)}</div><div class="modal-sub" style="margin-bottom:14px;">${esc(s.cat || '')}</div><div style="white-space:pre-wrap;line-height:1.7;font-size:14px;">${esc(s.text)}</div>`, { wide: true });
  } else {
    openPlayer(s.url, s.title, s.type === 'pdf');
  }
}
function renderSop() {
  const sops = list(S.sop).sort((a, b) => (a.title || '').localeCompare(b.title || ''));
  if (!sops.length) { $('sop-cats').innerHTML = empty('Les SOP arrivent bientôt', 'book-open'); return; }
  const cats = {};
  sops.forEach(s => { (cats[s.cat || 'Général'] ||= []).push(s); });
  $('sop-cats').innerHTML = Object.entries(cats).sort().map(([c, items]) => `<div class="card"><div class="card-title">${esc(c)}</div>
    ${items.map(s => {
      const ok = canAccess(s.access);
      const ic = s.type === 'loom' ? 'video' : s.type === 'pdf' ? 'file-text' : 'align-left';
      return `<div class="video-item" style="${ok ? 'cursor:pointer' : 'opacity:0.5'}" ${ok ? `onclick="sopOpen('${s.id}')"` : ''}><div class="video-thumb"><i data-lucide="${ok ? ic : 'lock'}"></i></div>
        <div class="video-info"><div class="video-title">${esc(s.title)}</div><div class="video-meta">${s.type === 'loom' ? 'Vidéo' : s.type === 'pdf' ? 'PDF' : 'Texte'} ${gradeTag(s.access)}</div></div></div>`;
    }).join('')}</div>`).join('');
}
function toggleSopFields() {
  const t = $('sop-type').value;
  $('sop-field-loom').classList.toggle('hidden', t !== 'loom');
  $('sop-field-pdf').classList.toggle('hidden', t !== 'pdf');
  $('sop-field-text').classList.toggle('hidden', t !== 'text');
}
async function addSOP() {
  const type = $('sop-type').value;
  const s = { title: val('sop-title'), cat: val('sop-cat') || 'Général', type, access: $('sop-access').value, createdAt: Date.now() };
  if (type === 'loom') s.url = val('sop-url'); if (type === 'pdf') s.url = val('sop-pdf'); if (type === 'text') s.text = $('sop-text').value.trim();
  if (!s.title) return toast('Ajoute un titre', true);
  if (type !== 'text' && !/^https?:\/\//.test(s.url || '')) return toast('Colle un lien valide (https://…)', true);
  if (type === 'text' && !s.text) return toast('Écris le contenu', true);
  const ok = await safe(() => W.push('sop', s), 'SOP publiée');
  if (ok) ['sop-title', 'sop-url', 'sop-pdf', 'sop-text'].forEach(i => { $(i).value = ''; });
}
function renderAdminSop() {
  const sops = list(S.sop).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  $('sop-admin-list').innerHTML = sops.length ? sops.map(s => `<div class="video-item"><div class="video-thumb"><i data-lucide="${s.type === 'loom' ? 'video' : s.type === 'pdf' ? 'file-text' : 'align-left'}"></i></div>
    <div class="video-info"><div class="video-title">${esc(s.title)}</div><div class="video-meta">${esc(s.cat)} ${gradeTag(s.access)}</div></div>
    <button class="btn btn-red btn-sm" onclick="event.stopPropagation();delItem('sop/${s.id}','cette SOP')">Supprimer</button></div>`).join('') : empty('Aucune SOP publiée', 'book-open');
}
function delItem(path, label) { confirmBox('Supprimer ?', `Supprimer ${label} définitivement ?`, 'Supprimer', () => safe(() => W.remove(path), 'Supprimé')); }

// ══════════════ LOOMS ══════════════
function renderLooms() {
  const allowed = level(ME.grade) >= 2;
  $('loom-form-card').classList.toggle('hidden', !allowed || isStaff() || isExpired(ME));
  const mine = list(S.looms[ME.id]).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!allowed) { $('looms-list').innerHTML = lockBox('Demandes Loom réservées aux offres Pro et Elite', 'Pose tes questions pendant les calls groupés.'); return; }
  if (isStaff()) { $('looms-list').innerHTML = '<div style="font-size:13px;color:var(--muted);">Les demandes des élèves se gèrent dans « Répondre looms ».</div>'; return; }
  $('looms-list').innerHTML = mine.length ? mine.map(l => `<div class="loom-item"><div class="loom-header" style="display:flex;justify-content:space-between;align-items:center;gap:8px;"><span style="font-size:11px;color:var(--muted);">${esc(fmtAgo(l.createdAt))}</span>${pill(l.status)}</div>
    <div class="loom-q" style="margin-top:8px;">${esc(l.question)}</div>
    ${l.status === 'done' && safeUrl(l.loomUrl) ? `<div class="loom-reply" style="margin-top:10px;"> <span role="button" style="cursor:pointer;text-decoration:underline;text-underline-offset:3px;" ${vidAttrs(l.loomUrl, 'Réponse de Leny')}>Voir la réponse vidéo</span>${l.note ? ' — ' + esc(l.note) : ''}</div>` : ''}</div>`).join('')
    : empty('Aucune demande pour le moment', 'video');
}
async function submitLoom() {
  const q = $('loom-q').value.trim(); if (!q) return toast('Écris ta question', true);
  if (isExpired(ME)) return toast('Ton accompagnement est terminé : les demandes Loom ne sont plus disponibles.', true);
  const ok = await safe(async () => {
    await W.push(`looms/${ME.id}`, { question: q, status: 'pending', createdAt: Date.now() });
    await notifyAdmins('Nouvelle demande Loom', `${ME.name} : ${q.slice(0, 80)}`);
  }, 'Demande envoyée — Leny te répond en vidéo');
  if (ok) $('loom-q').value = '';
}
function renderAdminLooms() {
  const all = flat(S.looms).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || (b.createdAt || 0) - (a.createdAt || 0));
  $('admin-looms-list').innerHTML = all.length ? all.map(l => `<div class="loom-item"><div class="loom-header" style="display:flex;justify-content:space-between;align-items:center;gap:8px;"><strong>${esc(userName(l.uid))}</strong><span style="display:flex;gap:8px;align-items:center;"><span style="font-size:11px;color:var(--muted);">${esc(fmtAgo(l.createdAt))}</span>${pill(l.status)}</span></div>
    <div class="loom-q" style="margin-top:8px;">${esc(l.question)}</div>
    ${l.status === 'pending' ? `<div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap;"><input class="form-input" id="lr-${l.id}" placeholder="Lien Loom de ta réponse" style="flex:1;min-width:200px;margin-bottom:0;"><button class="btn btn-cyan btn-sm" onclick="replyLoom('${l.uid}','${l.id}')">Répondre </button></div>`
      : `<div class="loom-reply" style="margin-top:10px;"> <a href="${safeUrl(l.loomUrl)}" target="_blank" rel="noopener">Réponse envoyée</a> <button class="btn btn-ghost btn-sm" style="margin-left:8px;" onclick="delItem('looms/${l.uid}/${l.id}','cette demande')">Supprimer</button></div>`}</div>`).join('')
    : empty('Aucune demande Loom', 'mail');
}
async function replyLoom(uid, id) {
  const url = val('lr-' + id);
  if (!/^https?:\/\//.test(url)) return toast('Colle le lien Loom (https://…)', true);
  await safe(async () => {
    await W.update(`looms/${uid}/${id}`, { status: 'done', loomUrl: url, answeredAt: Date.now() });
    await notify(uid, 'Ta réponse Loom est prête', 'Leny a répondu à ta question en vidéo.', 'success');
  }, 'Réponse envoyée');
}

// ══════════════ NOTIFICATIONS ══════════════
function renderNotifs() {
  const ns = list(S.notifs[ME.id]).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  $('notifs-list').innerHTML = (ns.length ? `<div style="display:flex;justify-content:flex-end;margin-bottom:12px;"><button class="btn btn-ghost btn-sm" onclick="clearNotifs()">Tout effacer</button></div>` : '') +
    (ns.length ? ns.map(n => `<div class="notif-item ${n.read ? '' : 'unread'}"><div class="notif-title-text">${esc(n.title)}</div><div class="notif-body">${esc(n.body)}</div><div class="notif-time">${esc(fmtAgo(n.createdAt))}</div></div>`).join('') : empty('Aucune notification', 'bell'));
}
function markNotifsRead() {
  const ns = S.notifs[ME?.id] || {};
  const upd = {}; Object.entries(ns).forEach(([id, n]) => { if (!n.read) upd[`${id}/read`] = true; });
  if (Object.keys(upd).length) W.update(`notifications/${ME.id}`, upd).catch(() => {});
}
function clearNotifs() { confirmBox('Effacer les notifications ?', 'Toutes tes notifications seront supprimées.', 'Effacer', () => safe(() => W.remove(`notifications/${ME.id}`))); }

// ══════════════ PARAMÈTRES ══════════════
async function reauth(pass) {
  const cred = EmailAuthProvider.credential(auth.currentUser.email, pass);
  await reauthenticateWithCredential(auth.currentUser, cred);
}
async function changeEmail() {
  const email = val('s-new-email'), pass = $('s-email-pass').value, msg = $('s-email-msg');
  msg.style.color = 'var(--red)';
  if (!email || !pass) { msg.textContent = 'Remplis les deux champs'; return; }
  try {
    await reauth(pass);
    await verifyBeforeUpdateEmail(auth.currentUser, email);
    msg.style.color = 'var(--green)';
    msg.textContent = ` Clique sur le lien envoyé à ${email} pour valider le changement`;
    $('s-email-pass').value = '';
  } catch (e) { msg.textContent = fbError(e); }
}
async function changePassword() {
  const cur = $('pwd-current').value, n1 = $('pwd-new').value, n2 = $('pwd-confirm').value;
  const er = $('pwd-error'), ok = $('pwd-success');
  er.classList.add('hidden'); ok.classList.add('hidden');
  const fail = t => { er.textContent = t; er.classList.remove('hidden'); };
  if (!cur || !n1) return fail('Remplis tous les champs');
  if (n1.length < 6) return fail('6 caractères minimum');
  if (n1 !== n2) return fail('Les mots de passe ne correspondent pas');
  try {
    await reauth(cur); await updatePassword(auth.currentUser, n1);
    ['pwd-current', 'pwd-new', 'pwd-confirm'].forEach(i => { $(i).value = ''; });
    ok.textContent = ' Mot de passe mis à jour'; ok.classList.remove('hidden');
  } catch (e) { fail(fbError(e)); }
}
function renderSettings() {
  const row = (k, v) => `<div style="display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid var(--border);font-size:13.5px;"><span style="color:var(--muted);">${k}</span><span style="text-align:right;">${v}</span></div>`;
  $('settings-account-info').innerHTML = row('Prénom', esc(ME.name)) + row('Email', esc(ME.email)) + row('Offre', `<span class="grade-pill grade-${esc(ME.grade)}">${esc(GLABEL[ME.grade])}</span>`) +
    row('Membre depuis', esc(fmtDate(ME.joinedAt))) + (ME.expiresAt ? row('Fin de l\'accompagnement', esc(fmtDate(ME.expiresAt))) : '') +
    (!isStaff() ? `<div style="margin-top:14px;"><button class="btn btn-ghost btn-sm" onclick="startTour()">Revoir le tutoriel</button></div>` : '');
}

// ══════════════ ADMIN : DASHBOARD ══════════════
function renderAdminDash() {
  $('admin-dash-date').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const st = students();
  const active = st.filter(u => !u.suspended && !isExpired(u));
  const pays = paymentRows();
  const cashed = pays.reduce((s, p) => s + p.paid, 0);
  const pendingLooms = flat(S.looms).filter(l => l.status === 'pending');
  const pendingReqs = flat(S.requests).filter(r => r.status === 'pending');
  const kpi = (n, l, c = 'var(--cyan)') => `<div class="stat-card"><div class="stat-num" style="color:${c}">${n}</div><div class="stat-label">${l}</div></div>`;
  $('admin-kpi-row').innerHTML = kpi(active.length, 'Élèves actifs') + kpi(esc(money(cashed)), 'Encaissé', 'var(--green)') +
    kpi(esc(money(pays.reduce((s, p) => s + p.left, 0))), 'Reste à encaisser', 'var(--gold)') + kpi(pendingLooms.length + pendingReqs.length, 'Actions en attente', 'var(--purple)');
  $('admin-ca-grades').innerHTML = STUDENT_GRADES.map(g => {
    const us = st.filter(u => u.grade === g); const avg = us.length ? us.reduce((s, u) => s + (Number(u.ca) || 0), 0) / us.length : 0;
    const max = Math.max(1, ...STUDENT_GRADES.map(x => { const a = st.filter(u => u.grade === x); return a.length ? a.reduce((s, u) => s + (Number(u.ca) || 0), 0) / a.length : 0; }));
    return `<div style="margin-bottom:14px;"><div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:6px;"><span>${esc(GLABEL[g])} <span style="color:var(--muted);">(${us.length})</span></span><strong>${esc(money(avg))}</strong></div>
      <div class="todo-progress-wrap"><div class="todo-progress-bar" style="width:${Math.round(avg / max * 100)}%"></div></div></div>`;
  }).join('');
  badge('admin-loom-count', pendingLooms.length);
  $('admin-pending-looms').innerHTML = pendingLooms.length ? pendingLooms.slice(0, 4).map(l => `<div class="notif-item" style="cursor:pointer" onclick="nav('admin-looms')"><div class="notif-title-text">${esc(userName(l.uid))}</div><div class="notif-body">${esc(String(l.question).slice(0, 110))}</div><div class="notif-time">${esc(fmtAgo(l.createdAt))}</div></div>`).join('') : empty('Rien en attente', 'check');
  badge('admin-req-count', pendingReqs.length);
  $('admin-pending-reqs').innerHTML = pendingReqs.length ? pendingReqs.slice(0, 4).map(r => `<div class="notif-item" style="cursor:pointer" onclick="nav('admin-requests')"><div class="notif-title-text">${esc(userName(r.uid))}</div><div class="notif-body">${esc(fmtDate(r.date))} à ${esc(r.time)} · ${esc(tzLine(r.date, r.time, r.tz))}</div></div>`).join('') : empty('Aucune demande', 'calendar');
  const recent = st.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 5);
  const inactive = st.filter(u => !u.suspended && !isExpired(u) && (daysInactive(u) ?? 99) >= 7);
  const inactHtml = inactive.length ? `<div style="margin-bottom:12px;padding:10px 12px;border-radius:12px;background:rgba(255,68,85,0.08);border:1px solid rgba(255,68,85,0.2);font-size:13px;"><strong style="color:var(--red);">${inactive.length} élève(s) inactif(s) depuis 7 j+</strong><br>${inactive.map(u => esc(u.name)).join(', ')}</div>` : '';
  $('admin-recent-users').innerHTML = inactHtml + (recent.length ? recent.map(u => `<div style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--border);font-size:13.5px;"><span>${esc(u.name)}</span><span class="grade-pill grade-${esc(u.grade)}">${esc(GLABEL[u.grade])}</span></div>`).join('') : empty('Aucun élève — crée le premier dans « Élèves »', 'user-plus'));
  const top = students().sort((a, b) => (Number(b.ca) || 0) - (Number(a.ca) || 0)).slice(0, 10);
  $('admin-top-ca').innerHTML = top.length ? `<div class="scroll-x"><table class="tbl"><thead><tr><th>#</th><th>Élève</th><th>Offre</th><th style="text-align:right">CA / mois</th></tr></thead><tbody>${top.map((u, i) => `<tr><td>${i + 1}</td><td>${esc(u.name)}</td><td>${esc(GLABEL[u.grade])}</td><td style="text-align:right;white-space:nowrap;"><strong>${esc(money(u.ca))}</strong></td></tr>`).join('')}</tbody></table></div>` : empty('Pas encore de données', 'trophy');
}

// ══════════════ ADMIN : PANNEAU ══════════════
function daysInactive(u) { return u.lastSeen ? Math.floor((Date.now() - u.lastSeen) / 86400000) : null; }
function lastSeenLine(u) {
  const d = daysInactive(u);
  if (d === null) return '<div style="font-size:12px;color:var(--gold);margin-top:4px;">Jamais connecté</div>';
  return `<div style="font-size:12px;margin-top:4px;color:${d >= 7 ? 'var(--red)' : 'var(--muted)'};">${d >= 7 ? ' ' : ''}Dernière connexion : ${esc(fmtAgo(u.lastSeen))}</div>`;
}
function studentStatus(u) { return u.suspended ? 'suspended' : isExpired(u) ? 'expired' : 'active'; }
function filterPanel() { renderAdminPanel(); }
function renderAdminPanel() {
  const q = val('panel-search').toLowerCase(), g = $('panel-grade-filter').value, s = $('panel-status-filter').value;
  const us = students().filter(u => (!q || (u.name + ' ' + u.email).toLowerCase().includes(q)) && (g === 'all' || u.grade === g) && (s === 'all' || studentStatus(u) === s))
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  $('panel-list').innerHTML = us.length ? us.map(u => {
    const todos = list(S.todos[u.id]); const done = todos.filter(t => t.done).length;
    const p = paymentRows().find(x => x.uid === u.id);
    const st = studentStatus(u);
    return `<div class="card" style="margin-bottom:14px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px;">
        <div><div style="font-size:17px;font-weight:700;">${esc(u.name)}</div><div style="font-size:12px;color:var(--muted);">${esc(u.email)}</div>${lastSeenLine(u)}</div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;"><span class="grade-pill grade-${esc(u.grade)}">${esc(GLABEL[u.grade])}</span>${st === 'suspended' ? pill('rejected').replace('Refusé', 'Suspendu') : st === 'expired' ? pill('pending').replace('En attente', 'Terminé') : pill('approved').replace('Accepté', 'Actif')}</div></div>
      <div class="form-row col3">
        <div class="fg"><label class="form-label">Offre</label><select class="form-select" onchange="updUser('${u.id}',{grade:this.value})">${STUDENT_GRADES.map(x => `<option value="${x}" ${x === u.grade ? 'selected' : ''}>${GLABEL[x]}</option>`).join('')}</select></div>
        <div class="fg"><label class="form-label">CA / mois ($)</label><input class="form-input" type="number" value="${esc(u.ca || 0)}" onchange="updUser('${u.id}',{ca:Number(this.value)||0})"></div>
        <div class="fg"><label class="form-label">Fin de l'accompagnement</label><input class="form-input" type="date" autocomplete="off" value="${esc(u.expiresAt || '')}" onchange="updUser('${u.id}',{expiresAt:this.value})"></div>
      </div>
      <div class="form-row col3">
        <div class="fg"><label class="form-label">Calls 1-1</label><div style="padding:11px 0;font-size:13.5px;">${esc(quotaInfo(u.id).label)}</div></div>
        <div class="fg"><label class="form-label">Tâches</label><div style="padding:11px 0;font-size:13.5px;">${done}/${todos.length} terminées</div></div>
        <div class="fg"><label class="form-label">Paiement</label><div style="padding:11px 0;font-size:13.5px;">${p ? `${esc(money(p.paid))} / ${esc(money(p.total))}` : '—'}</div></div>
      </div>
      <div class="fg"><label class="form-label">Notes privées</label><input class="form-input" value="${esc(u.notes || '')}" placeholder="Visible uniquement par l'équipe" onchange="updUser('${u.id}',{notes:this.value})"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-cyan btn-sm" onclick="editStudent('${u.id}')">Modifier les infos</button>
        <button class="btn btn-ghost btn-sm" onclick="openAssignTodo('${u.id}')">+ Assigner une tâche</button>
        <button class="btn btn-ghost btn-sm" onclick="openNotifyUser('${u.id}')">Envoyer une notification</button>
        <button class="btn btn-ghost btn-sm" onclick="resetUserPass('${u.id}')">Email nouveau mot de passe</button>
        <button class="btn ${u.suspended ? 'btn-green' : 'btn-purple'} btn-sm" onclick="updUser('${u.id}',{suspended:${!u.suspended}})">${u.suspended ? 'Réactiver' : 'Suspendre'}</button>
        <button class="btn btn-red btn-sm" onclick="deleteStudent('${u.id}')">Supprimer</button>
      </div></div>`;
  }).join('') : empty(students().length ? 'Aucun élève ne correspond' : 'Aucun élève pour le moment — clique sur « Créer un élève »', 'users');
}
function editStudent(uid) {
  const u = S.users[uid]; if (!u) return;
  const grades = u.grade === 'closer' ? ['closer'] : STUDENT_GRADES;
  modal(`<div class="modal-title">Modifier ${esc(u.name || 'l\'élève')}</div><div class="modal-sub" style="margin-bottom:16px;">${esc(u.email || '')}</div>
    <div class="form-row col2">
      <div class="fg"><label class="form-label">Prénom / nom</label><input class="form-input" id="es-name" maxlength="60" value="${esc(u.name || '')}"></div>
      <div class="fg"><label class="form-label">Offre</label><select class="form-select" id="es-grade">${grades.map(x => `<option value="${x}" ${x === u.grade ? 'selected' : ''}>${esc(GLABEL[x])}</option>`).join('')}</select></div>
    </div>
    <div class="form-row col2">
      <div class="fg"><label class="form-label">Date d'arrivée</label><input class="form-input" type="date" autocomplete="off" id="es-joined" value="${esc(u.joinedAt || '')}"></div>
      <div class="fg"><label class="form-label">CA / mois ($)</label><input class="form-input" type="number" min="0" id="es-ca" value="${esc(u.ca || 0)}"></div>
    </div>
    <div class="fg"><label class="form-label">Fin de l'accompagnement</label>
      <input class="form-input" type="date" autocomplete="off" id="es-exp" value="${esc(u.expiresAt || '')}">
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px;font-size:13px;color:var(--muted);cursor:pointer;"><input type="checkbox" id="es-noexp" ${u.expiresAt ? '' : 'checked'}> Pas de date de fin (accès illimité)</label></div>
    <div class="fg"><label class="form-label">Notes privées</label><textarea class="form-textarea" id="es-notes" placeholder="Visible uniquement par l'équipe">${esc(u.notes || '')}</textarea></div>
    <div class="modal-sub" style="margin-bottom:14px;">L'email de connexion ne peut pas être changé ici : en cas de changement, crée un nouveau compte.</div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" id="es-ok">Enregistrer</button></div>`);
  const exp = $('es-exp'), no = $('es-noexp');
  const sync = () => { exp.style.opacity = no.checked ? .5 : 1; };
  no.onchange = () => { if (no.checked) exp.value = ''; sync(); };
  exp.oninput = exp.onchange = () => { if (exp.value) { no.checked = false; sync(); } };
  sync();
  $('es-ok').onclick = async () => {
    const name = $('es-name').value.trim();
    if (!name) return toast('Le nom est obligatoire', true);
    const data = { name, grade: $('es-grade').value, joinedAt: $('es-joined').value || u.joinedAt || todayStr(), ca: Number($('es-ca').value) || 0, expiresAt: no.checked ? '' : exp.value, notes: $('es-notes').value.trim().slice(0, 2000) };
    if (!no.checked && !data.expiresAt) return toast('Choisis une date de fin, ou coche « Pas de date de fin »', true);
    if (await safe(() => W.update(`users/${uid}`, data), 'Infos enregistrées')) closeModal();
  };
}
function updUser(uid, data) { safe(() => W.update(`users/${uid}`, data), 'Enregistré'); }
function resetUserPass(uid) {
  const u = S.users[uid]; if (!u) return;
  confirmBox('Envoyer un email ?', `${u.name} va recevoir un email pour choisir un nouveau mot de passe (${u.email}).`, 'Envoyer', () => safe(() => sendPasswordResetEmail(auth, u.email), 'Email envoyé'), false);
}
function deleteStudent(uid) {
  const u = S.users[uid]; if (!u) return;
  confirmBox(`Supprimer ${u.name} ?`, 'Son profil, ses tâches, ses chiffres, ses demandes et ses paiements seront effacés et il ne pourra plus se connecter. Action irréversible.', 'Supprimer définitivement', () => safe(async () => {
    const upd = {}; ['users', 'todos', 'metrics', 'looms', 'requests', 'payments', 'privateRedifs', 'notifications'].forEach(p => { upd[`${p}/${uid}`] = null; });
    await update(ref(db), upd);
  }, 'Élève supprimé'));
}
function openAssignTodo(uid) {
  modal(`<div class="modal-title">Assigner une tâche</div><div class="modal-sub" style="margin-bottom:16px;">à ${esc(userName(uid))}</div>
    <div class="fg"><label class="form-label">Tâche</label><input class="form-input" id="at-text" placeholder="ex : Recruter 2 chatteurs"></div>
    <div class="fg"><label class="form-label">Priorité</label><select class="form-select" id="at-prio"><option value="low"> Simple</option><option value="med"> Important</option><option value="high"> Urgent</option></select></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" id="at-ok">Assigner</button></div>`);
  $('at-text').focus();
  $('at-ok').onclick = async () => {
    const text = val('at-text'); if (!text) return toast('Écris la tâche', true);
    const ok = await safe(async () => {
      await W.push(`todos/${uid}`, { text, prio: $('at-prio').value, done: false, byAdmin: true, createdAt: Date.now() });
      await notify(uid, 'Nouvelle tâche de Leny', text, 'todo');
    }, 'Tâche assignée');
    if (ok) closeModal();
  };
}
function openNotifyUser(uid) {
  modal(`<div class="modal-title">Notification</div><div class="modal-sub" style="margin-bottom:16px;">à ${uid === '*' ? 'tous les élèves' : esc(userName(uid))}</div>
    <div class="fg"><label class="form-label">Titre</label><input class="form-input" id="nu-title"></div>
    <div class="fg"><label class="form-label">Message</label><textarea class="form-textarea" id="nu-body"></textarea></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" id="nu-ok">Envoyer</button></div>`);
  $('nu-ok').onclick = async () => {
    const t = val('nu-title'), b = val('nu-body'); if (!t) return toast('Ajoute un titre', true);
    const targets = uid === '*' ? students().filter(u => !u.suspended).map(u => u.id) : [uid];
    await Promise.all(targets.map(x => notify(x, t, b, 'admin-msg')));
    toast(`Envoyé à ${targets.length} élève(s)`); closeModal();
  };
}
function openCreateUserModal() {
  modal(`<div class="modal-title">Ajouter un élève</div><div class="modal-sub" style="margin-bottom:16px;">Crée son compte directement, ou génère un lien d'invitation qu'il remplit lui-même.</div>
    <div class="form-row col2"><div class="fg"><label class="form-label">Prénom</label><input class="form-input" id="cu-name"></div>
    <div class="fg"><label class="form-label">Email</label><input class="form-input" id="cu-email" type="email"></div></div>
    <div class="form-row col2"><div class="fg"><label class="form-label">Offre</label><select class="form-select" id="cu-grade">${STUDENT_GRADES.map(g => `<option value="${g}">${GLABEL[g]}</option>`).join('')}</select></div>
    <div class="fg"><label class="form-label">Mot de passe (vide = généré)</label><input class="form-input" id="cu-pass" placeholder="auto"></div></div>
    <div class="fg"><label class="form-label">Fin de l'accompagnement (optionnel)</label><input class="form-input" id="cu-exp" type="date" autocomplete="off" min="${todayStr()}"></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap;">
      <button class="btn btn-ghost" id="cu-invite">Générer un lien d'invitation</button>
      <button class="btn btn-cyan" id="cu-ok">Créer le compte</button></div>`);
  $('cu-ok').onclick = async () => {
    const name = val('cu-name'), email = val('cu-email'), pass = val('cu-pass');
    if (!name || !email) return toast('Prénom et email obligatoires', true);
    if (pass && pass.length < 6) return toast('Mot de passe : 6 caractères minimum', true);
    if ($('cu-exp').value && $('cu-exp').value < todayStr()) return toast('La date de fin d\'accompagnement est déjà passée', true);
    $('cu-ok').disabled = true; $('cu-ok').textContent = 'Création…';
    try {
      const r = await createStudent({ name, email, pass, grade: $('cu-grade').value, expiresAt: $('cu-exp').value });
      showCredentials(name, email, r.password);
    } catch (e) { toast(fbError(e), true); $('cu-ok').disabled = false; $('cu-ok').textContent = 'Créer le compte'; }
  };
  $('cu-invite').onclick = () => createInvite($('cu-grade').value, val('cu-name'), val('cu-email'), $('cu-exp').value);
}
async function createInvite(grade, name = '', email = '', expiresAt = '') {
  const code = randomCode();
  const ok = await safe(() => W.set(`invites/${code}`, { grade, name, email, expiresAt, createdAt: Date.now(), createdBy: ME.id, used: false }));
  if (!ok) return;
  const link = `${SITE_URL}#invite-${code}`;
  modal(`<div class="modal-title">Lien d'invitation</div><div class="modal-sub" style="margin-bottom:14px;">${esc(GLABEL[grade])} · valable pour une seule inscription</div>
    <input class="form-input" id="inv-link" value="${esc(link)}" readonly>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Fermer</button><button class="btn btn-cyan" onclick="copyText('inv-link')">Copier le lien</button></div>`);
}

// ══════════════ ADMIN : ÉLÈVES ══════════════
async function addEleve() {
  const name = val('n-name'), email = val('n-email'), pass = val('n-pass');
  if (!name || !email) return toast('Prénom et email obligatoires', true);
  if (pass && pass.length < 6) return toast('Mot de passe : 6 caractères minimum', true);
  try {
    if ($('n-grade').value === 'closer' && !isAdmin()) return toast('Seul un admin peut créer un closer', true);
    const r = await createStudent({ name, email, pass, grade: $('n-grade').value, ca: val('n-revenue'), joinedAt: $('n-joined').value });
    ['n-name', 'n-email', 'n-pass', 'n-revenue', 'n-joined'].forEach(i => { $(i).value = ''; });
    showCredentials(name, email, r.password);
  } catch (e) { toast(fbError(e), true); }
}
function renderAdminEleves() {
  const st = students().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const team = list(S.users).filter(u => u.grade === 'closer').sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const teamCard = `<div class="card"><div class="card-title">Équipe sales (closers)</div>${team.length ? team.map(u => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--border);font-size:13px;flex-wrap:wrap;">
      <div><strong>${esc(u.name)}</strong> <span style="color:var(--muted);">${esc(u.email || '')}</span>${u.suspended ? ' <span class="status-pill sp-rejected">Accès retiré</span>' : ''}</div>
      <span style="display:flex;gap:6px;"><button class="btn btn-ghost btn-sm" onclick="editStudent('${u.id}')">Modifier</button><button class="btn ${u.suspended ? 'btn-green' : 'btn-ghost'} btn-sm" onclick="updUser('${u.id}',{suspended:${!u.suspended}})">${u.suspended ? 'Redonner l\'accès' : 'Retirer l\'accès'}</button></span></div>`).join('')
    : '<div style="font-size:13px;color:var(--muted);">Aucun closer. Crée un compte avec le grade « Closer / équipe sales » ci-dessus : il verra les ventes, l\'onboarding et les paiements, sans les contenus élèves.</div>'}</div>`;
  const invites = list(S.invites).filter(i => !i.used).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  $('eleves-container').innerHTML = teamCard + `
    <div class="card"><div class="card-title" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;"><span> Liens d'invitation</span>
      <span style="display:flex;gap:6px;flex-wrap:wrap;">${STUDENT_GRADES.map(g => `<button class="btn btn-ghost btn-sm" onclick="createInvite('${g}')">+ ${esc(GLABEL[g].split(' ')[0])}</button>`).join('')}</span></div>
      ${invites.length ? invites.map(i => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--border);font-size:13px;flex-wrap:wrap;">
        <span><span class="grade-pill grade-${esc(i.grade)}">${esc(GLABEL[i.grade])}</span> ${esc(i.name || '')} <span style="color:var(--muted);font-size:11px;">${esc(fmtAgo(i.createdAt))}</span></span>
        <span style="display:flex;gap:6px;"><input id="il-${i.id}" value="${esc(SITE_URL + '#invite-' + i.id)}" readonly style="position:absolute;left:-9999px;"><button class="btn btn-ghost btn-sm" onclick="copyText('il-${i.id}')">Copier</button><button class="btn btn-red btn-sm" onclick="delItem('invites/${i.id}','ce lien')"></button></span></div>`).join('')
        : '<div style="font-size:13px;color:var(--muted);">Génère un lien et envoie-le à un nouvel élève : il crée son compte lui-même.</div>'}</div>
    <div class="card"><div class="card-title" style="display:flex;justify-content:space-between;align-items:center;"><span> Élèves (${st.length})</span><button class="btn btn-ghost btn-sm" onclick="openNotifyUser('*')">Notifier tout le monde</button></div>
      ${st.length ? `<div class="scroll-x"><table class="tbl stack"><thead><tr><th>Élève</th><th>Offre</th><th>Arrivée</th><th style="text-align:right">CA</th><th>Statut</th><th></th></tr></thead><tbody>
        ${st.map(u => `<tr><td><strong>${esc(u.name)}</strong><br><span style="font-size:11px;color:var(--muted);">${esc(u.email)}</span></td><td>${esc(GLABEL[u.grade])}</td><td style="white-space:nowrap;">${esc(fmtShort(u.joinedAt))}</td><td style="text-align:right;white-space:nowrap;">${esc(money(u.ca))}</td><td>${{ active: 'Actif', suspended: 'Suspendu', expired: 'Terminé' }[studentStatus(u)]}${u.expiresAt ? `<br><span style="font-size:11px;color:var(--muted);">fin ${esc(fmtShort(u.expiresAt))}</span>` : ''}</td><td style="text-align:right;"><button class="btn btn-ghost btn-sm" onclick="editStudent('${u.id}')">Modifier</button></td></tr>`).join('')}</tbody></table></div>` : empty('Aucun élève pour le moment', 'users')}</div>`;
}

// ══════════════ ADMIN : SUIVI TÂCHES ══════════════
function renderAdminTodos() {
  const q = val('at-search').toLowerCase(), f = $('at-filter').value;
  const rows = students().map(u => { const t = list(S.todos[u.id]); return { u, t, done: t.filter(x => x.done).length }; })
    .filter(r => (!q || r.u.name.toLowerCase().includes(q)) && (f === 'all' || (f === 'none' && !r.t.length) || (f === 'done' && r.t.length && r.done === r.t.length) || (f === 'active' && r.done < r.t.length)))
    .sort((a, b) => (a.u.name || '').localeCompare(b.u.name || ''));
  $('admin-todos-list').innerHTML = rows.length ? rows.map(r => {
    const pct = r.t.length ? Math.round(r.done / r.t.length * 100) : 0;
    return `<div class="card" style="margin-bottom:14px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
      <div><strong>${esc(r.u.name)}</strong> <span class="grade-pill grade-${esc(r.u.grade)}">${esc(GLABEL[r.u.grade])}</span></div>
      <div style="display:flex;gap:10px;align-items:center;"><span style="font-size:12px;color:var(--muted);">${r.done}/${r.t.length} · ${pct}%</span><button class="btn btn-ghost btn-sm" onclick="openAssignTodo('${r.u.id}')">+ Tâche</button></div></div>
      <div class="todo-progress-wrap"><div class="todo-progress-bar" style="width:${pct}%"></div></div>
      <details style="margin-top:10px;"><summary style="cursor:pointer;font-size:12px;color:var(--muted);">Voir les tâches</summary><div style="margin-top:10px;">${r.t.length ? sortTodos(r.t).map(t => todoHtml(t, r.u.id)).join('') : '<div style="font-size:13px;color:var(--muted);">Aucune tâche</div>'}</div></details></div>`;
  }).join('') : empty('Aucun élève', 'list-checks');
}

// ══════════════ ADMIN : CONTENU ══════════════
async function addVideo() {
  const v = { title: val('v-title'), url: val('v-url'), date: $('v-date').value || todayStr(), type: $('v-type').value, access: $('v-access').value, createdAt: Date.now() };
  if (!v.title || !/^https?:\/\//.test(v.url)) return toast('Titre et lien (https://…) obligatoires', true);
  const ok = await safe(async () => {
    await W.push('redifs', v);
    await Promise.all(students().filter(u => !u.suspended && canAccess(v.access, u.grade)).map(u => notify(u.id, 'Nouvelle rediffusion', v.title, 'video')));
  }, 'Redif publiée');
  if (ok) ['v-title', 'v-url', 'v-date'].forEach(i => { $(i).value = ''; });
}
async function addCall() {
  const c = { title: val('c-title'), date: $('c-date').value, time: val('c-time'), link: val('c-link'), createdAt: Date.now() };
  if (!c.title || !c.date) return toast('Titre et date obligatoires', true);
  const ok = await safe(async () => {
    await W.push('calls', c);
    await Promise.all(students().filter(u => !u.suspended).map(u => notify(u.id, 'Nouveau call groupé', `${c.title} — ${fmtDate(c.date)} ${c.time}`, 'call')));
  }, 'Call programmé');
  if (ok) ['c-title', 'c-date', 'c-time', 'c-link'].forEach(i => { $(i).value = ''; });
}
async function addPrivateRedif() {
  const uid = $('pr-user').value;
  const v = { title: val('pr-title'), url: val('pr-url'), date: $('pr-date').value || todayStr(), note: val('pr-note'), createdAt: Date.now() };
  if (!uid) return toast('Choisis un élève', true);
  if (!v.title || !/^https?:\/\//.test(v.url)) return toast('Titre et lien (https://…) obligatoires', true);
  const ok = await safe(async () => {
    await W.push(`privateRedifs/${uid}`, v);
    await notify(uid, 'Ton call privé est disponible', v.title, 'video');
  }, 'Redif privée publiée');
  if (ok) ['pr-title', 'pr-url', 'pr-date', 'pr-note'].forEach(i => { $(i).value = ''; });
}
function renderAdminContenu() {
  const sel = $('pr-user'); const cur = sel.value;
  sel.innerHTML = '<option value="">— Choisir —</option>' + students().sort((a, b) => a.name.localeCompare(b.name)).map(u => `<option value="${u.id}">${esc(u.name)}</option>`).join('');
  sel.value = cur;
  let box = $('admin-content-lists');
  if (!box) { box = document.createElement('div'); box.id = 'admin-content-lists'; $('p-admin-contenu').appendChild(box); }
  const calls = list(S.calls).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const reds = list(S.redifs).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const privs = flat(S.priv).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const del = (p, l) => `<button class="btn btn-red btn-sm" onclick="event.stopPropagation();delItem('${p}','${l}')"></button>`;
  box.innerHTML = `<div class="card"><div class="card-title"> Calls programmés</div>${calls.length ? calls.map(c => callItem(c, del('calls/' + c.id, 'ce call'))).join('') : empty('Aucun call', 'calendar')}</div>
    <div class="card"><div class="card-title"> Redifs publiées</div>${reds.length ? reds.map(v => videoItem(v, del('redifs/' + v.id, 'cette redif'))).join('') : empty('Aucune redif', 'play-circle')}</div>
    <div class="card"><div class="card-title"> Redifs privées</div>${privs.length ? privs.map(v => videoItem({ ...v, note: userName(v.uid) + (v.note ? ' · ' + v.note : '') }, del(`privateRedifs/${v.uid}/${v.id}`, 'cette redif'))).join('') : empty('Aucune redif privée', 'film')}</div>`;
}

// ══════════════ ADMIN : DEMANDES DE CALLS ══════════════
function renderAdminRequests() {
  const all = flat(S.requests).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || (a.date || '').localeCompare(b.date || ''));
  $('admin-req-list').innerHTML = all.length ? all.map(r => reqItem(r, true)).join('') : empty('Aucune demande de call', 'calendar-check');
}
async function decideRequest(uid, id, status) {
  const r = S.requests[uid]?.[id]; if (!r) return;
  await safe(async () => {
    await W.update(`requests/${uid}/${id}`, { status, decidedAt: Date.now() });
    await notify(uid, status === 'approved' ? 'Call 1-1 confirmé' : 'Demande de call refusée', `${fmtDate(r.date)} à ${r.time}`, 'call');
  }, status === 'approved' ? 'Call accepté' : 'Demande refusée');
}
function openCounter(uid, id) {
  modal(`<div class="modal-title">Proposer un autre créneau</div><div class="modal-sub" style="margin-bottom:16px;">pour ${esc(userName(uid))} (heure France)</div>
    <div class="form-row col2"><div class="fg"><label class="form-label">Date</label><input class="form-input" id="co-date" type="date" min="${todayStr()}"></div>
    <div class="fg"><label class="form-label">Heure</label><input class="form-input" id="co-time" type="time"></div></div>
    <div class="fg"><label class="form-label">Message (optionnel)</label><input class="form-input" id="co-note"></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-purple" id="co-ok">Envoyer</button></div>`);
  $('co-ok').onclick = async () => {
    const d = $('co-date').value, t = $('co-time').value; if (!d || !t) return toast('Date et heure obligatoires', true);
    const ok = await safe(async () => {
      await W.update(`requests/${uid}/${id}`, { status: 'counter', counterDate: d, counterTime: t, adminNote: val('co-note') });
      await notify(uid, 'Nouveau créneau proposé', `${fmtDate(d)} à ${t} (heure France) — réponds dans ton calendrier`, 'call');
    }, 'Proposition envoyée');
    if (ok) closeModal();
  };
}
function openMeetLink(uid, id) {
  const r = S.requests[uid]?.[id] || {};
  modal(`<div class="modal-title">Lien du call</div><div class="fg" style="margin-top:14px;"><label class="form-label">Lien Zoom / Meet</label><input class="form-input" id="ml-url" value="${esc(r.link || '')}"></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" id="ml-ok">Enregistrer</button></div>`);
  $('ml-ok').onclick = async () => {
    const link = val('ml-url'); if (!/^https?:\/\//.test(link)) return toast('Lien invalide', true);
    const ok = await safe(async () => { await W.update(`requests/${uid}/${id}`, { link }); await notify(uid, 'Lien de ton call 1-1', 'Le lien est disponible dans ton calendrier.', 'call'); }, 'Lien enregistré');
    if (ok) closeModal();
  };
}

// ══════════════ CLOSER : PAIEMENTS ══════════════
function paymentRows() {
  const t = todayStr();
  return Object.entries(S.payments || {}).map(([uid, p]) => {
    const inst = Array.isArray(p.installments) ? p.installments : Object.values(p.installments || {});
    const paid = inst.filter(i => i.paid).reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const total = inst.reduce((s, i) => s + (Number(i.amount) || 0), 0);
    const overdue = inst.filter(i => !i.paid && i.due && i.due < t);
    return { uid, ...p, inst, paid, total, left: total - paid, overdue };
  });
}
function overdueList() { return paymentRows().flatMap(p => p.overdue.map(i => ({ ...i, uid: p.uid }))); }
function updateInstallmentPreview() {
  const n = Number($('ob-installments').value) || 1;
  const prev = [...document.querySelectorAll('#installment-rows .inst-row')].map(r => ({ a: r.querySelector('.inst-amt').value, d: r.querySelector('.inst-due').value }));
  let html = '';
  for (let i = 0; i < n; i++) {
    const d = new Date(); d.setMonth(d.getMonth() + i);
    html += `<div class="form-row col2 inst-row"><div class="fg"><label class="form-label">Versement ${i + 1} ($)</label><input class="form-input inst-amt" type="number" min="0" value="${esc(prev[i]?.a || '')}" oninput="updateInstallmentTotal()"></div>
      <div class="fg"><label class="form-label">Échéance</label><input class="form-input inst-due" type="date" value="${esc(prev[i]?.d || ymd(d))}"></div></div>`;
  }
  $('installment-rows').innerHTML = html + `<label style="display:flex;gap:8px;align-items:center;font-size:13px;color:var(--muted);"><input type="checkbox" id="ob-first-paid" checked> Le 1er versement est déjà encaissé</label>`;
  updateInstallmentTotal();
}
function updateInstallmentTotal() {
  $('ob-total').value = [...document.querySelectorAll('.inst-amt')].reduce((s, i) => s + (Number(i.value) || 0), 0) || '';
}
async function submitOnboarding() {
  const name = val('ob-name'), email = val('ob-email'), pass = val('ob-pass'), grade = $('ob-grade').value;
  if (!name || !email) return toast('Prénom et email obligatoires', true);
  if (pass && pass.length < 6) return toast('Mot de passe : 6 caractères minimum', true);
  const rows = [...document.querySelectorAll('#installment-rows .inst-row')];
  const firstPaid = $('ob-first-paid')?.checked;
  const installments = rows.map((r, i) => ({ amount: Number(r.querySelector('.inst-amt').value) || 0, due: r.querySelector('.inst-due').value, paid: i === 0 && !!firstPaid, paidAt: i === 0 && firstPaid ? Date.now() : null }));
  if (!installments.length || installments.some(i => !i.amount)) return toast('Renseigne le montant de chaque versement', true);
  const btn = document.querySelector('#p-closer-onboarding > .btn-cyan'); if (btn) { btn.disabled = true; btn.textContent = 'Création…'; }
  try {
    const r = await createStudent({ name, email, pass, grade, joinedAt: $('ob-joined').value, notes: val('ob-notes') });
    await W.set(`payments/${r.uid}`, { installments, closerId: ME.id, closerName: ME.name, createdAt: Date.now() });
    ['ob-name', 'ob-email', 'ob-pass', 'ob-notes', 'ob-joined'].forEach(i => { $(i).value = ''; });
    $('ob-installments').value = '1'; $('installment-rows').innerHTML = ''; updateInstallmentPreview();
    showCredentials(name, email, r.password);
  } catch (e) { toast(fbError(e), true); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Créer le compte et enregistrer '; } }
}
function togglePaid(uid, idx) {
  const p = S.payments[uid]; if (!p) return;
  const inst = Array.isArray(p.installments) ? [...p.installments] : Object.values(p.installments || {});
  const i = inst[idx]; if (!i) return;
  inst[idx] = { ...i, paid: !i.paid, paidAt: !i.paid ? Date.now() : null };
  safe(() => W.set(`payments/${uid}/installments`, inst), !i.paid ? 'Paiement encaissé' : 'Marqué non payé');
}
function openPaymentSetup(uid) {
  modal(`<div class="modal-title">Plan de paiement</div><div class="modal-sub" style="margin-bottom:16px;">${esc(userName(uid))}</div>
    <div class="form-row col2"><div class="fg"><label class="form-label">Montant d'un versement ($)</label><input class="form-input" id="ps-amt" type="number" min="0"></div>
    <div class="fg"><label class="form-label">Nombre de versements</label><select class="form-select" id="ps-n">${[1, 2, 3, 4, 6].map(n => `<option>${n}</option>`).join('')}</select></div></div>
    <div class="fg"><label class="form-label">1re échéance</label><input class="form-input" id="ps-start" type="date" value="${todayStr()}"></div>
    <div class="modal-actions" style="display:flex;justify-content:flex-end;gap:10px;"><button class="btn btn-ghost" onclick="closeModal()">Annuler</button><button class="btn btn-cyan" id="ps-ok">Enregistrer</button></div>`);
  $('ps-ok').onclick = async () => {
    const amt = Number(val('ps-amt')), n = Number($('ps-n').value), start = parseDay($('ps-start').value);
    if (!amt || !start) return toast('Montant et date obligatoires', true);
    const installments = Array.from({ length: n }, (_, i) => { const d = new Date(start); d.setMonth(d.getMonth() + i); return { amount: amt, due: ymd(d), paid: false, paidAt: null }; });
    const ok = await safe(() => W.set(`payments/${uid}`, { installments, closerId: ME.id, closerName: ME.name, createdAt: Date.now() }), 'Plan enregistré');
    if (ok) closeModal();
  };
}
function renderPayments() {
  const q = val('pay-search').toLowerCase(), f = $('pay-filter').value;
  const byUid = Object.fromEntries(paymentRows().map(p => [p.uid, p]));
  const rows = students().map(u => ({ u, p: byUid[u.id] }))
    .filter(r => (!q || r.u.name.toLowerCase().includes(q) || (r.u.email || '').toLowerCase().includes(q)))
    .filter(r => f === 'all' || (r.p && ((f === 'pending' && r.p.left > 0) || (f === 'paid' && r.p.left <= 0) || (f === 'overdue' && r.p.overdue.length))))
    .sort((a, b) => ((b.p?.overdue.length || 0) - (a.p?.overdue.length || 0)) || a.u.name.localeCompare(b.u.name));
  $('payments-list').innerHTML = rows.length ? rows.map(({ u, p }) => {
    if (!p) return `<div class="card" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;"><div><strong>${esc(u.name)}</strong> <span class="grade-pill grade-${esc(u.grade)}">${esc(GLABEL[u.grade])}</span><div style="font-size:12px;color:var(--muted);">Aucun plan de paiement</div></div><button class="btn btn-ghost btn-sm" onclick="openPaymentSetup('${u.id}')">Créer le plan</button></div>`;
    const pct = p.total ? Math.round(p.paid / p.total * 100) : 0;
    return `<div class="card" style="margin-bottom:12px;"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;">
      <div><strong>${esc(u.name)}</strong> <span class="grade-pill grade-${esc(u.grade)}">${esc(GLABEL[u.grade])}</span>${p.overdue.length ? ' <span class="status-pill sp-rejected">En retard</span>' : ''}<div style="font-size:12px;color:var(--muted);">Closer : ${esc(p.closerName || '—')}</div></div>
      <div style="text-align:right;"><strong>${esc(money(p.paid))}</strong> <span style="color:var(--muted);">/ ${esc(money(p.total))}</span></div></div>
      <div class="todo-progress-wrap"><div class="todo-progress-bar" style="width:${pct}%;${pct >= 100 ? 'background:var(--green)' : ''}"></div></div>
      <div style="margin-top:10px;">${p.inst.map((i, idx) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--border);font-size:13px;flex-wrap:wrap;">
        <span>Versement ${idx + 1} · <strong style="white-space:nowrap;">${esc(money(i.amount))}</strong> · <span style="white-space:nowrap;color:${!i.paid && i.due < todayStr() ? 'var(--red)' : 'var(--muted)'}">${esc(fmtShort(i.due))}</span></span>
        <button class="btn ${i.paid ? 'btn-green' : 'btn-ghost'} btn-sm" onclick="togglePaid('${u.id}',${idx})">${i.paid ? ' Encaissé' : 'Marquer encaissé'}</button></div>`).join('')}</div></div>`;
  }).join('') : empty('Aucun élève', 'credit-card');
}
function renderCloserDash() {
  $('closer-dash-date').textContent = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const pays = paymentRows();
  const od = overdueList();
  const m = todayStr().slice(0, 7);
  const kpi = (n, l, c = 'var(--cyan)') => `<div class="stat-card"><div class="stat-num" style="color:${c}">${n}</div><div class="stat-label">${l}</div></div>`;
  $('closer-kpis').innerHTML = kpi(students().filter(u => (u.joinedAt || '').startsWith(m)).length, 'Nouveaux ce mois') + kpi(esc(money(pays.reduce((s, p) => s + p.paid, 0))), 'Encaissé', 'var(--green)') +
    kpi(esc(money(pays.reduce((s, p) => s + p.left, 0))), 'Reste à encaisser', 'var(--gold)') + kpi(od.length, 'Versements en retard', 'var(--red)');
  $('closer-relances').innerHTML = od.length ? od.sort((a, b) => a.due.localeCompare(b.due)).map(i => `<div class="notif-item unread-warn" style="cursor:pointer" onclick="nav('closer-payments')"><div class="notif-title-text">${esc(userName(i.uid))} — ${esc(money(i.amount))}</div><div class="notif-body">Échéance dépassée : ${esc(fmtDate(i.due))}</div></div>`).join('') : empty('Aucune relance', 'check');
  const recent = pays.flatMap(p => p.inst.filter(i => i.paid).map(i => ({ ...i, uid: p.uid }))).sort((a, b) => (b.paidAt || 0) - (a.paidAt || 0)).slice(0, 6);
  $('closer-recent-pays').innerHTML = recent.length ? recent.map(i => `<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--border);font-size:13.5px;"><span>${esc(userName(i.uid))}</span><strong style="color:var(--green);white-space:nowrap;">${esc(money(i.amount))}</strong></div>`).join('') : empty('Aucun paiement encaissé', 'credit-card');
}
function renderOnboarding() {
  if (!$('ob-joined').value) $('ob-joined').value = todayStr();
  if (!$('installment-rows').children.length) updateInstallmentPreview();
}

// ══════════════ MUR DES VICTOIRES ══════════════
const WIN_CAT = { ca: ['trending-up', 'Palier de CA'], model: ['handshake', 'Modèle signée'], team: ['users', 'Équipe'], first: ['flag', 'Premier résultat'], other: ['award', 'Victoire'] };
// Photos : compressées dans le navigateur (JPEG ~1280px), stockées à part dans winImages/{id}/{i}
const WIN_MAX_PHOTOS = 4;
let winPhotos = [];
const winPhotoCache = {};
function compressImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let max = 1400, q = 0.8, out = '';
      for (let k = 0; k < 6; k++) {
        const r = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * r); c.height = Math.round(img.naturalHeight * r);
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL('image/jpeg', q);
        if (out.length < 300000) break;
        max = Math.round(max * 0.8); q = Math.max(0.6, q - 0.05);
      }
      out.length < 380000 ? res(out) : rej(new Error('Image trop lourde'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Format d\'image non pris en charge')); };
    img.src = url;
  });
}
async function addWinPhotos(input) {
  const files = [...(input.files || [])].filter(f => f.type.startsWith('image/'));
  input.value = '';
  for (const f of files) {
    if (winPhotos.length >= WIN_MAX_PHOTOS) { toast(`${WIN_MAX_PHOTOS} photos maximum`, true); break; }
    try { winPhotos.push(await compressImage(f)); } catch (e) { toast(e.message, true); }
  }
  renderWinPhotoPicker();
}
function removeWinPhoto(i) { winPhotos.splice(i, 1); renderWinPhotoPicker(); }
function renderWinPhotoPicker() {
  const box = $('win-photo-previews'); if (!box) return;
  box.innerHTML = winPhotos.map((p, i) => `<div class="wp-thumb"><img src="${p}" alt=""><button type="button" onclick="removeWinPhoto(${i})" aria-label="Retirer la photo">×</button></div>`).join('');
  $('win-photo-btn').classList.toggle('hidden', winPhotos.length >= WIN_MAX_PHOTOS);
}
async function postWin() {
  const title = val('win-title');
  if (!title) return toast('Écris ta victoire', true);
  const photos = [...winPhotos];
  const w = { uid: ME.id, name: ME.name || 'Élève', grade: ME.grade, cat: $('win-cat').value, title: title.slice(0, 120), text: $('win-text').value.trim().slice(0, 1500), amount: Number(val('win-amount')) || 0, createdAt: Date.now() };
  if (photos.length) w.photos = photos.length;
  const btn = $('win-post-btn'); if (btn) { btn.disabled = true; btn.textContent = photos.length ? 'Envoi des photos…' : 'Publication…'; }
  const ok = await safe(async () => {
    const r = await W.push('wins', w);
    if (photos.length) {
      await Promise.all(photos.map((p, i) => W.set(`winImages/${r.key}/${i}`, p)));
      winPhotoCache[r.key] = photos;
    }
    if (!isAdmin()) await notifyAdmins('Nouvelle victoire', `${w.name} : ${w.title}`);
  }, 'Victoire publiée');
  if (btn) { btn.disabled = false; btn.textContent = 'Publier'; }
  if (ok) { ['win-title', 'win-text', 'win-amount'].forEach(i => { $(i).value = ''; }); winPhotos = []; renderWinPhotoPicker(); }
}
function delWin(id) {
  confirmBox('Supprimer ?', 'Supprimer cette victoire définitivement ?', 'Supprimer', () => safe(async () => {
    const n = S.wins[id]?.photos || 0;
    await Promise.all(Array.from({ length: n }, (_, i) => W.remove(`winImages/${id}/${i}`)));
    await W.remove(`wins/${id}`);
  }, 'Supprimé'));
}
async function loadWinPhotos() {
  document.querySelectorAll('.win-photos[data-win]').forEach(async el => {
    const id = el.dataset.win;
    if (!winPhotoCache[id]) {
      try { const v = await W.get(`winImages/${id}`); winPhotoCache[id] = v ? Object.keys(v).sort().map(k => v[k]).filter(x => typeof x === 'string' && x.startsWith('data:image/')) : []; }
      catch (e) { winPhotoCache[id] = []; }
    }
    const ph = winPhotoCache[id];
    if (!ph.length) { el.remove(); return; }
    el.className = `win-photos n${Math.min(ph.length, 4)}`;
    el.innerHTML = ph.map((p, i) => `<button type="button" onclick="openWinPhoto('${id}',${i})"><img src="${p}" alt="Photo de la victoire" loading="lazy"></button>`).join('');
  });
}
function openWinPhoto(id, i) {
  const ph = winPhotoCache[id] || []; if (!ph[i]) return;
  const o = modal(`<div class="lightbox"><img src="${ph[i]}" alt="">${ph.length > 1 ? `<div class="lb-nav"><button class="btn btn-ghost btn-sm" onclick="openWinPhoto('${id}',${(i - 1 + ph.length) % ph.length})">Précédente</button><span>${i + 1} / ${ph.length}</span><button class="btn btn-ghost btn-sm" onclick="openWinPhoto('${id}',${(i + 1) % ph.length})">Suivante</button></div>` : ''}</div>`, { wide: true });
  o.querySelector('.modal').classList.add('modal-player');
}
function likeWin(id) {
  const w = S.wins[id]; if (!w) return;
  const liked = !!(w.likes && w.likes[ME.id]);
  W.set(`wins/${id}/likes/${ME.id}`, liked ? null : true).catch(e => toast(fbError(e), true));
}
function setWinFilter(f) { winFilter = f; renderWins(); icons(); }
function renderWins() {
  $('win-form-card').classList.toggle('hidden', ME.grade === 'closer');
  const all = list(S.wins).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const m = todayStr().slice(0, 7);
  const thisMonth = all.filter(w => ymd(new Date(w.createdAt || 0)).slice(0, 7) === m);
  const cnt = w => Object.keys(w.likes || {}).length;
  const top = [...thisMonth].sort((a, b) => cnt(b) - cnt(a) || (b.amount || 0) - (a.amount || 0))[0];
  $('win-filters').innerHTML = [['all', 'Toutes'], ['mine', 'Les miennes'], ...Object.entries(WIN_CAT).map(([k, v]) => [k, v[1]])]
    .map(([k, l]) => `<button class="btn btn-ghost btn-sm" style="${winFilter === k ? 'border-color:var(--silver);background:rgba(214,221,230,.08)' : ''}" onclick="setWinFilter('${k}')">${esc(l)}</button>`).join('');
  const shown = all.filter(w => winFilter === 'all' || (winFilter === 'mine' ? w.uid === ME.id : w.cat === winFilter));
  const card = (w, featured) => {
    const [ic, lab] = WIN_CAT[w.cat] || WIN_CAT.other;
    const n = cnt(w), mine = !!(w.likes && w.likes[ME.id]);
    const canDel = isAdmin() || w.uid === ME.id;
    return `<div class="card" style="margin-bottom:14px;${featured ? 'border-top-color:var(--silver);' : ''}">
      ${featured ? '<div style="display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:500;color:var(--bg);background:var(--chrome);padding:3px 9px;border-radius:6px;margin-bottom:12px;">Victoire du mois</div>' : ''}
      <div style="display:flex;gap:14px;align-items:flex-start;">
        <div class="video-thumb"><i data-lucide="${ic}"></i></div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:4px;"><strong>${esc(w.name)}</strong><span class="grade-pill grade-${esc(w.grade)}">${esc((GLABEL[w.grade] || '').split(' ')[0])}</span><span style="font-size:11px;color:var(--muted);">${esc(lab)} · ${esc(fmtAgo(w.createdAt))}</span></div>
          <div style="font-size:17px;font-weight:700;line-height:1.35;">${esc(w.title)}</div>
          ${w.amount ? `<div style="font-size:22px;font-weight:600;letter-spacing:-.5px;color:var(--white);margin-top:6px;white-space:nowrap;font-variant-numeric:tabular-nums;">${esc(money(w.amount))}</div>` : ''}
          ${w.text ? `<div style="font-size:13.5px;color:var(--muted);line-height:1.65;margin-top:8px;white-space:pre-wrap;">${esc(w.text)}</div>` : ''}
          ${w.photos ? `<div class="win-photos loading n${Math.min(w.photos, 4)}" data-win="${w.id}">${'<span></span>'.repeat(Math.min(w.photos, 4))}</div>` : ''}
          <div style="display:flex;gap:8px;margin-top:12px;align-items:center;">
            <button class="btn btn-ghost btn-sm" style="${mine ? 'border-color:var(--silver);color:var(--white)' : 'color:var(--muted)'}" onclick="likeWin('${w.id}')" aria-label="Applaudir"><i data-lucide="flame" style="width:15px;height:15px"></i> ${n || ''}</button>
            ${canDel ? `<button class="btn btn-ghost btn-sm" onclick="delWin('${w.id}')">Supprimer</button>` : ''}
          </div></div></div></div>`;
  };
  $('wins-list').innerHTML = (winFilter === 'all' && top && cnt(top) > 0 ? card(top, true) : '') +
    (shown.length ? shown.filter(w => !(winFilter === 'all' && top && cnt(top) > 0 && w.id === top.id)).map(w => card(w, false)).join('') : empty('Aucune victoire ici pour le moment. Sois le premier à partager la tienne.', 'trophy'));
  loadWinPhotos();
  renderWinPhotoPicker();
}

// ══════════════ RENDU PAR PAGE ══════════════
const RENDER = {
  dashboard: renderDashboard, wins: renderWins, calendar: renderCalendar, rediffusions: renderRedifs, sop: renderSop, looms: renderLooms,
  notifs: renderNotifs, settings: renderSettings, 'admin-dash': renderAdminDash, 'admin-panel': renderAdminPanel,
  'admin-eleves': renderAdminEleves, 'admin-todos': renderAdminTodos, 'admin-contenu': renderAdminContenu,
  'admin-sop': renderAdminSop, 'admin-looms': renderAdminLooms, 'admin-requests': renderAdminRequests,
  'closer-dash': renderCloserDash, 'closer-onboarding': renderOnboarding, 'closer-payments': renderPayments
};

// ══════════════ TUTORIEL ══════════════
const TOUR = [
  { icon: 'hand', label: 'Bienvenue', title: 'Ton espace accompagnement', body: 'Tout ce dont tu as besoin pour construire ton agence OFM est ici. Petit tour rapide en 30 secondes.' },
  { icon: 'list-checks', label: 'Dashboard', title: 'Tes tâches et tes chiffres', body: 'Ajoute tes tâches, coche-les au fur et à mesure, et mets à jour ton <strong>CA, tes modèles et tes chatteurs</strong> chaque semaine. Leny peut aussi t\'assigner des tâches.' },
  { icon: 'calendar', label: 'Calendrier', title: 'Les calls', body: 'Retrouve les <strong>calls groupés</strong> avec leur lien, et clique sur un jour pour demander un <strong>call 1-1</strong> : illimité en Elite, 1 toutes les 3 semaines en Pro et Starter.' },
  { icon: 'play-circle', label: 'Contenu', title: 'Rediffusions et SOP', body: 'Tous les replays des calls et les <strong>procédures</strong> (vidéos, PDF, textes) classées par thème.' },
  { icon: 'trophy', label: 'Communauté', title: 'Mur des victoires', body: 'Partage chaque résultat (premier client, palier de CA, modèle signée) et encourage les autres avec un.' },
  { icon: 'message-circle', label: 'Support', title: 'Demandes Loom', body: 'Bloqué sur un point ? Pose ta question, Leny te répond <strong>en vidéo</strong>. Tu es notifié dès que c\'est prêt.' }
];
let tourStep = 0;
function startTour() { tourStep = 0; $('tour-overlay').classList.remove('hidden'); renderTour(); }
function renderTour() {
  const s = TOUR[tourStep];
  $('tour-progress').innerHTML = TOUR.map((_, i) => `<div class="tour-dot ${i <= tourStep ? 'done' : ''}"></div>`).join('');
  $('tour-content').innerHTML = `<div class="tour-step-icon"><i data-lucide="${s.icon}"></i></div><div class="tour-step-label">${s.label}</div><div class="tour-step-title">${s.title}</div><div class="tour-step-body">${s.body}</div>`;
  $('tour-counter').textContent = `${tourStep + 1}/${TOUR.length}`;
  $('tour-prev').style.display = tourStep ? '' : 'none';
  $('tour-next').textContent = tourStep === TOUR.length - 1 ? "C'est parti" : 'Suivant';
  icons();
}
function tourNext() { if (tourStep < TOUR.length - 1) { tourStep++; renderTour(); } else skipTour(); }
function tourPrev() { if (tourStep > 0) { tourStep--; renderTour(); } }
function skipTour() {
  $('tour-overlay').classList.add('hidden');
  if (ME && !ME.tourDone && !isStaff()) W.update(`users/${ME.id}`, { tourDone: true }).catch(() => {});
}

// ══════════════ THÈME + FOND ══════════════
const MOON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>';
const SUN = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"></circle><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"></path></svg>';
function applyTheme(t) {
  document.body.classList.toggle('theme-light', t === 'light');
  document.body.classList.toggle('theme-dark', t !== 'light');
  const i = $('theme-icon'); if (i) i.innerHTML = t === 'light' ? SUN : MOON;
}
function toggleTheme() {
  const t = document.body.classList.contains('theme-light') ? 'dark' : 'light';
  applyTheme(t); try { localStorage.setItem('lenyofm-theme', t); } catch (e) { /* ok */ }
}
function particles() {
  const c = $('particles-canvas'); if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const x = c.getContext('2d'); let pts = [];
  const size = () => { c.width = innerWidth; c.height = innerHeight; pts = Array.from({ length: Math.min(60, Math.round(innerWidth / 25)) }, () => ({ x: Math.random() * c.width, y: Math.random() * c.height, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25, r: Math.random() * 1.6 + 0.4 })); };
  size(); addEventListener('resize', size);
  const tick = () => {
    x.clearRect(0, 0, c.width, c.height);
    x.fillStyle = document.body.classList.contains('theme-light') ? 'rgba(0,119,204,0.6)' : 'rgba(0,194,255,0.7)';
    for (const p of pts) { p.x = (p.x + p.vx + c.width) % c.width; p.y = (p.y + p.vy + c.height) % c.height; x.beginPath(); x.arc(p.x, p.y, p.r, 0, 7); x.fill(); }
    requestAnimationFrame(tick);
  };
  tick();
}

// ══════════════ EXPORT VERS LE HTML (onclick) ══════════════
Object.assign(window, {
  editStudent, playVid, openPlayer, addWinPhotos, removeWinPhoto, delWin, openWinPhoto,
  loginWith, forgotPassword, logout, registerInvite, showLoginFromInvite, nav, toggleTheme,
  addTodo, toggleTodo, delTodo, selectPrio, openMetricModal, saveMetric,
  calMove, calClick, cancelRequest, answerCounter, decideRequest, openCounter, openMeetLink,
  sopOpen, toggleSopFields, addSOP, delItem, submitLoom, replyLoom, clearNotifs,
  changeEmail, changePassword, filterPanel, updUser, resetUserPass, deleteStudent, openAssignTodo, openNotifyUser,
  openCreateUserModal, createInvite, addEleve, renderAdminTodos, addVideo, addCall, addPrivateRedif,
  updateInstallmentPreview, updateInstallmentTotal, submitOnboarding, togglePaid, openPaymentSetup, renderPayments,
  postWin, likeWin, setWinFilter,
  startTour, tourNext, tourPrev, skipTour, closeModal, copyText
});

// ══════════════ DÉMARRAGE ══════════════
document.body.classList.remove('theme-light');
checkInvite();
addEventListener('hashchange', () => { if (!ME && /^#invite-/.test(location.hash)) checkInvite(); });
$('menu-toggle')?.addEventListener('click', () => document.body.classList.toggle('nav-open'));
$('nav-backdrop')?.addEventListener('click', () => document.body.classList.remove('nav-open'));
addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
// Filet de sécurité : si Firebase met trop de temps, on montre quand même l'écran de connexion
setTimeout(() => { if (!ME && !auth.currentUser) { hideLoader(); showScreen(pendingInvite ? 'invite' : 'login'); } }, 6000);
