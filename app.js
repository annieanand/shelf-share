import firebaseConfig from './config.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, collection, doc, addDoc, setDoc, updateDoc, deleteDoc, getDoc, onSnapshot, query, where, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GENRES = ['Fiction', 'Mystery & thriller', 'Sci-fi & fantasy', 'Romance', 'Nonfiction', 'Biography & memoir', 'History', 'Business', 'Science & health', 'Self-help', 'Cooking', 'Kids & YA', 'Poetry', 'Other'];
const COLORS = ['#6e7c36', '#9e3426', '#2f5a3a', '#7a4f8a', '#b7862a', '#3b3f33', '#a65d2e', '#41708a', '#7a2f4f', '#55651f', '#8a5a3e', '#2f5d50', '#9c3d54', '#5a5f4b'];
const BERKELEY = /@([a-z0-9-]+\.)*berkeley\.edu$/i;
const EMAIL = /^[^@\/\s]+@[^@\/\s]+\.[^@\/\s]+$/;
const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const color = b => COLORS[GENRES.indexOf(b.genre)] || COLORS[hash(b.title) % COLORS.length];
const ms = t => (t && t.toMillis ? t.toMillis() : Number(t) || 0);
const day = t => ms(t) ? new Date(ms(t)).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '';
const safeImg = u => (typeof u === 'string' && /^https:\/\/(covers\.openlibrary\.org|books\.google\.com|books\.googleusercontent\.com)\//.test(u)) ? u : '';
const safePhoto = u => (typeof u === 'string' && u.length < 150000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(u)) ? u : '';
const coverSrc = b => safePhoto(b.coverPhoto) || safeImg(b.coverUrl);
const stars = n => n ? `<span class="stars" aria-label="${n} out of 5 stars">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>` : '';
const cov = (b, sm) => coverSrc(b) ? `<img class="cov${sm ? ' sm' : ''}" src="${esc(coverSrc(b))}" alt="Cover of ${esc(b.title)}" loading="lazy">` : `<div class="cov gen${sm ? ' sm' : ''}" style="--c:${color(b)}" aria-hidden="true"><b>${esc(b.title)}</b><span>${esc(b.author)}</span></div>`;
function toast(t) { const el = $('#toast'); el.textContent = t; el.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => el.style.display = 'none', 4200); }
const opt = GENRES.map(g => `<option>${esc(g)}</option>`).join('');
$('#genre').insertAdjacentHTML('beforeend', opt); $('#mg').innerHTML = '<option value="">Pick it for me</option>' + opt; $('#mg').value = '';

/* setup check */
if (!firebaseConfig || String(firebaseConfig.apiKey || '').startsWith('PASTE')) {
  document.querySelectorAll('.view').forEach(v => v.classList.remove('on'));
  const b = $('#banner'); b.hidden = false; b.textContent = 'Almost there: paste your Firebase settings into config.js (step 1 of the setup guide), then upload the folder again.';
  throw new Error('Shelf Share: config.js is not filled in yet');
}
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let coverOpts = [], coverFor = null;
let me = null, myName = '', invites = [], books = [], incoming = [], outgoing = [], sel = null, editing = null, ed = {}, results = [], picks = [];
let unsubs = [];

/* views */
const VIEWS = ['browse', 'add', 'find', 'mine'];
function show(v) { document.querySelectorAll('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v)); document.querySelectorAll('nav a').forEach(a => a.getAttribute('href') === '#' + v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')); }
function route() { if (!me) return show('signin'); if (!myName) return show('name'); show(VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'browse'); }
addEventListener('hashchange', route);

/* sign in */
$('#google').onclick = async () => {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  try { await signInWithPopup(auth, p); } catch (e) { $('#signinStatus').textContent = e?.code === 'auth/popup-closed-by-user' ? '' : 'Google sign-in didn’t finish. Try again, or use the email link.'; }
};
$('#emailForm').onsubmit = async e => {
  e.preventDefault(); const email = $('#email').value.trim().toLowerCase(); const st = $('#signinStatus');
  if (!EMAIL.test(email)) { st.textContent = 'Please check that email address.'; return; }
  try { await sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname, handleCodeInApp: true }); localStorage.setItem('ssEmail', email); st.textContent = `Check ${email} for a sign-in link. It may take a minute, and can land in spam.`; }
  catch (err) { st.textContent = 'That link didn’t send. Check the address and try again.'; }
};
if (isSignInWithEmailLink(auth, location.href)) {
  (async () => {
    let email = localStorage.getItem('ssEmail');
    if (!email) { show('signin'); $('#signinStatus').textContent = 'Almost in: type the same email you used, then press Enter.'; }
    const finish = async em => { try { await signInWithEmailLink(auth, em, location.href); localStorage.removeItem('ssEmail'); history.replaceState(null, '', location.pathname + '#browse'); } catch { $('#signinStatus').textContent = 'That sign-in link has expired or was already used. Ask for a new one.'; } };
    if (email) finish(email);
    else $('#emailForm').onsubmit = e => { e.preventDefault(); finish($('#email').value.trim().toLowerCase()); };
  })();
}
$('#signout').onclick = () => signOut(auth);

onAuthStateChanged(auth, async u => {
  unsubs.forEach(f => f()); unsubs = []; books = []; incoming = []; outgoing = []; invites = [];
  if (u) {
    const em = String(u.email || '').toLowerCase();
    let ok = u.emailVerified && BERKELEY.test(em);
    if (!ok && u.emailVerified && em) { try { ok = (await getDoc(doc(db, 'invites', em))).exists(); } catch { ok = false; } }
    if (!ok) {
      await signOut(auth); me = null; route(); $('#nav').hidden = true;
      $('#signinStatus').textContent = `${em || 'That account'} isn’t invited yet. Ask a Shelf Share member to invite this email, or sign in with your Berkeley account.`; return;
    }
  }
  me = u; $('#nav').hidden = !u;
  if (!u) { myName = ''; route(); $('#stat').textContent = ''; return; }
  try { const s = await getDoc(doc(db, 'users', u.uid)); myName = s.exists() ? String(s.data().name || '') : ''; } catch { myName = ''; }
  if (!myName) { $('#nameIn').value = (u.displayName || u.email.split('@')[0]).slice(0, 40); }
  route(); listen();
});
$('#nameForm').onsubmit = async e => {
  e.preventDefault(); const n = $('#nameIn').value.trim().slice(0, 40); if (!n) return;
  try { await setDoc(doc(db, 'users', me.uid), { name: n }); myName = n; route(); } catch { toast('That didn’t save. Try again.'); }
};

/* data */
function clean(b, id) {
  return { id, ownerId: String(b.ownerId || ''), ownerName: String(b.ownerName || 'A neighbor').slice(0, 40), title: String(b.title || 'Untitled').slice(0, 200), author: String(b.author || '').slice(0, 120), genre: GENRES.includes(b.genre) ? b.genre : 'Other', description: String(b.description || '').slice(0, 1500), coverUrl: safeImg(b.coverUrl), coverPhoto: safePhoto(b.coverPhoto), subjects: Array.isArray(b.subjects) ? b.subjects.slice(0, 30).map(x => String(x).toLowerCase().slice(0, 60)) : [], isbn: String(b.isbn || '').slice(0, 20), rating: Math.max(0, Math.min(5, Number(b.rating) | 0)), review: String(b.review || '').slice(0, 600), status: b.status === 'lent' ? 'lent' : 'available', lentToName: String(b.lentToName || '').slice(0, 40), createdAt: b.createdAt };
}
function listen() {
  const t = setTimeout(() => { if (!listen.ok) { const b = $('#banner'); b.hidden = false; b.textContent = 'Can’t reach the shelf yet. Check your connection.'; } }, 10000);
  unsubs.push(onSnapshot(collection(db, 'books'), s => { listen.ok = true; clearTimeout(t); $('#banner').hidden = true; books = s.docs.map(d => clean(d.data(), d.id)).sort((a, b) => a.title.localeCompare(b.title)); render(); }, err => { clearTimeout(t); const b = $('#banner'); b.hidden = false; b.textContent = 'The shelf couldn’t load. If you just set this up, check that the Firestore rules were published (setup step 1).'; }));
  const rq = d => ({ id: d.id, ...d.data() });
  unsubs.push(onSnapshot(query(collection(db, 'requests'), where('ownerId', '==', me.uid)), s => { incoming = s.docs.map(rq); render(); }, () => { }));
  unsubs.push(onSnapshot(query(collection(db, 'requests'), where('requesterId', '==', me.uid)), s => { outgoing = s.docs.map(rq); render(); }, () => { }));
  unsubs.push(onSnapshot(query(collection(db, 'invites'), where('invitedBy', '==', me.uid)), s => { invites = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.createdAt) - ms(a.createdAt)); renderInvites(); }, () => { }));
}
const fail = () => toast('That didn’t save. Check your connection and try again.');

/* render */
function render() {
  const owners = new Set(books.map(b => b.ownerId)).size;
  $('#stat').innerHTML = `<b>${books.length}</b> books on <b>${owners}</b> ${owners === 1 ? 'shelf' : 'shelves'}`;
  renderShelf(); renderDetail(); renderMine(); renderInvites();
}
function renderShelf() {
  const q = $('#q').value.trim().toLowerCase(), g = $('#genre').value, av = $('#avail').checked;
  const list = books.filter(b => (!q || (b.title + ' ' + b.author).toLowerCase().includes(q)) && (!g || b.genre === g) && (!av || b.status === 'available'));
  const c = $('#case');
  if (!books.length) { c.innerHTML = '<div class="empty"><b>The shelf is empty.</b><br>Be the first: <a href="#add">add a book</a>.</div>'; return; }
  if (!list.length) { c.innerHTML = '<div class="empty">No books match that search.</div>'; return; }
  c.innerHTML = list.map(b => { const h = hash(b.id), H = 128 + h % 46, W = Math.max(30, Math.min(52, 22 + b.title.length * .9)) | 0;
    return `<div class="slot"><button class="sp${b.status === 'lent' ? ' out' : ''}${b.ownerId === me?.uid ? ' mine' : ''}${sel === b.id ? ' sel' : ''}" data-id="${esc(b.id)}" style="--h:${H}px;--w:${W}px;--c:${color(b)}" aria-label="${esc(b.title + (b.author ? ' by ' + b.author : ''))}" title="${esc(b.title)}"><span>${esc(b.title)}</span></button></div>`; }).join('');
}
function renderDetail() {
  const d = $('#detail'), b = books.find(x => x.id === sel); if (!b) { d.innerHTML = ''; return; }
  const keep = $('#bnote')?.value || '';
  const mine = b.ownerId === me.uid, who = mine ? 'You' : b.ownerName;
  const pend = outgoing.find(r => r.bookId === b.id && r.status === 'pending');
  let act = '';
  if (mine) act = `<p class="note">This one is on your shelf. Rate it or change it under <a href="#mine">My shelf</a>.</p>`;
  else if (pend) act = `<p>You asked on ${esc(day(pend.createdAt))}. Waiting to hear from ${esc(b.ownerName)}.</p><button class="ghost" data-cancel="${esc(pend.id)}">Cancel request</button>`;
  else act = `${b.status === 'lent' ? '<p class="note">It’s out on loan right now. You can still ask to be next.</p>' : ''}<label for="bnote">Note to ${esc(b.ownerName)} (optional)</label><textarea id="bnote" maxlength="500" placeholder="When you could pick it up"></textarea><p class="note">${esc(b.ownerName)} will see your name and email.</p><div class="row"><button id="borrow">Ask to borrow</button></div>`;
  d.innerHTML = `<div class="detail"><div class="card"><div class="bookhead">${cov(b)}<div><span class="tag ${b.status === 'lent' ? 'lent' : 'ok'}">${b.status === 'lent' ? 'Lent out' : 'Available'}</span><h2 style="margin-top:10px">${esc(b.title)}</h2><p class="meta">${esc(b.author || 'Author unknown')} · ${esc(b.genre)}</p><p style="margin:0">Owned by <b>${esc(who)}</b></p></div></div>${b.description ? `<p class="desc">${esc(b.description)}</p>` : ''}${b.rating || b.review ? `<div class="take"><b>${esc(mine ? 'Your' : b.ownerName + '’s')} take</b> ${stars(b.rating)}${b.review ? `<div class="quote">“${esc(b.review)}”</div>` : ''}</div>` : ''}</div><div class="card">${act}</div></div>`;
  if (keep && $('#bnote')) $('#bnote').value = keep;
}
function renderMine() {
  if (!me) return;
  const kept = {}; document.querySelectorAll('[data-reply]').forEach(x => kept[x.dataset.reply] = x.value);
  const inc = incoming.filter(r => r.status === 'pending').sort((a, b) => ms(b.createdAt) - ms(a.createdAt)), loans = incoming.filter(r => r.status === 'approved'), out = outgoing.filter(r => r.status !== 'returned').sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const badge = $('#badge'); badge.hidden = !inc.length; badge.textContent = inc.length;
  const none = t => `<p class="note">${t}</p>`;
  $('#incoming').innerHTML = inc.length ? inc.map(r => `<div class="item"><div class="t"><b>${esc(r.bookTitle)}</b><div>${esc(r.requesterName)} (${esc(r.requesterEmail)}) asked on ${esc(day(r.createdAt))}</div>${r.note ? `<div class="quote">“${esc(r.note)}”</div>` : ''}<input data-reply="${esc(r.id)}" maxlength="300" placeholder="Reply, like a pickup time and place" style="margin-top:8px"></div><div class="row"><button data-approve="${esc(r.id)}">Lend it</button><button class="ghost" data-decline="${esc(r.id)}">Not now</button></div></div>`).join('') : none('No requests right now.');
  $('#loans').innerHTML = loans.length ? loans.map(r => `<div class="item"><div class="t"><b>${esc(r.bookTitle)}</b><div>With ${esc(r.requesterName)} (${esc(r.requesterEmail)}) since ${esc(day(r.updatedAt || r.createdAt))}</div></div><button class="ghost" data-returned="${esc(r.id)}">Mark returned</button></div>`).join('') : none('Nothing out on loan.');
  const lab = { pending: 'Waiting', approved: 'Yes, it’s yours to borrow', declined: 'Not this time' };
  $('#outgoing').innerHTML = out.length ? out.map(r => `<div class="item"><div class="t"><b>${esc(r.bookTitle)}</b><div>From ${esc(r.ownerName)} · <span class="tag ${r.status === 'approved' ? 'ok' : r.status === 'declined' ? 'lent' : ''}">${esc(lab[r.status] || r.status)}</span></div>${r.reply ? `<div class="quote">${esc(r.ownerName)}: “${esc(r.reply)}”</div>` : ''}${r.status === 'approved' && r.ownerEmail ? `<div class="note">Reach ${esc(r.ownerName)} at ${esc(r.ownerEmail)}</div>` : ''}</div>${r.status === 'pending' ? `<button class="ghost" data-cancel="${esc(r.id)}">Cancel</button>` : ''}</div>`).join('') : none('You haven’t asked for anything yet.');
  const mb = books.filter(b => b.ownerId === me.uid);
  $('#mybooks').innerHTML = mb.length ? mb.map(b => `<div class="item"><div class="lead">${cov(b, 1)}<div class="t"><b>${esc(b.title)}</b><div>${esc(b.author || 'Author unknown')} · ${esc(b.genre)} · <span class="tag ${b.status === 'lent' ? 'lent' : 'ok'}">${b.status === 'lent' ? 'Lent to ' + esc(b.lentToName) : 'On your shelf'}</span></div>${stars(b.rating)}</div></div><div class="row" style="margin:0">${editing === b.id ? '' : `<button class="ghost" data-edit="${esc(b.id)}">Edit, rate &amp; cover</button>`}<button class="warn" data-remove="${esc(b.id)}">Remove</button></div>${editing === b.id ? editorHTML(b) : ''}</div>`).join('') : none('No books yet. <a href="#add">Add your first.</a>');
  document.querySelectorAll('[data-reply]').forEach(x => { if (kept[x.dataset.reply]) x.value = kept[x.dataset.reply]; });
}
function editorHTML(b) {
  const v = { ...b, ...ed };
  const photo = 'coverPhoto' in ed ? ed.coverPhoto : b.coverPhoto, url = 'coverUrl' in ed ? ed.coverUrl : b.coverUrl;
  const opts = coverFor === b.id ? coverOpts : [];
  return `<div class="editor card"><label>Cover</label><div class="lead">${cov({ ...b, coverPhoto: photo, coverUrl: url }, 1)}<div class="row" style="margin:0"><button type="button" class="ghost" id="edFindCovers">Find covers online</button><label class="ghostbtn">${photo ? 'Change photo' : 'Use my own photo'}<input type="file" accept="image/*" data-cover style="position:absolute;opacity:0;width:1px;height:1px"></label>${photo ? '<button type="button" class="ghost" id="edNoPhoto">Remove my photo</button>' : ''}</div></div><p class="note" id="edCoverNote">Pick a cover from the web, or snap the front of your copy.</p>${opts.length ? `<div class="covopts" role="group" aria-label="Covers found online">${opts.map((u, i) => `<button type="button" class="covopt${u === url && !photo ? ' on' : ''}" data-covopt="${i}" aria-label="Use cover ${i + 1}" aria-pressed="${u === url && !photo}"><img src="${esc(u)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
  <label>Your rating</label><div class="starpick" role="group" aria-label="Your rating">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-star="${n}" aria-label="${n} star${n > 1 ? 's' : ''}" aria-pressed="${v.rating === n}">${n <= v.rating ? '★' : '☆'}</button>`).join('')}</div>
  <label for="edTitle">Title</label><input id="edTitle" data-ed="title" maxlength="200" value="${esc(v.title)}">
  <label for="edAuthor">Author</label><input id="edAuthor" data-ed="author" maxlength="120" value="${esc(v.author)}">
  <label for="edRev">Your take (what neighbors should know)</label><textarea id="edRev" data-ed="review" maxlength="600">${esc(v.review)}</textarea>
  <label for="edGenre">Genre</label><select id="edGenre" data-ed="genre">${GENRES.map(g => `<option${g === v.genre ? ' selected' : ''}>${esc(g)}</option>`).join('')}</select>
  <label for="edDesc">Description</label><textarea id="edDesc" data-ed="description" maxlength="1500">${esc(v.description)}</textarea>
  <div class="row" style="margin:0"><button type="button" class="ghost" id="edFill">Fill in genre &amp; description</button><span class="note" id="edFillNote"></span></div>
  <div class="row"><button type="button" id="edSave">Save</button><button type="button" class="ghost" id="edCancel">Cancel</button></div></div>`;
}

/* browse + borrow */
$('#q').oninput = renderShelf; $('#genre').onchange = renderShelf; $('#avail').onchange = renderShelf;
$('#case').onclick = e => { const s = e.target.closest('.sp'); if (!s) return; sel = s.dataset.id; renderShelf(); renderDetail(); $('#detail').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'nearest' }); };
/* invites */
function renderInvites() {
  const el = $('#invites'); if (!el || !me) return;
  $('#siteLink').textContent = location.origin + location.pathname;
  el.innerHTML = invites.length ? invites.map(i => `<div class="item"><div class="t"><b>${esc(i.email)}</b><div>Invited ${esc(day(i.createdAt))}</div></div><button class="ghost" data-uninvite="${esc(i.id)}">Remove</button></div>`).join('') : '<p class="note">You haven’t invited anyone yet.</p>';
}
$('#inviteForm').onsubmit = async e => {
  e.preventDefault(); const st = $('#inviteStatus'); const email = $('#inviteEmail').value.trim().toLowerCase();
  if (!EMAIL.test(email)) { st.textContent = 'Please check that email address.'; return; }
  if (BERKELEY.test(email)) { st.textContent = 'Berkeley emails can already sign in. Just send them the link below.'; return; }
  try {
    await setDoc(doc(db, 'invites', email), { email, invitedBy: me.uid, invitedByName: myName, createdAt: serverTimestamp() });
    $('#inviteEmail').value = ''; st.textContent = `Invited ${email}. Send them the link below and have them sign in with that exact email.`;
  } catch { st.textContent = 'That invite didn’t save. They may already be invited, or check your connection.'; }
};

document.addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t || !me) return; const ds = t.dataset;
  if (t.id === 'borrow') {
    const b = books.find(x => x.id === sel); if (!b) return; t.disabled = true;
    try { await addDoc(collection(db, 'requests'), { bookId: b.id, bookTitle: b.title, ownerId: b.ownerId, ownerName: b.ownerName, ownerEmail: '', requesterId: me.uid, requesterName: myName, requesterEmail: me.email, note: ($('#bnote')?.value || '').trim().slice(0, 500), status: 'pending', reply: '', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }); toast('Asked! You’ll see the answer under My shelf.'); }
    catch { fail(); t.disabled = false; }
  } else if (ds.uninvite) { deleteDoc(doc(db, 'invites', ds.uninvite)).then(() => toast('Invite removed.')).catch(fail);
  } else if (ds.cancel) { deleteDoc(doc(db, 'requests', ds.cancel)).catch(fail); }
  else if (ds.approve || ds.decline) {
    const id = ds.approve || ds.decline, r = incoming.find(x => x.id === id); if (!r) return;
    const reply = (document.querySelector(`[data-reply="${CSS.escape(id)}"]`)?.value || '').trim().slice(0, 300); t.disabled = true;
    try {
      await updateDoc(doc(db, 'requests', id), { status: ds.approve ? 'approved' : 'declined', reply, ownerEmail: ds.approve ? me.email : '', updatedAt: serverTimestamp() });
      if (ds.approve) await updateDoc(doc(db, 'books', r.bookId), { status: 'lent', lentTo: r.requesterId, lentToName: r.requesterName });
      toast(ds.approve ? `Lent! ${r.requesterName} can now see your email to arrange pickup.` : 'Let them know, kindly done.');
    } catch { fail(); t.disabled = false; }
  } else if (ds.returned) {
    const r = incoming.find(x => x.id === ds.returned); if (!r) return; t.disabled = true;
    try { await updateDoc(doc(db, 'requests', r.id), { status: 'returned', updatedAt: serverTimestamp() }); await updateDoc(doc(db, 'books', r.bookId), { status: 'available', lentTo: '', lentToName: '' }); } catch { fail(); t.disabled = false; }
  } else if (ds.remove) {
    if (t.textContent !== 'Remove for good?') { t.textContent = 'Remove for good?'; return; }
    deleteDoc(doc(db, 'books', ds.remove)).catch(fail);
  } else if (ds.edit) { editing = ds.edit; ed = {}; coverOpts = []; coverFor = null; renderMine(); }
  else if (ds.star) { const b = books.find(x => x.id === editing); const n = +ds.star; ed.rating = ({ ...b, ...ed }.rating === n) ? 0 : n; renderMine(); }
  else if (t.id === 'edNoPhoto') { ed.coverPhoto = ''; renderMine(); }
  else if (t.id === 'edFill') { const b = books.find(x => x.id === editing); if (!b) return; t.disabled = true; $('#edFillNote').textContent = 'Looking it up…';
    try { const f = await enrich({ title: b.title, author: b.author, isbn: b.isbn || '', olKey: '', coverUrl: b.coverUrl, description: '', subjects: b.subjects || [] });
      const v = { ...b, ...ed }; let got = 0;
      if (f.description && !String(v.description || '').trim()) { ed.description = f.description.slice(0, 1500); got++; }
      if (!WEAK(f.genre) && (WEAK(v.genre) || v.genre === 'Fiction' && f.genre !== 'Fiction')) { ed.genre = f.genre; got++; }
      if (f.subjects?.length) ed.subjects = f.subjects.slice(0, 30);
      renderMine(); const n = $('#edFillNote'); if (n) n.textContent = got ? 'Filled in. Check it over, then press Save.' : 'Nothing new found online. You can type it in yourself.';
    } catch { const n = $('#edFillNote'); if (n) n.textContent = 'Couldn’t look it up right now. Try again in a moment.'; t.disabled = false; } }
  else if (t.id === 'edFindCovers') { const b = books.find(x => x.id === editing); if (!b) return; t.disabled = true; const note = $('#edCoverNote'); if (note) note.textContent = 'Looking for covers…';
    const found = await findCovers(b); coverFor = b.id; coverOpts = found; renderMine(); const n = $('#edCoverNote'); if (n) n.textContent = found.length ? `Found ${found.length}. Tap one to use it.` : 'No covers found online. You can snap your own instead.'; }
  else if (ds.covopt != null) { const u = coverOpts[+ds.covopt]; if (u) { ed.coverUrl = u; ed.coverPhoto = ''; renderMine(); const n = $('#edCoverNote'); if (n) n.textContent = 'Cover picked. Press Save to keep it.'; } }
  else if (t.id === 'edCancel') { editing = null; ed = {}; renderMine(); }
  else if (t.id === 'edSave') {
    const id = editing, ch = {}; for (const k of ['title', 'author', 'rating', 'review', 'genre', 'description', 'coverPhoto', 'coverUrl', 'subjects']) if (k in ed) ch[k] = typeof ed[k] === 'string' ? ed[k].trim() : ed[k];
    if ('title' in ch && !ch.title) { toast('A book needs a title.'); return; }
    if (ch.title) ch.title = ch.title.slice(0, 200); if ('author' in ch) ch.author = ch.author.slice(0, 120);
    editing = null; ed = {}; renderMine(); if (Object.keys(ch).length) updateDoc(doc(db, 'books', id), ch).then(() => toast('Saved.')).catch(fail);
  } else if (ds.add != null) { const r = results[+ds.add]; if (r) addBook(r, t); }
  else if (ds.pick != null) { const b = picks[+ds.pick]; if (!b) return; sel = b.id; location.hash = '#browse'; setTimeout(() => { render(); $('#detail').scrollIntoView({ block: 'start' }); }, 30); }
});
$('#mybooks').addEventListener('input', e => { const k = e.target.dataset?.ed; if (k) ed[k] = e.target.value; });
$('#mybooks').addEventListener('change', async e => {
  const k = e.target.dataset?.ed; if (k) { ed[k] = e.target.value; return; }
  if (e.target.matches('[data-cover]')) { const f = e.target.files[0]; if (!f) return; const note = $('#edCoverNote'); if (note) note.textContent = 'Shrinking your photo…';
    try { ed.coverPhoto = await shrinkCover(f); renderMine(); } catch { if (note) note.textContent = 'That photo didn’t work. Try another one.'; } }
});
/* find cover options online: Open Library editions plus Google Books (free, no key) */
async function findCovers(b) {
  const out = [], add = u => { u = safeImg(u); if (u && !out.includes(u)) out.push(u); };
  const q = `title=${encodeURIComponent(b.title)}${b.author ? '&author=' + encodeURIComponent(b.author) : ''}`;
  try {
    const j = await getJSON(`https://openlibrary.org/search.json?${q}&fields=key,cover_i&limit=5`);
    for (const d of j.docs || []) if (d.cover_i) add(`https://covers.openlibrary.org/b/id/${Number(d.cover_i) | 0}-M.jpg`);
    const key = (j.docs || []).map(d => d.key).find(k => /^\/works\/OL\d+W$/.test(k || ''));
    if (key) { const e = await getJSON(`https://openlibrary.org${key}/editions.json?limit=40`); for (const ed of e.entries || []) for (const c of (ed.covers || []).slice(0, 1)) if (Number(c) > 0) add(`https://covers.openlibrary.org/b/id/${Number(c) | 0}-M.jpg`); }
  } catch { }
  try {
    const g = await getJSON('https://www.googleapis.com/books/v1/volumes?maxResults=10&q=' + encodeURIComponent(`intitle:${b.title}${b.author ? ' inauthor:' + b.author : ''}`));
    for (const it of g.items || []) add(String(it.volumeInfo?.imageLinks?.thumbnail || '').replace(/^http:/, 'https:'));
  } catch { }
  return out.slice(0, 12);
}
/* free covers: shrink to a small JPEG in the browser and store it with the book (no paid file storage) */
async function shrinkCover(file) {
  const bm = await createImageBitmap(file); const W = 240, H = 360; const c = document.createElement('canvas'); c.width = W; c.height = H;
  const r = Math.max(W / bm.width, H / bm.height), w = bm.width * r, h = bm.height * r; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.drawImage(bm, (W - w) / 2, (H - h) / 2, w, h);
  for (const q of [0.78, 0.65, 0.5]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 140000) return d; }
  throw new Error('too big');
}

/* covers + descriptions from Open Library, with Google Books as a fallback */
const strip = s => { const t = new DOMParser().parseFromString(String(s || ''), 'text/html').body.textContent || ''; return t.split(/\n-{3,}/)[0].replace(/\[(.*?)\]\(.*?\)/g, '$1').trim().slice(0, 1500); };
function guessGenre(subjects) {
  const s = subjects.join(' | ').toLowerCase();
  const map = [[/mystery|detective|thriller|crime|suspense/, 'Mystery & thriller'], [/science fiction|fantasy|dragons|magic|dystopia/, 'Sci-fi & fantasy'], [/romance|love stor/, 'Romance'], [/biograph|memoir|autobiograph/, 'Biography & memoir'], [/cook|recipe/, 'Cooking'], [/juvenile|children|young adult/, 'Kids & YA'], [/poetry|poems/, 'Poetry'], [/business|economics|management|entrepreneur|leadership|marketing/, 'Business'], [/self-help|personal development|success|habits/, 'Self-help'], [/science|health|medicine|psychology|biology|physics/, 'Science & health'], [/history/, 'History'], [/fiction|novel/, 'Fiction']];
  for (const [re, g] of map) if (re.test(s)) return g;
  return subjects.length ? 'Nonfiction' : 'Other';
}
const WEAK = g => !g || g === 'Other' || g === 'Nonfiction';
// Description words are a weaker signal than subject tags, so only the clearer ones count.
function genreFromText(t) {
  const s = String(t || '').toLowerCase();
  const map = [[/\b(murder|detective|thriller|killer|investigat)/, 'Mystery & thriller'], [/\b(fantasy|wizard|dragon|magic|galaxy|starship|dystopia|alien)/, 'Sci-fi & fantasy'], [/\b(memoir|autobiograph|biography of|life of)/, 'Biography & memoir'], [/\b(recipes|cookbook|cooking)/, 'Cooking'], [/\b(poems|poetry)/, 'Poetry'], [/\b(business|leaders|startup|company|entrepreneur|management)/, 'Business'], [/\b(habits|self-help|your life|productivity)/, 'Self-help'], [/\b(scientist|science|brain|health|medicine|evolution)/, 'Science & health'], [/\b(history|historian|century|war)\b/, 'History'], [/\b(romance|falls in love|love story)/, 'Romance'], [/\b(novel|story of)/, 'Fiction']];
  for (const [re, g] of map) if (re.test(s)) return g;
  return '';
}
function pickGenre(b) {
  if (b.genreSet && GENRES.includes(b.genre)) return b.genre;
  const g = guessGenre(b.subjects || []);
  if (!WEAK(g)) return g;
  return genreFromText(b.description) || g;
}
async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); }
const OLF = 'key,title,author_name,cover_i,isbn,subject';
const fromOL = (d, isbn) => ({ title: String(d.title || ''), author: String((d.author_name || [])[0] || ''), coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${Number(d.cover_i) | 0}-M.jpg` : '', olKey: /^\/works\/OL\d+W$/.test(d.key || '') ? d.key : '', isbn: isbn || String((d.isbn || [])[0] || ''), genre: guessGenre(d.subject || []), subjects: (d.subject || []).slice(0, 30).map(x => String(x).toLowerCase().slice(0, 60)), description: '' });
async function googleLookup(q) {
  try { const u = 'https://www.googleapis.com/books/v1/volumes?maxResults=1&q=' + encodeURIComponent(q);
    let j; try { j = await getJSON(u); } catch { j = await getJSON(u + '&key=' + encodeURIComponent(firebaseConfig.apiKey)); }
    const v = j.items?.[0]?.volumeInfo; if (!v) return null;
    return { title: String(v.title || ''), author: String((v.authors || [])[0] || ''), coverUrl: safeImg(String(v.imageLinks?.thumbnail || '').replace(/^http:/, 'https:')), description: strip(v.description), genre: guessGenre(v.categories || []), subjects: (v.categories || []).slice(0, 10).map(x => String(x).toLowerCase().slice(0, 60)), isbn: '' }; } catch { return null; }
}
async function enrich(b, light) {
  const subj = new Set((b.subjects || []).map(x => String(x).toLowerCase().slice(0, 60)));
  if (!b.olKey && b.title) {
    try { const j = await getJSON(`https://openlibrary.org/search.json?title=${encodeURIComponent(b.title)}${b.author ? '&author=' + encodeURIComponent(b.author) : ''}&fields=${OLF}&limit=1`); const d = j.docs?.[0];
      if (d) { const o = fromOL(d); b.olKey = o.olKey; b.coverUrl ||= o.coverUrl; b.author ||= o.author; b.isbn ||= o.isbn; o.subjects.forEach(x => subj.add(x)); } } catch { }
  }
  if (b.olKey) {
    try { const w = await getJSON(`https://openlibrary.org${b.olKey}.json`); const d = typeof w.description === 'object' ? w.description?.value : w.description;
      if (d && !b.description) b.description = strip(d);
      (w.subjects || []).slice(0, 40).forEach(x => subj.add(String(x).toLowerCase().slice(0, 60))); } catch { }
  }
  b.subjects = [...subj].slice(0, 30);
  if (!light && (!b.description || !b.coverUrl || WEAK(pickGenre(b)))) {
    const g = await googleLookup(b.isbn ? 'isbn:' + b.isbn : `intitle:${b.title}${b.author ? ' inauthor:' + b.author : ''}`);
    if (g) { b.description ||= g.description; b.coverUrl ||= g.coverUrl; g.subjects.forEach(x => subj.add(x)); b.subjects = [...subj].slice(0, 30); }
  }
  b.genre = pickGenre(b);
  return b;
}
async function byIsbn(isbn) {
  try { const j = await getJSON(`https://openlibrary.org/search.json?isbn=${isbn}&fields=${OLF}&limit=1`); if (j.docs?.length) return enrich(fromOL(j.docs[0], isbn)); } catch { }
  const g = await googleLookup('isbn:' + isbn); if (g) { g.isbn = isbn; return g; }
  return null;
}
async function search(q) {
  const j = await getJSON(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&fields=${OLF}&limit=8`);
  return (j.docs || []).filter(d => d.title).map(d => fromOL(d));
}
function renderResults() {
  $('#results').innerHTML = results.map((r, i) => `<div class="res">${cov(r, 1)}<div><h3>${esc(r.title)}</h3><p class="meta" style="margin:4px 0 8px">${esc(r.author || 'Author unknown')} · ${esc(r.genre)}</p>${r.description ? `<p class="note" style="margin:0 0 8px">${esc(r.description.slice(0, 220))}${r.description.length > 220 ? '…' : ''}</p>` : ''}<button data-add="${i}">Add to my shelf</button></div></div>`).join('');
}
async function addBook(r, btn) {
  if (btn) { btn.disabled = true; btn.textContent = 'Adding…'; }
  try {
    const full = (r.description && !WEAK(r.genre)) ? { ...r } : await enrich({ ...r });
    await addDoc(collection(db, 'books'), { ownerId: me.uid, ownerName: myName, title: full.title.slice(0, 200), author: full.author.slice(0, 120), genre: GENRES.includes(full.genre) ? full.genre : 'Other', description: String(full.description || '').slice(0, 1500), coverUrl: safeImg(full.coverUrl), coverPhoto: '', subjects: (full.subjects || []).slice(0, 30).map(x => String(x).toLowerCase().slice(0, 60)), isbn: String(full.isbn || '').slice(0, 20), rating: 0, review: '', status: 'available', lentTo: '', lentToName: '', createdAt: serverTimestamp() });
    if (btn) btn.textContent = 'Added ✓'; toast(`Added ${full.title}. Rate it under My shelf.`);
  } catch { if (btn) { btn.disabled = false; btn.textContent = 'Add to my shelf'; } fail(); }
}
$('#searchForm').onsubmit = async e => {
  e.preventDefault(); const q = $('#sq').value.trim(), st = $('#searchStatus'); if (!q) return; st.textContent = 'Searching…';
  try { results = await search(q); st.textContent = results.length ? 'Pick yours:' : 'No matches. Try fewer words, or add it by hand.'; renderResults();
    const mine = results; mine.forEach(r => enrich(r, true).then(() => { if (results === mine) renderResults(); }).catch(() => { })); }
  catch { st.textContent = 'Search isn’t responding right now. Try again in a moment.'; }
};
$('#manual').onsubmit = e => { e.preventDefault(); const title = $('#mt').value.trim(); if (!title) return; addBook({ title, author: $('#ma').value.trim(), genre: $('#mg').value, genreSet: !!$('#mg').value, coverUrl: '', isbn: '', olKey: '', description: '' }); $('#mt').value = $('#ma').value = ''; };

/* barcode scanning: tries several crops and sizes of a photo, or scans live from the camera */
const isbnOk = s => /^97[89]\d{10}$/.test(s);
function isbn10to13(d) { const b = '978' + d.slice(0, 9); let sum = 0; for (let i = 0; i < 12; i++) sum += +b[i] * (i % 2 ? 3 : 1); return b + ((10 - sum % 10) % 10); }
function cleanIsbn(raw) {
  const d = String(raw || '').toUpperCase().replace(/[^0-9X]/g, '');
  if (isbnOk(d)) return d;
  if (/^\d{9}[\dX]$/.test(d)) return isbn10to13(d);
  return '';
}
async function loadZX() {
  if (!window.ZXing) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js'; s.onload = ok; s.onerror = no; document.head.append(s); });
  return window.ZXing;
}
function zxHints(ZX) { return new Map([[ZX.DecodeHintType.TRY_HARDER, true], [ZX.DecodeHintType.POSSIBLE_FORMATS, [ZX.BarcodeFormat.EAN_13, ZX.BarcodeFormat.UPC_A, ZX.BarcodeFormat.EAN_8]]]); }
// Phone photos are big, tilted and often have the barcode off to one side, so try a few versions.
function photoVariants(bm) {
  const out = [], W = bm.width, H = bm.height;
  const make = (sx, sy, sw, sh, max, rot, boost) => {
    const k = Math.min(1, max / Math.max(sw, sh)), w = Math.round(sw * k), h = Math.round(sh * k);
    const c = document.createElement('canvas'); c.width = rot ? h : w; c.height = rot ? w : h; const x = c.getContext('2d');
    if (boost) x.filter = 'grayscale(1) contrast(1.8)';
    if (rot) { x.translate(h, 0); x.rotate(Math.PI / 2); }
    x.drawImage(bm, sx, sy, sw, sh, 0, 0, w, h); return c;
  };
  out.push(make(0, 0, W, H, 1400), make(0, 0, W, H, 900));
  out.push(make(W * .15, H * .15, W * .7, H * .7, 1200), make(0, H * .25, W, H * .5, 1400));
  out.push(make(0, 0, W, H, 1200, false, true), make(0, 0, W, H, 1200, true), make(W * .15, H * .15, W * .7, H * .7, 1200, true, true));
  return out;
}
async function readBarcode(file) {
  const bm = await createImageBitmap(file), vars = photoVariants(bm);
  if ('BarcodeDetector' in window) {
    try { const bd = new BarcodeDetector({ formats: ['ean_13', 'upc_a', 'ean_8'] });
      for (const c of [bm, ...vars]) { const v = (await bd.detect(c)).map(f => cleanIsbn(f.rawValue)).find(Boolean); if (v) return v; } } catch { }
  }
  const ZX = await loadZX(); const reader = new ZX.BrowserMultiFormatReader(zxHints(ZX));
  for (const c of vars) { try { const v = cleanIsbn((await reader.decodeFromImageUrl(c.toDataURL('image/jpeg', .9))).getText()); if (v) return v; } catch { } }
  return '';
}
async function showIsbn(isbn) {
  const st = $('#scanStatus'); st.textContent = `Found ISBN ${isbn}. Looking it up…`;
  const b = await byIsbn(isbn);
  if (!b) { st.textContent = `ISBN ${isbn} isn’t in the book databases. Search by title or add it by hand.`; return; }
  results = [b]; renderResults(); st.textContent = 'Is this the one?';
}
let live = null;
function stopLive() { if (live) { try { live.reset(); } catch { } live = null; } $('#scanBox').hidden = true; $('#liveScan').hidden = false; }
$('#liveScan').onclick = async () => {
  const st = $('#scanStatus'); st.textContent = 'Starting the camera…';
  try {
    const ZX = await loadZX(); live = new ZX.BrowserMultiFormatReader(zxHints(ZX), 300);
    $('#scanBox').hidden = false; $('#liveScan').hidden = true;
    await live.decodeFromConstraints({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }, $('#scanVideo'), res => {
      const v = res && cleanIsbn(res.getText()); if (!v || !live) return;
      stopLive(); if (navigator.vibrate) navigator.vibrate(60); showIsbn(v).catch(() => st.textContent = 'Something went wrong looking that up. Try again.');
    });
    st.textContent = 'Point the camera at the barcode on the back. Hold steady about a hand’s width away.';
  } catch { stopLive(); st.textContent = 'Couldn’t open the camera. Allow camera access, or take a photo instead.'; }
};
$('#scanStop').onclick = () => { stopLive(); $('#scanStatus').textContent = ''; };
addEventListener('hashchange', () => { if (live && location.hash !== '#add') stopLive(); });
$('#isbnForm').onsubmit = e => {
  e.preventDefault(); const v = cleanIsbn($('#isbnIn').value);
  if (!v) { $('#scanStatus').textContent = 'That doesn’t look like an ISBN. It’s the 10 or 13 digit number above the barcode.'; return; }
  $('#isbnIn').value = ''; showIsbn(v).catch(() => $('#scanStatus').textContent = 'Something went wrong looking that up. Try again.');
};
$('#scan').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; const st = $('#scanStatus'); st.textContent = 'Reading the barcode…';
  try {
    const isbn = await readBarcode(f);
    if (!isbn) { st.textContent = 'Couldn’t read a barcode in that photo. Try Scan with camera, or type the number under the barcode.'; return; }
    await showIsbn(isbn);
  } catch { st.textContent = 'Something went wrong reading that photo. Try again.'; }
};

/* find a book: free mood + theme matching over the shared shelf (no AI) */
const STOP = new Set('a an the and or for of to in on with about like me i my some something book books read reads want looking good great new by is that this it im i\'m need any one get give recommend recommendation please kind type sort really very bit little'.split(' '));
const MOODS = [
  [['cozy', 'cosy', 'comfort', 'comforting', 'warm', 'wholesome', 'heartwarming', 'gentle', 'rainy', 'rain', 'winter', 'snowy', 'feel-good', 'feelgood', 'soothing'], ['cozy', 'comfort', 'friendship', 'small town', 'village', 'cottage', 'found family', 'humor', 'domestic', 'heartwarming', 'tea', 'bookshop', 'bakery', 'love stories', 'cats'], ['Fiction', 'Romance']],
  [['page-turner', 'pageturner', 'gripping', 'suspense', 'suspenseful', 'thrilling', 'twisty', 'twist', 'twists', 'unputdownable', 'binge', 'addictive', 'fast', 'fast-paced'], ['thriller', 'suspense', 'mystery', 'crime', 'detective', 'psychological', 'murder'], ['Mystery & thriller']],
  [['flight', 'plane', 'airport', 'beach', 'vacation', 'holiday', 'trip', 'pool', 'summer'], ['thriller', 'suspense', 'mystery', 'romance', 'humor', 'adventure', 'summer', 'beach'], ['Mystery & thriller', 'Romance'], 'easy to get lost in'],
  [['scary', 'spooky', 'creepy', 'horror', 'haunted', 'halloween', 'dark', 'eerie'], ['horror', 'ghost', 'ghosts', 'supernatural', 'gothic', 'haunted houses', 'vampires', 'witches', 'occult'], []],
  [['funny', 'hilarious', 'light', 'lighthearted', 'fun', 'laugh', 'humor', 'humour', 'witty', 'silly'], ['humor', 'humorous', 'comedy', 'satire', 'wit and humor', 'comic'], []],
  [['sad', 'cry', 'tearjerker', 'emotional', 'moving', 'heartbreaking', 'grief', 'devastating'], ['grief', 'loss', 'death', 'tragedy', 'family', 'mothers and daughters', 'illness', 'emotional'], []],
  [['romantic', 'romance', 'love', 'swoon', 'swoony', 'rom-com', 'romcom', 'spicy', 'date'], ['romance', 'love', 'love stories', 'relationships', 'man-woman relationships', 'dating'], ['Romance']],
  [['adventure', 'epic', 'quest', 'journey', 'escapist', 'escape', 'escapism'], ['adventure', 'quest', 'voyages', 'exploration', 'fantasy', 'epic'], ['Sci-fi & fantasy']],
  [['magic', 'magical', 'dragons', 'fae', 'fairy', 'wizard', 'fantasy', 'myth', 'mythology', 'romantasy'], ['fantasy', 'magic', 'dragons', 'wizards', 'mythology', 'fairy tales', 'witches'], ['Sci-fi & fantasy']],
  [['space', 'future', 'futuristic', 'scifi', 'sci-fi', 'robots', 'aliens', 'dystopian', 'dystopia', 'ai'], ['science fiction', 'space', 'robots', 'artificial intelligence', 'dystopia', 'dystopias', 'time travel', 'extraterrestrial', 'life on other planets'], ['Sci-fi & fantasy']],
  [['inspiring', 'inspirational', 'motivating', 'motivational', 'uplifting', 'hopeful', 'growth', 'productivity', 'habits'], ['self-help', 'success', 'motivation', 'inspiration', 'personal development', 'leadership', 'habits', 'memoir'], ['Self-help', 'Biography & memoir']],
  [['smart', 'thought-provoking', 'thoughtful', 'ideas', 'deep', 'philosophical', 'big', 'learn', 'learning', 'curious'], ['philosophy', 'science', 'psychology', 'economics', 'ethics', 'society', 'history', 'sociology'], ['Nonfiction', 'Science & health', 'History']],
  [['true', 'real', 'nonfiction', 'non-fiction', 'factual'], [], ['Nonfiction', 'Biography & memoir', 'History', 'Science & health', 'Business']],
  [['classic', 'classics', 'timeless', 'literary', 'literature'], ['classic', 'classics', 'classic literature', 'literature', 'literary fiction'], ['Fiction']],
  [['kids', 'kid', 'children', 'child', 'teen', 'teens', 'ya', 'young', 'picture'], ['juvenile', 'children', 'young adult', 'picture books'], ['Kids & YA']],
  [['food', 'cook', 'cooking', 'recipes', 'recipe', 'baking', 'bake', 'chef', 'eat', 'eating'], ['cooking', 'recipes', 'food', 'baking', 'cookbooks'], ['Cooking']],
  [['career', 'work', 'business', 'startup', 'startups', 'mba', 'money', 'leadership', 'management', 'founder', 'tech'], ['business', 'management', 'entrepreneurship', 'leadership', 'economics', 'finance', 'success in business'], ['Business']],
  [['health', 'wellness', 'body', 'brain', 'mind', 'fitness', 'sleep', 'nutrition', 'medicine'], ['health', 'medicine', 'psychology', 'neuroscience', 'nutrition', 'physical fitness'], ['Science & health']],
  [['history', 'historical', 'war', 'wwii', 'ww2', 'ancient', 'past', 'period'], ['history', 'historical fiction', 'war', 'world war, 1939-1945', 'ancient'], ['History']],
  [['poems', 'poem', 'poetry', 'verse'], ['poetry', 'poems'], ['Poetry']],
  [['memoir', 'memoirs', 'biography', 'life', 'story', 'stories'], ['biography', 'memoir', 'autobiography'], ['Biography & memoir']],
  [['california', 'berkeley', 'bay', 'francisco', 'oakland', 'west'], ['california', 'san francisco', 'berkeley', 'oakland'], []],
];
const norm = w => w.replace(/'s$/, '').replace(/(ies)$/, 'y').replace(/([^s])s$/, '$1');
const hasWord = (txt, w) => { const t = ' ' + txt.toLowerCase().replace(/[^a-z0-9'&-]+/g, ' ') + ' '; return t.includes(' ' + w + ' ') || (w.length > 4 && t.includes(' ' + norm(w))); };
$('#findForm').onsubmit = e => {
  e.preventDefault(); const st = $('#findStatus');
  const words = $('#fq').value.toLowerCase().split(/[^a-z0-9'-]+/).filter(w => w.length > 1 && !STOP.has(w));
  if (!words.length) { st.textContent = 'Add a word or two about what you’re in the mood for.'; return; }
  const moods = MOODS.filter(([trig]) => words.some(w => trig.includes(w) || trig.includes(norm(w))));
  const moodWords = new Set(moods.flatMap(([trig]) => trig));
  const plain = words.filter(w => !moodWords.has(w) && !moodWords.has(norm(w)));
  const score = b => {
    let s = 0; const why = new Set(); const subj = (b.subjects || []).join(' | ');
    for (const w of plain) {
      if (hasWord(b.title, w) || hasWord(b.author, w)) { s += 5; why.add(w); }
      else if (hasWord(b.genre, w) || hasWord(subj, w)) { s += 3; why.add(w); }
      else if (hasWord(b.review, w)) { s += 2; why.add(w); }
      else if (hasWord(b.description, w)) { s += 1; why.add(w); }
    }
    for (const [trig, terms, genres, nice] of moods) {
      const label = nice || trig.find(t => words.includes(t)) || trig[0]; let hit = 0;
      if (genres.includes(b.genre)) hit += 2;
      for (const t of terms) { if (subj.includes(t)) { hit += 2; break; } }
      for (const t of terms) { if (hasWord(b.review, t)) { hit += 1.5; break; } }
      for (const t of terms) { if (hasWord(b.description, t)) { hit += 1; break; } }
      if (hit) { s += hit; why.add(label); }
    }
    if (s) { s += b.rating * .4; if (b.status === 'available') s += .6; }
    return [s, [...why]];
  };
  const scored = books.filter(b => b.ownerId !== me.uid).map(b => [b, ...score(b)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
  picks = scored.map(x => x[0]);
  st.textContent = picks.length ? `${picks.length} ${picks.length === 1 ? 'book' : 'books'} on neighbors’ shelves could fit:` : 'Nothing on neighbors’ shelves fits yet. Try different words, like a genre or a mood.';
  $('#picks').innerHTML = scored.map(([b, , why], i) => `<div class="res">${cov(b, 1)}<div><h3>${esc(b.title)}</h3><p class="meta" style="margin:4px 0 6px">${esc(b.author || 'Author unknown')} · owned by <b>${esc(b.ownerName)}</b> ${stars(b.rating)} · <span class="tag ${b.status === 'lent' ? 'lent' : 'ok'}">${b.status === 'lent' ? 'Lent out' : 'Available'}</span></p><p class="why">Matches: ${esc(why.join(', '))}</p>${b.review ? `<p class="quote" style="margin:0 0 8px">${esc(b.ownerName)}: “${esc(b.review.slice(0, 160))}${b.review.length > 160 ? '…' : ''}”</p>` : b.description ? `<p class="note" style="margin:0 0 8px">${esc(b.description.slice(0, 200))}${b.description.length > 200 ? '…' : ''}</p>` : ''}<button class="ghost" data-pick="${i}">See it and ask to borrow</button></div></div>`).join('');
};
route();
