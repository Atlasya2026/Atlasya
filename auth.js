
        import {
    initializeApp,
    getAuth,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    onAuthStateChanged,
    deleteUser,
    sendPasswordResetEmail,
    sendEmailVerification,
    GoogleAuthProvider,
    FacebookAuthProvider,
    signInWithPopup,
    reauthenticateWithCredential,
    updatePassword,
    EmailAuthProvider,
    getFirestore,
    doc,
    setDoc as _sbSetDoc,
    getDoc,
    deleteDoc,
    collection,
    addDoc as _sbAddDoc,
    getDocs,
    orderBy,
    query,
    serverTimestamp,
    updateDoc as _sbUpdateDoc,
    onSnapshot,
    limit,
    where,
    Timestamp,
    arrayUnion,
    arrayRemove,
    increment,
    writeBatch,
    deleteField,
    rpc
} from "./supabase-compat.js";
/* Supabase بدل Firebase — الإعدادات: */
const firebaseConfig = {
    url: "https://tyepugbvycipxzupnidn.supabase.co",
    key: "sb_publishable_s8RzSP_lkCtIKhihrXIZMg_R4qI974H"
};

        const app = initializeApp(firebaseConfig);

        const auth = getAuth(app);
        const db = getFirestore(app);
        window._auth = auth; // expose for password change

/* ─── SUPABASE STORAGE: الصور بتترفع كملفات (بدل base64 جوه الداتا بيز) ───
   الـ bucket اسمه "uploads" (public) — شوف supabase-storage-setup.sql.
   المسار: {uid}/{folder}/{اسم}.jpg  — الـ policy بتسمح لكل مستخدم يرفع في فولدره بس. */
const STORAGE_BUCKET = 'uploads';
function _dataUrlToBlob(dataUrl) {
    const i = dataUrl.indexOf(',');
    const mime = (dataUrl.slice(5, i).split(';')[0]) || 'application/octet-stream';
    const bin = atob(dataUrl.slice(i + 1));
    const arr = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
    return new Blob([arr], { type: mime });
}
function _randHex(n) {
    const a = new Uint8Array(n); crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}
window._uploadToStorage = async (path, blob, opts) => {
    const u = auth.currentUser;
    if (!u) throw new Error('Not logged in');
    const token = await u.getIdToken();
    const resp = await fetch(firebaseConfig.url + '/storage/v1/object/' + STORAGE_BUCKET + '/' + path, {
        method: 'POST',
        headers: {
            apikey: firebaseConfig.key,
            Authorization: 'Bearer ' + token,
            'Content-Type': blob.type || 'application/octet-stream',
            'x-upsert': (opts && opts.upsert) ? 'true' : 'false',
            'cache-control': 'max-age=31536000'
        },
        body: blob
    });
    if (!resp.ok) throw new Error('storage upload failed (' + resp.status + ') ' + (await resp.text().catch(() => '')));
    return firebaseConfig.url + '/storage/v1/object/public/' + STORAGE_BUCKET + '/' + path;
};
// نفس الرفع لكن بـ XHR عشان نعرض شريط تقدّم (onProg بيستلم 0..1)
window._uploadToStorageProgress = async (path, blob, onProg) => {
    const u = auth.currentUser; if (!u) throw new Error('Not logged in');
    const token = await u.getIdToken();
    return new Promise((ok, no) => {
        const x = new XMLHttpRequest();
        x.open('POST', firebaseConfig.url + '/storage/v1/object/' + STORAGE_BUCKET + '/' + path);
        x.setRequestHeader('apikey', firebaseConfig.key); x.setRequestHeader('Authorization', 'Bearer ' + token);
        x.setRequestHeader('Content-Type', blob.type || 'application/octet-stream'); x.setRequestHeader('x-upsert', 'false'); x.setRequestHeader('cache-control', 'max-age=31536000');
        x.upload.onprogress = e => { if (e.lengthComputable && onProg) onProg(e.loaded / e.total); };
        x.onload = () => (x.status >= 200 && x.status < 300) ? ok(firebaseConfig.url + '/storage/v1/object/public/' + STORAGE_BUCKET + '/' + path) : no(new Error('storage upload failed (' + x.status + ') ' + x.responseText));
        x.onerror = () => no(new Error('network error')); x.onabort = () => no(new Error('aborted'));
        x.send(blob);
    });
};
// ضغط صورة المسابقة: أقصى بُعد 2400px و JPEG، وبنخفّض الجودة تدريجيًا لحد ما الحجم يبقى ≤ 4MB. الصور الصغيرة الجاهزة بتتسلّم زي ما هي.
window._cmpCompress = (f) => new Promise((ok, no) => {
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = async () => {
        try {
            if (f.type === 'image/jpeg' && f.size <= 4 * 1048576 && Math.max(im.width, im.height) <= 2400) { URL.revokeObjectURL(url); return ok(f); }
            let max = 2400, q = .88, blob = null;
            for (let i = 0; i < 8; i++) {
                const r = Math.min(1, max / Math.max(im.width, im.height)), cv = document.createElement('canvas');
                cv.width = Math.max(1, Math.round(im.width * r)); cv.height = Math.max(1, Math.round(im.height * r));
                const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height); cx.drawImage(im, 0, 0, cv.width, cv.height);
                blob = await new Promise(r2 => cv.toBlob(r2, 'image/jpeg', q));
                if (blob && blob.size <= 4 * 1048576) break;
                if (q > .68) q -= .07; else max = Math.round(max * .8);
            }
            URL.revokeObjectURL(url); blob ? ok(blob) : no(new Error('compress failed'));
        } catch (e) { no(e); }
    };
    im.onerror = () => { URL.revokeObjectURL(url); no(new Error('decode failed')); };
    im.src = url;
});
// بياخد data URL (اتضغطت قبل كده) ويرفعه ويرجّع الرابط. أي قيمة تانية (رابط قديم / فاضي) بترجع زي ما هي.
window._ensureStorageUrl = async (folder, value, opts) => {
    if (typeof value !== 'string' || value.indexOf('data:') !== 0) return value || '';
    const uid = auth.currentUser && auth.currentUser.uid;
    try {
        if (!uid) throw new Error('Not logged in');
        const blob = _dataUrlToBlob(value);
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx' }[blob.type] || 'bin';
        const fixed = opts && opts.fixedName;
        const path = uid + '/' + folder + '/' + (fixed || (Date.now() + '-' + _randHex(8))) + '.' + ext;
        const url = await window._uploadToStorage(path, blob, { upsert: !!fixed });
        return fixed ? url + '?v=' + Date.now() : url;
    } catch (e) {
        console.error('storage upload failed:', e);
        // لو الـ bucket لسه متعملش: الصور الصغيرة بتتحفظ inline زي الأول عشان مفيش حاجة تقف
        if (value.length <= 900000) return value;
        throw e;
    }
};

/* ─── أي صورة/ملف بيتكتب في الداتا بيز (أدمن أو طالب) بيتحوّل لرابط Storage أوتوماتيك ───
   setDoc / addDoc / updateDoc بقت بتفحص البيانات: أي نص بيبدأ بـ data:image أو data:application
   (ملفات مرفوعة) بيترفع لـ Supabase Storage ويتبدّل برابطه قبل الحفظ. */
const _isPlainObj = (v) => !!v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
async function _deepUpload(v, key) {
    if (typeof v === 'string') {
        if (v.length > 2000 && /^data:(image|application)\//.test(v)) {
            const folder = String(key || 'files').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 24) || 'files';
            return await window._ensureStorageUrl(folder, v);
        }
        return v;
    }
    if (Array.isArray(v)) {
        let changed = false; const out = [];
        for (const x of v) { const y = await _deepUpload(x, key); if (y !== x) changed = true; out.push(y); }
        return changed ? out : v;
    }
    if (_isPlainObj(v)) {
        let out = null;
        for (const k of Object.keys(v)) {
            const y = await _deepUpload(v[k], k);
            if (y !== v[k]) { if (!out) out = Object.assign({}, v); out[k] = y; }
        }
        return out || v;
    }
    return v;
}
const setDoc = async (ref, data, ...rest) => _sbSetDoc(ref, await _deepUpload(data), ...rest);
const addDoc = async (ref, data, ...rest) => _sbAddDoc(ref, await _deepUpload(data), ...rest);
const updateDoc = async (ref, ...rest) => _sbUpdateDoc(ref, ...(await Promise.all(rest.map((x) => _deepUpload(x)))));
        window._signOutAuth = () => signOut(auth);

        /* ─── REFERRAL LINK CAPTURE ───
        If someone lands on the app via a friend's invite link (?ref=UID),
        remember that UID in localStorage so it survives the login/signup
        flow, then attach it to the new account when they sign up. */
        (function captureReferral() {
            try {
                const refUid = new URLSearchParams(window.location.search).get('ref');
                if (refUid) localStorage.setItem('pendingReferralUid', refUid);
            } catch(e) {}
        })();

        /* ─── SECONDARY APP FOR COMPANY SESSIONS ───
        Companies get their own isolated Firebase Auth session so logging in/out
        as a company never touches the student/admin session on this device. */
        const companyApp = initializeApp(firebaseConfig, 'companyPortal');
        const companyAuth = getAuth(companyApp);
        const companyDb = getFirestore(companyApp);
        let companyUid = null;
        let companyProfile = null;

        window._companySignUp = async (data) => {
            const cred = await createUserWithEmailAndPassword(companyAuth, data.email, data.password);
            const profile = {
                companyName: data.companyName || '',
                email: data.email || '',
                phone: data.phone || '',
                whatsapp: data.whatsapp || '',
                website: data.website || '',
                facebook: data.facebook || '',
                linkedin: data.linkedin || '',
                instagram: data.instagram || '',
                createdAt: serverTimestamp()
            };
            await setDoc(doc(companyDb, 'companies', cred.user.uid), profile);
            return cred.user.uid;
        };
        window._companyLogin = async (email, pass) => {
            await signInWithEmailAndPassword(companyAuth, email, pass);
        };
        window._companyLogout = async () => {
            await signOut(companyAuth);
        };
        window._companyLoadProfile = async (uid) => {
            const snap = await getDoc(doc(companyDb, 'companies', uid));
            return snap.exists() ? { id: snap.id, ...snap.data() } : null;
        };
        window._companyUpdateProfile = async (uid, data) => {
            await updateDoc(doc(companyDb, 'companies', uid), data);
        };
        window._companyLoadMyCourses = async (uid) => {
            const q = query(collection(companyDb, 'courses'), where('companyId', '==', uid));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        };
        window._companySubmitCourse = async (data) => {
            if (!companyUid) throw new Error('Not logged in');
            const companyName = companyProfile?.companyName || '';
            await addDoc(collection(companyDb, 'courses'), {
                ...data,
                companyId: companyUid,
                companyName,
                email: data.email || companyProfile?.email || '',
                whatsapp: data.whatsapp || companyProfile?.whatsapp || '',
                website: data.website || companyProfile?.website || '',
                facebook: data.facebook || companyProfile?.facebook || '',
                linkedin: data.linkedin || companyProfile?.linkedin || '',
                instagram: data.instagram || companyProfile?.instagram || '',
                views: 0,
                interestedCount: 0,
                status: 'pending',
                createdAt: serverTimestamp()
            });
            window._notifyAdminsBot('course_submission', { companyName, courseTitle: data.title || data.courseTitle || '' }, companyAuth);
        };
        window._companyUpdateCourse = async (courseId, data) => {
            await updateDoc(doc(companyDb, 'courses', courseId), {
                ...data,
                status: 'pending', // edits require re-review
                updatedAt: serverTimestamp()
            });
        };
        window._companyDeleteCourse = async (courseId) => {
            await deleteDoc(doc(companyDb, 'courses', courseId));
        };

        onAuthStateChanged(companyAuth, async (user) => {
            if (user) {
                companyUid = user.uid;
                window._companyUid = user.uid;
                companyProfile = await window._companyLoadProfile(user.uid);
                if (typeof window._onCompanyAuthChange === 'function') window._onCompanyAuthChange(companyProfile);
            } else {
                companyUid = null;
                window._companyUid = null;
                companyProfile = null;
                if (typeof window._onCompanyAuthChange === 'function') window._onCompanyAuthChange(null);
            }
        });

        let currentUid = null;
        window._base64Img = "";

        // expose to global
        window._doLogin = async (email, pass) => {
            /* قفل حقيقي على السيرفر (login-lock.sql): نفس القفل على كل الأجهزة. لو الدوال مش متضافة نرجع للقفل المحلي */
            let _srv = true, _st = null;
            try { _st = await rpc(db, 'login_lock_status', { p_email: email }); } catch (e) { _srv = false; console.warn('[login-lock] السيرفر مش متاح — شغّل login-lock.sql في Supabase:', e && (e.message || e.code)); }
            if (_srv && _st && _st.locked) { const le = new Error('locked'); le.code = 'atl/locked'; le.left = _st.left; throw le; }
            if (!_srv && window.atlLockRemaining && window.atlLockRemaining(email) > 0) { const le = new Error('locked'); le.code = 'atl/locked'; le.left = Math.ceil(window.atlLockRemaining(email) / 1000); throw le; }
            let cred;
            try { cred = await signInWithEmailAndPassword(auth, email, pass); }
            catch (e) {
                if (_srv && /invalid-credential|wrong-password|user-not-found/i.test(String((e && e.code) || '') + ' ' + String((e && e.message) || ''))) {
                    try { e.atlLock = await rpc(db, 'login_lock_fail', { p_email: email }); } catch (e2) {}
                }
                throw e;
            }
            try { await rpc(db, 'login_lock_clear', {}); } catch (e) {}
            // نفس مجموعة حسابات Firebase Auth مستخدمة في admin.html، فلو الحساب
            // ده عضو فريق (admins/{uid} موجود)، نوجّهه للوحة الأدمن تلقائيًا —
            // السيشن بتفضل شغالة هناك (نفس default app) فمش هيحتاج يسجل تاني.
            try {
                const adminSnap = await getDoc(doc(db, 'admins', cred.user.uid));
                if (adminSnap.exists()) {
                    sessionStorage.setItem('atlasya_admin_handoff', '1');
                    window.location.href = 'admin.html';
                    return 'redirecting-to-admin';
                }
            } catch (e) {
                // مشكلة شبكة في فحص admins مش لازم تمنع طالب عادي من الدخول
            }
        };
        // ─── PLATFORM ON/OFF (settings/platformStatus) ───
        // المشرف بيوقّف/يشغّل المنصة من "حسابي" في admin.html، وهنا بنسمع للتغيير لحظيًا
        // ونعرض صفحة الصيانة (window.applyPlatformStatus معرّفة في السكريبت العادي تحت).
        // لو القراءة اترفضت أو حصل خطأ بنفشل "مفتوح": المنصة تفضل شغالة بدل ما نقفلها بالغلط.
        let _platformUnsub = null;
        let _platformRetryTimer = null;
        function _schedulePlatformRetry() {
            if (_platformRetryTimer) return;
            _platformRetryTimer = setTimeout(() => { _platformRetryTimer = null; startPlatformWatcher(); }, 5000);
        }
        function startPlatformWatcher() {
            if (_platformUnsub) return;
            try {
                _platformUnsub = onSnapshot(doc(db, 'settings', 'platformStatus'),
                    (snap) => { if (window.applyPlatformStatus) window.applyPlatformStatus(snap.exists() ? snap.data() : null); },
                    (err) => {
                        console.warn('platformStatus watch failed (غالباً RLS بتمنع القراءة قبل تسجيل الدخول):', err);
                        _platformUnsub = null; _schedulePlatformRetry();
                    }
                );
            } catch (e) { console.warn('platformStatus watch error:', e); _platformUnsub = null; _schedulePlatformRetry(); }
        }
        window._startPlatformWatcher = startPlatformWatcher;
        startPlatformWatcher();

        // Supervisor login (بوابة المشرفين): only accounts that have an admins/{uid} doc get in.
        // Anyone else is signed out immediately so a student never lands in a half-open session.
        window._supervisorSignIn = async (email, pass) => {
            window._supervisorLoginInProgress = true; // tells onAuthStateChanged not to boot the student UI meanwhile
            let redirecting = false;
            try {
                const cred = await signInWithEmailAndPassword(auth, email, pass);
                let isAdminAccount = false;
                try {
                    isAdminAccount = (await getDoc(doc(db, 'admins', cred.user.uid))).exists();
                } catch (e) {
                    try { await signOut(auth); } catch (_) {}
                    throw e;
                }
                if (!isAdminAccount) {
                    try { await signOut(auth); } catch (_) {}
                    return 'not-admin';
                }
                redirecting = true;
                // عنوان صفحة الطالب الحالية — admin.html بيرجّع له المشرف عند تسجيل الخروج
                try { sessionStorage.setItem('atlasya_student_url', location.pathname); } catch (e) {}
                sessionStorage.setItem('atlasya_admin_handoff', '1');
                window.location.href = 'admin.html';
                return 'redirecting-to-admin';
            } finally {
                if (!redirecting) window._supervisorLoginInProgress = false;
            }
        };
        window._doSignUp = async (fName, lName, phone, email, pass, affiliate, referredBy) => {
            const cred = await createUserWithEmailAndPassword(auth, email, pass);
            await setDoc(doc(db, "users", cred.user.uid), {
                firstName: fName, lastName: lName,
                phone, email, academicLevel: "Level 1",
                affiliate: affiliate || '',
                plan: 'basic',
                uploadCount: 0,
                coins: 0,
                referralCount: 0,
                referredBy: referredBy || '',
                joinedAt: serverTimestamp()
            });
            window._notifyAdminsBot('new_signup', {
                studentName: ((fName || '') + ' ' + (lName || '')).trim() || email,
                affiliate: affiliate || '',
                referred: !!referredBy
            });
            if (referredBy && referredBy !== cred.user.uid) {
                try {
                    const reward = await window._applyCoinBoost(referredBy, 50);
                    await updateDoc(doc(db, "users", referredBy), {
                        coins: increment(reward),
                        coinsEarnedTotal: increment(reward),
                        referralCoinsEarned: increment(reward),
                        referralCount: increment(1)
                    });
                    await addDoc(collection(db, 'coin_transactions'), {
                        userId: referredBy, type: 'earn', amount: reward,
                        reasonAR: 'مكافأة دعوة صديق جديد', reasonEN: 'Reward for inviting a new friend',
                        createdAt: serverTimestamp()
                    });
                } catch(e) { console.error('referral reward error:', e); }
            }
            try { await sendEmailVerification(cred.user); } catch(e) { console.error('sendEmailVerification error:', e); }
        };
        window._sendVerificationEmail = async () => {
            if (auth.currentUser) await sendEmailVerification(auth.currentUser);
        };
        window._socialSignIn = async (providerName) => {
            const provider = providerName === 'google' ? new GoogleAuthProvider() : new FacebookAuthProvider();
            const result = await signInWithPopup(auth, provider);
            const user = result.user;
            const adminSnap = await getDoc(doc(db, 'admins', user.uid));
            if (adminSnap.exists()) {
                sessionStorage.setItem('atlasya_admin_handoff', '1');
                window.location.href = 'admin.html';
                return 'redirecting-to-admin';
            }
            // Create a user profile doc if this is the user's first sign-in
            const snap = await getDoc(doc(db, "users", user.uid));
            if (!snap.exists()) {
                const displayName = user.displayName || '';
                const parts = displayName.trim().split(/\s+/);
                const firstName = parts.shift() || '';
                const lastName = parts.join(' ');
                let referredBy = '';
                try { referredBy = localStorage.getItem('pendingReferralUid') || ''; } catch(e) {}
                await setDoc(doc(db, "users", user.uid), {
                    firstName, lastName,
                    email: user.email || '',
                    academicLevel: "Level 1",
                    affiliate: '',
                    profileImg: user.photoURL || '',
                    coins: 0,
                    referralCount: 0,
                    referredBy
                });
                if (referredBy && referredBy !== user.uid) {
                    try {
                        const reward = await window._applyCoinBoost(referredBy, 50);
                        await updateDoc(doc(db, "users", referredBy), {
                            coins: increment(reward),
                            coinsEarnedTotal: increment(reward),
                            referralCoinsEarned: increment(reward),
                            referralCount: increment(1)
                        });
                        await addDoc(collection(db, 'coin_transactions'), {
                            userId: referredBy, type: 'earn', amount: reward,
                            reasonAR: 'مكافأة دعوة صديق جديد', reasonEN: 'Reward for inviting a new friend',
                            createdAt: serverTimestamp()
                        });
                        localStorage.removeItem('pendingReferralUid');
                    } catch(e) { console.error('referral reward error:', e); }
                }
            }
            return user;
        };
        window._reloadUser = async () => {
            if (auth.currentUser) { await auth.currentUser.reload(); return auth.currentUser.emailVerified; }
            return false;
        };
        window._doLogout = () => signOut(auth);
        window._doForgotPassword = async (email) => {
            await sendPasswordResetEmail(auth, email);
        };
        window._saveProfile = async (data) => {
            if (!currentUid) return;
            const _img = await window._ensureStorageUrl('avatar', window._base64Img, { fixedName: 'avatar' });
        window._base64Img = _img;
        await setDoc(doc(db, "users", currentUid), { ...data, profileImg: _img }, { merge: true });
        };
        window._deleteAccount = async () => {
            if (!auth.currentUser) return;
            await deleteDoc(doc(db, "users", auth.currentUser.uid));
            await deleteUser(auth.currentUser);
        };

        /* ─── SPATIAL DATA LIBRARY (read) ─── */
        window._loadSpatialDatasets = async () => {
            const snap = await getDocs(collection(db, 'spatial_datasets'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        };
        window._loadSpatialProjects = async () => {
            const snap = await getDocs(collection(db, 'spatial_projects'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        };
        window._incrementDatasetDownload = async (id, current, item) => {
            try { window._atlTrack && window._atlTrack('dataset', id); } catch (e) {}
            await updateDoc(doc(db, 'spatial_datasets', id), { downloads: (current || 0) + 1 });
            window._notifyAdminsBot('resource_download', { studentName: window._botStudentName(), kind: 'dataset', title: window._botItemName(item, id) });
        };

        /* ─── ANTI COPY-LINK PROTECTION (datasets & GIS tools) ───
           Blocks the right-click/long-press menu on download cards (so "Copy Link"
           never has a real file URL to grab — see the javascript:void(0) hrefs) and
           logs each attempt against the user, so repeat offenders are visible to
           admins even though the block itself is silent to the student. */
        window._blockCopyAttempt = function(ev) {
            try {
                if (currentUid) {
                    updateDoc(doc(db, 'users', currentUid), {
                        copyAttempts: increment(1),
                        lastCopyAttemptAt: serverTimestamp()
                    }).catch(() => {
                        // doc might not have the field yet on very old accounts — seed it
                        setDoc(doc(db, 'users', currentUid), { copyAttempts: 1, lastCopyAttemptAt: serverTimestamp() }, { merge: true }).catch(() => {});
                    });
                }
            } catch (e) {}
            return false; // still blocks the native context menu either way
        };

        /* ─── SOFTWARE TOOLS (read) ─── */
        window._loadSoftwareTools = async () => {
            const snap = await getDocs(collection(db, 'software_tools'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        };
        window._incrementToolDownload = async (id, current, item) => {
            try { window._atlTrack && window._atlTrack('tool', id); } catch (e) {}
            await updateDoc(doc(db, 'software_tools', id), { downloads: (current || 0) + 1 });
            window._notifyAdminsBot('resource_download', { studentName: window._botStudentName(), kind: 'software', title: window._botItemName(item, id) });
        };

        /* ─── PORTFOLIO (STUDENT MAPS) ─── */
        window._submitPortfolioItem = async (data) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const authorName = ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || 'User';
            await addDoc(collection(db, 'portfolio_items'), {
                ...data,
                uid: currentUid,
                authorName,
                createdAt: serverTimestamp()
            });
            window._notifyAdminsBot('portfolio_map', { studentName: authorName, title: data.title || data.titleAR || data.titleEN || '' });
        };

        window._loadPortfolioItems = async (uid) => {
            if (uid) {
                const snap = await getDocs(query(collection(db, 'portfolio_items'), where('uid', '==', uid)));
                return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                    .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
            }
            const q = query(collection(db, 'portfolio_items'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };

        window._deletePortfolioItem = async (itemId) => {
            await deleteDoc(doc(db, 'portfolio_items', itemId));
        };

        /* ═══ ATLASYA · العروض والمسابقات (additive) — الدخول من الصفحة الرئيسية + حملة موسمية مستقلة عن التحديات اليومية ═══ */
(() => {
const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const AR = () => (typeof lang !== 'undefined' ? lang === 'AR' : true), T = (a, e) => AR() ? a : e;
const SD = (typeof setDoc === 'function') ? setDoc : _sbSetDoc;
const gBanner = (m, bad) => { const ov = document.getElementById('cmpGuest'); if (!ov) return; let b = document.getElementById('cmpGBn'); if (!b) { b = document.createElement('div'); b.id = 'cmpGBn'; b.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:100002;max-width:92vw;padding:12px 18px;border-radius:12px;font-weight:700;font-size:14px;line-height:1.6;color:#fff;box-shadow:0 8px 30px rgba(0,0,0,.45);text-align:center'; ov.appendChild(b); } b.style.background = bad ? '#b91c1c' : '#15803d'; b.textContent = m; b.style.display = 'block'; clearTimeout(b._t); b._t = setTimeout(() => { b.style.display = 'none'; }, 6000); };
const toast = (m, bad) => (typeof GUEST !== 'undefined' && GUEST) ? gBanner(m, bad) : (window.showToast ? showToast(m, bad) : alert(m));
const ms = v => { if (v && typeof v.toMillis === 'function') return v.toMillis(); if (v && v.seconds) return v.seconds * 1000; const t = Date.parse(v || ''); return isNaN(t) ? 0 : t; };
const left = t => { const d = t - Date.now(); if (d <= 0) return ''; const D = Math.floor(d / 864e5), H = Math.floor(d % 864e5 / 36e5), M = Math.floor(d % 36e5 / 6e4); return `⏳ ${D ? D + T(' يوم ', 'd ') : ''}${H}${T(' س ', 'h ')}${D ? '' : M + T(' د', 'm')}`; };
/* ── الموسم/الحملة: settings/competition_season { name, active, startAt, endAt, closeAt, archive:'hide'|'archive' } ── */
let SEASON = null;
const loadSeason = async () => { try { const s = await getDoc(doc(db, 'settings', 'competition_season')); SEASON = s.exists() ? s.data() : null; } catch (e) { SEASON = null; } return SEASON; };
const seasonState = () => { const s = SEASON; if (!s) return 'none'; if (s.active === false) return 'off'; const n = Date.now(), a = ms(s.startAt), e = ms(s.endAt), c = ms(s.closeAt) || e;
  if (a && n < a) return 'upcoming'; if (!e || n < e) return 'live'; return n < c ? 'final' : 'ended'; };
const frozen = () => ['final', 'ended', 'off'].includes(seasonState());
const phase = c => { const n = Date.now(); if (c.winners && c.winners.length) return ['won', T('تم إعلان الفائزين', 'Winners announced'), 0];
  if (c.status === 'draft') return ['draft', T('قريبًا', 'Upcoming'), 0];
  if (frozen()) return ['done', T('اكتملت المسابقة', 'Completed'), 0];
  if (seasonState() === 'upcoming') return ['soon', T('تبدأ قريبًا', 'Starts soon'), ms(SEASON.startAt)];
  if (c.type === 'decide') return n < ms(c.voteStart) ? ['soon', T('تبدأ قريبًا', 'Starts soon'), ms(c.voteStart)] : n < ms(c.regEnd) ? ['reg', T('المسابقة مفتوحة', 'Live now'), ms(c.regEnd)] : ['judging', T('جاري التقييم وإعلان النتائج', 'Judging — results soon'), 0];
  if (c.type === 'quiz') return n < ms(c.regEnd) ? ['reg', T('المشاركة مفتوحة', 'Open for answers'), ms(c.regEnd)] : ['judging', T('جاري التصحيح وإعلان النتائج', 'Grading — results soon'), 0];
  if (n < ms(c.regEnd)) return ['reg', T('التسجيل مفتوح', 'Registration open'), ms(c.regEnd)];
  if (n >= ms(c.voteStart) && n < ms(c.voteEnd)) return ['vote', T('التصويت متاح', 'Voting open'), ms(c.voteEnd)];
  if (n < ms(c.voteStart)) return ['wait', T('المسابقة نشطة', 'Active'), ms(c.voteStart)];
  return ['done', T('اكتملت المسابقة', 'Completed'), 0]; };
const loadComps = async () => { await loadSeason(); return (await getDocs(collection(db, 'competitions'))).docs.map(d => ({ id: d.id, ...d.data() })).filter(c => c.status !== 'hidden').sort((a, b) => ms(b.regEnd) - ms(a.regEnd)); };
const loadEntries = async cid => (await getDocs(query(collection(db, 'competition_entries'), where('compId', '==', cid)))).docs.map(d => ({ id: d.id, ...d.data() }));
const loadVotes = async cid => (await getDocs(query(collection(db, 'competition_votes'), where('compId', '==', cid)))).docs.map(d => d.data());
const css = `.cmp-au{display:flex;align-items:center;gap:12px;padding:12px 14px;margin:6px 0 14px;border-radius:16px;background:var(--bg3);border:1px solid var(--border2,var(--border))}.cmp-av{position:relative;width:48px;height:48px;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;overflow:hidden;font-weight:800;font-size:19px;color:#fff;background:linear-gradient(135deg,var(--g2),var(--g4));border:2px solid rgba(240,192,64,.55)}.cmp-av img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}.cmp-au-info{min-width:0;flex:1}.cmp-au-lbl{display:block;font-size:11px;color:var(--muted);line-height:1.2}.cmp-au-name{display:block;font-size:15px;font-weight:800;line-height:1.4;overflow-wrap:anywhere}.cmp-au-meta{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.cmp-au-meta span{display:inline-flex;align-items:center;gap:5px;max-width:100%;padding:4px 10px;border-radius:99px;font-size:12px;font-weight:700;line-height:1.5;background:var(--bg2,var(--bg3));border:1px solid var(--border);overflow-wrap:anywhere}.cmp-box{padding:14px 16px;margin:14px 0;border-radius:16px;background:var(--bg3);border:1px solid var(--border);line-height:1.9}.cmp-box h4{margin:0 0 6px;font-size:13px;font-weight:800;color:var(--green4)}.cmp-box p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.cmp-box .sep{height:1px;background:var(--border);margin:12px 0}.cmp-lockw{position:relative;display:block}.cmp-locked{width:100%;opacity:.55;cursor:not-allowed!important;filter:grayscale(.6);pointer-events:none}.cmp-lockw::after{content:attr(data-tip);position:absolute;bottom:calc(100% + 8px);inset-inline:0;margin:auto;width:max-content;max-width:100%;background:#0b2318;color:#f3efe0;border:1px solid rgba(231,200,115,.55);border-radius:10px;padding:7px 10px;font-size:12px;line-height:1.6;text-align:center;opacity:0;visibility:hidden;transition:opacity .15s;z-index:5;pointer-events:none}.cmp-lockw:hover::after,.cmp-lockw:focus::after{opacity:1;visibility:visible}body.light-mode .cmp-lockw::after{background:#fffaf0;color:#4a2a0c;border-color:rgba(217,119,6,.5)}.cmp{max-width:1100px;margin:0 auto}.cmp-tabs{display:flex;gap:8px;flex-wrap:wrap;margin:14px 0}.cmp-tab{padding:9px 16px;border-radius:99px;border:1px solid var(--border);background:var(--bg3);color:var(--text);cursor:pointer;font-family:inherit;font-size:13px}.cmp-tab.on{background:rgba(var(--brand-rgb,30,122,52),.25);border-color:var(--green3);color:var(--green4)}.cmp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:14px}.cmp-card{background:var(--bg3);border:1px solid var(--border);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:8px}.cmp-card img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px;cursor:pointer}.cmp-pill{align-self:flex-start;font-size:11px;font-weight:800;padding:3px 10px;border-radius:99px;background:rgba(var(--brand-rgb,30,122,52),.18);color:var(--green4)}.cmp-btn{padding:9px 14px;border-radius:10px;border:0;background:var(--green3);color:#fff;font-family:inherit;font-weight:700;cursor:pointer}.cmp-btn.alt{background:transparent;border:1px solid var(--border2,var(--border));color:var(--text)}.cmp-btn:disabled{opacity:.5;cursor:not-allowed}.cmp-in{width:100%;padding:9px 11px;border-radius:9px;border:1px solid var(--border);background:var(--bg2,var(--bg3));color:var(--text);font-family:inherit;margin-bottom:8px}.cmp-muted{color:var(--muted);font-size:12px}.cmp-big{width:100%;max-height:70vh;object-fit:contain;border-radius:14px;background:#000}.cmp-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0}.cmp-cm{padding:10px 12px;border-radius:12px;background:var(--bg3);border:1px solid var(--border);margin-bottom:8px}.cmp-cm.rep{margin-inline-start:22px}.cmp-hub{display:flex;flex-direction:column;gap:12px}.cmp-hub-top{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:center;padding:16px 18px;border-radius:18px;border:1px solid var(--border);background:linear-gradient(135deg,rgba(240,192,64,.14),rgba(var(--brand2-rgb,39,163,70),.08))}.cmp-hub-top b{font-size:16px}.cmp-stats{display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 4px}.cmp-st{display:inline-flex;align-items:center;gap:5px;padding:5px 10px;border-radius:99px;background:var(--bg2,var(--bg3));border:1px solid var(--border);font-size:13px;font-weight:800}.cmp-st small{font-size:11px;font-weight:600;color:var(--muted)}.cmp-st.fire{background:rgba(240,150,40,.16);border-color:rgba(240,150,40,.45)}.cmp-prog{margin:8px 0 10px}.cmp-prog[hidden]{display:none}.cmp-prog-bar{height:10px;border-radius:99px;background:rgba(128,128,128,.22);overflow:hidden}.cmp-prog-bar i{display:block;height:100%;width:0;border-radius:99px;background:linear-gradient(90deg,var(--green3),#f0c040);transition:width .25s ease}.cmp-prog span{display:block;margin-top:6px;font-size:12.5px;font-weight:700}.cmp-prog.ok span{color:var(--green4)}.cmp-hero{padding:18px;border-radius:20px;border:1px solid var(--border2,var(--border));background:linear-gradient(135deg,rgba(var(--brand-rgb,30,122,52),.16),rgba(240,192,64,.1));margin:12px 0 16px}.cmp-hero-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.cmp-hero h2{margin:0;font-size:clamp(19px,4.6vw,26px);line-height:1.3}.cmp-chips{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.cmp-chip{display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:99px;font-size:12px;font-weight:700;background:var(--bg3);border:1px solid var(--border)}.cmp-ibs{display:flex;gap:10px;flex-wrap:wrap}.cmp-ib{display:inline-flex;align-items:center;gap:9px;padding:9px 16px 9px 10px;border-radius:99px;border:1px solid var(--border2,var(--border));background:var(--bg3);color:var(--text);font-family:inherit;font-size:13px;font-weight:700;cursor:pointer;transition:background .2s,border-color .2s,transform .15s}.cmp-ib:hover{border-color:var(--green3);transform:translateY(-1px)}.cmp-ib.on{background:rgba(var(--brand-rgb,30,122,52),.22);border-color:var(--green3);color:var(--green4)}.cmp-ib b{width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font:800 13px/1 serif;font-style:italic;color:#fff;background:var(--green3);flex-shrink:0}.cmp-ib.rules b{font-style:normal;font-family:inherit;background:#d97706}.cmp-ib::after{content:'';display:none}.cmp-panel{margin-top:12px;padding:14px 16px;border-radius:14px;background:var(--bg3);border:1px solid var(--border);animation:cmpIn .25s ease}.cmp-panel[hidden]{display:none}.cmp-panel h4{margin:0 0 8px;font-size:14px;display:flex;align-items:center;gap:8px}.cmp-panel p{margin:0;font-size:14px;line-height:1.85;white-space:pre-line}.cmp-panel ul{margin:0;padding-inline-start:20px;font-size:14px;line-height:1.9}.cmp-panel li::marker{color:var(--green3)}@keyframes cmpIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}.cmp-card h3{margin:2px 0;font-size:16px;line-height:1.4}.cmp-card p.cmp-muted{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:normal;line-height:1.7}`;

const podCss = `.cmp-win{margin:18px 0;padding:22px 14px 0;border-radius:24px;border:1px solid rgba(240,192,64,.45);background:radial-gradient(120% 90% at 50% 0%,rgba(240,192,64,.24),rgba(240,192,64,.04) 55%,transparent),var(--bg3);overflow:hidden;position:relative}.cmp-win-h{display:flex;align-items:center;gap:12px;justify-content:center;text-align:center;margin-bottom:20px}.cmp-win-ic{font-size:36px;filter:drop-shadow(0 4px 10px rgba(240,192,64,.55))}.cmp-win-h h3{margin:0;font-size:clamp(18px,4vw,24px);letter-spacing:.3px}.cmp-win-h small{color:var(--muted);font-size:12px}.cmp-pod{display:flex;justify-content:center;align-items:flex-end;gap:clamp(8px,2vw,20px);direction:ltr}.cmp-pc{flex:1 1 0;max-width:240px;min-width:0;display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;animation:cmpRise .7s cubic-bezier(.2,.8,.2,1) both}.cmp-pc.p1{order:2;animation-delay:.25s;--pc:#f0c040;--pg:rgba(240,192,64,.6)}.cmp-pc.p2{order:1;animation-delay:.05s;--pc:#cfd6df;--pg:rgba(200,210,225,.45)}.cmp-pc.p3{order:3;animation-delay:.15s;--pc:#d08a4b;--pg:rgba(208,138,75,.5)}.cmp-pimg{position:relative;width:clamp(70px,16vw,108px);aspect-ratio:1;border-radius:50%;border:3px solid var(--pc);box-shadow:0 0 0 4px rgba(255,255,255,.06),0 10px 28px var(--pg);background:linear-gradient(135deg,var(--g2),var(--g4));display:flex;align-items:center;justify-content:center;font-weight:800;font-size:clamp(26px,6vw,42px);line-height:1;color:#fff}.cmp-pimg:not(.av){width:100%;max-width:190px;aspect-ratio:4/3;border-radius:16px;background:#000;cursor:pointer}.cmp-pimg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;border-radius:13px}.cmp-pmed{position:absolute;bottom:-15px;inset-inline:0;margin:auto;width:max-content;font-style:normal;font-size:clamp(24px,5vw,32px);filter:drop-shadow(0 3px 6px rgba(0,0,0,.45))}.cmp-crown{font-size:28px;margin-bottom:-4px;animation:cmpFloat 2.4s ease-in-out infinite}.cmp-plab{margin-top:16px;font-size:11px;font-weight:800;letter-spacing:.6px;color:var(--pc)}.cmp-pname{font-size:clamp(13px,2.8vw,16px);line-height:1.4;overflow-wrap:anywhere}.cmp-ptitle{font-size:12px;color:var(--muted);line-height:1.5;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.cmp-pmeta{display:flex;gap:6px;flex-wrap:wrap;justify-content:center}.cmp-pst{padding:3px 9px;border-radius:99px;font-size:11.5px;font-weight:800;background:var(--bg2,var(--bg3));border:1px solid var(--border)}.cmp-pst small{font-weight:600;color:var(--muted)}.cmp-pst.coin{background:rgba(240,192,64,.16);border-color:rgba(240,192,64,.5);color:#b8860b}.cmp-ped{width:100%;margin-top:8px;border-radius:14px 14px 0 0;display:flex;align-items:flex-start;justify-content:center;padding-top:10px;font-weight:900;font-size:28px;line-height:1;color:rgba(0,0,0,.4)}.p1 .cmp-ped{height:96px;background:linear-gradient(180deg,#f7d56a,#c99a2e)}.p2 .cmp-ped{height:68px;background:linear-gradient(180deg,#e6ebf1,#9aa6b4)}.p3 .cmp-ped{height:50px;background:linear-gradient(180deg,#e0a672,#a8672f)}@keyframes cmpRise{from{opacity:0;transform:translateY(34px)}to{opacity:1;transform:none}}@keyframes cmpFloat{50%{transform:translateY(-5px)}}@media(max-width:480px){.cmp-win{padding:18px 8px 0}.p1 .cmp-ped{height:70px}.p2 .cmp-ped{height:50px}.p3 .cmp-ped{height:36px}.cmp-pimg:not(.av){max-width:100%}}@media(prefers-reduced-motion:reduce){.cmp-pc,.cmp-crown{animation:none}}
.cmp-rest{margin:18px -14px 0;padding:10px 14px 14px;background:rgba(0,0,0,.14);border-top:1px solid rgba(240,192,64,.3)}.cmp-rr{display:flex;align-items:center;gap:10px;padding:8px 4px;border-bottom:1px solid var(--border);font-size:13.5px}.cmp-rr:last-child{border:0}.cmp-rn{flex:0 0 26px;height:26px;border-radius:50%;background:var(--bg3);border:1px solid var(--border);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px}.cmp-rr b{flex:1;overflow-wrap:anywhere}.cmp-rm{font-size:12px;color:var(--muted);white-space:nowrap}
.cmp-q{padding:14px 16px;margin:12px 0;border-radius:16px;background:var(--bg3);border:1px solid var(--border)}.cmp-q-h{display:flex;gap:10px;align-items:flex-start}.cmp-q-n{flex:0 0 28px;height:28px;border-radius:50%;background:var(--green3);color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px}.cmp-q-t{flex:1;font-weight:700;line-height:1.8;overflow-wrap:anywhere;white-space:pre-wrap}.cmp-q-p{font-size:11px;color:var(--muted);white-space:nowrap}.cmp-opt{display:flex;align-items:center;gap:10px;padding:10px 12px;margin-top:8px;border-radius:12px;border:1px solid var(--border);background:var(--bg2,var(--bg3));cursor:pointer;line-height:1.6}.cmp-opt:hover{border-color:var(--green3)}.cmp-opt input{accent-color:var(--green3);width:18px;height:18px;flex-shrink:0}.cmp-opt.on{border-color:var(--green3);background:rgba(var(--brand-rgb,30,122,52),.16)}.cmp-done{padding:14px 16px;border-radius:16px;border:1px solid rgba(46,204,113,.45);background:rgba(46,204,113,.1);margin:12px 0;line-height:1.8}.cmp-res{display:flex;align-items:center;gap:14px;padding:14px 16px;border-radius:16px;margin:12px 0;border:1px solid rgba(240,192,64,.5);background:rgba(240,192,64,.1)}.cmp-res b{font-size:24px}.cmp-ans{margin-top:6px;padding:8px 12px;border-radius:10px;background:var(--bg2,var(--bg3));border:1px dashed var(--border);white-space:pre-wrap;overflow-wrap:anywhere;font-size:13.5px;line-height:1.8}`;
let S = { tab: 'all', comp: null, entry: null };
window._cmpOpen = tab => { S = { tab: tab || 'all', comp: null, entry: null }; fcGo('competitions'); };
window._cmpOpenComp = id => { S = { tab: 'all', comp: null, entry: null, pendingComp: id }; fcGo('competitions'); };
window._cmpOpenEntry = id => { S = { tab: 'maps', comp: null, entry: null, pendingEntry: id }; fcGo('competitions'); };
/* رابط مشاركة الخريطة (#/competitions/e/<id>): بنحفظه قبل ما شاشة الدخول تمسح الـ hash، وبنفتح المشاركة أول ما الطالب يبقى مسجّل دخول */
(function () {
  try { const m = location.hash.match(/^#\/competitions\/e\/([A-Za-z0-9_\-]+)/); if (m) { sessionStorage.setItem('cmpDeep', m[1]); window.__cmpGuestWanted = m[1]; /* زائر جاي من لينك مشاركة: مش هنطلب منه تسجيل (شوف _cmpGuestStart) */ } } catch (e) {}
  const pend = () => { try { return sessionStorage.getItem('cmpDeep'); } catch (e) { return null; } };
  const arm = () => { let tries = 0; const iv = setInterval(() => {
    const id = pend(); if (!id || ++tries > 1800) { clearInterval(iv); return; }
    const app = document.getElementById('mainApp');
    if (currentUid && app && app.style.display !== 'none') { clearInterval(iv); try { sessionStorage.removeItem('cmpDeep'); } catch (e) {} setTimeout(() => window._cmpOpenEntry(id), 400); }
  }, 500); };
  arm(); window._cmpArm = arm;   // بيتعاد تشغيلها لما الزائر يختار "سجّل" من صفحة الضيف
})();
/* ═══ وضع الضيف: أي حد يفتح لينك مشاركة خريطة (#/competitions/e/<id>) من غير حساب ═══
   - بنفتحله صفحة الخريطة لوحدها (من غير شاشة الدخول ومن غير باقي المنصة).
   - بنديله هوية "ضيف" حقيقية على Supabase (Anonymous sign-in) عشان اللايك والتصويت والتعليق يشتغلوا بنفس الجداول والـ policies (شوف guest-competitions.sql).
   - لو دخول الضيف مش مفعّل في Supabase: بيشوف الخريطة بس، ولما يتفاعل بنطلب منه يسجّل. */
let GUEST = false;
const gName = () => { try { return (localStorage.getItem('cmpGuestName') || '').trim(); } catch (e) { return ''; } };
const gAsk = () => { let n = gName(); if (n) return n; n = (prompt(T('اكتب اسمك اللي هيظهر مع تعليقك', 'Enter the name to show with your comment')) || '').trim().slice(0, 40); if (n) { try { localStorage.setItem('cmpGuestName', n); } catch (e) {} } return n; };
const gErr = er => { if (er) console.warn('[competitions]', er); return GUEST && er ? ' (' + (er.code || er.message || '?') + ')' : ''; };
const needReg = () => toast(T('سجّل دخولك في ATLASYA عشان تتفاعل 🔐', 'Sign in to ATLASYA to interact 🔐'), true);
const gCss = `#cmpGuest{position:fixed;inset:0;z-index:100000;overflow:auto;background:var(--bg,var(--bg2,#0d1f16));color:var(--text,#f3efe0);-webkit-overflow-scrolling:touch}#cmpGuest .cmp-gtop{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 16px;background:var(--bg3,#12301f);border-bottom:1px solid var(--border,rgba(255,255,255,.12))}#cmpGuest .cmp-gtop b{font-size:17px;letter-spacing:.5px}#cmpGuest .cmp-gtop div{display:flex;gap:8px;flex-wrap:wrap}#cmpGuest .cmp-gwrap{max-width:900px;margin:0 auto;padding:16px 16px 60px}#cmpGuest #cmpBack{display:none!important}#toast{z-index:100001!important}#cmpGuest .cmp-gnote{margin:0 0 12px;padding:10px 14px;border-radius:12px;background:rgba(240,192,64,.12);border:1px solid rgba(240,192,64,.4);font-size:13px;line-height:1.7}`;
async function guestRender() {
  const body = document.getElementById('cmpGuestBody'); if (!body) return;
  try {
    await loadSeason();
    if (!S.entry) {
      const pid = window.__cmpGuestWanted;
      const d = await getDoc(doc(db, 'competition_entries', pid)); const en = d.exists() ? { id: d.id, ...d.data() } : null;
      const cd = en ? await getDoc(doc(db, 'competitions', en.compId)) : null; const cc = cd && cd.exists() ? { id: cd.id, ...cd.data() } : null;
      if (!en || !cc || cc.status === 'hidden' || en.status !== 'approved') { body.innerHTML = `<p class="cmp-muted" style="text-align:center;margin:40px 0">${T('هذه المشاركة غير متاحة أو تم حذفها.', 'This entry is not available.')}</p>`; return; }
      S.entry = en; S.comp = cc;
    }
    await entryView(body);
  } catch (e) { console.warn('[guest]', e); body.innerHTML = `<p class="cmp-muted" style="text-align:center;margin:40px 0">${T('تعذّر تحميل الخريطة — جرّب تعمل ريفرش.', 'Could not load the map — please refresh.')}</p>`; }
}
window._cmpGuestStart = async function (id) {
  if (window.__cmpGuestOn) return; window.__cmpGuestOn = true; GUEST = true; window.__cmpGuestWanted = id;
  if (!document.getElementById('cmpCss')) { const s = document.createElement('style'); s.id = 'cmpCss'; s.textContent = css + podCss + decCss; document.head.appendChild(s); }
  if (!document.getElementById('cmpGuestCss')) { const s = document.createElement('style'); s.id = 'cmpGuestCss'; s.textContent = gCss; document.head.appendChild(s); }
  S = { tab: 'maps', comp: null, entry: null };
  ['authBox', 'mainApp'].forEach(i => { const el = document.getElementById(i); if (el) el.style.display = 'none'; });
  let ov = document.getElementById('cmpGuest'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'cmpGuest'; ov.dir = AR() ? 'rtl' : 'ltr';
  ov.innerHTML = `<div class="cmp-gtop"><b>🌍 ATLASYA <small style="opacity:.5;font-weight:400;font-size:10px">v${window.ATL_APP_VERSION || ''}</small></b><div><button class="cmp-btn" id="cmpGSign">${T('إنشاء حساب مجاني', 'Create free account')}</button><button class="cmp-btn alt" id="cmpGLogin">${T('تسجيل الدخول', 'Sign in')}</button></div></div><div class="cmp-gwrap"><div class="cmp-gnote">${T('👋 أهلًا! تقدر تشوف الخريطة وتعمل إعجاب وتصويت وتعليق من غير تسجيل. وسجّل في ATLASYA لو حابب تشارك بخرائطك وتاخد جوايز.', 'Welcome! You can view, like, vote and comment without signing up. Join ATLASYA to submit your own maps and win prizes.')}</div><div class="cmp"><div id="cmpGuestBody"><div class="spinner" style="margin:40px auto"></div></div></div></div>`;
  document.body.appendChild(ov);
  const leave = async mode => {
    window.__cmpGuestWanted = null; window.__cmpGuestOn = false; GUEST = false; currentUid = null; window._currentUid = null;
    ov.remove(); try { window._cmpArm && window._cmpArm(); } catch (e) {}   // بعد التسجيل/الدخول نرجّعه لنفس الخريطة
    try { await signOut(auth); } catch (e) {}
    const ab = document.getElementById('authBox'); if (ab) ab.style.display = 'flex';
    try { mode === 'signup' ? window.showSignup() : window.showLogin(); } catch (e) {}
  };
  document.getElementById('cmpGSign').onclick = () => leave('signup');
  document.getElementById('cmpGLogin').onclick = () => leave('login');
  try {
    if (!currentUid) { const r = await auth.client.auth.signInAnonymously(); if (r.error) throw r.error; currentUid = r.data.user.id; window._currentUid = r.data.user.id; }
  } catch (e) { console.warn('[guest] anonymous sign-in unavailable — read-only:', e && e.message); }
  guestRender();
};
window.renderCompetitions = async function (area) {
  if (GUEST) return guestRender();
  area = area || document.getElementById('contentArea');
  if (!document.getElementById('cmpCss')) { const s = document.createElement('style'); s.id = 'cmpCss'; s.textContent = css + podCss + decCss; document.head.appendChild(s); }
  const tabs = [['all', '🏅 ' + T('كل المسابقات', 'All')], ['maps', '🗺️ ' + T('مسابقات الخرائط', 'Map Competitions')], ['quiz', '🧠 ' + T('مسابقات الأسئلة', 'Quiz Competitions')], ['decide', '⚡ ' + T('تحدّي القرار', 'Decision Arena')], ['mine', '👤 ' + T('مشاركاتي', 'My Participations')]];
  area.innerHTML = `<div class="cmp"><button class="cmp-btn alt" id="cmpHome">← ${T('الصفحة الرئيسية', 'Home')}</button><h2 style="margin-top:12px">🏅 ${T('المسابقات', 'Competitions')}</h2><div class="cmp-tabs">${tabs.map(([k, l]) => `<button class="cmp-tab ${S.tab === k ? 'on' : ''}" data-k="${k}">${l}</button>`).join('')}</div><div id="cmpBody"><div class="spinner" style="margin:30px auto"></div></div></div>`;
  document.getElementById('cmpHome').onclick = () => fcGo('dashboard');
  area.querySelectorAll('.cmp-tab').forEach(b => b.onclick = () => { const k = b.dataset.k; if (k === 'go:offers') return fcGoOffers(); if (k.startsWith('go:')) return fcGo(k.slice(3)); S.tab = k; S.comp = null; S.entry = null; renderCompetitions(area); });
  if (S.pendingEntry) { const pid = S.pendingEntry; S.pendingEntry = null;
    try { const d = await getDoc(doc(db, 'competition_entries', pid)); const en = d.exists() ? { id: d.id, ...d.data() } : null;
      if (!en) toast(T('المشاركة غير موجودة', 'Entry not found'), true);
      else { const cd = await getDoc(doc(db, 'competitions', en.compId)); const cc = cd.exists() ? { id: cd.id, ...cd.data() } : null;
        if (!cc || cc.status === 'hidden' || (en.status !== 'approved' && en.uid !== currentUid)) toast(T('هذه المشاركة غير متاحة', 'This entry is not available'), true); else { S.entry = en; S.comp = cc; } } } catch (er) { console.warn(er); } }
  if (S.pendingComp) { const pid = S.pendingComp; S.pendingComp = null; try { S.comp = (await loadComps()).find(x => x.id === pid) || null; } catch (er) { console.warn(er); } }
  const body = document.getElementById('cmpBody');
  try { S.tab === 'mine' ? await mine(body) : S.entry ? await entryView(body) : S.comp ? (S.comp.type === 'quiz' ? await quizView(body) : S.comp.type === 'decide' ? await decideView(body) : await compView(body)) : await list(body); } catch (e) { console.warn('[competitions]', e); body.innerHTML = `<p class="cmp-muted">${T('تعذّر التحميل — تأكد من إعداد جداول المسابقات في Supabase.', 'Could not load — make sure the competition tables exist in Supabase.')}</p>`; }
};
async function list(body) {
  const cs = (await loadComps()).filter(c => S.tab === 'quiz' ? c.type === 'quiz' : S.tab === 'decide' ? c.type === 'decide' : S.tab === 'maps' ? (c.type !== 'quiz' && c.type !== 'decide') : true), st = seasonState();
  const banner = SEASON && SEASON.name ? `<div class="cmp-card" style="margin-bottom:12px"><b>${E(SEASON.name)}</b><span class="cmp-muted">${st === 'live' ? left(ms(SEASON.endAt)) : st === 'upcoming' ? left(ms(SEASON.startAt)) : st === 'final' ? T('الفترة الختامية — إعلان النتائج', 'Final period — results') : st === 'upcoming' ? T('تبدأ قريبًا', 'Starting soon') : T('انتهت الحملة — أرشيف', 'Campaign ended — archive')}</span></div>` : '';
  body.innerHTML = banner + (cs.length ? `<div class="cmp-grid">${cs.map(c => { const [k, l, t] = phase(c); return `<div class="cmp-card"><span class="cmp-pill">${l}</span><h3>${ico(c)} ${E(c.title)}</h3><p class="cmp-muted">${E((c.desc || '').slice(0, 140))}</p>${c.winners && c.winners.length ? `<span class="cmp-muted">🥇 ${E(c.winners[0].name)}</span>` : ''}<span class="cmp-muted">${left(t)}</span>${k === 'soon' ? (() => { const w = new Date(t || ms(SEASON.startAt)).toLocaleString(lang === 'EN' ? 'en-GB' : 'ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }); const tip = T('تفتح يوم ', 'Opens on ') + w + T(' (بتوقيت القاهرة)', ' (Cairo time)'); return `<span class="cmp-lockw" tabindex="0" title="${E(tip)}" data-tip="${E(tip)}"><button class="cmp-btn cmp-locked" disabled aria-disabled="true">🔒 ${T('مقفولة حتى ', 'Locked until ')}${E(w)}</button></span>`; })() : `<button class="cmp-btn" data-c="${c.id}">${T('فتح المسابقة', 'Open')}</button>`}</div>`; }).join('')}</div>` : `<p class="cmp-muted">${T('لا توجد مسابقات حاليًا — ستظهر هنا فور إنشاء المشرف لأول مسابقة.', 'No competitions yet.')}</p>`);
  body.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { S.comp = cs.find(c => c.id === b.dataset.c); renderCompetitions(); });
  clearTimeout(window._cmpUnlockT); if (st === 'upcoming') { const d = ms(SEASON.startAt) - Date.now(); if (d > 0 && d < 2e9) window._cmpUnlockT = setTimeout(() => { if (window._currentPage === 'competitions' && !S.comp && !S.entry) renderCompetitions(); }, d + 500); }
}
const score = (c, e, votes, maxV) => { const v = votes.filter(x => x.entryId === e.id).length, j = Number(e.jury) || 0, p = Number(c.publicPct) || 0;
  return c.mode === 'public' ? v : c.mode === 'jury' ? j : (maxV ? v / maxV * 100 : 0) * p / 100 + j * (100 - p) / 100; };
/* ═══ منصة التتويج (للخرائط والأسئلة) ═══ */
const podium = (c, es) => { const all = c.winners || [], ws = all.slice(0, 3), rest = all.slice(3); if (!ws.length) return '';
  const dir = AR() ? 'rtl' : 'ltr', med = ['🥇', '🥈', '🥉'], lab = [T('المركز الأول', '1st place'), T('المركز الثاني', '2nd place'), T('المركز الثالث', '3rd place')];
  const card = (w, i) => { const en = (es || []).find(x => x.id === w.entryId), img = w.img || (en && en.imageUrl) || '', ini = E(String(w.name || '?').trim().charAt(0).toUpperCase());
    const qz = c.type === 'quiz' || c.type === 'decide', stat = qz ? (w.score != null ? `<span class="cmp-pst">⭐ ${E(w.score)}${w.max ? ' / ' + E(w.max) : ''} <small>${T('درجة', 'pts')}</small></span>` : '') : (w.votes != null ? `<span class="cmp-pst">🗳️ ${E(w.votes)} <small>${T('صوت', 'votes')}</small></span>` : '');
    return `<div class="cmp-pc p${i + 1}" style="direction:${dir}">${i === 0 ? '<div class="cmp-crown">👑</div>' : ''}
      <div class="cmp-pimg ${img ? '' : 'av'}" ${en ? `data-e="${E(en.id)}"` : ''}>${img ? `<img src="${E(img)}" loading="lazy" alt="">` : `<span>${ini}</span>`}<i class="cmp-pmed">${med[i]}</i></div>
      <div class="cmp-plab">${lab[i]}</div><b class="cmp-pname">${E(w.name)}</b>${w.title && !qz ? `<span class="cmp-ptitle">${E(w.title)}</span>` : ''}
      <div class="cmp-pmeta">${stat}${Number(w.coins) > 0 ? `<span class="cmp-pst coin">🪙 +${Number(w.coins)}</span>` : ''}</div><div class="cmp-ped"><span>${i + 1}</span></div></div>`; };
  return `<section class="cmp-win"><div class="cmp-win-h"><span class="cmp-win-ic">🏆</span><div><h3>${T('منصة التتويج', 'Winners Podium')}</h3><small>${E(c.title)}</small></div></div><div class="cmp-pod">${ws.map(card).join('')}</div>${rest.length ? `<div class="cmp-rest">${rest.map((w, k) => `<div class="cmp-rr"><span class="cmp-rn">${k + 4}</span><b>${E(w.name)}</b><span class="cmp-rm">${(c.type === 'quiz' || c.type === 'decide') ? (w.score != null ? '⭐ ' + E(w.score) + (w.max ? '/' + E(w.max) : '') : '') : (w.votes != null ? '🗳️ ' + E(w.votes) : '')}${Number(w.coins) > 0 ? ' · 🪙 +' + Number(w.coins) : ''}</span></div>`).join('')}</div>` : ''}</section>`; };

/* ═══ مسابقة الأسئلة: صفحة الطالب ═══ */
/* ═══ 60 SECONDS TO DECIDE — تجربة المتسابق ═══ */
const ico = c => c.type === 'quiz' ? '🧠' : c.type === 'decide' ? '⚡' : '🗺️';
const decCss = `.dc-hero{position:relative;overflow:hidden;border-radius:26px;padding:34px 22px 26px;margin:0 0 16px;text-align:center;border:1px solid rgba(240,192,64,.4);background:radial-gradient(90% 120% at 50% -10%,rgba(240,192,64,.22),transparent 60%),linear-gradient(160deg,#04140d,#0a2a1c 60%,#06170f);color:#fff}
.dc-hero:before{content:"";position:absolute;inset:-40%;background:conic-gradient(from 0deg,transparent 0 70%,rgba(240,192,64,.18) 85%,transparent 100%);animation:dcSweep 7s linear infinite;pointer-events:none}
.dc-hero:after{content:"";position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:34px 34px;mask-image:radial-gradient(70% 70% at 50% 40%,#000,transparent);pointer-events:none}
.dc-hero>*{position:relative;z-index:1}.dc-kicker{display:inline-block;padding:4px 14px;border-radius:99px;border:1px solid rgba(240,192,64,.6);color:#f0c040;font-size:11px;font-weight:800;letter-spacing:2px}
.dc-title{font-family:'Space Mono',monospace,sans-serif;font-weight:700;font-size:clamp(26px,7vw,50px);line-height:1.1;margin:14px 0 6px;letter-spacing:-1px;direction:ltr;text-shadow:0 0 30px rgba(240,192,64,.45)}.dc-title b{color:#f0c040}
.dc-tag{font-size:clamp(14px,3.4vw,19px);color:#f0c040;font-weight:700;letter-spacing:1px;direction:ltr;margin-bottom:12px}.dc-desc{max-width:620px;margin:0 auto 18px;color:#cfe3d8;line-height:1.9;font-size:14px}
.dc-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin:18px 0}.dc-st{padding:12px 8px;border-radius:14px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12)}.dc-st b{display:block;font-size:22px;color:#f0c040;font-family:'Space Mono',monospace,sans-serif}.dc-st span{font-size:11.5px;color:#a9c6b8}
.dc-go{display:inline-flex;align-items:center;gap:10px;padding:15px 34px;border:0;border-radius:14px;cursor:pointer;font-weight:900;font-size:17px;letter-spacing:2px;font-family:'Space Mono',monospace,sans-serif;color:#1a1200;background:linear-gradient(135deg,#f7d56a,#c99a2e);box-shadow:0 0 0 0 rgba(240,192,64,.6),0 12px 30px -8px rgba(240,192,64,.7);animation:dcPulse 2s infinite}.dc-go:disabled{opacity:.5;animation:none;cursor:not-allowed}
.dc-prizes{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:6px}.dc-prizes span{padding:5px 12px;border-radius:99px;background:rgba(240,192,64,.14);border:1px solid rgba(240,192,64,.4);font-size:12.5px;font-weight:800}
.dc-sec{padding:16px;border-radius:18px;border:1px solid var(--border);background:var(--bg3);margin:12px 0;line-height:1.9}.dc-sec h4{margin:0 0 8px}.dc-sec li{margin:3px 0}
.dc-res{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}.dc-res div{padding:14px;border-radius:14px;background:var(--bg3);border:1px solid var(--border);text-align:center}.dc-res b{display:block;font-size:24px;color:#f0c040;font-family:'Space Mono',monospace,sans-serif}.dc-res span{font-size:12px;color:var(--muted)}
.dc-lb{width:100%;border-collapse:collapse;font-size:13.5px}.dc-lb td{padding:8px 6px;border-top:1px solid var(--border)}.dc-av{width:32px;height:32px;border-radius:50%;object-fit:cover;background:linear-gradient(135deg,var(--g2),var(--g4));display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:#fff;vertical-align:middle;margin-inline-end:8px}
.dc-ov{position:fixed;inset:0;z-index:99990;background:radial-gradient(100% 80% at 50% 0%,#0b3323,#03100a 70%);color:#fff;overflow-y:auto;display:flex;flex-direction:column}.dc-ov:before{content:"";position:fixed;inset:0;background-image:linear-gradient(rgba(255,255,255,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.04) 1px,transparent 1px);background-size:38px 38px;pointer-events:none}
.dc-top{position:relative;z-index:2;display:flex;justify-content:space-between;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,.1);font-family:'Space Mono',monospace,sans-serif;font-size:12.5px}.dc-top button{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);color:#fff;border-radius:10px;padding:6px 11px;cursor:pointer}
.dc-main{position:relative;z-index:2;flex:1;width:100%;max-width:820px;margin:0 auto;padding:18px 16px 40px}.dc-center{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:60vh;gap:14px}
.dc-intro-t{font-family:'Space Mono',monospace,sans-serif;font-size:clamp(28px,8vw,56px);font-weight:700;animation:dcIn .8s both}.dc-intro-t b{color:#f0c040}.dc-intro-s{font-size:clamp(14px,4vw,22px);letter-spacing:6px;color:#f0c040;animation:dcIn .8s .9s both;font-family:'Space Mono',monospace,sans-serif}
.dc-card{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.14);border-radius:20px;padding:18px;margin:12px 0;backdrop-filter:blur(6px)}
.dc-timer{display:flex;align-items:center;gap:14px;margin-bottom:6px}.dc-ring{position:relative;width:96px;height:96px;flex-shrink:0}.dc-ring svg{transform:rotate(-90deg)}.dc-ring circle{fill:none;stroke-width:8}.dc-ring .bg{stroke:rgba(255,255,255,.12)}.dc-ring .fg{stroke:#2ecc71;stroke-linecap:round;transition:stroke .3s}.dc-ring b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;font-family:'Space Mono',monospace,sans-serif}
.dc-ring.warn .fg{stroke:#f0c040}.dc-ring.crit .fg{stroke:#ff4d4d}.dc-ring.crit{animation:dcShake .5s infinite}.dc-ring.crit b{color:#ff6b6b}
.dc-meta{font-size:11.5px;letter-spacing:1.5px;color:#f0c040;font-family:'Space Mono',monospace,sans-serif}.dc-h{font-size:clamp(19px,4.6vw,26px);font-weight:800;margin:4px 0}.dc-sc{line-height:1.9;color:#dcebe3}
.dc-img{width:100%;max-height:300px;object-fit:cover;border-radius:14px;margin:10px 0;border:1px solid rgba(255,255,255,.15)}.dc-info{padding:10px 14px;border-radius:12px;background:rgba(240,192,64,.1);border:1px dashed rgba(240,192,64,.5);white-space:pre-wrap;line-height:1.8;font-size:13.5px;margin:10px 0}
.dc-q{font-weight:800;font-size:17px;margin:14px 0 8px;line-height:1.8}.dc-opt{display:flex;gap:12px;align-items:flex-start;width:100%;text-align:start;padding:13px 14px;margin:8px 0;border-radius:14px;border:1.5px solid rgba(255,255,255,.18);background:rgba(255,255,255,.05);color:#fff;font:inherit;line-height:1.7;cursor:pointer;transition:.15s}
.dc-opt:hover{border-color:#f0c040;transform:translateX(-2px)}.dc-opt i{font-style:normal;flex:0 0 30px;height:30px;border-radius:9px;background:rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center;font-weight:900;font-family:'Space Mono',monospace,sans-serif}.dc-opt.on{border-color:#f0c040;background:rgba(240,192,64,.16);box-shadow:0 0 0 3px rgba(240,192,64,.18)}.dc-opt.on i{background:#f0c040;color:#1a1200}.dc-opt:disabled{opacity:.6;cursor:not-allowed;transform:none}
.dc-ta{width:100%;margin-top:10px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(0,0,0,.25);color:#fff;font:inherit;resize:vertical}
.dc-btn{padding:13px 26px;border:0;border-radius:13px;font-weight:900;font-size:15px;cursor:pointer;color:#1a1200;background:linear-gradient(135deg,#f7d56a,#c99a2e);font-family:inherit}.dc-btn.alt{background:rgba(255,255,255,.1);color:#fff;border:1px solid rgba(255,255,255,.25)}.dc-btn:disabled{opacity:.45;cursor:not-allowed}
.dc-lock{font-size:46px;animation:dcIn .4s both}.dc-keys{font-size:11px;color:#9fbfb0;margin-top:8px}
@keyframes dcSweep{to{transform:rotate(360deg)}}@keyframes dcPulse{70%{box-shadow:0 0 0 16px rgba(240,192,64,0),0 12px 30px -8px rgba(240,192,64,.7)}100%{box-shadow:0 0 0 0 rgba(240,192,64,0),0 12px 30px -8px rgba(240,192,64,.7)}}@keyframes dcIn{from{opacity:0;transform:translateY(20px) scale(.96)}to{opacity:1;transform:none}}@keyframes dcShake{25%{transform:translateX(-2px)}75%{transform:translateX(2px)}}
@media(prefers-reduced-motion:reduce){.dc-hero:before,.dc-go,.dc-ring.crit{animation:none}}`;

/* أصوات اختيارية بسيطة (WebAudio) */
let dcMute = false; try { dcMute = localStorage.getItem('dcMute') === '1'; } catch (e) {}
let _ac = null;
const sfx = (f, d, tp) => { if (dcMute) return; try { _ac = _ac || new (window.AudioContext || window.webkitAudioContext)(); const o = _ac.createOscillator(), g = _ac.createGain(); o.type = tp || 'sine'; o.frequency.value = f; g.gain.value = .06; o.connect(g); g.connect(_ac.destination); o.start(); g.gain.exponentialRampToValueAtTime(.0001, _ac.currentTime + (d || .12)); o.stop(_ac.currentTime + (d || .12)); } catch (e) {} };
const fmtMs = v => (Number(v || 0) / 1000).toFixed(1) + T(' ث', 's');

const dcResultsHtml = (res, c) => !res ? '' : `<div class="dc-sec"><h4>🏁 RESULTS</h4><div class="dc-res">
  <div><b>${E(res.autoTotal)}</b><span>${T('نقاط (تقييم تلقائي)', 'Auto-scored points')}</span></div><div><b>${res.correct}</b><span>${T('إجابات صحيحة', 'Correct')}</span></div><div><b>${res.wrong}</b><span>${T('غير صحيحة', 'Incorrect')}</span></div>
  <div><b>${res.timeouts}</b><span>${T('انتهى وقتها', 'Timed out')}</span></div><div><b>${fmtMs(res.avgMs)}</b><span>${T('متوسط زمن القرار', 'Avg decision time')}</span></div></div>
  <p class="cmp-muted" style="margin-top:12px">${res.graded && c.winners && c.winners.length ? '' : '⏳ ' + T('التقييم اليدوي (التفسيرات والقرارات المفتوحة) لسه بيتراجع من لجنة التحكيم، والترتيب النهائي بيتعلن بعد اعتماد النتائج.', 'Manual review (explanations / open decisions) is still in progress. Final ranking is published after the results are approved.')}</p></div>`;

const dcLeaderboard = c => { const lb = c.leaderboard || []; if (!lb.length) return '';
  return `<div class="dc-sec"><h4>📊 ${T('لوحة الترتيب النهائية', 'Final leaderboard')}</h4><div style="overflow-x:auto"><table class="dc-lb"><thead><tr class="cmp-muted"><td>#</td><td>${T('الطالب', 'Student')}</td><td>${T('النقاط', 'Points')}</td><td>✔</td><td>⏱</td></tr></thead><tbody>${lb.map(w => `<tr ${w.uid && w.uid === currentUid ? 'style="background:rgba(240,192,64,.12)"' : ''}><td>${w.rank}</td><td>${w.img ? `<img class="dc-av" src="${E(w.img)}" alt="">` : `<span class="dc-av">${E(String(w.name || '?').charAt(0).toUpperCase())}</span>`}${E(w.name)}</td><td><b>${E(w.score)}</b></td><td>${E(w.correct)}</td><td>${fmtMs(w.avgMs)}</td></tr>`).join('')}</tbody></table></div></div>`; };

async function decideView(body) {
  const c = S.comp, [k, l, t] = phase(c), uid = currentUid;
  const info = await rpc(db, 'decide_info', { p_comp: c.id }).catch(() => null);
  const res = uid && !GUEST ? await rpc(db, 'decide_my_result', { p_comp: c.id }).catch(() => null) : null;
  const n = info ? info.rounds : (c.roundsCount || 0), secs = c.secondsPerRound || 60, prizes = (c.prizes && c.prizes.length ? c.prizes : [c.prizeCoins || 0]).filter(Number);
  const done = res && res.finished, medals = ['🥇', '🥈', '🥉'];
  let review = '';
  if (c.winners && c.winners.length && uid && c.reveal && c.reveal.length) {
    const run = await getDoc(doc(db, 'competition_decide_runs', c.id + '_' + uid)).then(d => d.exists() ? d.data() : null).catch(() => null);
    if (run) review = `<div class="dc-sec"><h4>🔎 ${T('مراجعة قراراتك', 'Your decisions review')}</h4>${c.reveal.map((r, i) => { const st = (run.state || [])[i] || {}, ch = st.choice, ok = ch != null && ch === r.correct;
      return `<div style="padding:10px 0;border-top:1px solid var(--border)"><b>${i + 1}. ${E(r.title || '')}</b> ${st.status === 'timeout' ? '⏰' : ch == null ? '' : r.correct == null ? '' : ok ? '✅' : '❌'}<div class="cmp-muted">${E(r.q || '')}</div>
      <div class="cmp-ans">${st.status === 'timeout' ? T('انتهى الوقت', 'Timed out') : ch == null ? '—' : E((r.options || [])[ch] ?? '')}</div>${r.correct != null && !ok ? `<div class="cmp-muted" style="margin-top:4px">✔ ${T('القرار الأنسب: ', 'Best decision: ')}${E((r.options || [])[r.correct] ?? '')}</div>` : ''}${ch != null && r.feedback && r.feedback[ch] ? `<div class="cmp-ans" style="border-style:solid;border-color:#f0c040">🧭 ${E(r.feedback[ch])}</div>` : ''}${r.note ? `<div class="cmp-ans">💡 ${E(r.note)}</div>` : ''}</div>`; }).join('')}</div>`; }
  const ruleLines = String(c.rules || '').split(/\r?\n+/).map(x => x.trim()).filter(Boolean);
  const canPlay = k === 'reg' && !done;
  body.innerHTML = `<button class="cmp-btn alt" id="cmpBack">← ${T('رجوع', 'Back')}</button>
  <section class="dc-hero"><span class="dc-kicker">ATLASYA ARENA</span><h2 class="dc-title">${E(c.title || '60 SECONDS TO DECIDE')}</h2><div class="dc-tag">${E(c.tagline || 'Think Fast. Decide Smart.')}</div>
    ${c.desc ? `<p class="dc-desc">${E(c.desc)}</p>` : ''}
    <div class="dc-stats"><div class="dc-st"><b>${info ? info.participants : '—'}</b><span>${T('مشارك', 'Participants')}</span></div><div class="dc-st"><b>${n}</b><span>${T('جولات', 'Rounds')}</span></div><div class="dc-st"><b>${secs}s</b><span>${T('لكل قرار', 'Per decision')}</span></div><div class="dc-st"><b>${E(c.maxPoints || 100)}</b><span>${T('إجمالي النقاط', 'Total points')}</span></div></div>
    ${prizes.length ? `<div class="dc-prizes">${prizes.slice(0, 3).map((p, i) => `<span>${medals[i]} ${E(p)} 🪙</span>`).join('')}</div>` : ''}
    <div class="cmp-chips" style="justify-content:center;margin:14px 0"><span class="cmp-chip">🟢 ${new Date(ms(c.voteStart)).toLocaleString(AR() ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })}</span><span class="cmp-chip">🔴 ${new Date(ms(c.regEnd)).toLocaleString(AR() ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' })}</span>${k === 'reg' ? `<span class="cmp-chip">${left(t)}</span>` : `<span class="cmp-chip">${l}</span>`}</div>
    ${canPlay ? `<button class="dc-go" id="dcEnter">ENTER THE ARENA ⚡</button>${info && info.done && !info.finished ? `<div class="cmp-muted" style="margin-top:8px;color:#cfe3d8">${T('كمّل من الجولة ', 'Resume from round ')}${info.done + 1}</div>` : ''}` : done ? `<div class="dc-kicker">✅ ${T('خلّصت المسابقة', 'You completed the arena')}</div>` : `<div class="dc-kicker">${k === 'soon' ? T('لسه ما بدأتش', 'Not started yet') : l}</div>`}</section>
  ${podium(c, [])}${dcLeaderboard(c)}${dcResultsHtml(res, c)}${review}
  <div class="dc-sec"><h4>🎮 ${T('طريقة اللعب', 'How to play')}</h4><ol style="margin:0;padding-inline-start:22px"><li>${T(`${n || 10} جولات — كل جولة موقف جغرافي حقيقي ومعاك ${secs} ثانية لاتخاذ القرار.`, `${n || 10} rounds — each a real geospatial scenario with ${secs}s to decide.`)}</li><li>${T('اختار قرار واحد وأكّده — مفيش رجوع ولا إعادة جولة.', 'Pick one decision and confirm — no going back, no replays.')}</li><li>${T('القرار الصح علميًا أهم من السرعة، والسرعة بتتحسب بس لو قرارك صح.', 'A scientifically sound decision matters more than speed; speed only counts when your decision is right.')}</li><li>${T('بعض الجولات فيها تفسير مكتوب بتقيّمه لجنة التحكيم.', 'Some rounds include a written justification reviewed by the jury.')}</li><li>${T('الوقت محسوب على السيرفر، ولو قفلت الصفحة وقت جولة الوقت بيفضل ماشي.', 'Time is tracked on the server — closing the page does not pause a running round.')}</li><li>${T('الإجابات الصح والترتيب بيتعلنوا بعد نهاية المسابقة واعتماد النتائج.', 'Correct answers and ranking are published after the competition ends and results are approved.')}</li></ol></div>
  ${ruleLines.length ? `<div class="dc-sec"><h4>📜 ${T('شروط المشاركة', 'Participation rules')}</h4><ul style="margin:0;padding-inline-start:22px">${ruleLines.map(x => `<li>${E(x)}</li>`).join('')}</ul></div>` : ''}`;
  document.getElementById('cmpBack').onclick = () => { S.comp = null; renderCompetitions(); };
  const en = document.getElementById('dcEnter'); if (en) en.onclick = () => { if (!uid || GUEST) return needReg(); dcArena(c, n, secs, info); };
}

/* ─── ساحة التحدي ─── */
function dcArena(c, n, secs, info) {
  let ov = document.getElementById('dcOv'); if (ov) ov.remove();
  ov = document.createElement('div'); ov.id = 'dcOv'; ov.className = 'dc-ov'; ov.dir = AR() ? 'rtl' : 'ltr'; document.body.appendChild(ov); document.body.style.overflow = 'hidden';
  let tick = null, keyH = null, running = false;
  const clear = () => { clearInterval(tick); tick = null; if (keyH) { document.removeEventListener('keydown', keyH); keyH = null; } };
  const close = (refresh) => { clear(); ov.remove(); document.body.style.overflow = ''; if (refresh) renderCompetitions(); };
  const top = (r, tot) => `<div class="dc-top"><span>⚡ ${E(c.title || '60 SECONDS TO DECIDE')}${tot ? ` · ROUND ${r}/${tot}` : ''}</span><span><button id="dcMute">${dcMute ? '🔇' : '🔊'}</button> <button id="dcExit">✕ ${T('خروج', 'Exit')}</button></span></div>`;
  const wire = (guard) => { const m = ov.querySelector('#dcMute'); if (m) m.onclick = () => { dcMute = !dcMute; try { localStorage.setItem('dcMute', dcMute ? '1' : '0'); } catch (e) {} m.textContent = dcMute ? '🔇' : '🔊'; };
    const x = ov.querySelector('#dcExit'); if (x) x.onclick = () => { if (guard && !confirm(T('لو خرجت دلوقتي الوقت بيفضل ماشي على السيرفر للجولة دي. تخرج؟', 'If you leave now the round timer keeps running on the server. Leave?'))) return; close(true); }; };
  /* 1) التعليمات */
  const rules = () => { ov.innerHTML = top() + `<div class="dc-main"><div class="dc-center"><div class="dc-kicker" style="border-color:#f0c040;color:#f0c040;padding:4px 14px;border-radius:99px;border:1px solid">BRIEFING</div><h2 class="dc-h" style="font-size:28px">${T('قبل ما تبدأ', 'Before you start')}</h2>
    <div class="dc-card" style="text-align:start;line-height:2;max-width:560px">⏱ ${T(`كل جولة ${secs} ثانية، والمؤقّت بيبدأ فورًا أول ما تدوس "ابدأ الجولة".`, `Each round is ${secs}s and the timer starts immediately when you press "Start round".`)}<br>🎯 ${T('اختار قرار واحد وأكّده قبل ما الوقت يخلص.', 'Choose one decision and confirm before time runs out.')}<br>🚫 ${T('مفيش إعادة محاولة ولا تعديل بعد التأكيد.', 'No retries and no edits after confirming.')}<br>⌨️ ${T('من الكيبورد: 1-4 أو A-D للاختيار، Enter للتأكيد.', 'Keyboard: 1-4 or A-D to choose, Enter to confirm.')}</div>
    <button class="dc-btn" id="dcReady">${T('أنا جاهز', "I'M READY")}</button></div></div>`; wire(false); ov.querySelector('#dcReady').onclick = () => { sfx(440, .15); intro(); }; };
  /* 2) مشهد الدخول (سريع ويتخطّى بضغطة) */
  const intro = () => { ov.innerHTML = `<div class="dc-main" style="cursor:pointer"><div class="dc-center"><div class="dc-intro-t">60 SECONDS<br>TO <b>DECIDE</b></div><div class="dc-intro-s">YOUR DECISION MATTERS</div><div class="dc-keys">${T('اضغط للتخطي', 'Tap to skip')}</div></div></div>`; sfx(220, .5, 'sawtooth'); let go = false; const next = () => { if (go) return; go = true; pre(); }; ov.onclick = next; setTimeout(next, 2300); };
  /* 3) تحذير قبل الجولة */
  const pre = (done) => { ov.onclick = null; clear(); const nx = (info && info.done || 0) + (pre.cnt || 0);
    ov.innerHTML = top() + `<div class="dc-main"><div class="dc-center"><div class="dc-meta">GET READY</div><h2 class="dc-h" style="font-size:30px">${T('الجولة القادمة', 'Next round')}</h2><div class="dc-card">⚠️ ${T('المؤقّت هيبدأ فورًا أول ما تدوس.', 'The timer starts immediately when you press start.')}</div><button class="dc-btn" id="dcStart">${T('ابدأ الجولة', 'START ROUND')} ⏱</button><div class="dc-keys">Enter</div></div></div>`; wire(false);
    const st = ov.querySelector('#dcStart'); const go = async () => { if (running) return; running = true; st.disabled = true; clear(); await load(); running = false; }; st.onclick = go;
    keyH = e => { if (e.key === 'Enter') { e.preventDefault(); go(); } }; document.addEventListener('keydown', keyH); };
  const fail = (e, retry) => { const code = (e && (e.code || e.message)) || ''; const m = /not-started/.test(code) ? T('المسابقة لسه ما بدأتش', 'Not started yet') : /ended|closed/.test(code) ? T('المسابقة انتهت', 'The competition has ended') : /need-account/.test(code) ? T('سجّل دخولك الأول', 'Sign in first') : T('حصل خطأ — جرّب تاني', 'Something went wrong — try again'); toast(m, true); if (/ended|closed|not-started|need-account/.test(code)) close(true); else if (retry) retry(); };
  /* 4) تحميل الجولة من السيرفر (هنا بيبدأ الوقت) */
  const load = async () => { let r; try { r = await rpc(db, 'decide_next', { p_comp: c.id }); } catch (e) { return fail(e, pre); }
    if (r.finished) return finish(); show(r); };
  const finish = async () => { clear(); let res = null; try { res = await rpc(db, 'decide_my_result', { p_comp: c.id }); } catch (e) {}
    sfx(660, .3); ov.innerHTML = top() + `<div class="dc-main"><div class="dc-center" style="min-height:0;padding-top:20px"><div style="font-size:54px">🏁</div><h2 class="dc-h" style="font-size:30px">${T('خلّصت كل الجولات!', 'All rounds complete!')}</h2></div><div style="color:var(--text)">${dcResultsHtml(res, c)}</div><div style="text-align:center"><button class="dc-btn" id="dcDone">${T('رجوع للمسابقة', 'Back to competition')}</button></div></div>`; wire(false); ov.querySelector('#dcDone').onclick = () => close(true); };
  /* 5) عرض الجولة + المؤقّت */
  const show = (r) => { const rd = r.round || {}, opts = rd.options || [], L = 'ABCDEFGH'; let sel = null, locked = false;
    const endAt = performance.now() + Number(r.secondsLeft) * 1000, total = Number(r.time) || secs, CIRC = 2 * Math.PI * 40;
    ov.innerHTML = top(r.idx + 1, r.total) + `<div class="dc-main"><div class="dc-card"><div class="dc-timer"><div class="dc-ring" id="dcRing"><svg width="96" height="96" viewBox="0 0 96 96"><circle class="bg" cx="48" cy="48" r="40"/><circle class="fg" id="dcFg" cx="48" cy="48" r="40" stroke-dasharray="${CIRC}" stroke-dashoffset="0"/></svg><b id="dcNum">${Math.ceil(r.secondsLeft)}</b></div>
      <div><div class="dc-meta">SCENARIO ${String(r.idx + 1).padStart(2, '0')}${rd.category ? ' · ' + E(String(rd.category).toUpperCase()) : ''}${rd.difficulty ? ' · ' + E(String(rd.difficulty).toUpperCase()) : ''}</div><div class="dc-h">${E(rd.title || '')}</div></div></div>
      ${rd.imageUrl ? `<img class="dc-img" src="${E(rd.imageUrl)}" alt="">` : ''}${rd.desc ? `<div class="dc-sc">${E(rd.desc).replace(/\n/g, '<br>')}</div>` : ''}${rd.info ? `<div class="dc-info">📊 ${E(rd.info)}</div>` : ''}
      <div class="dc-q">${E(rd.q || '')}</div><div id="dcOpts">${opts.map((o, i) => `<button class="dc-opt" data-i="${i}"><i>${L[i]}</i><span>${E(o)}</span></button>`).join('')}</div>
      ${rd.allowExplain ? `<textarea class="dc-ta" id="dcExp" rows="3" maxlength="400" placeholder="${T('اكتب تفسيرًا علميًا مختصرًا لقرارك (اختياري لكنه بيتقيّم)…', 'Briefly justify your decision (optional but graded)…')}"></textarea>` : ''}
      <div style="display:flex;gap:10px;margin-top:14px;align-items:center"><button class="dc-btn" id="dcOk" disabled>${T('تأكيد القرار', 'CONFIRM DECISION')}</button><span class="dc-keys">1-4 / A-D · Enter</span></div></div></div>`; wire(true);
    const ring = ov.querySelector('#dcRing'), fg = ov.querySelector('#dcFg'), num = ov.querySelector('#dcNum'), ok = ov.querySelector('#dcOk'); let lastSec = -1;
    const pick = i => { if (locked || i < 0 || i >= opts.length) return; sel = i; ov.querySelectorAll('.dc-opt').forEach(b => b.classList.toggle('on', +b.dataset.i === i)); ok.disabled = false; sfx(520, .06); };
    ov.querySelectorAll('.dc-opt').forEach(b => b.onclick = () => pick(+b.dataset.i));
    const submit = async (timeout) => { if (locked) return; locked = true; clear(); ok.disabled = true; ov.querySelectorAll('.dc-opt').forEach(b => b.disabled = true);
      const exp = ov.querySelector('#dcExp'); let out;
      try { out = await rpc(db, 'decide_answer', { p_comp: c.id, p_idx: r.idx, p_choice: timeout ? null : sel, p_explain: exp ? exp.value.trim() : null }); }
      catch (e) { const code = (e && (e.code || e.message)) || ''; if (/bad-round/.test(code)) { toast(T('الجولة دي اتقفلت', 'This round is already closed'), true); return pre(); } toast(T('تعذّر إرسال القرار — جرّب تاني', 'Could not send decision — retry'), true); locked = false; ok.disabled = sel == null; ov.querySelectorAll('.dc-opt').forEach(b => b.disabled = false); return; }
      sfx(out.status === 'timeout' ? 180 : 700, .25);
      ov.innerHTML = top(r.idx + 1, r.total) + `<div class="dc-main"><div class="dc-center"><div class="dc-lock">${out.status === 'timeout' ? '⏰' : '🔒'}</div><h2 class="dc-h">${out.status === 'timeout' ? 'TIME OUT' : T('تم تسجيل قرارك', 'DECISION LOCKED')}</h2>${out.feedback ? `<div class="dc-card" style="max-width:520px">🧭 ${E(out.feedback)}</div>` : ''}<button class="dc-btn" id="dcNext">${out.last ? T('عرض النتيجة', 'SEE RESULTS') : T('الجولة التالية', 'NEXT ROUND')} →</button></div></div>`; wire(false);
      const nx = () => { clear(); out.last ? finish() : pre(); }; ov.querySelector('#dcNext').onclick = nx; keyH = e => { if (e.key === 'Enter') { e.preventDefault(); nx(); } }; document.addEventListener('keydown', keyH); if (!out.feedback) setTimeout(() => { if (document.getElementById('dcNext')) nx(); }, 1400); };
    ok.onclick = () => submit(false);
    keyH = e => { if (locked) return; const inTa = e.target && e.target.tagName === 'TEXTAREA'; if (e.key === 'Enter' && (!inTa || e.ctrlKey)) { if (sel != null) { e.preventDefault(); submit(false); } return; } if (inTa) return; const k = e.key.toUpperCase(), idx = /^[1-8]$/.test(k) ? +k - 1 : 'ABCDEFGH'.indexOf(k); if (idx >= 0 && k.length === 1) pick(idx); }; document.addEventListener('keydown', keyH);
    const upd = () => { const left = Math.max(0, (endAt - performance.now()) / 1000), s = Math.ceil(left); fg.setAttribute('stroke-dashoffset', String(CIRC * (1 - left / total))); num.textContent = s;
      ring.classList.toggle('warn', left <= 20 && left > 10); ring.classList.toggle('crit', left <= 10);
      if (s !== lastSec) { lastSec = s; if (left <= 10 && left > 0) sfx(880, .05, 'square'); }
      if (left <= 0) { clearInterval(tick); submit(sel == null); } };
    upd(); tick = setInterval(upd, 100); };
  rules();
}

async function quizView(body) {
  const c = S.comp, [k, l, t] = phase(c), uid = currentUid, qs = Array.isArray(c.questions) ? c.questions : [];
  const me = uid ? await getDoc(doc(db, 'competition_answers', c.id + '_' + uid)).then(d => d.exists() ? d.data() : null).catch(() => null) : null;
  const res = me ? await rpc(db, 'quiz_my_result', { p_comp: c.id }).catch(() => null) : null;
  const np = await rpc(db, 'quiz_participants', { p_comp: c.id }).catch(() => null);
  const maxPts = qs.reduce((a, q) => a + (Number(q.points) || 1), 0);
  const ruleLines = String(c.rules || '').split(/\r?\n+/).map(x => x.replace(/^\s*[-•*·\d٠-٩]+[.)\-]?\s*/, '').trim()).filter(Boolean);
  const ansTxt = (q, a) => a == null || a === '' ? `<i class="cmp-muted">${T('بدون إجابة', 'No answer')}</i>` : q.type === 'open' ? E(a) : E((q.options || [])[a] ?? '');
  const form = k === 'reg' && !me && uid ? `<div id="qzStep"></div>` : '';
  body.innerHTML = `<button class="cmp-btn alt" id="cmpBack">← ${T('رجوع', 'Back')}</button>
  <div class="cmp-hero"><div class="cmp-hero-top"><h2>🧠 ${E(c.title)}</h2><span class="cmp-pill">${l}</span></div>
    <div class="cmp-chips">${k === 'reg' ? `<span class="cmp-chip">⏳ ${left(t)}</span>` : ''}<span class="cmp-chip">❓ ${qs.length} ${T('سؤال', 'questions')}</span><span class="cmp-chip">⭐ ${maxPts} ${T('درجة', 'points')}</span>${Number(c.prizeCoins) > 0 ? `<span class="cmp-chip">🪙 ${T('جائزة الأول', '1st prize')}: ${Number(c.prizeCoins)}</span>` : ''}${np != null ? `<span class="cmp-chip">👥 ${np} ${T('مشارك', 'participants')}</span>` : ''}</div>
    <div class="cmp-ibs">${c.desc ? `<button class="cmp-ib" data-i="cmpPD"><b>i</b>${T('وصف المسابقة', 'About the competition')}</button>` : ''}${ruleLines.length ? `<button class="cmp-ib rules" data-i="cmpPR"><b>§</b>${T('شروط المشاركة', 'Participation rules')}</button>` : ''}</div>
    ${c.desc ? `<div class="cmp-panel" id="cmpPD" hidden><h4>ℹ️ ${T('وصف المسابقة', 'About the competition')}</h4><p>${E(c.desc)}</p></div>` : ''}
    ${ruleLines.length ? `<div class="cmp-panel" id="cmpPR" hidden><h4>📜 ${T('شروط المشاركة', 'Participation rules')}</h4>${ruleLines.length > 1 ? `<ul>${ruleLines.map(x => `<li>${E(x)}</li>`).join('')}</ul>` : `<p>${E(ruleLines[0])}</p>`}</div>` : ''}
  </div>
  ${podium(c, [])}
  ${me && me.graded && me.total != null && c.winners && c.winners.length ? `<div class="cmp-res"><span style="font-size:30px">📊</span><div><span class="cmp-muted">${T('نتيجتك', 'Your result')}</span><br><b>${E(me.total)} / ${maxPts}</b></div></div>` : ''}
  ${me && res && res.keys ? (() => { let got = 0, mx = 0, wrong = 0, pend = 0; qs.forEach((q, i) => { const p = Number(q.points) || 1; if (q.type === 'choice' && res.keys[i] != null) { mx += p; if ((me.answers || [])[i] === res.keys[i]) got += p; else wrong++; } else pend++; });
    return `<div class="cmp-res"><span style="font-size:30px">${wrong ? '📊' : '🎉'}</span><div><span class="cmp-muted">${T('درجتك', 'Your score')}</span><br><b>${got} / ${mx}</b>${wrong ? `<br><span class="cmp-muted">❌ ${wrong} ${T('إجابة غلط — شوفها تحت مع الإجابة الصح', 'wrong — see them below with the correct answers')}</span>` : ''}${pend ? `<br><span class="cmp-muted">⏳ ${pend} ${T('سؤال لسه هيتراجع يدويًا', 'question(s) pending manual review')}</span>` : ''}</div></div>`; })() : ''}
  ${me ? `<div class="cmp-done">✅ ${T('تم استلام إجاباتك — هنراجعها ونعلن النتائج قريبًا.', 'Your answers were received — results will be announced soon.')}</div><details class="cmp-box" ${res ? 'open' : ''}><summary style="cursor:pointer;font-weight:800">${T('إجاباتي', 'My answers')}</summary>${qs.map((q, i) => { const rv = (res && res.keys ? { key: res.keys[i], note: (res.notes || [])[i] } : (c.reveal || [])[i]) || {}, my = (me.answers || [])[i], ok = q.type === 'choice' && rv.key != null ? my === rv.key : null;
      return `<div style="margin-top:10px"><b>${i + 1}. ${E(q.q)}</b> ${ok === true ? '<span class="cmp-pst">✅</span>' : ok === false ? '<span class="cmp-pst">❌</span>' : ''}<div class="cmp-ans">${ansTxt(q, my)}</div>${ok === false ? `<div class="cmp-muted" style="margin-top:4px">✔ ${T('الإجابة الصحيحة: ', 'Correct answer: ')}${E((q.options || [])[rv.key] ?? '')}</div>` : ''}${rv.note ? `<div class="cmp-ans" style="border-style:solid;border-color:#f0c040">💡 ${E(rv.note)}</div>` : ''}</div>`; }).join('')}</details>`
    : k === 'reg' ? (uid ? form : `<div class="cmp-card">${T('سجّل دخولك عشان تشارك.', 'Sign in to participate.')}</div>`)
    : (c.winners && c.winners.length ? '' : `<div class="cmp-card"><b>${k === 'soon' ? T('المسابقة لسه ما بدأتش', 'This competition has not started yet') : T('انتهى وقت المشاركة', 'The submission period is over')}</b></div>`)}`;
  document.getElementById('cmpBack').onclick = () => { S.comp = null; renderCompetitions(); };
  body.querySelectorAll('.cmp-ib').forEach(btn => btn.onclick = () => { const tgt = document.getElementById(btn.dataset.i), open = tgt.hidden;
    body.querySelectorAll('.cmp-panel').forEach(p => p.hidden = true); body.querySelectorAll('.cmp-ib').forEach(x => x.classList.remove('on'));
    if (open) { tgt.hidden = false; btn.classList.add('on'); } });
  body.querySelectorAll('.cmp-opt input').forEach(r => r.onchange = () => { body.querySelectorAll(`input[name="${r.name}"]`).forEach(x => x.parentElement.classList.toggle('on', x.checked)); });
  const stepBox = document.getElementById('qzStep');
  if (stepBox) { const ans = qs.map(() => null); let cur = 0;
    const draw = () => { const q = qs[cur], last = cur === qs.length - 1, pct = Math.round((cur + 1) / qs.length * 100);
      stepBox.innerHTML = `<div class="cmp-card" style="margin:12px 0"><div style="display:flex;justify-content:space-between;font-size:12.5px" class="cmp-muted"><span>${T('سؤال', 'Question')} ${cur + 1} / ${qs.length}</span><span>${pct}%</span></div><div style="height:6px;border-radius:9px;background:var(--border);margin:8px 0 4px;overflow:hidden"><div style="height:100%;width:${pct}%;background:linear-gradient(90deg,var(--green3),#f0c040);transition:width .35s"></div></div></div>
      <div class="cmp-q"><div class="cmp-q-h"><span class="cmp-q-n">${cur + 1}</span><div class="cmp-q-t">${E(q.q)}</div><span class="cmp-q-p">${Number(q.points) || 1} ${T('درجة', 'pt')}</span></div>${q.type === 'open' ? `<textarea class="cmp-in" id="qzOpen" rows="4" maxlength="1500" style="margin-top:10px" placeholder="${T('اكتب إجابتك هنا…', 'Write your answer…')}">${E(ans[cur] || '')}</textarea>` : (q.options || []).map((o, j) => `<label class="cmp-opt ${ans[cur] === j ? 'on' : ''}"><input type="radio" name="qzr" value="${j}" ${ans[cur] === j ? 'checked' : ''}><span>${E(o)}</span></label>`).join('')}</div>
      <div style="display:flex;gap:10px;margin-top:10px">${cur ? `<button class="cmp-btn alt" id="qzPrev" style="flex:1;padding:12px">← ${T('السابق', 'Previous')}</button>` : ''}<button class="cmp-btn" id="qzNext" style="flex:2;padding:12px;font-size:15px">${last ? T('إرسال الإجابات', 'Submit answers') : T('التالي', 'Next') + ' →'}</button></div>
      <div class="cmp-muted" style="text-align:center;margin-top:8px">${T('الإرسال النهائي مفيهوش تعديل', 'Final submission cannot be edited')}</div>`;
      const keep = () => { if (q.type === 'open') ans[cur] = document.getElementById('qzOpen').value.trim().slice(0, 1500) || null; };
      stepBox.querySelectorAll('input[name="qzr"]').forEach(r => r.onchange = () => { ans[cur] = Number(r.value); stepBox.querySelectorAll('.cmp-opt').forEach(x => x.classList.toggle('on', x.firstElementChild.checked)); });
      const pv = document.getElementById('qzPrev'); if (pv) pv.onclick = () => { keep(); cur--; draw(); };
      document.getElementById('qzNext').onclick = () => { keep(); if (!last) { cur++; draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); } else submit(); }; };
    const submit = async () => {
      if (!uid || GUEST) return needReg();
      if (phase(c)[0] !== 'reg') return toast(T('باب المشاركة مقفول', 'Submissions are closed'), true);
      if (!ans.some(a => a !== null)) return toast(T('جاوب على سؤال واحد على الأقل', 'Answer at least one question'), true);
      const blank = ans.filter(a => a === null).length;
      if (!confirm(blank ? T(`فيه ${blank} سؤال من غير إجابة. الإرسال نهائي ومش هتقدر تعدّل — تأكيد؟`, `${blank} question(s) unanswered. Submission is final — confirm?`) : T('الإرسال نهائي ومش هتقدر تعدّل إجاباتك — تأكيد؟', 'Submission is final — confirm?'))) return;
      const btn = document.getElementById('qzNext'); btn.disabled = true;
      try { const ref = doc(db, 'competition_answers', c.id + '_' + uid); if ((await getDoc(ref)).exists()) { toast(T('أرسلت إجاباتك قبل كده', 'You already submitted'), true); renderCompetitions(); return; }
        const au = ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || 'User';
        await SD(ref, { compId: c.id, uid, authorName: au, answers: ans, graded: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        toast(T('تم إرسال إجاباتك ✅', 'Answers submitted ✅')); renderCompetitions(); } catch (er) { console.warn(er); toast(T('تعذّر الإرسال — جرّب تاني', 'Submit failed — try again'), true); btn.disabled = false; } };
    draw(); }
  body.querySelectorAll('[data-e]').forEach(b => b.onclick = null);
}
async function compView(body) {
  const c = S.comp, [k, l, t] = phase(c), uid = currentUid;
  const safe = p => p.then(s => s.docs.map(d => d.data())).catch(() => []);
  const [all, votes, lks, cms] = await Promise.all([loadEntries(c.id), loadVotes(c.id), safe(getDocs(query(collection(db, 'competition_likes'), where('compId', '==', c.id)))), safe(getDocs(query(collection(db, 'competition_comments'), where('compId', '==', c.id))))]);
  const nLk = id => lks.filter(x => x.entryId === id).length, nCm = id => cms.filter(x => x.entryId === id && !x.hidden).length;
  const es = all.filter(e => e.status === 'approved'), mine = all.filter(e => e.uid === uid), maxV = Math.max(0, ...es.map(e => votes.filter(v => v.entryId === e.id).length));
  const ranked = es.map(e => ({ e, s: score(c, e, votes, maxV), v: votes.filter(x => x.entryId === e.id).length })).sort((a, b) => b.s - a.s);
  const myVotes = new Set(votes.filter(v => v.uid === uid).map(v => v.entryId));
  const scoring = c.mode === 'public' ? T('تصويت الجمهور', 'Public vote') : c.mode === 'jury' ? T('لجنة التحكيم', 'Jury') : `${c.publicPct}% ${T('جمهور', 'public')} / ${100 - c.publicPct}% ${T('تحكيم', 'jury')}`;
  const ruleLines = String(c.rules || '').split(/\r?\n+/).map(x => x.replace(/^\s*[-•*·\d٠-٩]+[.)\-]?\s*/, '').trim()).filter(Boolean);
  body.innerHTML = `<button class="cmp-btn alt" id="cmpBack">← ${T('رجوع', 'Back')}</button>
  <div class="cmp-hero"><div class="cmp-hero-top"><h2>${E(c.title)}</h2><span class="cmp-pill">${l}</span></div>
    <div class="cmp-chips"><span class="cmp-chip">⏳ ${left(t)}</span><span class="cmp-chip">⚖️ ${scoring}</span>${Number(c.prizeCoins) > 0 ? `<span class="cmp-chip">🪙 ${T('جائزة الأول', '1st prize')}: ${Number(c.prizeCoins)}</span>` : ''}<span class="cmp-chip">🖼️ ${es.length} ${T('مشاركة', 'entries')}</span></div>
    <div class="cmp-ibs">${c.desc ? `<button class="cmp-ib" data-i="cmpPD"><b>i</b>${T('وصف المسابقة', 'About the competition')}</button>` : ''}${ruleLines.length ? `<button class="cmp-ib rules" data-i="cmpPR"><b>§</b>${T('شروط المشاركة', 'Participation rules')}</button>` : ''}</div>
    ${c.desc ? `<div class="cmp-panel" id="cmpPD" hidden><h4>ℹ️ ${T('وصف المسابقة', 'About the competition')}</h4><p>${E(c.desc)}</p></div>` : ''}
    ${ruleLines.length ? `<div class="cmp-panel" id="cmpPR" hidden><h4>📜 ${T('شروط المشاركة', 'Participation rules')}</h4>${ruleLines.length > 1 ? `<ul>${ruleLines.map(x => `<li>${E(x)}</li>`).join('')}</ul>` : `<p>${E(ruleLines[0])}</p>`}</div>` : ''}
  </div>
  ${podium(c, es)}
  ${k === 'reg' ? `<div class="cmp-card" style="margin:12px 0"><b>${T('شارك بخريطتك', 'Submit your map')}</b>${mine.length ? `<span class="cmp-muted">${T('لديك مشاركة بالفعل (الحالة: ', 'You already submitted (status: ')}${E(mine[0].status)})</span>` : `<input class="cmp-in" id="cmpT" placeholder="${T('عنوان الخريطة', 'Map title')}"><textarea class="cmp-in" id="cmpD" rows="2" placeholder="${T('وصف مختصر', 'Short description')}"></textarea><input class="cmp-in" id="cmpSw" placeholder="${T('البرنامج (ArcGIS Pro / QGIS…)', 'Software')}"><input class="cmp-in" id="cmpMt" placeholder="${T('نوع/تخصص الخريطة', 'Map type')}"><input class="cmp-in" id="cmpSrc" placeholder="${T('مصادر البيانات', 'Data sources')}"><input type="file" accept="image/png,image/jpeg,image/webp" id="cmpF" class="cmp-in"><div class="cmp-muted" id="cmpFi" style="margin:-4px 0 8px">${T('PNG / JPG / WEBP حتى 15MB — بتتضغط تلقائيًا لو كبيرة', 'PNG / JPG / WEBP up to 15MB — large images are compressed automatically')}</div><div class="cmp-prog" id="cmpProg" hidden><div class="cmp-prog-bar"><i></i></div><span></span></div><button class="cmp-btn" id="cmpSend">${T('إرسال للمراجعة', 'Submit for review')}</button>`}</div>` : ''}
  ${c.mode !== 'jury' && ['reg', 'wait'].includes(k) ? `<div class="cmp-card" style="margin-top:12px"><b>🗳️ ${T('التصويت', 'Voting')}</b><span class="cmp-muted">${Date.now() < ms(c.voteStart) ? T('زر التصويت هيظهر على كل خريطة أول ما يبدأ التصويت: ', 'A Vote button will appear on every map when voting starts: ') + new Date(ms(c.voteStart)).toLocaleString(lang === 'AR' ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) : T('التصويت مغلق.', 'Voting is closed.')}</span></div>` : ''}
  <h3 style="margin:14px 0 8px">${T('معرض الخرائط', 'Gallery')} (${es.length})</h3><div class="cmp-grid">${ranked.map(({ e, s, v }, i) => `<div class="cmp-card"><img src="${E(e.imageUrl)}" loading="lazy" data-e="${e.id}"><b>#${i + 1} ${E(e.title)}</b><span class="cmp-muted">${E(e.authorName)} · ${E(e.software || '')}</span><p class="cmp-muted">${E((e.desc || '').slice(0, 120))}</p><div class="cmp-stats"><span class="cmp-st fire" title="${T('إجمالي التفاعل', 'Total interactions')}">🔥 ${nLk(e.id) + nCm(e.id)} <small>${T('تفاعل', 'interactions')}</small></span><span class="cmp-st" title="${T('الإعجابات', 'Likes')}">❤️ ${nLk(e.id)} <small>${T('إعجاب', 'likes')}</small></span><span class="cmp-st" title="${T('التعليقات', 'Comments')}">💬 ${nCm(e.id)} <small>${T('تعليق', 'comments')}</small></span><span class="cmp-st" title="${T('الأصوات', 'Votes')}">🗳️ ${v} <small>${T('صوت', 'votes')}</small></span>${c.mode !== 'public' ? `<span class="cmp-st">⚖️ ${Number(e.jury) || 0} <small>${T('تحكيم', 'jury')}</small></span>` : ''}</div><button class="cmp-btn alt" data-e="${e.id}">${T('عرض والتفاعل', 'View & react')}</button>${k === 'vote' && c.mode !== 'jury' ? `<button class="cmp-btn" data-v="${e.id}" ${e.uid === uid || myVotes.has(e.id) ? 'disabled' : ''}>${e.uid === uid ? T('مشاركتك', 'Yours') : myVotes.has(e.id) ? T('تم التصويت ✓', 'Voted ✓') : T('صوّت', 'Vote')}</button>` : ''}</div>`).join('') || `<p class="cmp-muted">${T('لا توجد مشاركات معتمدة بعد.', 'No approved entries yet.')}</p>`}</div>
  `;
  document.getElementById('cmpBack').onclick = () => { S.comp = null; renderCompetitions(); };
  body.querySelectorAll('.cmp-ib').forEach(btn => btn.onclick = () => { const tgt = document.getElementById(btn.dataset.i), open = tgt.hidden;
    body.querySelectorAll('.cmp-panel').forEach(p => p.hidden = true); body.querySelectorAll('.cmp-ib').forEach(x => x.classList.remove('on'));
    if (open) { tgt.hidden = false; btn.classList.add('on'); } });
  body.querySelectorAll('[data-e]').forEach(b => b.onclick = () => { S.entry = es.find(x => x.id === b.dataset.e); renderCompetitions(); });
  body.querySelectorAll('[data-v]').forEach(b => b.onclick = async () => { b.disabled = true;
    try { const eid = b.dataset.v, e = es.find(x => x.id === eid); if (!uid || e.uid === uid) throw 0; const n = Date.now(); if (frozen() || n < ms(c.voteStart) || n > ms(c.voteEnd)) { toast(T('التصويت غير متاح حاليًا', 'Voting is closed'), true); return; }
      const ref = doc(db, 'competition_votes', eid + '_' + uid); if ((await getDoc(ref)).exists()) { toast(T('صوّتَّ لهذه المشاركة من قبل', 'Already voted'), true); return; }
      await SD(ref, { entryId: eid, compId: c.id, uid, createdAt: serverTimestamp() }); toast(T('تم تسجيل صوتك', 'Vote recorded')); renderCompetitions(); } catch (er) { toast(T('تعذّر التصويت', 'Vote failed'), true); b.disabled = false; } });
  const fin = document.getElementById('cmpF'); if (fin) fin.onchange = () => { const f = fin.files[0], inf = document.getElementById('cmpFi'); if (!f || !inf) return; const mb = (f.size / 1048576).toFixed(1);
    inf.textContent = f.size > 15 * 1048576 ? T('الصورة ' + mb + 'MB — الحد الأقصى 15MB', 'Image is ' + mb + 'MB — max 15MB') : T('الصورة ' + mb + 'MB' + (f.size > 4 * 1048576 ? ' — هتتضغط تلقائيًا قبل الرفع' : ''), 'Image ' + mb + 'MB' + (f.size > 4 * 1048576 ? ' — will be compressed before upload' : '')); inf.style.color = f.size > 15 * 1048576 ? '#dc2626' : ''; };
  const send = document.getElementById('cmpSend'); if (send) send.onclick = async () => { const f = document.getElementById('cmpF').files[0], ti = document.getElementById('cmpT').value.trim();
    if (!ti || !f) return toast(T('العنوان وصورة الخريطة مطلوبان', 'Title and image required'), true);
    if (phase(c)[0] !== 'reg') return toast(T('باب المشاركة غير مفتوح الآن', 'Submissions are not open right now'), true);
    if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 15 * 1048576) return toast(T('صورة PNG/JPG/WEBP حتى 15MB فقط', 'PNG/JPG/WEBP up to 15MB'), true);
    send.disabled = true; const pg = document.getElementById('cmpProg'), bar = pg.querySelector('i'), pt = pg.querySelector('span'); pg.hidden = false; pg.classList.remove('ok');
    const setP = (p, txt) => { bar.style.width = p + '%'; pt.textContent = txt; };
    try { setP(3, T('جاري تجهيز وضغط الصورة…', 'Preparing & compressing the image…'));
      const blob = await window._cmpCompress(f); setP(8, T('جاري بدء الرفع…', 'Starting upload…'));
      const path = uid + '/competitions/' + Date.now() + '-' + Math.random().toString(16).slice(2, 10) + '.jpg';
      const url = await window._uploadToStorageProgress(path, blob, p => setP(8 + Math.round(p * 90), T('جاري رفع الصورة… ', 'Uploading… ') + Math.round(p * 100) + '%'));
      setP(100, T('تم رفع الصورة ✅ — جاري حفظ المشاركة…', 'Image uploaded ✅ — saving your entry…')); pg.classList.add('ok');
      const au = ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || 'User';
      await SD(doc(db, 'competition_entries', c.id + '_' + uid), { compId: c.id, compTitle: c.title, uid, authorName: au, authorImg: (/^https:\/\//i.test(window._userData?.profileImg || '') ? window._userData.profileImg : ''), title: ti, imageUrl: url, desc: document.getElementById('cmpD').value.trim().slice(0, 500), software: document.getElementById('cmpSw').value.trim().slice(0, 60), mapType: document.getElementById('cmpMt').value.trim().slice(0, 60), sources: document.getElementById('cmpSrc').value.trim().slice(0, 300), status: 'pending', jury: 0, createdAt: serverTimestamp() });
      toast(T('تم الإرسال — بانتظار موافقة المشرف', 'Submitted — awaiting approval')); renderCompetitions(); } catch (er) { console.warn(er); toast(T('تعذّر الإرسال', 'Submit failed'), true); send.disabled = false; pg.hidden = true; } };
}
/* صفحة الخريطة المستقلة: صورة كبيرة + التفاصيل + إعجاب + تعليقات وردود + مشاركة + إبلاغ */
async function entryView(body) {
  const e = S.entry, uid = currentUid, off = frozen();
  let cc = S.comp; if (!cc) { try { const cd = await getDoc(doc(db, 'competitions', e.compId)); if (cd.exists()) cc = { id: cd.id, ...cd.data() }; } catch (er) {} }
  const vts = await getDocs(query(collection(db, 'competition_votes'), where('entryId', '==', e.id))).then(s => s.docs.map(d => d.data())).catch(() => []);
  const voted = vts.some(x => x.uid === uid), ph = cc ? phase(cc) : ['', '', 0], votable = !!cc && cc.mode !== 'jury', canVote = votable && ph[0] === 'vote' && e.uid !== uid && !voted;
  const fmtD = v => new Date(v).toLocaleString(lang === 'AR' ? 'ar-EG' : 'en-GB', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' });
  const vnote = !cc ? '' : cc.mode === 'jury' ? T('هذه المسابقة بنظام لجنة التحكيم — لا يوجد تصويت جمهور.', 'This competition is judged by a jury — no public voting.') : ph[0] === 'vote' ? (e.uid === uid ? T('لا يمكنك التصويت لمشاركتك.', 'You cannot vote for your own entry.') : voted ? T('تم تسجيل صوتك لهذه الخريطة.', 'Your vote for this map is recorded.') : '') : Date.now() < ms(cc.voteStart) ? T('التصويت يبدأ في ', 'Voting starts ') + fmtD(ms(cc.voteStart)) : T('التصويت مغلق.', 'Voting is closed.');
  const voteLbl = e.uid === uid ? T('مشاركتك', 'Yours') : voted ? T('تم التصويت ✓', 'Voted ✓') : T('صوّت لهذه الخريطة', 'Vote for this map');
  const [lk, cm] = await Promise.all([getDocs(query(collection(db, 'competition_likes'), where('entryId', '==', e.id))), getDocs(query(collection(db, 'competition_comments'), where('entryId', '==', e.id)))]);
  const likes = lk.docs.map(d => d.data()), liked = likes.some(x => x.uid === uid);
  const cms = cm.docs.map(d => ({ id: d.id, ...d.data() })).filter(x => !x.hidden).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  const one = x => `<div class="cmp-cm ${x.parentId ? 'rep' : ''}"><b>${E(x.authorName || 'User')}</b><p style="margin:4px 0">${E(x.text)}</p>${!x.parentId && !off ? `<button class="cmp-btn alt" data-rp="${x.id}" style="padding:4px 10px;font-size:12px">${T('رد', 'Reply')}</button>` : ''}</div>`;
  const safeImg = u => /^(https:\/\/|data:image\/)/i.test(u || '') ? u : '';
  let aimg = safeImg(e.authorImg);
  if (!aimg && e.uid === uid) aimg = safeImg(window._userData?.profileImg);
  if (!aimg && e.uid) { try { const ud = await getDoc(doc(db, 'users', e.uid)); if (ud.exists()) aimg = safeImg(ud.data().profileImg); } catch (er) {} }
  const aname = String(e.authorName || 'User').trim() || 'User', ini = (Array.from(aname)[0] || '?').toUpperCase();
  const tops = cms.filter(x => !x.parentId);
  body.innerHTML = `<button class="cmp-btn alt" id="cmpBack">← ${T('رجوع', 'Back')}</button><h2 style="margin:12px 0 10px">${E(e.title)}</h2><div class="cmp-au"><div class="cmp-av"><span>${E(ini)}</span>${aimg ? `<img src="${E(aimg)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div><div class="cmp-au-info"><span class="cmp-au-lbl">${T('بواسطة', 'By')}</span><b class="cmp-au-name">${E(aname)}</b><div class="cmp-au-meta">${e.compTitle ? `<span>🏆 ${E(e.compTitle)}</span>` : ''}${e.software ? `<span>🛠️ ${E(e.software)}</span>` : ''}${e.mapType ? `<span>🗺️ ${E(e.mapType)}</span>` : ''}</div></div></div><img class="cmp-big" src="${E(e.imageUrl)}">${(e.desc || e.sources) ? `<div class="cmp-box">${e.desc ? `<h4>📝 ${T('وصف الخريطة', 'Map description')}</h4><p>${E(e.desc)}</p>` : ''}${e.desc && e.sources ? '<div class="sep"></div>' : ''}${e.sources ? `<h4>🗂️ ${T('مصادر البيانات', 'Data sources')}</h4><p>${E(e.sources)}</p>` : ''}</div>` : ''}
  <div class="cmp-row"><button class="cmp-btn ${liked ? '' : 'alt'}" id="cmpLk" ${off ? 'disabled' : ''}>${liked ? '❤️' : '🤍'} ${likes.length}</button>${votable ? `<button class="cmp-btn" id="cmpVt" ${canVote ? '' : 'disabled'}>🗳️ ${voteLbl} (${vts.length})</button>` : ''}<button class="cmp-btn alt" id="cmpSh">🔗 ${T('مشاركة', 'Share')}</button>${e.uid !== uid ? `<button class="cmp-btn alt" id="cmpRp">🚩 ${T('إبلاغ', 'Report')}</button>` : ''}</div>${vnote ? `<p class="cmp-muted">${vnote}</p>` : ''}
  <h3>💬 ${T('التعليقات', 'Comments')} (${cms.length})</h3>${tops.map(x => one(x) + cms.filter(r => r.parentId === x.id).map(one).join('') + `<div id="rb_${x.id}"></div>`).join('') || `<p class="cmp-muted">${T('لا توجد تعليقات بعد.', 'No comments yet.')}</p>`}
  ${off ? `<p class="cmp-muted">${T('التعليقات مغلقة — انتهت فترة المسابقة.', 'Comments are closed.')}</p>` : `<textarea class="cmp-in" id="cmpC" rows="2" maxlength="400" placeholder="${T('اكتب تعليقًا…', 'Write a comment…')}"></textarea><button class="cmp-btn" id="cmpCs">${T('نشر التعليق', 'Post')}</button>`}`;
  document.getElementById('cmpBack').onclick = () => { S.entry = null; renderCompetitions(); };
  const au = () => GUEST ? (gName() || T('زائر', 'Guest')) : ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || 'User';
  const post = async (text, parentId) => { text = text.trim().slice(0, 400); if (!text) return; if (!uid) return needReg(); if (GUEST && !gName() && !gAsk()) return; try { await SD(doc(db, 'competition_comments', e.id + '_' + uid + '_' + Date.now()), { entryId: e.id, compId: e.compId, uid, authorName: au(), text, parentId: parentId || '', hidden: false, createdAt: serverTimestamp() }); renderCompetitions(); } catch (er) { toast(T('تعذّر النشر', 'Failed') + gErr(er), true); } };
  const lkb = document.getElementById('cmpLk'); lkb.onclick = async () => { if (!uid) return needReg(); lkb.disabled = true; try { const r = doc(db, 'competition_likes', e.id + '_' + uid); liked ? await deleteDoc(r) : await SD(r, { entryId: e.id, compId: e.compId, uid, createdAt: serverTimestamp() }); renderCompetitions(); } catch (er) { toast(T('تعذّر الإعجاب', 'Failed') + gErr(er), true); lkb.disabled = false; } };
  document.getElementById('cmpSh').onclick = async () => { const u = (typeof PLATFORM_BASE_URL === 'string' ? PLATFORM_BASE_URL : location.origin + location.pathname) + '#/competitions/e/' + e.id; try { if (navigator.share) await navigator.share({ title: e.title, text: e.title + ' — ATLASYA', url: u }); else { await navigator.clipboard.writeText(u); toast(T('تم نسخ الرابط', 'Link copied')); } } catch (er) {} };
  const vt = document.getElementById('cmpVt'); if (vt) vt.onclick = async () => { vt.disabled = true;
    try { if (!uid) { needReg(); vt.disabled = false; return; } if (e.uid === uid) throw 0; const nn = Date.now(); if (frozen() || nn < ms(cc.voteStart) || nn > ms(cc.voteEnd)) { toast(T('التصويت غير متاح حاليًا', 'Voting is closed'), true); return; }
      const ref = doc(db, 'competition_votes', e.id + '_' + uid); if ((await getDoc(ref)).exists()) { toast(T('صوّتَّ لهذه المشاركة من قبل', 'Already voted'), true); return; }
      await SD(ref, { entryId: e.id, compId: cc.id, uid, createdAt: serverTimestamp() }); toast(T('تم تسجيل صوتك ✅', 'Vote recorded ✅')); renderCompetitions(); } catch (er) { toast(T('تعذّر التصويت', 'Vote failed') + gErr(er), true); vt.disabled = false; } };
  const rp = document.getElementById('cmpRp'); if (rp) rp.onclick = async () => { const why = (prompt(T('سبب الإبلاغ؟', 'Reason?')) || '').trim().slice(0, 200); if (!why) return; try { await SD(doc(db, 'competition_reports', e.id + '_' + uid), { entryId: e.id, compId: e.compId, entryTitle: e.title, uid, reason: why, status: 'open', createdAt: serverTimestamp() }); toast(T('تم إرسال البلاغ للمشرف', 'Report sent')); } catch (er) { toast(T('تعذّر الإرسال', 'Failed'), true); } };
  const cs = document.getElementById('cmpCs'); if (cs) cs.onclick = () => post(document.getElementById('cmpC').value);
  body.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { const box = document.getElementById('rb_' + b.dataset.rp); if (box.firstChild) return; box.innerHTML = `<div class="cmp-card" style="margin-inline-start:22px"><input class="cmp-in" maxlength="400" placeholder="${T('اكتب ردًا…', 'Reply…')}"><button class="cmp-btn">${T('رد', 'Reply')}</button></div>`; box.querySelector('button').onclick = () => post(box.querySelector('input').value, b.dataset.rp); });
}
async function mine(body) {
  const uid = currentUid, cs = await loadComps();
  const rows = (await Promise.all(cs.filter(c => c.type !== 'quiz' && c.type !== 'decide').map(async c => (await loadEntries(c.id)).filter(e => e.uid === uid).map(e => ({ c, e }))))).flat();
  const votesBy = await Promise.all(rows.map(r => loadVotes(r.c.id)));
  const qa = uid ? await getDocs(query(collection(db, 'competition_answers'), where('uid', '==', uid))).then(s => s.docs.map(d => ({ id: d.id, ...d.data() }))).catch(() => []) : [];
  const qrows = qa.map(a => ({ a, c: cs.find(x => x.id === a.compId) })).filter(x => x.c);
  const mapCards = rows.map(({ c, e }, i) => `<div class="cmp-card"><img src="${E(e.imageUrl)}"><b>${E(e.title)}</b><span class="cmp-muted">${E(c.title)}</span><span class="cmp-pill">${{ pending: T('قيد المراجعة', 'Pending'), approved: T('مقبولة', 'Approved'), rejected: T('مرفوضة', 'Rejected') }[e.status] || E(e.status)}</span><span>🗳️ ${votesBy[i].filter(v => v.entryId === e.id).length}</span></div>`);
  const quizCards = qrows.map(({ a, c }) => { const mx = (c.questions || []).reduce((s, q) => s + (Number(q.points) || 1), 0), done = c.winners && c.winners.length && a.graded && a.total != null;
    return `<div class="cmp-card"><b>🧠 ${E(c.title)}</b><span class="cmp-pill">${done ? T('النتيجة: ', 'Score: ') + E(a.total) + ' / ' + mx : T('تم الإرسال — قيد التصحيح', 'Submitted — under review')}</span><button class="cmp-btn alt" data-qc="${c.id}">${T('فتح المسابقة', 'Open')}</button></div>`; });
  const all = [...quizCards, ...mapCards];
  body.innerHTML = all.length ? `<div class="cmp-grid">${all.join('')}</div>` : `<p class="cmp-muted">${T('لم تشارك في أي مسابقة بعد.', 'No participations yet.')}</p>`;
  body.querySelectorAll('[data-qc]').forEach(b => b.onclick = () => { S.comp = cs.find(c => c.id === b.dataset.qc); S.tab = 'all'; renderCompetitions(); });
}
/* ── الكارت الأصفر في الرئيسية = عروض + مسابقات: نعبّي معلومات الحملة ونخفي زر المسابقات بعد انتهائها ── */
if (typeof window.renderDashboard === 'function') { const _o = window.renderDashboard;
  window.renderDashboard = async function (area) { const r = await _o.apply(this, arguments);
    (async () => { try { await loadSeason(); const st = seasonState(), s = SEASON || {}, info = document.getElementById('fcCompInfo'), btn = document.getElementById('fcBtnComp'); if (!info) return;
      if (st === 'off' || (st === 'ended' && s.archive !== 'archive')) { if (btn) btn.remove(); return; }
      const bits = []; if (s.name) bits.push(`<span>🏅 ${E(s.name)}</span>`);
      if (st === 'live' && ms(s.endAt)) bits.push(`<span>${left(ms(s.endAt))}</span>`); else if (st === 'upcoming') bits.push(`<span>${T('تبدأ قريبًا', 'Starting soon')}</span>`); else if (st === 'final') bits.push(`<span>${T('الفترة الختامية — إعلان النتائج', 'Final period')}</span>`); else if (st === 'ended') bits.push(`<span>${T('أرشيف الحملة', 'Campaign archive')}</span>`);
      info.innerHTML = bits.join(''); } catch (e) { console.warn('[competitions home]', e); } })();
    /* قائمة المسابقات تحت العروض (خرائط + أسئلة) عشان الطالب يلاقيها في نفس المكان */
    (async () => { try { const box = document.getElementById('fcCompList'), blk = document.getElementById('fcCompBlock'); if (!box || !blk) return;
      const cs = (await loadComps()).filter(c => c.status !== 'draft'), st = seasonState(); if (st === 'off' || (st === 'ended' && (SEASON || {}).archive !== 'archive')) return;
      const rank = c => ({ reg: 0, vote: 0, wait: 1, judging: 1, soon: 2, won: 3, done: 4 }[phase(c)[0]] ?? 5), list = cs.sort((a, b) => rank(a) - rank(b)).slice(0, 4); if (!list.length) return;
      blk.style.display = '';
      box.innerHTML = list.map(c => { const [k, l, t] = phase(c); return `<div class="fc-offer"><div class="fc-offer-top"><h4>${ico(c)} ${E(c.title)}</h4><span class="fc-off">${l}</span></div>${c.desc ? `<p>${E(String(c.desc).slice(0, 110))}</p>` : ''}${c.winners && c.winners.length ? `<p>🥇 ${E(c.winners[0].name)}</p>` : ''}<div class="fc-offer-meta"><span class="fc-left">${t ? left(t) : ''}</span><button class="fc-btn fc-btn-gold" type="button" onclick="_cmpOpenComp('${E(c.id)}')">${k === 'won' ? T('شوف الفائزين', 'See winners') : k === 'reg' ? T('شارك الآن', 'Join now') : T('فتح', 'Open')}</button></div></div>`; }).join('');
    } catch (e) { console.warn('[competitions home list]', e); } })();
    return r; }; }
})();

        /* ─── PORTFOLIO: لايكات وكومنتات (portfolio_likes / portfolio_comments — شوف portfolio-social.sql) ─── */
        window._loadPortfolioSocial = async () => {
            const [ls, cs] = await Promise.all([
                getDocs(collection(db, 'portfolio_likes')),
                getDocs(query(collection(db, 'portfolio_comments'), orderBy('createdAt', 'asc')))
            ]);
            const likes = {}, comments = {};
            ls.docs.forEach(d => { const x = d.data(); if (x.itemId) (likes[x.itemId] = likes[x.itemId] || []).push(x.userId); });
            cs.docs.forEach(d => { const x = d.data(); if (x.itemId) (comments[x.itemId] = comments[x.itemId] || []).push({ id: d.id, uid: x.uid, authorName: x.authorName, text: x.text, createdAt: x.createdAt }); });
            return { likes, comments };
        };
        window._togglePortfolioLike = async (itemId, like) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const ref = doc(db, 'portfolio_likes', itemId + '_' + currentUid);
            if (like) await setDoc(ref, { itemId, userId: currentUid, createdAt: serverTimestamp() });
            else await deleteDoc(ref);
        };
        window._addPortfolioComment = async (itemId, text) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const authorName = ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || 'User';
            const clean = String(text).trim().slice(0, 500);
            const ref = await addDoc(collection(db, 'portfolio_comments'), { itemId, uid: currentUid, authorName, text: clean, createdAt: serverTimestamp() });
            return { id: ref.id, uid: currentUid, authorName, text: clean, createdAt: { toDate: () => new Date(), toMillis: () => Date.now() } };
        };
        window._deletePortfolioComment = async (id) => { await deleteDoc(doc(db, 'portfolio_comments', id)); };

        /* ─── تقييمات التطبيق (app_reviews — شوف app-reviews.sql) — تقييم واحد لكل طالب ─── */
        window._loadAppReviews = async () => {
            const snap = await getDocs(query(collection(db, 'app_reviews'), orderBy('createdAt', 'desc')));
            return snap.docs.map(d => { const x = d.data(); return { id: d.id, uid: x.uid || d.id, authorName: x.authorName || '', rating: Number(x.rating) || 0, text: x.text || '', createdAt: x.createdAt && x.createdAt.toMillis ? x.createdAt.toMillis() : 0 }; });
        };
        window._saveAppReview = async (rating, text) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const authorName = ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || 'User';
            const r = Math.max(1, Math.min(5, Math.round(Number(rating) || 0)));
            await addDoc(collection(db, 'app_reviews'), { uid: currentUid, authorName, rating: r, text: String(text || '').trim().slice(0, 500), createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
        };
        window._deleteAppReview = async (id) => { await deleteDoc(doc(db, 'app_reviews', id)); };

        /* ─── حاسبة الميزانية المساحية: دفاتر الميزانية (leveling_books — شوف leveling-books.sql) ───
           كل دفتر = سجل واحد: id = {uid}_{bookId} + حقل uid؛ القراءة دايمًا بفلتر uid، والـ RLS بتمنع أي مستخدم من دفاتر غيره. */
        window._lvLoadBooks = async () => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const snap = await getDocs(query(collection(db, 'leveling_books'), where('uid', '==', currentUid)));
            return snap.docs.map(d => d.data()).filter(x => x && x.uid === currentUid && typeof x.payload === 'string');
        };
        window._lvSaveBook = async (book) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const id = String(book.id || '').replace(/[^\w-]/g, '').slice(0, 48);
            if (!id) throw new Error('bad id');
            const payload = JSON.stringify(book);
            if (payload.length > 900000) throw new Error('الدفتر كبير جدًا');
            await setDoc(doc(db, 'leveling_books', currentUid + '_' + id), { uid: currentUid, bookId: id, name: String(book.name || '').slice(0, 120), updatedAt: Number(book.updatedAt) || Date.now(), payload });
        };
        window._lvDeleteBook = async (bookId) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const id = String(bookId || '').replace(/[^\w-]/g, '').slice(0, 48);
            if (id) await deleteDoc(doc(db, 'leveling_books', currentUid + '_' + id));
        };

        /* ─── حاسبة الترافيرس: المشاريع (traverse_projects — شوف traverse-projects.sql) ─── */
        window._tvLoad = async () => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const snap = await getDocs(query(collection(db, 'traverse_projects'), where('uid', '==', currentUid)));
            return snap.docs.map(d => d.data()).filter(x => x && x.uid === currentUid && typeof x.payload === 'string');
        };
        window._tvSave = async (book) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const id = String(book.id || '').replace(/[^\w-]/g, '').slice(0, 48);
            if (!id) throw new Error('bad id');
            const payload = JSON.stringify(book);
            if (payload.length > 900000) throw new Error('المشروع كبير جدًا');
            await setDoc(doc(db, 'traverse_projects', currentUid + '_' + id), { uid: currentUid, projectId: id, name: String(book.name || '').slice(0, 120), updatedAt: Number(book.updatedAt) || Date.now(), payload });
        };
        window._tvDelete = async (projectId) => {
            if (!currentUid) throw new Error('غير مسجل الدخول');
            const id = String(projectId || '').replace(/[^\w-]/g, '').slice(0, 48);
            if (id) await deleteDoc(doc(db, 'traverse_projects', currentUid + '_' + id));
        };

        /* ─── DIGITAL LIBRARY (ATLASYA) — student-facing ─── */
        window._loadLibraryBooks = async () => {
            const snap = await getDocs(collection(db, 'library_books'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(b => !b.hidden);
        };
        window._incrementBookViews = async (id) => {
            try { await updateDoc(doc(db, 'library_books', id), { views: increment(1) }); } catch(e) {}
        };
        window._incrementBookDownloads = async (id, item) => {
            try { await updateDoc(doc(db, 'library_books', id), { downloads: increment(1) }); } catch(e) {}
            window._notifyAdminsBot('resource_download', { studentName: window._botStudentName(), kind: 'book', title: window._botItemName(item, id) });
        };
        window._saveProfileExtras = async (x) => {
            if (!currentUid) throw new Error('Not logged in');
            await updateDoc(doc(db, 'users', currentUid), { bio: x.bio || '', academicLevel: x.academicLevel || '', job: x.job || '' });
            try { if (window._userData) Object.assign(window._userData, { bio: x.bio || '', academicLevel: x.academicLevel || '', job: x.job || '' }); } catch (e) {}
        };
        window._toggleFavoriteBook = async (bookId, isFav) => {
            if (!currentUid) throw new Error('Not logged in');
            await updateDoc(doc(db, 'users', currentUid), {
                favoriteBooks: isFav ? arrayUnion(bookId) : arrayRemove(bookId)
            });
        };
        window._rateBook = async (bookId, uid, value, title) => {
            const field = `ratings.${uid}`;
            await updateDoc(doc(db, 'library_books', bookId), { [field]: value });
            window._notifyAdminsBot('book_rating', { studentName: window._botStudentName(), title: title || '', value });
        };

        /* ─── PLAYLISTS (ATLASYA) — student-facing ─── */
        window._loadPlaylists = async () => {
            const snap = await getDocs(collection(db, 'playlists'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => !p.hidden);
        };
        window._togglePlaylistFavorite = async (id, isFav) => {
            if (!currentUid) throw new Error('Not logged in');
            await updateDoc(doc(db, 'users', currentUid), {
                favoritePlaylists: isFav ? arrayUnion(id) : arrayRemove(id)
            });
        };
        window._togglePlaylistSaved = async (id, isSaved) => {
            if (!currentUid) throw new Error('Not logged in');
            await updateDoc(doc(db, 'users', currentUid), {
                savedPlaylists: isSaved ? arrayUnion(id) : arrayRemove(id)
            });
        };
        window._loadPlaylistVideos = async (playlistId) => {
            const snap = await getDocs(collection(db, 'playlists', playlistId, 'videos'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        };

        window._bookMentorshipSlot = async (slotData) => {
            if (!currentUid) throw new Error('Not logged in');
            const d = window._userData || {};
            await addDoc(collection(db, 'mentorship_bookings'), {
                uid: currentUid,
                authorName: ((d.firstName||'') + ' ' + (d.lastName||'')).trim() || 'User',
                email: d.email || '',
                phone: d.phone || '',
                slotLabel: slotData.label || '',
                slotId: slotData.slotId || '',
                bookedAt: serverTimestamp()
            });
            window._notifyAdminsBot('mentorship_booking', {
                studentName: ((d.firstName||'') + ' ' + (d.lastName||'')).trim() || 'User',
                slotLabel: slotData.label || ''
            });
            // Mark slot as taken if slotId provided
            if (slotData.slotId) {
                try { await updateDoc(doc(db, 'mentorship_slots', slotData.slotId), { taken: true }); } catch(e) {}
            }
        };

        // تنبيهات الأدمن الشخصية للطالب (بتتحمّل من هنا لأن query/getDocs مش متاحين برّه الـ module)
        window._loadMyAdminAlerts = async () => {
            if (!currentUid) return [];
            const snap = await getDocs(query(collection(db, 'admin_alerts'), where('toUid', '==', currentUid), orderBy('createdAt', 'desc'), limit(30)));
            const alerts = snap.docs.map(d => ({ id: d.id, ...d.data() }))
                .sort((a, b) => (b.createdAt?.toMillis ? b.createdAt.toMillis() : 0) - (a.createdAt?.toMillis ? a.createdAt.toMillis() : 0));
            snap.docs.forEach(async d => {
                if (!d.data().read) {
                    try { await updateDoc(doc(db, 'admin_alerts', d.id), { read: true }); } catch (e) {}
                }
            });
            return alerts;
        };

        window._loadMentorshipSlots = async () => {
            const q = query(collection(db, 'mentorship_slots'), orderBy('createdAt', 'asc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };

        window._addMentorshipSlot = async (slotData) => {
            await addDoc(collection(db, 'mentorship_slots'), {
                ...slotData,
                createdAt: serverTimestamp()
            });
        };

        window._deleteMentorshipSlot = async (slotId) => {
            await deleteDoc(doc(db, 'mentorship_slots', slotId));
        };

        window._loadMentorshipBookings = async () => {
            const q = query(collection(db, 'mentorship_bookings'), orderBy('bookedAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };

        window._deleteMentorshipBooking = async (bookingId) => {
            await deleteDoc(doc(db, 'mentorship_bookings', bookingId));
        };

        /* ─── CONSULTATIONS: data layer — القراءة من الجدول (RLS بيحدد النطاق)، وكل الكتابة عبر RPC فيها تحقق على السيرفر ─── */
        window._consultRpc = (name, args) => rpc(db, name, args);
        window._loadMyMentorshipRequests = async () => {
            if (!currentUid) return [];
            // no orderBy on purpose (composite index) — sort client-side
            const q = query(collection(db, 'mentorship_requests'), where('uid', '==', currentUid));
            const snap = await getDocs(q);
            const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
            return rows;
        };
        window._loadMentorshipRequests = async () => {
            const q = query(collection(db, 'mentorship_requests'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._consultLoadExperts = async () => {
            const snap = await getDocs(collection(db, 'admins'));
            const _seen = new Set();
            return snap.docs.filter(d => !_seen.has(d.id) && _seen.add(d.id)).map(d => {
                const x = d.data() || {};
                const name = (x.name || ((x.firstName || '') + ' ' + (x.lastName || '')).trim() || x.email || d.id);
                return { id: d.id, name };
            });
        };
        window._consultUploadFile = (dataUrl) => (window._ensureStorageUrl ? window._ensureStorageUrl('consult', dataUrl) : Promise.reject(new Error('upload unavailable')));


        /* ─── SUPPORT TICKETS ─── */
        window._createTicket = async (data) => {
            if (!currentUid) throw new Error('Not logged in');
        const _shot = await window._ensureStorageUrl('tickets', data.screenshot);
            const d = window._userData || {};
            const studentName = ((d.firstName||'') + ' ' + (d.lastName||'')).trim() || 'User';
            await addDoc(collection(db, 'support_tickets'), {
                uid: currentUid,
                studentName,
                studentEmail: d.email || '',
                type: data.type,
                message: data.message,
                screenshot: _shot || '',
                status: 'open',
                reply: '',
                rating: 0,
                createdAt: serverTimestamp(),
                repliedAt: null,
                ratedAt: null
            });
            window._notifyAdminsBot('support_ticket', { studentName, ticketType: data.type, message: data.message });
        };
        // Real-time listener for student's own tickets
        window._subscribeMyTickets = (callback, onError) => {
            if (!currentUid) return () => {};
            // الاستعلام لازم يتقيّد بـ uid الطالب نفسه في Firestore (مش فلترة في المتصفح):
            // قواعد الأمان بترفض أي listener ممكن يرجّع تذاكر ناس تانية، فالاستعلام
            // القديم (كل التذاكر + فلترة محلية) كان بيتقفل بـ permission-denied.
            // من غير orderBy عشان ما نحتاجش composite index — الترتيب بيتم هنا.
            const q = query(collection(db, 'support_tickets'), where('uid', '==', currentUid));
            return onSnapshot(q, snap => {
                const tickets = snap.docs.map(d => ({ id: d.id, ...d.data() }));
                const ms = t => (t.createdAt && t.createdAt.toMillis) ? t.createdAt.toMillis() : Date.now();
                tickets.sort((a, b) => ms(b) - ms(a));
                callback(tickets);
            }, err => {
                console.error('support_tickets listener error:', err);
                if (onError) onError(err);
            });
        };
        // Real-time listener for admin: all tickets from all students
        window._subscribeAllTickets = (callback) => {
            const q = query(collection(db, 'support_tickets'), orderBy('createdAt', 'desc'));
            return onSnapshot(q, snap => {
                callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            }, err => console.error('support_tickets (admin) listener error:', err));
        };
        window._loadAllTickets = async () => {
            const q = query(collection(db, 'support_tickets'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._replyToTicket = async (ticketId, replyText) => {
            await updateDoc(doc(db, 'support_tickets', ticketId), {
                reply: replyText,
                status: 'answered',
                repliedAt: serverTimestamp()
            });
        };
        window._closeTicket = async (ticketId) => {
            await updateDoc(doc(db, 'support_tickets', ticketId), { status: 'closed' });
        };
        window._rateTicket = async (ticketId, rating, comment) => {
            await updateDoc(doc(db, 'support_tickets', ticketId), { rating, ratingComment: comment || '', ratedAt: serverTimestamp() });
        };

        /* ─── TELEGRAM ADMIN BOT NOTIFICATIONS ───
           بتبعت حدث (تذكرة دعم، لفة عجلة حظ...) لجروب الأدمنز عن طريق Worker
           وسيط بيمسك التوكن بدل ما يبقى هنا في كود الموقع. شوف
           atlasya-notify-bot/README.md لتفاصيل التركيب.
           "Fire and forget": لو الإشعار فشل مش بيوقف أي حاجة تانية بتحصل للطالب. */
        const ADMIN_BOT_WORKER_URL = 'https://atlasya-notify-bot.atlasyateam26.workers.dev/notify';
        window._notifyAdminsBot = async (type, data, authInstance) => {
            try {
                const authObj = authInstance || auth;
                if (!authObj || !authObj.currentUser) return;
                const idToken = await authObj.currentUser.getIdToken();
                await fetch(ADMIN_BOT_WORKER_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ idToken, type, data })
                });
            } catch (e) {
                console.error('admin bot notify error:', e);
            }
        };
        // أدوات مساعدة لإشعارات الأدمن: اسم الطالب الحالي + اسم أي عنصر (كتاب/برنامج/داتا)
        window._botStudentName = () => {
            const d = window._userData || {};
            return ((d.firstName || '') + ' ' + (d.lastName || '')).trim() || d.email || 'طالب';
        };
        window._botItemName = (o, fb) => {
            if (!o) return String(fb || '');
            return String(o.titleAR || o.title || o.titleEN || o.nameAR || o.name || o.nameEn || o.nameEN || fb || '').slice(0, 120);
        };

        /* ─── ADMIN BROADCAST NOTIFICATIONS ─── */
        window._sendAdminNotif = async (title, body, target, link) => {
            await addDoc(collection(db, 'admin_notifications'), {
                title,
                body,
                target: target || null,
            link: link || null,
                createdAt: serverTimestamp(),
                sentBy: window._adminProfile?.displayName || 'Admin'
            });
        };
        window._loadAdminNotifs = async () => {
            const q = query(collection(db, 'admin_notifications'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        /* Track which notif IDs student has seen — stored in localStorage */
        window._getUnseenNotifCount = async () => {
            try {
                let total = 0;
                // Broadcast notifications (unseen via localStorage)
                const notifs = await window._loadAdminNotifs();
                const seen = JSON.parse(localStorage.getItem('seenNotifs_' + (currentUid||'guest')) || '[]');
                total += notifs.filter(n => !seen.includes(n.id)).length;
                // Personal admin alerts (unread from Firestore)
                if (currentUid) {
                    try {
                        const alertsQ = query(
                            collection(db, 'admin_alerts'),
                            where('toUid', '==', currentUid)
                        );
                        const alertSnap = await getDocs(alertsQ);
                        total += alertSnap.docs.filter(d => !d.data().read).length;
                    } catch(e) {}
                }
                return total;
            } catch(e) { return 0; }
        };
        window._markNotifsAsSeen = async () => {
            try {
                const notifs = await window._loadAdminNotifs();
                localStorage.setItem('seenNotifs_' + (currentUid||'guest'), JSON.stringify(notifs.map(n=>n.id)));
            } catch(e) {}
        };

        /* ─── JOB BOARD (Firestore) ─── */
        window._postJob = async (data) => {
            { const _c = (v, n) => String(v == null ? '' : v).trim().slice(0, n); const _l = String(data.link || '').trim();
              data = { title: _c(data.title, 200), company: _c(data.company, 200), desc: _c(data.desc, 5000), location: _c(data.location, 200), type: _c(data.type, 50), link: /^https?:\/\//i.test(_l) ? atlUrl(_l).slice(0, 1000) : '' }; }
            const d = window._userData || {};
            const isAdminUser = window._isAdmin === true;
            const authorName = isAdminUser ? 'Atlasya Team' : (((d.firstName || '') + ' ' + (d.lastName || '')).trim() || 'Member');
            await addDoc(collection(db, 'job_posts'), {
                ...data,
                authorName,
                authorUid: currentUid,
                authorEmail: isAdminUser ? (window._adminProfile?.email || '') : (d.email || ''),
                isAdminPost: isAdminUser,
                status: isAdminUser ? 'approved' : 'pending',
                createdAt: serverTimestamp()
            });
            if (!isAdminUser) {
                window._notifyAdminsBot('job_post', { studentName: authorName, jobTitle: data.title || '', company: data.company || '' });
            }
        };
        window._loadJobs = async () => {
            const q = query(collection(db, 'job_posts'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._deleteJob = async (jobId) => {
            await deleteDoc(doc(db, 'job_posts', jobId));
        };
        window._loadJobsRealtime = (callback) => {
            const q = query(collection(db, 'job_posts'), orderBy('createdAt', 'desc'));
            return onSnapshot(q, snap => {
                callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            });
        };
        window._updateJobStatus = async (jobId, status) => {
            await updateDoc(doc(db, 'job_posts', jobId), { status, reviewedAt: serverTimestamp() });
        };

        /* ─── COURSES (Firestore) ─── */
        window._loadCoursesRealtime = (callback) => {
            const q = query(collection(db, 'courses'), where('status', '==', 'approved'), orderBy('createdAt', 'desc'));
            return onSnapshot(q, snap => {
                callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            }, () => {
                // fallback without where+orderBy composite (in case index missing)
                const q2 = query(collection(db, 'courses'), where('status', '==', 'approved'));
                getDocs(q2).then(snap => callback(snap.docs.map(d => ({ id: d.id, ...d.data() }))));
            });
        };
        window._loadFreeCourses = async () => {
            const q = query(collection(db, 'free_courses'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._incrementCourseView = async (courseId) => {
            try { await updateDoc(doc(db, 'courses', courseId), { views: increment(1) }); } catch(e) {}
        };
        window._incrementCourseInterest = async (courseId) => {
            await updateDoc(doc(db, 'courses', courseId), { interestedCount: increment(1) });
        };
        /* ─── COMPANY ACCOUNTS (Firestore) — for future company portal ─── */
        window._loadCompanyById = async (companyId) => {
            const snap = await getDoc(doc(db, 'companies', companyId));
            return snap.exists() ? { id: snap.id, ...snap.data() } : null;
        };

        /* ─── ADMIN TEAM ACCOUNTS (Firestore) ─── */
        window._createTeamAccount = async (data) => {
            return await addDoc(collection(db, 'admin_team'), { ...data, createdAt: serverTimestamp() });
        };
        window._loadTeamAccounts = async () => {
            const q = query(collection(db, 'admin_team'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._findTeamAccount = async (username, password) => {
            const q = query(collection(db, 'admin_team'), where('username', '==', username));
            const snap = await getDocs(q);
            const match = snap.docs.find(d => d.data().password === password);
            return match ? { id: match.id, ...match.data() } : null;
        };
        window._deleteTeamAccount = async (id) => {
            await deleteDoc(doc(db, 'admin_team', id));
        };
        window._updateTeamPermissions = async (id, permissions) => {
            await updateDoc(doc(db, 'admin_team', id), { permissions });
        };

        /* ─── CV BUILDER (Pro feature, Firestore) ─── */
        window._submitCVRequest = async (data) => {
            if (!currentUid) throw new Error('Not logged in');
        const _certs = [];
        for (const f of (Array.isArray(data.certificateFiles) ? data.certificateFiles : [])) {
            _certs.push({ ...f, data: await window._ensureStorageUrl('certificates', f.data) });
        }
        data = { ...data, certificateFiles: _certs };
            const d = window._userData || {};
            const authorName = ((d.firstName || '') + ' ' + (d.lastName || '')).trim() || 'Member';
            const isFirstSubmit = !window._myCVCreatedAt;
            await setDoc(doc(db, 'cv_requests', currentUid), {
                ...data,
                uid: currentUid,
                authorName,
                authorEmail: d.email || '',
                status: 'pending',
                updatedAt: serverTimestamp(),
                createdAt: window._myCVCreatedAt || serverTimestamp()
            }, { merge: true });
            window._notifyAdminsBot('cv_request', { studentName: authorName, targetTitle: data.targetTitle || '', isUpdate: !isFirstSubmit });
        };
        window._loadMyCVRequest = async () => {
            if (!currentUid) return null;
            const snap = await getDoc(doc(db, 'cv_requests', currentUid));
            return snap.exists() ? { id: snap.id, ...snap.data() } : null;
        };
        window._loadCVRequests = async () => {
            const q = query(collection(db, 'cv_requests'), orderBy('updatedAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._deleteCVRequest = async (uid) => {
            await deleteDoc(doc(db, 'cv_requests', uid));
            try { await deleteDoc(doc(db, 'cv_files', uid)); } catch(e) { /* no file existed, ignore */ }
        };
        window._updateCVRequestStatus = async (uid, status) => {
            await updateDoc(doc(db, 'cv_requests', uid), { status, reviewedAt: serverTimestamp() });
        };
        window._uploadCVFileForRequest = async (uid, fileName, fileData) => {
            await setDoc(doc(db, 'cv_files', uid), {
                fileName, fileData, updatedAt: serverTimestamp()
            });
            await updateDoc(doc(db, 'cv_requests', uid), {
                hasCvFile: true,
                status: 'done',
                reviewedAt: serverTimestamp()
            });
        };
        window._loadCVFile = async (uid) => {
            if (!uid) return null;
            const snap = await getDoc(doc(db, 'cv_files', uid));
            return snap.exists() ? snap.data() : null;
        };

        /* ─── SUBSCRIPTION SYSTEM ─── */
        window._getUserPlan = () => {
            return window._userData?.plan || 'basic';
        };
        window._isPro = () => window._getUserPlan() === 'pro' || (window._hasActiveTempProFeature ? window._hasActiveTempProFeature() : false);

        /* ── EmailJS (optional) — fill these in from your EmailJS dashboard to enable
           automatic emails when a subscription request is approved/rejected.
           Leave PUBLIC_KEY empty to keep email sending disabled (no errors, just skipped). ── */
        window.EMAILJS_CONFIG = { PUBLIC_KEY: '', SERVICE_ID: '', TEMPLATE_ID: '' };
        if (window.EMAILJS_CONFIG.PUBLIC_KEY && typeof emailjs !== 'undefined') {
            try { emailjs.init({ publicKey: window.EMAILJS_CONFIG.PUBLIC_KEY }); } catch (e) {}
        }
        /* Sends an email via EmailJS if configured; silently no-ops otherwise so the
           approve/reject flow never breaks because of missing email setup. */
        window._sendSubscriptionEmail = async (toEmail, toName, subject, message) => {
            try {
                if (!window.EMAILJS_CONFIG.PUBLIC_KEY || typeof emailjs === 'undefined' || !toEmail) return;
                await emailjs.send(window.EMAILJS_CONFIG.SERVICE_ID, window.EMAILJS_CONFIG.TEMPLATE_ID, {
                    to_email: toEmail, to_name: toName || '', subject, message
                });
            } catch (e) { /* email is best-effort only */ }
        };

        /* Fetches this student's most recent upgrade/subscription request (no
           orderBy in the query to avoid needing a composite Firestore index —
           results are sorted client-side, matching the pattern used elsewhere
           in this app for admin_alerts / portfolio_items). */
        window._getMyLatestUpgradeRequest = async () => {
            if (!currentUid) return null;
            const q = query(collection(db, 'upgrade_requests'), where('uid', '==', currentUid));
            const snap = await getDocs(q);
            const all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            if (!all.length) return null;
            all.sort((a, b) => {
                const ta = a.requestedAt?.toMillis ? a.requestedAt.toMillis() : 0;
                const tb = b.requestedAt?.toMillis ? b.requestedAt.toMillis() : 0;
                return tb - ta;
            });
            return all[0];
        };

        window._sendUpgradeRequest = async (extra) => {
            if (!currentUid) throw new Error('Not logged in');
            // Block a second request while one is still pending review
            const existing = await window._getMyLatestUpgradeRequest();
            if (existing && existing.status === 'pending') {
                const err = new Error('duplicate-pending');
                err.code = 'duplicate-pending';
                throw err;
            }
            extra = extra || {};
            const d = window._userData || {};
            const _proof = await window._ensureStorageUrl('payments', extra.screenshot);
            await addDoc(collection(db, 'upgrade_requests'), {
                uid: currentUid,
                firstName: extra.firstNameOverride || d.firstName || '',
                lastName: extra.lastNameOverride || d.lastName || '',
                email: extra.email || d.email || '',
                phone: d.phone || '',
                username: extra.username || '',
                paymentMethod: extra.paymentMethod || '',
                months: extra.months || 1,
                amount: extra.amount || 0,
                paymentDate: extra.paymentDate || '',
                screenshot: _proof || '',
                discountCode: extra.discountCode || '',
                discountPercent: extra.discountPercent || 0,
                requestedAt: serverTimestamp(),
                status: 'pending',
                rejectionReason: null,
                reviewedAt: null,
                approvedMonths: null
            });
            window._notifyAdminsBot('upgrade_request', {
                studentName: ((extra.firstNameOverride || d.firstName || '') + ' ' + (extra.lastNameOverride || d.lastName || '')).trim() || window._botStudentName(),
                months: extra.months || 1,
                amount: extra.amount || 0,
                paymentMethod: extra.paymentMethod || '',
                discountCode: extra.discountCode || '',
                discountPercent: extra.discountPercent || 0
            });
        };

        window._loadUpgradeRequests = async () => {
            const q = query(collection(db, 'upgrade_requests'), orderBy('requestedAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };

        window._deleteUpgradeRequest = async (reqId) => {
            await deleteDoc(doc(db, 'upgrade_requests', reqId));
        };

        /* Updates a subscription request's review status (approve/reject) while
           keeping the document as a permanent history record — never deleted. */
        window._reviewUpgradeRequest = async (reqId, status, extra) => {
            extra = extra || {};
            const payload = {
                status,
                reviewedAt: serverTimestamp(),
                rejectionReason: status === 'rejected' ? (extra.reason || '') : null,
                approvedMonths: status === 'approved' ? (extra.months || 12) : null
            };
            await updateDoc(doc(db, 'upgrade_requests', reqId), payload);
        };

        window._setUserPlan = async (uid, plan, months) => {
            const payload = { plan };
            if (plan === 'pro') {
                const durationMonths = (months && months > 0) ? months : 12;
                const expiry = new Date();
                expiry.setMonth(expiry.getMonth() + durationMonths);
                payload.proStartAt = serverTimestamp();
                payload.proExpiresAt = Timestamp.fromDate(expiry);
            } else {
                payload.proExpiresAt = null;
                payload.proStartAt = null;
            }
            await updateDoc(doc(db, 'users', uid), payload);
        };

        /* One-time free trial: instantly grants 1 month of Pro, starting now, with
           no payment/review step. بيتنفّذ من المتصفح: بنقرا freeTrialUsed من مستند الطالب،
           ولو لسه ما استخدمهاش بنفعّل الـ PRO ونعلّم freeTrialUsed:true في نفس الكتابة. */
        window._claimFreeTrial = async () => {
            if (!currentUid) throw new Error('Not logged in');
            const userRef = doc(db, 'users', currentUid);
            const snap = await getDoc(userRef);
            const data = snap.exists() ? snap.data() : {};
            if (data.freeTrialUsed === true) {
                const err = new Error('trial-used');
                err.code = 'trial-used';
                throw err;
            }
            // لو الطالب أصلًا PRO شغّال، الشهر بيتضاف فوق اشتراكه بدل ما يبدأ من أول
            let base = new Date();
            if (data.plan === 'pro' && data.proExpiresAt) {
                const cur = data.proExpiresAt.toDate ? data.proExpiresAt.toDate() : new Date(data.proExpiresAt);
                if (cur > base) base = cur;
            }
            const expiry = new Date(base);
            expiry.setMonth(expiry.getMonth() + 1);
            const payload = { plan: 'pro', proExpiresAt: Timestamp.fromDate(expiry), freeTrialUsed: true };
            if (data.plan !== 'pro') payload.proStartAt = serverTimestamp();
            await updateDoc(userRef, payload);
            // keep local cache in sync so the UI reflects Pro immediately
            window._userData = { ...(window._userData || {}), plan: 'pro', proExpiresAt: Timestamp.fromDate(expiry), freeTrialUsed: true };
        };

        /* Checks a user's Pro subscription and downgrades to Basic in Firestore + local
        cache if it has expired. Safe to call repeatedly (no-op if not pro/expired). */
        window._checkAndExpirePro = async (uid, data) => {
            try {
                if (!uid || !data) return;
                if ((data.plan || 'basic') !== 'pro') return;
                if (!data.proExpiresAt) return;
                const expDate = data.proExpiresAt.toDate ? data.proExpiresAt.toDate() : new Date(data.proExpiresAt);
                if (expDate - new Date() > 0) return; // still active

                // Expired — downgrade to basic
                await updateDoc(doc(db, 'users', uid), {
                    plan: 'basic',
                    proExpiresAt: null,
                    proStartAt: null
                });
                if (window._userData && uid === (window._currentUid || currentUid)) {
                    window._userData.plan = 'basic';
                    window._userData.proExpiresAt = null;
                    window._userData.proStartAt = null;
                }
                // Refresh account page if currently viewing it
                if (window._currentPage === 'account' && typeof renderAccount === 'function') renderAccount();
            } catch (e) { /* silent fail — will retry on next load */ }
        };

        /* ─── LIVE PRO COUNTDOWN TICKER ─── */
        window._proCountdownInterval = window._proCountdownInterval || null;
        window._startProCountdown = () => {
            if (window._proCountdownInterval) { clearInterval(window._proCountdownInterval); window._proCountdownInterval = null; }
            const el = document.getElementById('proCountdownLive');
            if (!el) return;
            const isAR = typeof lang !== 'undefined' && lang === 'AR';
            const tick = () => {
                const el2 = document.getElementById('proCountdownLive');
                if (!el2) { clearInterval(window._proCountdownInterval); window._proCountdownInterval = null; return; }
                const expMs = parseInt(el2.getAttribute('data-expires-ms'), 10);
                const diff = expMs - Date.now();
                if (diff <= 0) {
                    clearInterval(window._proCountdownInterval);
                    window._proCountdownInterval = null;
                    const uid = el2.getAttribute('data-uid');
                    if (uid && typeof window._checkAndExpirePro === 'function') {
                        window._checkAndExpirePro(uid, { plan: 'pro', proExpiresAt: new Date(expMs) });
                    }
                    if (window._currentPage === 'account' && typeof renderAccount === 'function') renderAccount();
                    return;
                }
                const totalSec = Math.floor(diff / 1000);
                const days = Math.floor(totalSec / 86400);
                const hours = Math.floor((totalSec % 86400) / 3600);
                const mins = Math.floor((totalSec % 3600) / 60);
                const secs = totalSec % 60;
                const pad = n => String(n).padStart(2, '0');
                el2.textContent = isAR
                    ? `${days} يوم ${pad(hours)}:${pad(mins)}:${pad(secs)}`
                    : `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
            };
            tick();
            window._proCountdownInterval = setInterval(tick, 1000);
        };

        /* Returns { expired, text, totalDays } describing time left on a Pro subscription */
        window._formatProRemaining = (expiresAt, isAR) => {
            if (!expiresAt) return null;
            const expDate = expiresAt.toDate ? expiresAt.toDate() : new Date(expiresAt);
            const now = new Date();
            const diffMs = expDate - now;
            if (diffMs <= 0) {
                return { expired: true, text: isAR ? 'انتهى الاشتراك' : 'Subscription expired' };
            }
            const totalDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
            const months = Math.floor(totalDays / 30);
            const weeks = Math.floor((totalDays % 30) / 7);
            const days = (totalDays % 30) % 7;
            const parts = [];
            if (months > 0) parts.push(isAR ? `${months} شهر` : `${months} mo`);
            if (weeks > 0) parts.push(isAR ? `${weeks} أسبوع` : `${weeks} wk`);
            if (days > 0 || parts.length === 0) parts.push(isAR ? `${days} يوم` : `${days} d`);
            return { expired: false, text: parts.join(isAR ? ' و ' : ', '), totalDays };
        };

        window._loadAllUsers = async () => {
            const snap = await getDocs(collection(db, 'users'));
            return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
        };

        window._deleteUserData = async (uid) => {
            await deleteDoc(doc(db, 'users', uid));
        };

        window._suspendUser = async (uid, suspend) => {
            await updateDoc(doc(db, 'users', uid), { suspended: suspend });
        };

        window._sendAdminAlert = async (uid, message) => {
            await addDoc(collection(db, 'admin_alerts'), {
                toUid: uid,
                message,
                createdAt: serverTimestamp(),
                read: false,
                sentBy: window._adminProfile?.displayName || 'Admin'
            });
        };

        /* ─── DAILY DOWNLOAD LIMIT (3/day for Basic) ─── */
        function _getTodayStr() {
            const d = new Date();
            return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        }
        window._getDailyDownloadCount = function() {
            // Read from in-memory userData (synced from Firestore on login)
            const daily = window._userData?.dailyDownloads;
            const today = _getTodayStr();
            if (!daily || daily.date !== today) return 0;
            return daily.count || 0;
        };
        window._incrementDailyDownload = async () => {
            if (!currentUid) return;
            const today = _getTodayStr();
            const daily = window._userData?.dailyDownloads;
            const newCount = (daily && daily.date === today) ? (daily.count || 0) + 1 : 1;
            await updateDoc(doc(db, 'users', currentUid), {
                dailyDownloads: { count: newCount, date: today }
            });
            if (window._userData) window._userData.dailyDownloads = { count: newCount, date: today };
        };
        // Keep old functions for backward compat (no-op increment, return daily count)
        window._getUserUploadCount = async () => window._getDailyDownloadCount();
        window._incrementUploadCount = async () => { await window._incrementDailyDownload(); };

        /* ─── TIPS STAGES (box/level system) ─── */
        window._loadDailyTips = async () => {
            const q = query(collection(db, 'daily_tips'), orderBy('createdAt', 'asc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._toggleTipLike = async (tipId, liked) => {
            if (!currentUid) throw new Error('Not logged in');
            await updateDoc(doc(db, 'users', currentUid), {
                tipLikes: liked ? arrayUnion(tipId) : arrayRemove(tipId)
            });
            await setDoc(doc(db, 'daily_tips', tipId), {
                likes: increment(liked ? 1 : -1)
            }, { merge: true });
            if (window._userData) {
                const arr = window._userData.tipLikes || [];
                window._userData.tipLikes = liked ? [...new Set([...arr, tipId])] : arr.filter(x => x !== tipId);
            }
        };
        // records which student shared which tip, so admins can see who shared what
        window._trackTipShare = async (tipId) => {
            if (!currentUid) return;
            await setDoc(doc(db, 'users', currentUid), {
                tipShares: arrayUnion(tipId)
            }, { merge: true });
            await setDoc(doc(db, 'daily_tips', tipId), {
                shares: increment(1)
            }, { merge: true });
            if (window._userData) {
                const arr = window._userData.tipShares || [];
                window._userData.tipShares = [...new Set([...arr, tipId])];
            }
        };
        // kicks off the student's personal 24h-per-box journey the first time they open the tips page
        window._startTipsJourney = async () => {
            if (!currentUid) throw new Error('Not logged in');
            const nowIso = new Date().toISOString();
            await setDoc(doc(db, 'users', currentUid), { tipsStartedAt: nowIso, tipsLastShownStage: 0 }, { merge: true });
            if (window._userData) { window._userData.tipsStartedAt = nowIso; window._userData.tipsLastShownStage = 0; }
            return nowIso;
        };
        // remembers which box was last auto-popped-up so we don't re-show it every visit
        window._markTipStageShown = async (stageIdx) => {
            if (!currentUid) return;
            await setDoc(doc(db, 'users', currentUid), { tipsLastShownStage: stageIdx }, { merge: true });
            if (window._userData) window._userData.tipsLastShownStage = stageIdx;
        };

        /* ─── COIN WALLET SYSTEM (ATLAS Coins) ─── */
        const DEFAULT_COIN_SETTINGS = {
            coinName: 'ATLAS Coins',
            coinSymbol: '🪙',
            tiers: [
                { months: 1, coins: 1000 },
                { months: 2, coins: 2000 },
                { months: 3, coins: 3000 },
                { months: 6, coins: 5000 },
                { months: 12, coins: 8000 }
            ],
            dailyMax: 0, // 0 = no cap
            redemptionEnabled: true,
            autoApprove: true
        };
        window.DEFAULT_COIN_SETTINGS = DEFAULT_COIN_SETTINGS; // exposed for the classic <script> block below, which can't see module-scoped consts

        // ── العروض (The Final Deals): بتتدار من admin.html → "العروض والخصومات" وبتتخزّن في settings/offers ──
        window._loadOffers = async () => {
            try {
                const snap = await getDoc(doc(db, 'settings', 'offers'));
                if (snap.exists()) { const d = snap.data(); return Array.isArray(d.items) ? d.items : []; }
            } catch(e) { console.error('loadOffers error:', e); }
            return [];
        };
        // عدد الكورسات الفعلي (كورسات الشركات المعتمدة + الكورسات المجانية) لإحصائيات الصفحة الرئيسية
        window._countCourses = async () => {
            const [a, b] = await Promise.all([
                getDocs(query(collection(db, 'courses'), where('status', '==', 'approved'))),
                getDocs(collection(db, 'free_courses'))
            ]);
            return a.docs.filter(d => !d.data().hidden).length + b.docs.length;
        };

        window._loadCoinSettings = async () => {
            try {
                const snap = await getDoc(doc(db, 'settings', 'coins'));
                if (snap.exists()) {
                    const data = snap.data();
                    return { ...DEFAULT_COIN_SETTINGS, ...data, tiers: (Array.isArray(data.tiers) && data.tiers.length) ? data.tiers : DEFAULT_COIN_SETTINGS.tiers };
                }
            } catch(e) { console.error('loadCoinSettings error:', e); }
            return DEFAULT_COIN_SETTINGS;
        };

        // Logs one earn/spend entry to the student's coin history (so they can always
        // see where coins came from and where they went).
        window._logCoinTransaction = async (uid, type, amount, reasonAR, reasonEN, extra) => {
            await addDoc(collection(db, 'coin_transactions'), {
                userId: uid, type, amount,
                reasonAR: reasonAR || '', reasonEN: reasonEN || reasonAR || '',
                createdAt: serverTimestamp(),
                ...(extra || {})
            });
        };

        window._loadCoinTransactions = async (uid, max) => {
            // NOTE: filtering by userId + ordering by createdAt in the same Firestore query
            // needs a composite index. If that index isn't created in the Firebase console,
            // Firestore throws a "failed-precondition" error — which used to be swallowed
            // silently by the caller, making real transactions (e.g. wheel wins) look like
            // they never happened. To avoid depending on that index entirely, we only filter
            // by userId here and sort client-side instead.
            const q = query(
                collection(db, 'coin_transactions'),
                where('userId', '==', uid)
            );
            const snap = await getDocs(q);
            const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            rows.sort((a, b) => {
                const ta = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
                const tb = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
                return tb - ta;
            });
            return rows.slice(0, max || 30);
        };

        // Loads a student's past fortune-wheel spins (basic + gift), newest first. Same
        // "filter only, sort client-side" pattern as _loadCoinTransactions to avoid needing
        // a composite Firestore index.
        window._loadWheelSpinsHistory = async (uid, max) => {
            const q = query(
                collection(db, 'wheel_spins'),
                where('userId', '==', uid)
            );
            const snap = await getDocs(q);
            const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }));
            rows.sort((a, b) => {
                const ta = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : (a.createdAt ? new Date(a.createdAt).getTime() : 0);
                const tb = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : (b.createdAt ? new Date(b.createdAt).getTime() : 0);
                return tb - ta;
            });
            return rows.slice(0, max || 50);
        };

        // Extends (or starts) a user's ATLASYA PRO subscription by N months — stacks on
        // top of a still-active subscription instead of resetting it.
        window._grantProMonths = async (uid, months) => {
            const snap = await getDoc(doc(db, 'users', uid));
            const data = snap.exists() ? snap.data() : {};
            let base = new Date();
            if (data.plan === 'pro' && data.proExpiresAt) {
                const cur = data.proExpiresAt.toDate ? data.proExpiresAt.toDate() : new Date(data.proExpiresAt);
                if (cur > base) base = cur;
            }
            const newExpiry = new Date(base);
            newExpiry.setMonth(newExpiry.getMonth() + months);
            const payload = {
                plan: 'pro',
                proExpiresAt: Timestamp.fromDate(newExpiry)
            };
            if (data.plan !== 'pro') payload.proStartAt = serverTimestamp();
            await updateDoc(doc(db, 'users', uid), payload);
            if (uid === currentUid) {
                window._userData = { ...(window._userData || {}), plan: 'pro', proExpiresAt: Timestamp.fromDate(newExpiry) };
            }
        };

        // Redeems one configured tier for the logged-in student: deducts coins immediately,
        // then either grants PRO instantly (auto-approve) or files a pending admin request.
        window._redeemCoinTier = async (tierIndex) => {
            if (!currentUid) throw new Error('Not logged in');
            const settings = await window._loadCoinSettings();
            if (!settings.redemptionEnabled) { const e = new Error('Redemption disabled'); e.code = 'disabled'; throw e; }
            const tier = (settings.tiers || [])[tierIndex];
            if (!tier) throw new Error('Invalid tier');
            const balance = window._userData?.coins || 0;
            if (balance < tier.coins) { const e = new Error('Insufficient balance'); e.code = 'insufficient'; throw e; }

            await updateDoc(doc(db, 'users', currentUid), {
                coins: increment(-tier.coins),
                coinsSpentTotal: increment(tier.coins)
            });
            window._userData.coins = balance - tier.coins;
            window._userData.coinsSpentTotal = (window._userData.coinsSpentTotal || 0) + tier.coins;

            const monthsAR = tier.months === 1 ? 'شهر' : `${tier.months} أشهر`;
            const monthsEN = tier.months === 1 ? '1 month' : `${tier.months} months`;
            const reasonAR = `استبدال ${tier.coins} عملة مقابل ${monthsAR} من ATLASYA PRO`;
            const reasonEN = `Redeemed ${tier.coins} coins for ${monthsEN} of ATLASYA PRO`;

            if (settings.autoApprove) {
                await window._grantProMonths(currentUid, tier.months);
                await window._logCoinTransaction(currentUid, 'spend', tier.coins, reasonAR, reasonEN, { status: 'approved', months: tier.months });
            } else {
                await addDoc(collection(db, 'coin_redemption_requests'), {
                    userId: currentUid,
                    userName: `${atlEsc(window._userData?.firstName || '')} ${atlEsc(window._userData?.lastName || '')}`.trim(),
                    months: tier.months,
                    coins: tier.coins,
                    status: 'pending',
                    requestedAt: serverTimestamp()
                });
                await window._logCoinTransaction(currentUid, 'spend', tier.coins, reasonAR, reasonEN, { status: 'pending', months: tier.months });
            }
            window._notifyAdminsBot('coin_redemption', {
                studentName: window._botStudentName(),
                coins: tier.coins,
                months: tier.months,
                autoApproved: !!settings.autoApprove
            });
            return { autoApprove: settings.autoApprove, months: tier.months };
        };

        /* ─── DAILY & WEEKLY CHALLENGE (one scheduled question per calendar date) ─── */
        window._loadDailyChallengeQs = async () => {
            const snap = await getDocs(collection(db, 'daily_challenges'));
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        const DEFAULT_WEEKLY_CHALLENGE_SETTINGS = { enabled: true, bonusCoins: 100 };
        window._loadWeeklyChallengeSettings = async () => {
            try {
                const snap = await getDoc(doc(db, 'settings', 'weeklyChallenge'));
                if (snap.exists()) return { ...DEFAULT_WEEKLY_CHALLENGE_SETTINGS, ...snap.data() };
            } catch(e) { console.error('loadWeeklyChallengeSettings error:', e); }
            return DEFAULT_WEEKLY_CHALLENGE_SETTINGS;
        };
        // Sunday (YYYY-MM-DD) of the week containing dateStr — used to group weekly questions.
        window._dcWeekStartOf = (dateStr) => {
            const d = new Date(dateStr + 'T00:00:00');
            d.setDate(d.getDate() - d.getDay());
            return d.toISOString().slice(0, 10);
        };
        // مفتاح الإجابة في مستند منفصل (daily_challenge_keys/{id}) — الـ Rules بتسمح للطالب يقراه
        // بس بعد ما يكون سجّل محاولته على السؤال ده.
        window._getChallengeKey = async (questionId) => {
            try {
                const snap = await getDoc(doc(db, 'daily_challenge_keys', questionId));
                return (snap.exists() && typeof snap.data().correctIndex === 'number') ? snap.data().correctIndex : null;
            } catch (e) { return null; }
        };
        window._getChallengeAttempt = async (questionId) => {
            if (!currentUid) return null;
            const snap = await getDoc(doc(db, 'daily_challenge_attempts', `${currentUid}_${questionId}`));
            return snap.exists() ? snap.data() : null;
        };
        // بيضيف كوينز (بعد ما المضاعفة اتطبّقت عليها) لحساب الطالب الحالي، ويحدّث الكاش،
        // ويسجّلها في سجل العملات.
        async function awardCoinsToMe(finalAmount, reasonAR, reasonEN) {
            if (!finalAmount || finalAmount <= 0) return;
            await updateDoc(doc(db, 'users', currentUid), { coins: increment(finalAmount), coinsEarnedTotal: increment(finalAmount) });
            if (window._userData) {
                window._userData.coins = (window._userData.coins || 0) + finalAmount;
                window._userData.coinsEarnedTotal = (window._userData.coinsEarnedTotal || 0) + finalAmount;
            }
            try { await window._logCoinTransaction(currentUid, 'earn', finalAmount, reasonAR, reasonEN); }
            catch (e) { console.error('coin tx log error:', e); }
        }

        /* ── ساعة السيرفر: اليوم بيتحسب من وقت Firestore مش من ساعة جهاز الطالب ──
           (معرّفة هنا جوه الـ module عشان تشوف db/setDoc/currentUid) */
        const _dcClockState = window._dcClock = window._dcClock || { base: null, perf: 0, syncedAt: 0 };
        window._dcSyncClock = async function (force) {
            try {
                if (!force && _dcClockState.base !== null && performance.now() - _dcClockState.syncedAt < 5 * 60 * 1000) return true;
                if (!currentUid) return false;
                const work = (async () => {
                    const ref = doc(db, 'challenge_clock', currentUid);
                    const t0 = performance.now();
                    await setDoc(ref, { t: serverTimestamp() });
                    const snap = await getDoc(ref);
                    const t1 = performance.now();
                    const ts = snap.exists() ? snap.data().t : null;
                    if (!ts || !ts.toMillis) return false;
                    _dcClockState.base = ts.toMillis() + (t1 - t0) / 2;
                    _dcClockState.perf = t1;
                    _dcClockState.syncedAt = t1;
                    return true;
                })();
                // مهلة 4 ثواني: لو السيرفر مردّش نكمّل بساعة الجهاز بدل ما الصفحة تفضل تحمّل
                return await Promise.race([work, new Promise(r => setTimeout(() => r(false), 4000))]);
            } catch (e) { console.error('server clock sync failed, using device clock:', e); return false; }
        };
        window.dcCairoTodayModule = () => (typeof window.dcCairoToday === 'function' ? window.dcCairoToday() : new Date().toISOString().slice(0, 10));

        // Records the student's one-time answer for a scheduled question, awards coins on a
        // correct answer, and (for weekly questions) checks whether that unlocks the weekly bonus.
        // الإجابة الصح وقيمة الكوينز بتتقرا من مستند السؤال نفسه (daily_challenges/{id}).
        window._submitDailyChallengeAnswer = async (question, selectedIndex) => {
            if (!currentUid) throw new Error('Not logged in');
            const attemptRef = doc(db, 'daily_challenge_attempts', `${currentUid}_${question.id}`);
            if ((await getDoc(attemptRef)).exists()) { const err = new Error('Already answered'); err.code = 'already'; throw err; }

            await window._dcSyncClock();
            let qData = question;
            if (typeof qData.coins !== 'number' || !qData.type) {
                const qSnap = await getDoc(doc(db, 'daily_challenges', question.id));
                if (!qSnap.exists()) throw new Error('Question not found');
                qData = { ...question, ...qSnap.data() };
            }
            if (qData.type === 'weekly' && typeof window._dcCanAnswerWeekly === 'function' && !window._dcCanAnswerWeekly(question.id)) {
                const err = new Error('Weekly chest is locked'); err.code = 'locked'; throw err;
            }
            if (qData.type !== 'weekly' && qData.scheduledDate && qData.scheduledDate !== window.dcCairoTodayModule()) {
                const err = new Error('Question is not open today'); err.code = 'locked'; throw err;
            }

            // 1) المحاولة بتتسجل الأول بالاختيار بس (id ثابت = uid_questionId) — من غير نتيجة.
            await setDoc(attemptRef, {
                userId: currentUid,
                questionId: question.id,
                type: qData.type || 'daily',
                scheduledDate: qData.scheduledDate || '',
                selectedIndex,
                answeredAt: serverTimestamp()
            });
            // 2) بعد كده بس نقدر نقرا مفتاح الإجابة (الـ Rules بتفتحه بعد وجود المحاولة)
            let keyIdx = await window._getChallengeKey(question.id);
            if (typeof keyIdx !== 'number' && typeof qData.correctIndex === 'number') keyIdx = qData.correctIndex; // أسئلة قديمة لسه مترحّلتش
            if (typeof keyIdx !== 'number') throw new Error('Question has no answer key — open it in the admin panel and save it again');
            const correct = selectedIndex === keyIdx;
            const baseCoins = qData.type === 'weekly' ? (qData.coins || 70) : (qData.coins || 0);
            const coinsAwarded = correct ? await window._applyCoinBoost(currentUid, baseCoins, window._userData) : 0;
            await updateDoc(attemptRef, { correct, coinsAwarded });
            await awardCoinsToMe(coinsAwarded, 'إجابة صحيحة في التحدي', 'Correct challenge answer');

            // الصندوق بقى هو المكافأة (سؤال أسبوعي بعد 7 أيام صح) — مفيش مكافأة إكمال تانية
            const weeklyBonus = null;

            const d = window._userData || {};
            const studentName = ((d.firstName||'') + ' ' + (d.lastName||'')).trim() || 'User';
            window._notifyAdminsBot('challenge_answer', { studentName, correct, coinsAwarded, challengeType: qData.type });
            return { correct, coinsAwarded, weeklyBonus, correctIndex: keyIdx };
        };
        window._getWeeklyBonusClaim = async (weekStart) => {
            if (!currentUid) return null;
            const snap = await getDoc(doc(db, 'weekly_challenge_claims', `${currentUid}_${weekStart}`));
            return snap.exists() ? snap.data() : null;
        };
        // Returns the student's most recent challenge attempts (daily + weekly), newest first —
        // used to render the "past challenges" history log on the Challenges hub screen.
        window._getMyChallengeAttempts = async (n) => {
            if (!currentUid) return [];
            try {
                // equality على userId بس (من غير orderBy) عشان ما نحتاجش composite index —
                // الترتيب والـ limit بيتعملوا هنا في المتصفح.
                const q = query(collection(db, 'daily_challenge_attempts'), where('userId', '==', currentUid));
                const snap = await getDocs(q);
                const ms = t => (t && t.toMillis) ? t.toMillis() : 0;
                return snap.docs.map(d => ({ id: d.id, ...d.data() }))
                    .sort((a, b) => ms(b.answeredAt) - ms(a.answeredAt))
                    .slice(0, n || 30);
            } catch(e) { console.error('getMyChallengeAttempts error:', e); return []; }
        };
        // Awards the one-time weekly completion bonus once every weekly question in the
        // student's current week has a correct attempt logged, then marks the week as claimed.
        window._maybeAwardWeeklyBonus = async (dateStr) => {
            if (!currentUid) return null;
            const weekStart = window._dcWeekStartOf(dateStr);
            const claimRef = doc(db, 'weekly_challenge_claims', `${currentUid}_${weekStart}`);
            const already = await getDoc(claimRef);
            if (already.exists()) return null;
            const settings = await window._loadWeeklyChallengeSettings();
            if (!settings.enabled) return null;
            const all = await window._loadDailyChallengeQs();
            const weekQs = all.filter(q => q.type === 'weekly' && window._dcWeekStartOf(q.scheduledDate) === weekStart);
            if (!weekQs.length) return null;
            const attempts = await Promise.all(weekQs.map(q => getDoc(doc(db, 'daily_challenge_attempts', `${currentUid}_${q.id}`))));
            const allCorrect = attempts.every(a => a.exists() && a.data().correct);
            if (!allCorrect) return null;
            const bonus = await window._applyCoinBoost(currentUid, settings.bonusCoins || 0, window._userData);
            if (bonus > 0) {
                await updateDoc(doc(db, 'users', currentUid), { coins: increment(bonus), coinsEarnedTotal: increment(bonus) });
                if (window._userData) {
                    window._userData.coins = (window._userData.coins || 0) + bonus;
                    window._userData.coinsEarnedTotal = (window._userData.coinsEarnedTotal || 0) + bonus;
                }
                try { await window._logCoinTransaction(currentUid, 'earn', bonus, 'مكافأة إكمال التحدي الأسبوعي', 'Weekly challenge completion bonus'); }
                catch(e) { console.error('coin tx log error:', e); }
            }
            await setDoc(claimRef, { userId: currentUid, weekStartDate: weekStart, coinsAwarded: bonus, claimedAt: serverTimestamp() });
            return { coinsAwarded: bonus };
        };

        /* ─── FORTUNE WHEEL & GIFT WHEEL ─── */
        const DEFAULT_WHEEL_CONFIG = {
            enabled: true,
            cooldownHours: 24,
            testModeEnabled: false,
            testModeUid: '',
            basic: {
                coin1: { amount: 10, weight: 20 },
                coin2: { amount: 25, weight: 15 },
                coin3: { amount: 50, weight: 8 },
                extraSpin: { weight: 12 },
                gift: { weight: 10 },
                lose1: { weight: 20 },
                lose2: { weight: 15 }
            },
            gift: {
                promonth: { months: 1, weight: 10 },
                tempfeature: { hours: 24, featureAR: 'مكتبة GIS الرقمية كاملة', featureEN: 'Full digital GIS library', weight: 25 },
                discount: { percent: 10, requiredMonths: 6, validDays: 14, weight: 35 },
                boost: { multiplier: 2, hours: 24, weight: 30 }
            }
        };
        window.DEFAULT_WHEEL_CONFIG = DEFAULT_WHEEL_CONFIG;

        window._loadWheelConfig = async () => {
            try {
                const snap = await getDoc(doc(db, 'settings', 'wheel'));
                if (snap.exists()) {
                    const d = snap.data();
                    return {
                        enabled: d.enabled !== false,
                        cooldownHours: d.cooldownHours || 24,
                        // Test mode: lets one specific account (usually the admin's own testing
                        // account) spin the wheel with no 24h wait, while everyone else keeps the
                        // normal cooldownHours untouched.
                        testModeEnabled: d.testModeEnabled === true,
                        testModeUid: d.testModeUid || '',
                        basic: { ...DEFAULT_WHEEL_CONFIG.basic, ...(d.basic || {}) },
                        gift: { ...DEFAULT_WHEEL_CONFIG.gift, ...(d.gift || {}) }
                    };
                }
            } catch(e) { console.error('loadWheelConfig error:', e); }
            return JSON.parse(JSON.stringify(DEFAULT_WHEEL_CONFIG));
        };

        // Weighted random pick — entriesObj = { key: { weight, ... } }. Returns the chosen key.
        window._pickWeighted = (entriesObj) => {
            const keys = Object.keys(entriesObj || {}).filter(k => (entriesObj[k].weight || 0) > 0);
            const total = keys.reduce((s, k) => s + (entriesObj[k].weight || 0), 0);
            if (!total) return keys[0] || null;
            let r = Math.random() * total;
            for (const k of keys) {
                r -= (entriesObj[k].weight || 0);
                if (r <= 0) return k;
            }
            return keys[keys.length - 1];
        };

        // Active coin-boost multiplier for a given user-data object (1 = no active boost).
        window._activeBoostMultiplier = (userData) => {
            const b = userData?.coinBoost;
            if (!b || !b.expiresAt) return 1;
            const exp = b.expiresAt.toDate ? b.expiresAt.toDate() : new Date(b.expiresAt);
            if (exp <= new Date()) return 1;
            return b.multiplier || 1;
        };

        // Applies any active coin boost on `uid` to `baseAmount`. Pass `knownUserData` when
        // it's already loaded in memory (the logged-in user) to skip an extra Firestore read.
        window._applyCoinBoost = async (uid, baseAmount, knownUserData) => {
            if (!baseAmount) return 0;
            let userData = knownUserData;
            if (!userData) {
                try {
                    const snap = await getDoc(doc(db, 'users', uid));
                    userData = snap.exists() ? snap.data() : null;
                } catch(e) { console.error('applyCoinBoost read error:', e); }
            }
            return Math.round(baseAmount * window._activeBoostMultiplier(userData));
        };

        // Whether the logged-in user currently has an active temporary PRO-feature unlock
        // (gift-wheel prize). Folded into window._isPro() below so every existing PRO gate
        // in the app automatically respects it.
        window._hasActiveTempProFeature = () => {
            const t = window._userData?.tempProFeature;
            if (!t || !t.expiresAt) return false;
            const exp = t.expiresAt.toDate ? t.expiresAt.toDate() : new Date(t.expiresAt);
            return exp > new Date();
        };

        window._getWheelState = async () => {
            if (!currentUid) return null;
            const snap = await getDoc(doc(db, 'users', currentUid));
            const d = snap.exists() ? snap.data() : {};
            const config = await window._loadWheelConfig();
            const bypassCooldown = config.testModeEnabled && config.testModeUid && config.testModeUid === currentUid;
            const cooldownMs = (config.cooldownHours || 24) * 3600000;
            const lastSpin = d.wheelLastSpinAt ? (d.wheelLastSpinAt.toDate ? d.wheelLastSpinAt.toDate() : new Date(d.wheelLastSpinAt)) : null;
            const nextAt = lastSpin ? new Date(lastSpin.getTime() + cooldownMs) : null;
            return {
                config,
                canSpinDaily: bypassCooldown || !nextAt || nextAt <= new Date(),
                nextSpinAt: bypassCooldown ? null : nextAt,
                extraSpins: d.wheelExtraSpins || 0,
                coinBoost: (window._activeBoostMultiplier(d) > 1) ? d.coinBoost : null,
                tempProFeature: window._hasActiveTempProFeature() ? d.tempProFeature : null
            };
        };

        function _currentStudentName() {
            const d = window._userData || {};
            return ((d.firstName||'') + ' ' + (d.lastName||'')).trim() || d.email || '';
        }

        // Spins the basic wheel. usingExtraSpin=true consumes a banked extra spin instead of
        // the daily attempt. الحساب والكول داون ومنح الكوينز كله بيتنفّذ من المتصفح
        // (الإعدادات من settings/wheel، والنتيجة بتتسجل في wheel_spins و coin_transactions).
        window._spinBasicWheel = async (usingExtraSpin) => {
            if (!currentUid) throw new Error('Not logged in');
            const config = await window._loadWheelConfig();
            if (!config.enabled) { const e = new Error('Wheel disabled'); e.code = 'disabled'; throw e; }

            const userRef = doc(db, 'users', currentUid);
            const snap = await getDoc(userRef);
            const ud = snap.exists() ? snap.data() : {};

            if (usingExtraSpin) {
                if ((ud.wheelExtraSpins || 0) <= 0) { const e = new Error('No extra spins'); e.code = 'no-extra'; throw e; }
            } else {
                const bypass = config.testModeEnabled && config.testModeUid && config.testModeUid === currentUid;
                const last = ud.wheelLastSpinAt ? (ud.wheelLastSpinAt.toDate ? ud.wheelLastSpinAt.toDate() : new Date(ud.wheelLastSpinAt)) : null;
                const cooldownMs = (config.cooldownHours || 24) * 3600000;
                if (!bypass && last && (Date.now() - last.getTime()) < cooldownMs) { const e = new Error('Cooldown'); e.code = 'cooldown'; throw e; }
            }

            const type = window._pickWeighted(config.basic);
            if (!type) throw new Error('Wheel is not configured');

            let coinsAwarded = 0;
            if (type === 'coin1' || type === 'coin2' || type === 'coin3') {
                coinsAwarded = await window._applyCoinBoost(currentUid, (config.basic[type] && config.basic[type].amount) || 0, ud);
            }
            const extraDelta = (usingExtraSpin ? -1 : 0) + (type === 'extraSpin' ? 1 : 0);

            // كل التغييرات على مستند الطالب في كتابة واحدة (لو فشلت مفيش حاجة بتتمنح)
            const patch = {};
            if (!usingExtraSpin) patch.wheelLastSpinAt = serverTimestamp();
            if (extraDelta !== 0) patch.wheelExtraSpins = increment(extraDelta);
            if (coinsAwarded > 0) { patch.coins = increment(coinsAwarded); patch.coinsEarnedTotal = increment(coinsAwarded); }
            await updateDoc(userRef, patch);

            if (window._userData) {
                if (coinsAwarded > 0) {
                    window._userData.coins = (window._userData.coins || 0) + coinsAwarded;
                    window._userData.coinsEarnedTotal = (window._userData.coinsEarnedTotal || 0) + coinsAwarded;
                }
                if (extraDelta !== 0) window._userData.wheelExtraSpins = Math.max(0, (window._userData.wheelExtraSpins || 0) + extraDelta);
                if (!usingExtraSpin) window._userData.wheelLastSpinAt = Timestamp.now();
            }

            // سجلات (مش حرجة — لو فشلت الجائزة تفضل ممنوحة)
            if (coinsAwarded > 0) {
                try { await window._logCoinTransaction(currentUid, 'earn', coinsAwarded, 'ربحت من عجلة الحظ', 'Won from the fortune wheel'); }
                catch (e) { console.error('coin tx log error:', e); }
            }
            try {
                await addDoc(collection(db, 'wheel_spins'), {
                    userId: currentUid, userName: _currentStudentName(),
                    wheelType: 'basic', resultType: type, coinsAwarded,
                    usedExtraSpin: !!usingExtraSpin, createdAt: serverTimestamp()
                });
            } catch (e) { console.error('wheel spin log error:', e); }

            if (type === 'gift') window._giftSpinAllowed = true; // بيفتح لفة واحدة في عجلة الهدايا

            window._notifyAdminsBot('wheel_spin', { studentName: _currentStudentName() || 'User', wheelType: 'basic', resultType: type });
            return { type, coinsAwarded };
        };

        // Spins the gift wheel — only reachable right after landing on 🎁 on the basic wheel.
        window._spinGiftWheel = async () => {
            if (!currentUid) throw new Error('Not logged in');
            if (!window._giftSpinAllowed) { const e = new Error('Gift wheel not unlocked'); e.code = 'no-gift'; throw e; }

            const config = await window._loadWheelConfig();
            const type = window._pickWeighted(config.gift);
            if (!type) throw new Error('Gift wheel is not configured');
            const g = config.gift[type] || {};
            const userRef = doc(db, 'users', currentUid);
            let result, extra;

            if (type === 'promonth') {
                const months = g.months || 1;
                await window._grantProMonths(currentUid, months);
                result = { type, months };
                extra = { months };
            } else if (type === 'tempfeature') {
                const hours = g.hours || 24;
                const featureAR = g.featureAR || '', featureEN = g.featureEN || '';
                await updateDoc(userRef, { tempProFeature: { featureAR, featureEN, expiresAt: Timestamp.fromDate(new Date(Date.now() + hours * 3600000)) } });
                result = { type, hours, featureAR, featureEN };
                extra = { hours, featureAR, featureEN };
            } else if (type === 'discount') {
                const percent = g.percent || 10, requiredMonths = g.requiredMonths || 6, validDays = g.validDays || 14;
                const code = window._generateDiscountCode();
                const expiresAt = new Date(Date.now() + validDays * 86400000);
                await setDoc(doc(db, 'discount_codes', code), {
                    code, userId: currentUid, percent, requiredMonths,
                    used: false, usedAt: null,
                    createdAt: serverTimestamp(), expiresAt: Timestamp.fromDate(expiresAt)
                });
                window._notifyAdminsBot('discount_issued', { studentName: window._botStudentName(), code, percent, requiredMonths });
                result = { type, code, percent, requiredMonths, expiresAt };
                extra = { percent, requiredMonths, validDays, code };
            } else if (type === 'boost') {
                const multiplier = g.multiplier || 2, hours = g.hours || 24;
                await updateDoc(userRef, { coinBoost: { multiplier, expiresAt: Timestamp.fromDate(new Date(Date.now() + hours * 3600000)) } });
                result = { type, multiplier, hours };
                extra = { multiplier, hours };
            } else {
                throw new Error('Unknown gift type: ' + type);
            }
            window._giftSpinAllowed = false; // اللفة استُهلكت

            // مزامنة الكاش المحلي بالنتيجة عشان الواجهة تتحدث فورًا
            if (window._userData) {
                if (result.type === 'promonth') {
                    window._userData.plan = 'pro';
                } else if (result.type === 'tempfeature') {
                    window._userData.tempProFeature = { featureAR: result.featureAR, featureEN: result.featureEN, expiresAt: Timestamp.fromDate(new Date(Date.now() + (result.hours||24) * 3600000)) };
                } else if (result.type === 'boost') {
                    window._userData.coinBoost = { multiplier: result.multiplier, expiresAt: Timestamp.fromDate(new Date(Date.now() + (result.hours||24) * 3600000)) };
                }
            }

            try {
                await addDoc(collection(db, 'wheel_spins'), {
                    userId: currentUid, userName: _currentStudentName(),
                    wheelType: 'gift', resultType: type, coinsAwarded: 0, extra, createdAt: serverTimestamp()
                });
            } catch (e) { console.error('wheel spin log error:', e); }

            window._notifyAdminsBot('wheel_spin', { studentName: _currentStudentName() || 'User', wheelType: 'gift', resultType: type });
            return result;
        };

        window._generateDiscountCode = () => {
            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            let s = 'ATLAS-';
            for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
            return s;
        };

        window._getMyDiscountCodes = async () => {
            if (!currentUid) return [];
            const q = query(collection(db, 'discount_codes'), where('userId', '==', currentUid), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };

        // Validates a discount code for checkout: must belong to the logged-in student,
        // be unused, unexpired, and match the months tier it was issued for.
        window._validateDiscountCode = async (code, forMonths) => {
            if (!currentUid) throw new Error('Not logged in');
            const clean = (code || '').trim().toUpperCase();
            let snap = null; try { snap = await getDoc(doc(db, 'discount_codes', clean)); } catch (e) {}
            if (!snap || !snap.exists() || snap.data().userId !== currentUid) {
                /* مش كود شخصي بتاعه → ممكن يكون كود عام من الأدمن: التحقق بيتم على السيرفر (validate_discount_code) */
                try {
                    const r = await rpc(db, 'validate_discount_code', { p_code: clean, p_months: forMonths || null });
                    return { code: clean, percent: Number(r && r.percent) || 0, requiredMonths: (r && r.requiredMonths) || null, isPublic: true };
                } catch (er) {
                    const m = /^wrong-tier:(\d+)/.exec(String(er && er.code || ''));
                    if (m) { er.code = 'wrong-tier'; er.requiredMonths = Number(m[1]); }
                    else if (er && er.code === 'permission-denied' || er && er.code === 'unknown') { er.code = 'not-found'; }
                    throw er;
                }
            }
            const c = snap.data();
            if (c.userId !== currentUid) { const e = new Error('not-yours'); e.code = 'not-yours'; throw e; }
            if (c.used) { const e = new Error('used'); e.code = 'used'; throw e; }
            const exp = c.expiresAt?.toDate ? c.expiresAt.toDate() : new Date(c.expiresAt);
            if (exp < new Date()) { const e = new Error('expired'); e.code = 'expired'; throw e; }
            if (forMonths && c.requiredMonths && c.requiredMonths !== forMonths) {
                const e = new Error('wrong-tier'); e.code = 'wrong-tier'; e.requiredMonths = c.requiredMonths; throw e;
            }
            return { code: clean, ...c };
        };

        // Marks a discount code as used (called right after a subscription request that
        // applied it is submitted, so it can't be applied to a second request).
        window._useDiscountCode = async (code) => {
            let percent = 0;
            let mine = null; try { mine = await getDoc(doc(db, 'discount_codes', code)); } catch (e) {}
            if (!mine || !mine.exists() || mine.data().userId !== currentUid) {   // كود عام: بنسجّل الاستخدام على السيرفر (مرة لكل طالب + حد أقصى)
                const r = await rpc(db, 'redeem_discount_code', { p_code: code });
                window._notifyAdminsBot('discount_used', { studentName: window._botStudentName(), code, percent: Number(r && r.percent) || 0 });
                return;
            }
            try { const c = await getDoc(doc(db, 'discount_codes', code)); percent = c.exists() ? (c.data().percent || 0) : 0; } catch (e) {}
            await updateDoc(doc(db, 'discount_codes', code), { used: true, usedAt: serverTimestamp() });
            window._notifyAdminsBot('discount_used', { studentName: window._botStudentName(), code, percent });
        };

        /* ─── ADMIN CONTENT (Firestore) ─── */
        window._saveContent = async (contentMap) => {
            // contentMap = { 'element-id': 'new text', ... }
            await setDoc(doc(db, 'site_content', 'main'), { ...contentMap, updatedAt: serverTimestamp() }, { merge: true });
        };
        window._loadContent = async () => {
            const snap = await getDoc(doc(db, 'site_content', 'main'));
            return snap.exists() ? snap.data() : {};
        };
        window._loadSocialHub = async () => {
            try { const snap = await getDoc(doc(db, 'settings', 'socialHub')); return snap.exists() ? snap.data() : null; } catch (e) { return null; }
        };
        window._applyContent = async () => {
            try {
                // These 4 dashboard stat numbers are now always computed live from
                // Firestore (see renderDashboard), so any old manually-saved override
                // is ignored here — otherwise it would randomly win the race against
                // the live count depending on network timing.
                const LIVE_STAT_IDS = ['stat_videos', 'stat_library', 'stat_jobs', 'stat_datasets'];
                const content = await window._loadContent();
                Object.entries(content).forEach(([id, text]) => {
                    if (id === 'updatedAt' || LIVE_STAT_IDS.includes(id)) return;
                    const el = document.getElementById(id);
                    if (el) el.innerHTML = text;
                });
            } catch(e) { /* silent fail */ }
        };

        /* ─── STUDENT COMMUNITY GROUPS (Firestore, in-app group chat) ─── */
        window._saveCommunityGroup = async (groupId, data) => {
            const payload = { ...data, updatedAt: serverTimestamp() };
            if (groupId) {
                await setDoc(doc(db, 'community_groups', groupId), payload, { merge: true });
                return groupId;
            } else {
                const ref = await addDoc(collection(db, 'community_groups'), { ...payload, createdAt: serverTimestamp(), memberCount: data.memberCount || 0 });
                return ref.id;
            }
        };
        window._loadCommunityGroups = async () => {
            const q = query(collection(db, 'community_groups'), orderBy('createdAt', 'desc'));
            const snap = await getDocs(q);
            return snap.docs.map(d => ({ id: d.id, ...d.data() }));
        };
        window._deleteCommunityGroup = async (groupId) => {
            await deleteDoc(doc(db, 'community_groups', groupId));
        };
        /* Mark current user as a member of the group (called when they open the chat) */
        window._ensureCommunityMembership = async (groupId) => {
            const d = window._userData || {};
            const isAdminUser = window._isAdmin === true;
            const memberName = isAdminUser
                ? (window._adminProfile?.displayName || 'Atlasya Team')
                : ((((d.firstName || '') + ' ' + (d.lastName || '')).trim()) || 'Member');
            const memberId = isAdminUser ? ('admin_' + (window._adminProfile?.username || 'team')) : (currentUid || 'guest');
            try {
                const memberRef = doc(db, 'community_groups', groupId, 'members', memberId);
                const memberSnap = await getDoc(memberRef);
                if (memberSnap.exists()) return;
                await setDoc(memberRef, {
                    uid: isAdminUser ? null : (currentUid || null),
                    name: memberName,
                    email: isAdminUser ? (window._adminProfile?.email || '') : (d.email || ''),
                    isAdmin: isAdminUser,
                    joinedAt: serverTimestamp()
                });
                const ref = doc(db, 'community_groups', groupId);
                const snap = await getDoc(ref);
                const current = snap.exists() ? (snap.data().memberCount || 0) : 0;
                await updateDoc(ref, { memberCount: current + 1 });
                if (!isAdminUser) {
                    const groupData = snap.exists() ? snap.data() : {};
                    const groupName = groupData.nameAR || groupData.name || groupData.titleAR || groupData.title || '';
                    window._notifyAdminsBot('community_join', { studentName: memberName, groupName });
                }
            } catch(e) {}
        };
        /* Send a message into a group's in-app chat */
        window._sendCommunityMessage = async (groupId, text) => {
            text = sanitizeRich(text); // never store raw HTML from the client
            const d = window._userData || {};
            const isAdminUser = window._isAdmin === true;
            const senderName = isAdminUser
                ? 'Atlasya Team'
                : ((((d.firstName || '') + ' ' + (d.lastName || '')).trim()) || 'Member');
            await window._ensureCommunityMembership(groupId);
            await addDoc(collection(db, 'community_groups', groupId, 'messages'), {
                uid: isAdminUser ? null : (currentUid || null),
                authorName: senderName,
                senderType: isAdminUser ? 'admin' : 'student',
                text,
                createdAt: serverTimestamp()
            });
            if (!isAdminUser) {
                let groupName = '';
                try {
                    const groupSnap = await getDoc(doc(db, 'community_groups', groupId));
                    const gd = groupSnap.exists() ? groupSnap.data() : {};
                    groupName = gd.nameAR || gd.name || gd.titleAR || gd.title || '';
                } catch(e) {}
                window._notifyAdminsBot('community_message', { studentName: senderName, groupName, message: text });
            }
        };
        /* Delete a message from a group's in-app chat */
        window._deleteCommunityMessage = async (groupId, messageId) => {
            await deleteDoc(doc(db, 'community_groups', groupId, 'messages', messageId));
        };

        /* Toggle current user's reaction (emoji) on a message */
        window._communityReactorId = () => {
            const isAdminUser = window._isAdmin === true;
            return isAdminUser ? ('admin_' + (window._adminProfile?.username || 'team')) : (currentUid || 'guest');
        };
        window._toggleMessageReaction = async (groupId, messageId, emoji) => {
            const msgRef = doc(db, 'community_groups', groupId, 'messages', messageId);
            const snap = await getDoc(msgRef);
            if (!snap.exists()) return;
            const data = snap.data();
            const reactorId = window._communityReactorId();
            const current = (data.reactions && data.reactions[emoji]) || [];
            const field = `reactions.${emoji}`;
            await updateDoc(msgRef, { [field]: current.includes(reactorId) ? arrayRemove(reactorId) : arrayUnion(reactorId) });
        };

        /* Send a reply into a message's private thread (not shown inline in the group) */
        window._sendThreadReply = async (groupId, messageId, text) => {
            const d = window._userData || {};
            const isAdminUser = window._isAdmin === true;
            const senderName = isAdminUser
                ? 'Atlasya Team'
                : ((((d.firstName || '') + ' ' + (d.lastName || '')).trim()) || 'Member');
            await window._ensureCommunityMembership(groupId);
            await addDoc(collection(db, 'community_groups', groupId, 'messages', messageId, 'replies'), {
                uid: isAdminUser ? null : (currentUid || null),
                authorName: senderName,
                senderType: isAdminUser ? 'admin' : 'student',
                text,
                createdAt: serverTimestamp()
            });
            await updateDoc(doc(db, 'community_groups', groupId, 'messages', messageId), { replyCount: increment(1) });
            if (!isAdminUser) {
                window._notifyAdminsBot('community_message', { studentName: senderName, groupName: '', message: text, isThreadReply: true });
            }
        };

        /* Real-time listener for a message's thread replies */
        window._loadThreadRepliesRealtime = (groupId, messageId, callback) => {
            const q = query(collection(db, 'community_groups', groupId, 'messages', messageId, 'replies'), orderBy('createdAt', 'asc'));
            return onSnapshot(q, snap => {
                callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            });
        };

        /* Load members of a group */
        window._loadCommunityMembers = async (groupId) => {
            const q = query(collection(db, 'community_groups', groupId, 'members'), orderBy('joinedAt', 'asc'));
            const snap = await getDocs(q);
            const _seen = new Set();   // العضو بيظهر مرة واحدة حتى لو اتسجّل مرتين في الجدول
            return snap.docs.filter(d => !_seen.has(d.id) && _seen.add(d.id)).map(d => ({ id: d.id, ...d.data() }));
        };

        /* Real-time listener for a group's messages */
        window._loadCommunityMessagesRealtime = (groupId, callback) => {
            const q = query(collection(db, 'community_groups', groupId, 'messages'), orderBy('createdAt', 'asc'));
            return onSnapshot(q, snap => {
                callback(snap.docs.map(d => ({ id: d.id, ...d.data() })));
            });
        };


        /* ═══════════ تغيير كلمة السر الإجباري (بعد تطوير المنصة) ═══════════
           التحقق من السيرفر: الدالة needs_password_change() في Supabase بتبصّ على سجل
           تغيير كلمة السر اللي بيتكتب بتريجر جوه قاعدة البيانات (force-password-change.sql).
           الواجهة مجرد عرض — لو السيرفر قال "لسه" مفيش دخول للمنصة.
           لو التحقق نفسه فشل (شبكة/السيرفر) بنقفل ومابنفتحش المنصة (fail-closed). */
        const _pwNeedsChange = async () => {
            const r = await rpc(db, 'needs_password_change');
            const v = (r && typeof r === 'object' && !Array.isArray(r)) ? (r.needs_password_change ?? r.data ?? r.result) : r;
            return !(v === false || v === 'false' || v === 'f');
        };
        function _pwShowModal(user, loadError) {
            if (document.getElementById('forcePwModal')) { if (loadError) document.getElementById('forcePwModal').dataset.err = '1'; return; }
            const css = document.createElement('style');
            css.id = 'forcePwCss';
            css.textContent = `
              #forcePwModal{position:fixed;inset:0;z-index:2147483000;display:flex;padding:18px;direction:rtl;text-align:right;overflow-y:auto;color:var(--text);
                background:radial-gradient(ellipse at 15% 85%,rgba(var(--brand2-rgb,245,158,11),.28),transparent 55%),radial-gradient(ellipse at 85% 10%,rgba(var(--brand-rgb,217,119,6),.30),transparent 50%),var(--bg,#3a2410)}
              #forcePwModal .fp-wrap{width:100%;max-width:460px;margin:auto;padding:14px 0;animation:fadeUp .6s cubic-bezier(.16,1,.3,1) both}
              #forcePwModal .fp-brand{display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:18px}
              #forcePwModal .fp-brand img{height:44px;width:auto;object-fit:contain}
              body:not(.light-mode) #forcePwModal .atlasya-wm{background:#fff;-webkit-mask:var(--atlasya-wm) center/contain no-repeat;mask:var(--atlasya-wm) center/contain no-repeat}
              #forcePwModal .fp-brand b{font-family:'IBM Plex Sans Arabic','Tajawal',system-ui,sans-serif;font-size:20px;letter-spacing:3px;font-weight:800;color:var(--text)}
              #forcePwModal .auth-box{padding:30px 28px;background:var(--card);backdrop-filter:blur(24px) saturate(160%)}
              #forcePwModal .fp-ico{width:54px;height:54px;border-radius:16px;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;font-size:22px;color:#fff;
                background:linear-gradient(135deg,var(--g3,#d97706),var(--g4,#f59e0b));box-shadow:0 12px 28px -10px rgba(var(--brand2-rgb,245,158,11),.7)}
              #forcePwModal h2{text-align:center;margin-bottom:10px}
              #forcePwModal .fp-why{font-size:13px;line-height:1.85;color:var(--text);opacity:.9;margin:0 0 20px;padding:12px 14px;border-radius:14px;
                background:rgba(var(--brand2-rgb,245,158,11),.10);border:1px solid rgba(var(--brand2-rgb,245,158,11),.28)}
              #forcePwModal .fp-why i{color:var(--gold4,#d4a017);margin-left:6px}
              #forcePwModal .field-inner>i{left:auto!important;right:14px!important}
              #forcePwModal .field .eye-btn{right:auto!important;left:12px!important}
              #forcePwModal .field input{padding-right:40px;padding-left:40px;text-align:right}
              #forcePwModal .fp-hint{font-size:11.5px;color:var(--muted);margin-top:6px;line-height:1.6}
              #forcePwModal .fp-sec{font-size:12px;font-weight:800;color:var(--g4,#f59e0b);margin:20px 0 12px;display:flex;align-items:center;gap:10px}
              #forcePwModal .fp-sec::after{content:'';flex:1;height:1px;background:var(--border,rgba(217,119,6,.15))}
              #forcePwModal .fp-err{min-height:18px;font-size:12.5px;color:#e5484d;margin:4px 0 0;text-align:center;line-height:1.6;font-weight:700}
              #forcePwModal .btn-primary{color:#fff;display:flex;align-items:center;justify-content:center;gap:8px}
              #forcePwModal .btn-primary:disabled{opacity:.65;cursor:not-allowed;transform:none}
              #forcePwModal .fp-out{display:block;margin:16px auto 0;background:none;border:0;color:var(--muted);font-size:12.5px;cursor:pointer;font-family:inherit}
              #forcePwModal .fp-out:hover{color:var(--g4,#f59e0b)}`;
            document.head.appendChild(css);

            const _logo = document.querySelector('.auth-mobile-brand img, .auth-emblem img');
            const m = document.createElement('div');
            m.id = 'forcePwModal';
            m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
            m.innerHTML = `
              <div class="fp-wrap">
                <div class="fp-brand">${_logo ? '<img alt="" src="' + _logo.src + '">' : ''}<span style="display:flex;flex-direction:column;align-items:center;gap:6px"><span class="atlasya-wm" role="img" aria-label="ATLASYA" style="height:22px"></span><span class="atlasya-sub" style="font-size:10px;color:var(--muted)">GIS Learning Portal</span></span></div>
                <div class="auth-box">
                  <div class="fp-ico"><i class="fa-solid fa-shield-halved"></i></div>
                  <h2>تحديث كلمة المرور مطلوب</h2>
                  <p class="fp-why"><i class="fa-solid fa-circle-info"></i>عملنا تحديثات على المنصة، ولأجل <b>أمان حسابك</b> لازم تختار كلمة مرور جديدة قبل ما تكمّل. الخطوة دي إجبارية ومرة واحدة بس، وبعدها تستخدم المنصة عادي. راجع بياناتك وحدّثها لو محتاج.</p>
                  <form id="forcePwForm" autocomplete="off" novalidate>
                    <div class="fp-sec"><i class="fa-regular fa-id-card"></i>بياناتك</div>
                    <div class="field">
                      <label for="fpName">الاسم</label>
                      <div class="field-inner"><i class="fa-regular fa-user"></i>
                        <input id="fpName" type="text" autocomplete="name" maxlength="80" placeholder="الاسم بالكامل" required></div>
                    </div>
                    <div class="field">
                      <label for="fpPhone">رقم التليفون</label>
                      <div class="field-inner"><i class="fa-solid fa-phone"></i>
                        <input id="fpPhone" type="tel" inputmode="tel" autocomplete="tel" maxlength="20" placeholder="01XXXXXXXXX" dir="ltr" style="text-align:right" required></div>
                    </div>
                    <div class="fp-sec"><i class="fa-solid fa-lock"></i>كلمة المرور الجديدة</div>
                    <div class="field">
                      <label for="fpNew">كلمة المرور الجديدة</label>
                      <div class="field-inner"><i class="fa-solid fa-lock"></i>
                        <input id="fpNew" type="password" autocomplete="new-password" minlength="8" placeholder="••••••••" dir="ltr" style="text-align:right" required>
                        <button type="button" class="eye-btn fp-eye" data-t="fpNew" aria-label="إظهار"><i class="fa-regular fa-eye"></i></button></div>
                      <div class="fp-hint">8 حروف على الأقل، وتحتوي على حروف وأرقام، ومختلفة عن كلمة المرور القديمة.</div>
                    </div>
                    <div class="field">
                      <label for="fpConf">تأكيد كلمة المرور الجديدة</label>
                      <div class="field-inner"><i class="fa-solid fa-lock"></i>
                        <input id="fpConf" type="password" autocomplete="new-password" placeholder="••••••••" dir="ltr" style="text-align:right" required>
                        <button type="button" class="eye-btn fp-eye" data-t="fpConf" aria-label="إظهار"><i class="fa-regular fa-eye"></i></button></div>
                    </div>
                    <div class="fp-err" id="fpErr" role="alert"></div>
                    <button type="submit" class="btn-primary" id="fpBtn"><span>حفظ ومتابعة</span></button>
                  </form>
                  <button type="button" class="fp-out" id="fpOut">تسجيل الخروج</button>
                </div>
              </div>`;
            document.body.appendChild(m);
            document.body.style.overflow = 'hidden';

            const $ = (id) => document.getElementById(id);
            const err = (t) => { $('fpErr').textContent = t || ''; };
            if (loadError) err('تعذّر التحقق من حالة حسابك. تأكد من الاتصال بالإنترنت ثم حاول مرة أخرى.');

            // منع الإغلاق: Escape / رجوع / حذف العنصر من الـ DOM
            m.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); } });
            m.addEventListener('click', e => e.stopPropagation());
            new MutationObserver(() => {
                if (!document.getElementById('forcePwModal') && window._pwGateOpen) { document.body.appendChild(m); document.body.style.overflow = 'hidden'; }
                if (m.style.display === 'none' || m.hidden) { m.style.display = 'flex'; m.hidden = false; }
            }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden'] });
            window._pwGateOpen = true;

            m.querySelectorAll('.fp-eye').forEach(b => b.addEventListener('click', () => {
                const i = $(b.dataset.t); i.type = i.type === 'password' ? 'text' : 'password';
                b.firstElementChild.className = i.type === 'password' ? 'fa-regular fa-eye' : 'fa-regular fa-eye-slash';
            }));
            $('fpOut').addEventListener('click', async () => {
                try { await signOut(auth); } catch (e) {}
                location.reload();
            });

            $('forcePwForm').addEventListener('submit', async (ev) => {
                ev.preventDefault();
                const a = $('fpNew').value, b = $('fpConf').value, btn = $('fpBtn');
                err('');
                const nm = $('fpName').value.trim().replace(/\s+/g, ' '), ph = $('fpPhone').value.replace(/[\s\-()]/g, '');
                if (nm.length < 2) return err('اكتب اسمك.');
                if (!/^\+?\d{10,15}$/.test(ph)) return err('اكتب رقم تليفون صحيح.');
                if (a.length < 8) return err('كلمة المرور لازم تكون 8 حروف على الأقل.');
                if (!/[A-Za-z؀-ۿ]/.test(a) || !/\d/.test(a)) return err('كلمة المرور لازم تحتوي على حروف وأرقام.');
                if (a !== b) return err('كلمتا المرور غير متطابقتين.');
                btn.disabled = true; btn.innerHTML = '<div class="spinner"></div>';
                window._pwGateBusy = true;
                try {
                    // 1) بيانات الحساب (الاسم + التليفون) — الأول، عشان لو فشلت ما نفتحش المنصة من غيرها
                    try {
                        const parts = nm.split(' ');
                        await updateDoc(doc(db, 'users', (auth.currentUser || user).uid), { firstName: parts.shift() || '', lastName: parts.join(' '), phone: ph });
                    } catch (e) { throw new Error('profile-failed'); }
                    try { await rpc(db, 'sync_auth_profile', { p_name: nm, p_phone: ph }); localStorage.setItem('authSynced_' + (auth.currentUser || user).uid, '1'); } catch (e) { console.warn('auth profile sync skipped', e); }
                    // 2) كلمة المرور — على السيرفر مباشرة (من غير كلمة المرور القديمة)، ومسموحة بس طالما التغيير الإجباري مطلوب
                    await rpc(db, 'force_set_password', { p_new_password: a });
                    // التحقق الفعلي من السيرفر — مش بنصدّق الواجهة
                    let still = true;
                    try { still = await _pwNeedsChange(); } catch (e) { still = true; }
                    if (still) throw new Error('verify-failed');
                    try { if (localStorage.getItem('rememberedPass')) localStorage.setItem('rememberedPass', a); } catch (e) {}
                    btn.innerHTML = '<i class="fa-solid fa-check"></i><span>تم تغيير كلمة المرور ✓</span>';
                    window._pwGateOpen = false;
                    setTimeout(() => location.reload(), 700);
                } catch (e) {
                    window._pwGateBusy = false;
                    const msg = String((e && (e.message || e.code)) || '');
                    console.error('[force-pw] failed:', e);
                    if (/same|different|identical/i.test(msg)) err('كلمة المرور الجديدة لازم تكون مختلفة عن القديمة.');
                    else if (/weak|short|least|characters|pwned|breach/i.test(msg)) err('كلمة المرور ضعيفة أو متداولة — اختر كلمة أقوى.');
                    else if (/profile-failed/.test(msg)) err('تعذّر حفظ الاسم ورقم التليفون. حاول مرة أخرى.');
                    else if (/verify-failed/.test(msg)) err('لم يتم تأكيد التغيير من النظام. حاول مرة أخرى.');
                    else if (/session|jwt|expired|not-logged/i.test(msg)) err('انتهت الجلسة. اضغط "تسجيل الخروج" وسجّل دخول من جديد.');
                    else if (/network|fetch|failed to/i.test(msg)) err('مشكلة في الاتصال بالإنترنت. حاول مرة أخرى.');
                    else err('حصل خطأ أثناء تغيير كلمة المرور. حاول مرة أخرى.');
                    btn.disabled = false; btn.innerHTML = '<span>حفظ ومتابعة</span>';
                }
            });
            // تعبئة مسبقة من بيانات الحساب الحالية
            getDoc(doc(db, 'users', user.uid)).then(sn => {
                if (!sn.exists()) return; const d = sn.data();
                if (!$('fpName').value) $('fpName').value = ((d.firstName || '') + ' ' + (d.lastName || '')).trim();
                if (!$('fpPhone').value) $('fpPhone').value = d.phone || '';
            }).catch(() => {});
            setTimeout(() => { try { $('fpName').focus(); } catch (e) {} }, 100);
        }
        // true = المستخدم محجوب (لازم يغيّر كلمة السر) ← مفيش تشغيل للمنصة
        async function _pwGateBlocked(user) {
            if (window._pwGateBusy) return true;
            let needs = true, loadError = false;
            try { needs = await _pwNeedsChange(); }
            catch (e) { console.warn('password gate check failed', e); loadError = true; needs = true; }
            if (!needs) return false;
            currentUid = null; window._userData = null;
            document.getElementById('mainApp').style.display = 'none';
            document.getElementById('authBox').style.display = 'none';
            _pwShowModal(user, loadError);
            return true;
        }

        onAuthStateChanged(auth, (u) => { try { if (window.__atlBootAuth) window.__atlBootAuth(u); } catch (e) {} });
        window.nyGiftRpc = (n, a) => rpc(db, n, a);
        onAuthStateChanged(auth, () => { try { if (window.nyGiftReset) window.nyGiftReset(); } catch (e) {} });
        onAuthStateChanged(auth, (u) => { try { if (window.atlNY27Auth) window.atlNY27Auth(u && !u._pending && !(u._raw && u._raw.is_anonymous) ? u.uid : null, {
            get: async (id) => { const s = await getDoc(doc(db, 'users', id)); return !!(s.exists() && s.data().ny2027Seen); },
            set: (id) => updateDoc(doc(db, 'users', id), { ny2027Seen: true }) }); } catch (e) {} });
        onAuthStateChanged(auth, async (user) => {
            if (window.refreshMaintenanceOverlay) window.refreshMaintenanceOverlay(); // الإيميل التجريبي المستثنى بيتفحص عند كل تغيير مستخدم
            /* ضيف (Anonymous) جاي من لينك مشاركة خريطة: مفيش تسجيل ولا فتح للمنصة — بس صفحة الخريطة (_cmpGuestStart) */
            if (user && user._raw && user._raw.is_anonymous === true) {
                if (window._isAdmin) return;
                if (window.__cmpGuestWanted && typeof window._cmpGuestStart === 'function') {
                    currentUid = user.uid; window._currentUid = user.uid; window._userData = null;
                    window._cmpGuestStart(window.__cmpGuestWanted);
                } else {
                    // جلسة ضيف قديمة من غير لينك مسابقة → نقفلها ونعرض الدخول العادي
                    currentUid = null; window._userData = null;
                    document.getElementById('mainApp').style.display = 'none';
                    document.getElementById('authBox').style.display = 'flex';
                    try { await signOut(auth); } catch (e) {}
                }
                return;
            }
            if (user) {
                startPlatformWatcher(); // لو المحاولة الأولى اتقفلت بسبب الصلاحيات، نعيدها بعد تسجيل الدخول
                // If admin already logged in via local credentials, don't interfere
                if (window._isAdmin) return;
                // بوابة المشرفين لسه بتتحقق من الحساب — ماتفتحش واجهة الطالب في الأثناء
                if (window._supervisorLoginInProgress) return;

                // لو ده سيشن أدمن (السيشن مشتركة مع admin.html لأنهم نفس الـ default app):
                // ما نحوّلوش تلقائيًا لـ admin.html — ده اللي كان بيمنع فتح صفحة الطالب.
                // التحويل بيحصل بس لما الأدمن يسجّل دخول صراحةً من فورم الطالب
                // (_doLogin / _socialSignIn). هنا بنعرض شاشة تسجيل الدخول بدون ما
                // نعمل signOut، عشان جلسة الأدمن في التاب التاني ماتتأثرش.
                try {
                    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
                    if (adminSnap.exists()) {
                        currentUid = null;
                        window._userData = null;
                        document.getElementById('mainApp').style.display = 'none';
                        document.getElementById('authBox').style.display = 'flex';
                        return;
                    }
                } catch (e) {
                    // مشكلة شبكة — كمّل عادي كطالب، محاولة القراءة التالية هتفشل برضو لو فعلاً في مشكلة
                }

                // Require verified email before granting access
                if (!user.emailVerified) {
                    currentUid = null;
                    window._userData = null;
                    document.getElementById('mainApp').style.display = 'none';
                    document.getElementById('authBox').style.display = 'flex';
                    if (typeof showEmailVerifyScreen === 'function') showEmailVerifyScreen(user.email);
                    return;
                }

                // ── تغيير كلمة السر الإجباري: التحقق من السيرفر قبل فتح أي صفحة ──
                if (await _pwGateBlocked(user)) return;

                currentUid = user.uid;
                window._currentUid = user.uid; // expose for JS
                document.getElementById('authBox').style.display = 'none';
                document.getElementById('mainApp').style.display = 'flex';
                // مزامنة الاسم/التليفون لجدول Authentication مرة واحدة لكل جهاز (للحسابات اللي حدّثت بياناتها قبل كده)
                try {
                    if (!localStorage.getItem('authSynced_' + user.uid)) {
                        getDoc(doc(db, 'users', user.uid)).then(sn => {
                            if (!sn.exists()) return; const d = sn.data();
                            const nm = ((d.firstName || '') + ' ' + (d.lastName || '')).trim();
                            if (!nm && !d.phone) return;
                            return rpc(db, 'sync_auth_profile', { p_name: nm, p_phone: d.phone || '' })
                                .then(() => localStorage.setItem('authSynced_' + user.uid, '1'));
                        }).catch(() => {});
                    }
                } catch (e) {}

                const snap = await getDoc(doc(db, "users", user.uid));
                if (snap.exists()) {
                    const d = snap.data();

                    // ── SUSPENDED CHECK ──
                    if (d.suspended === true) {
                        await signOut(auth);
                        currentUid = null;
                        window._userData = null;
                        document.getElementById('mainApp').style.display = 'none';
                        document.getElementById('authBox').style.display = 'flex';
                        // Show suspended modal
                        setTimeout(() => {
                            const isAR = typeof lang !== 'undefined' && lang === 'AR';
                            const CONTACT_EMAIL = 'atlasyateam26@gmail.com';
                            const existing = document.getElementById('suspendedModal');
                            if (existing) existing.remove();
                            const modal = document.createElement('div');
                            modal.id = 'suspendedModal';
                            modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,0.82);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:20px;animation:fadeUp 0.35s ease both;';
                            modal.innerHTML = `
                                <div style="background:linear-gradient(135deg,#1a0a0a,#220c0c);border:1px solid rgba(220,50,50,0.4);border-radius:20px;padding:32px 28px;max-width:400px;width:100%;text-align:center;box-shadow:0 24px 70px rgba(0,0,0,0.8),0 0 0 1px rgba(220,50,50,0.1);direction:rtl;">
                                    <div style="width:64px;height:64px;border-radius:50%;background:rgba(220,50,50,0.12);border:2px solid rgba(220,50,50,0.4);display:flex;align-items:center;justify-content:center;margin:0 auto 18px;">
                                        <i class="fa-solid fa-ban" style="color:#ff6b6b;font-size:26px;"></i>
                                    </div>
                                    <div style="font-size:19px;font-weight:800;color:#ff6b6b;margin-bottom:10px;">تم إيقاف حسابك مؤقتاً</div>
                                    <div style="font-size:13px;color:#a08080;line-height:1.7;margin-bottom:20px;">
                                        حسابك موقوف مؤقتاً من قِبَل إدارة المنصة.<br>للاستفسار وحل المشكلة، تواصل معنا على:
                                    </div>
                                    <div onclick="navigator.clipboard.writeText('${CONTACT_EMAIL}').then(()=>{const t=document.getElementById('emailCopiedTip');if(t){t.style.opacity='1';setTimeout(()=>t.style.opacity='0',1800);}})"
                                        style="display:inline-flex;align-items:center;gap:8px;padding:11px 20px;background:rgba(220,50,50,0.1);border:1px dashed rgba(220,50,50,0.4);border-radius:10px;cursor:pointer;transition:0.2s;margin-bottom:8px;"
                                        onmouseover="this.style.background='rgba(220,50,50,0.2)'" onmouseout="this.style.background='rgba(220,50,50,0.1)'">
                                        <i class="fa-solid fa-envelope" style="color:#ff6b6b;font-size:14px;"></i>
                                        <span style="font-size:14px;font-weight:700;color:#ffaaaa;letter-spacing:0.3px;direction:ltr;">${CONTACT_EMAIL}</span>
                                        <i class="fa-regular fa-copy" style="color:#a08080;font-size:13px;"></i>
                                    </div>
                                    <div id="emailCopiedTip" style="font-size:12px;color:var(--green4);opacity:0;transition:opacity 0.3s;margin-bottom:12px;">
                                        <i class="fa-solid fa-check"></i> تم نسخ الإيميل!
                                    </div>
                                    <div style="margin-top:8px;margin-bottom:22px;">
                                        <div style="font-size:12px;color:#806060;margin-bottom:8px;">سيتم إغلاق هذه الرسالة خلال:</div>
                                        <div id="suspendCountdown" style="font-size:28px;font-weight:800;color:#ff6b6b;font-family:'Space Mono',monospace;">20</div>
                                    </div>
                                    <button onclick="document.getElementById('suspendedModal').remove()" style="padding:10px 28px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);border-radius:10px;color:#806060;font-size:13px;font-weight:700;font-family:'Tajawal',sans-serif;cursor:pointer;transition:0.2s;" onmouseover="this.style.color='#fff'" onmouseout="this.style.color='#806060'">
                                        إغلاق
                                    </button>
                                </div>`;
                            document.body.appendChild(modal);
                            // Countdown timer
                            let secs = 20;
                            const countEl = modal.querySelector('#suspendCountdown');
                            const timer = setInterval(() => {
                                secs--;
                                if (countEl) countEl.textContent = secs;
                                if (secs <= 0) {
                                    clearInterval(timer);
                                    modal.style.opacity = '0';
                                    modal.style.transition = 'opacity 0.4s';
                                    setTimeout(() => modal.remove(), 400);
                                }
                            }, 1000);
                        }, 300);
                        return;
                    }

                    window._userData = d;
                    window._userData.email = user.email;
                    window._base64Img = d.profileImg || "";
                    // ── AUTO-EXPIRE PRO SUBSCRIPTION ──
                    if (typeof window._checkAndExpirePro === 'function') {
                        window._checkAndExpirePro(user.uid, window._userData);
                    }
                    updateSidebarUser(d.firstName, d.lastName, d.profileImg);
                    applyTheme(d.affiliate || '');
                    // if account page is open, re-render
                    if (window._currentPage === 'account') renderAccount();
                    // Re-render dashboard to show name in greeting (userData loads async after first render)
                    if (window._currentPage === 'dashboard' || !window._currentPage) {
                        const _dashArea = document.getElementById('pageContent');
                        if (_dashArea) renderDashboard(_dashArea);
                    }
                    // Load notification count for student
                    loadAdminNotifCount();
                    // ارجع للصفحة التي كان الزائر يريدها (قادمًا من explore.html) بعد تحميل بيانات المستخدم
                    try { const _pg = window._currentPage; if (_pg && _pg !== 'dashboard' && _pg !== 'account' && !window.__atlReturned) { window.__atlReturned = true; navigate(_pg, PAGE_NAV_ID_MAP[_pg] ? document.getElementById(PAGE_NAV_ID_MAP[_pg]) : null, false, true); } } catch (e) {}

                    // تذكيرات الاستشارات (24 ساعة / ساعة) تتولّد على السيرفر قبل فحص التنبيهات
                    try { await rpc(db, 'consult_remind_due'); } catch (e) {}
                    // ── CHECK FOR ADMIN ALERT MESSAGES ──
                    try {
                        const alertsQ = query(
                            collection(db, 'admin_alerts'),
                            where('toUid', '==', user.uid),
                            orderBy('createdAt', 'desc'), limit(30)
                        );
                        const alertSnap = await getDocs(alertsQ);
                        const unreadAlerts = alertSnap.docs
                            .filter(d => !d.data().read)
                            .sort((a, b) => {
                                const ta = a.data().createdAt?.toMillis ? a.data().createdAt.toMillis() : 0;
                                const tb = b.data().createdAt?.toMillis ? b.data().createdAt.toMillis() : 0;
                                return tb - ta;
                            });
                        if (unreadAlerts.length > 0) {
                            unreadAlerts.forEach(async (alertDoc) => {
                                const alertData = alertDoc.data();
                                setTimeout(() => {
                                    showAdminAlertBanner(alertData.message, alertDoc.id);
                                }, 1200);
                                try { await updateDoc(doc(db, 'admin_alerts', alertDoc.id), { read: true }); } catch(e) {}
                            });
                        }
                    } catch(alertErr) { /* silently skip if collection doesn't exist yet */ }
                    // طلب السماح بالإشعارات الخارجية (Web Push)
                    try { if (typeof window._pushInit === 'function') window._pushInit(); } catch (e) {}
                }
            } else {
                if (window._isAdmin) return; // admin session — ignore Firebase signout
                currentUid = null;
                window._userData = null;
                // زائر جاي من لينك مشاركة خريطة: نفتحله الخريطة كضيف بدل شاشة الدخول
                if (window.__cmpGuestWanted && typeof window._cmpGuestStart === 'function') { window._cmpGuestStart(window.__cmpGuestWanted); return; }
                document.getElementById('authBox').style.display = 'flex';
                document.getElementById('mainApp').style.display = 'none';
                // Clear any leftover page hash from a previous session (e.g. #/cvbuilder)
                // so the address bar doesn't show a platform page while the login screen
                // is what's actually on screen.
                try {
                    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
                } catch(e) {}
            }
        });

        /* ─── ADMIN ALERT BANNER (shown to student when they log in) ─── */
        function showAdminAlertBanner(message, alertId) {
            const isAR = typeof lang !== 'undefined' && lang === 'AR';
            const banner = document.createElement('div');
            banner.id = 'adminAlertBanner_' + alertId;
            banner.style.cssText = `
                position:fixed;top:20px;left:50%;transform:translateX(-50%) translateY(-80px);z-index:99999;
                background:linear-gradient(135deg,#0f3a2a,#0e1a30);
                border:1px solid rgba(217,119,6,0.5);
                border-radius:16px;padding:18px 22px;
                max-width:420px;width:calc(100% - 32px);
                box-shadow:0 12px 40px rgba(0,0,0,0.6),0 0 0 1px rgba(217,119,6,0.15);
                display:flex;gap:14px;align-items:flex-start;
                transition:transform 0.4s cubic-bezier(0.34,1.56,0.64,1),opacity 0.4s ease;
                opacity:0;
            `;
            banner.innerHTML = `
                <div style="width:40px;height:40px;border-radius:50%;background:rgba(217,119,6,0.15);border:2px solid rgba(217,119,6,0.4);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                    <i class="fa-solid fa-bullhorn" style="color:#d97706;font-size:16px;"></i>
                </div>
                <div style="flex:1;min-width:0;">
                    <div style="font-size:11px;font-weight:700;color:#d97706;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px;">
                        ${isAR?'رسالة من الإدارة':'Message from Admin'}
                    </div>
                    <div style="font-size:14px;color:#e8e6f0;line-height:1.5;font-family:'Tajawal',sans-serif;">${message}</div>
                </div>
                <button onclick="this.closest('[id^=adminAlertBanner_]').style.opacity='0';this.closest('[id^=adminAlertBanner_]').style.transform='translateX(-50%) translateY(-80px)';setTimeout(()=>this.closest('[id^=adminAlertBanner_]').remove(),400);" style="flex-shrink:0;width:28px;height:28px;border-radius:50%;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.1);color:rgba(255,255,255,0.4);font-size:13px;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:0.2s;margin-top:-2px;" onmouseover="this.style.background='rgba(255,255,255,0.12)'" onmouseout="this.style.background='rgba(255,255,255,0.06)'">
                    <i class="fa-solid fa-xmark"></i>
                </button>
            `;
            document.body.appendChild(banner);
            // Animate in
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    banner.style.opacity = '1';
                    banner.style.transform = 'translateX(-50%) translateY(0)';
                });
            });
            // Auto dismiss after 10 seconds
            setTimeout(() => {
                if (document.body.contains(banner)) {
                    banner.style.opacity = '0';
                    banner.style.transform = 'translateX(-50%) translateY(-80px)';
                    setTimeout(() => banner.remove(), 400);
                }
            }, 10000);
        }

        function updateSidebarUser(fn, ln, img) {
            const name = (fn || '') + ' ' + (ln || '');
            const letter = fn ? fn[0].toUpperCase() : 'U';
            const sideUserName = document.getElementById('sideUserName');
            if (sideUserName) sideUserName.textContent = name.trim() || 'User';
            const sideAvatarLetter = document.getElementById('sideAvatarLetter');
            if (sideAvatarLetter) sideAvatarLetter.textContent = letter;
            const sideAvatar = document.getElementById('sideAvatar');
            if (img && sideAvatar) {
                sideAvatar.style.backgroundImage = `url('${img}')`;
                sideAvatar.innerHTML = '';
            }
            // big avatar in account
            const av = document.getElementById('avatarXl');
            if (av) {
                if (img) { av.style.backgroundImage = `url('${img}')`; av.querySelector('span')?.remove(); }
                else { av.style.backgroundImage = 'none'; }
            }
            // update affiliate label under name (element removed, skip safely)
            const roleEl = document.getElementById('sideUserRole');
            if (roleEl) {
                const affiliate = window._userData?.affiliate || '';
                const userPlan = window._userData?.plan || 'basic';
                if (userPlan === 'pro') {
                    roleEl.innerHTML = '<span style="color:var(--gold3);font-weight:700;"><i class="fa-solid fa-crown" style="font-size:11px;margin-left:3px;"></i> Pro</span>';
                } else if (affiliate === 'TerraScope') {
                    roleEl.innerHTML = '<span style="color:var(--gold3);font-weight:700;">🌍 TerraScope</span>';
                } else if (affiliate === 'GIS Explorer') {
                    roleEl.innerHTML = '<span style="color:var(--green3);font-weight:700;">🌱 GIS Explorer</span>';
                } else {
                    roleEl.textContent = lang === 'AR' ? 'عضو' : 'Member';
                }
            }
            // update TOPBAR user — update ALL copies (mob + desk)
            const displayName = (fn || 'User').trim();
            const isPro = (window._userData?.plan || 'basic') === 'pro';
            const proBadge = isPro ? `<span class="pro-topbar-badge"><i class="fa-solid fa-crown" style="font-size:8px;"></i> PRO</span>` : '';
            ['topbarUserName', 'topbarUserNameDesk'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.innerHTML = proBadge + displayName.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            });
            ['topbarAvatar', 'topbarAvatarDesk'].forEach(id => {
                const av = document.getElementById(id);
                if (!av) return;
                if (img) {
                    av.style.backgroundImage = `url('${img}')`;
                    av.style.backgroundSize = 'cover';
                    av.innerHTML = '';
                } else {
                    av.style.backgroundImage = 'none';
                    av.innerHTML = `<span>${letter}</span>`;
                }
            });
            ['topbarAvatarLetter', 'topbarAvatarLetterDesk'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.textContent = letter;
            });
        }
        window._updateSidebarUser = updateSidebarUser;

        /* ─── THEME ─── */
        function applyTheme(affiliate) {
            const body = document.getElementById('pageBody');
            if (affiliate === 'TerraScope') {
                body.classList.add('theme-gold');
            } else {
                body.classList.remove('theme-gold');
            }
        }
        window._applyTheme = applyTheme;

        /* ═══════════════════════════════════════════════════════════════════════
           🔥 DAILY STREAK SYSTEM — Backend (Firestore)          [ADDITIVE BLOCK]
           ───────────────────────────────────────────────────────────────────────
           • بلوك مُضاف فقط: بيستخدم collection جديدة اسمها user_streaks، وبيقرأ/بيلفّ
             الدوال الموجودة من غير ما يعدّل أي سطر فيها.
           • التاريخ مأخوذ من سيرفر Firestore (serverTimestamp) وبتوقيت Africa/Cairo،
             فتغيير تاريخ الجهاز أو إعادة تحميل الصفحة ما بيأثرش على الـ Streak.
           • تسجيل اليوم + منح المكافأة + سجل العملات = Firestore Transaction واحدة
             (ما يتمنحش مرتين حتى لو فتح الطالب تابين).
           • المكافآت بتحترم settings/coins.dailyMax، والزيادة بتروح Pending Rewards.
           ═══════════════════════════════════════════════════════════════════════ */
                /* ═══════════════ Supabase: الدوال الحساسة بقت على السيرفر (RPC) ═══════════════
           الدوال دي بتستبدل النسخ القديمة اللي كانت بتحسب الكوينز/الخطة من المتصفح.
           الحساب الفعلي دلوقتي جوه قاعدة البيانات، فالطالب ما يقدرش يزوّر النتيجة. */
        const _rpc = (n, a) => rpc(db, n, a);
        const _refreshMe = async () => {
            try {
                if (!currentUid) return;
                const s = await getDoc(doc(db, 'users', currentUid));
                if (!s.exists()) return;
                const d = s.data();
                if (window._userData) { const em = window._userData.email; Object.assign(window._userData, d); if (!window._userData.email) window._userData.email = em; }
                else window._userData = d;
            } catch (e) { console.warn('refresh profile failed', e); }
        };
        window._refreshMyProfile = _refreshMe;
        window._changePassword = async (current, newPass) => {
            const user = auth.currentUser;
            if (!user) throw new Error('not-logged-in');
            await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
            await updatePassword(user, newPass);
        };

        /* ── التسجيل والدخول ── */
        window._doSignUp = async (fName, lName, phone, email, pass, affiliate, referredBy) => {
            await createUserWithEmailAndPassword(auth, email, pass, {
                firstName: fName, lastName: lName, phone, affiliate: affiliate || '', referredBy: referredBy || ''
            });
            window._notifyAdminsBot('new_signup', {
                studentName: ((fName || '') + ' ' + (lName || '')).trim() || email,
                affiliate: affiliate || '', referred: !!referredBy
            });
            // Supabase بيبعت إيميل التأكيد تلقائيًا عند التسجيل
        };
        window._socialSignIn = async (providerName) => {
            const provider = providerName === 'google' ? new GoogleAuthProvider() : new FacebookAuthProvider();
            await signInWithPopup(auth, provider);   // بيحوّل الصفحة لجوجل/فيسبوك وبيرجع مسجّل دخول
        };

        /* ── مكافأة الدعوة (على السيرفر، مرة واحدة لكل حساب) ── */
        let _refDoneFor = null;
        async function _finalizeReferral() {
            if (!currentUid || _refDoneFor === currentUid) return;
            _refDoneFor = currentUid;
            try {
                let ref = ''; try { ref = localStorage.getItem('pendingReferralUid') || ''; } catch (e) {}
                const me = window._userData || {};
                if (!ref && !me.referredBy) return;
                await _rpc('claim_referral', { p_ref: me.referredBy ? null : ref });
                try { localStorage.removeItem('pendingReferralUid'); } catch (e) {}
            } catch (e) { console.warn('referral:', e); }
        }

        /* ── الخطة (PRO) ── */
        window._checkAndExpirePro = async (uid, data) => {
            try {
                _finalizeReferral();
                if (!uid || !data) return;
                if ((data.plan || 'basic') !== 'pro' || !data.proExpiresAt) return;
                const expDate = data.proExpiresAt.toDate ? data.proExpiresAt.toDate() : new Date(data.proExpiresAt);
                if (expDate - new Date() > 0) return;
                await _rpc('check_expire_pro');
                if (window._userData && uid === (window._currentUid || currentUid)) {
                    window._userData.plan = 'basic'; window._userData.proExpiresAt = null; window._userData.proStartAt = null;
                }
                if (window._currentPage === 'account' && typeof renderAccount === 'function') renderAccount();
            } catch (e) { /* هيحاول تاني في التحميل الجاي */ }
        };
        /* مكافأة تثبيت التطبيق + تفعيل الإشعارات: ٥٠ عملة مرة واحدة (app-reward.sql) */
        window._appRewardStatus = async () => { try { return await _rpc('app_reward_status'); } catch (e) { return null; } };
        window._claimAppReward = async () => { const r = await _rpc('claim_app_reward'); try { await _refreshMe(); } catch (e) {} return r; };
        window._claimFreeTrial = async () => {
            { const er = new Error('trial-used'); er.code = 'trial-used'; throw er; }   // الشهر المجاني اتلغى
            if (!currentUid) throw new Error('Not logged in');
            try { await _rpc('claim_free_trial'); }
            catch (e) { if (e.code === 'trial-used') { const er = new Error('trial-used'); er.code = 'trial-used'; throw er; } throw e; }
            await _refreshMe();
        };

        /* ── الكوينز ── */
        window._redeemCoinTier = async (tierIndex) => {
            if (!currentUid) throw new Error('Not logged in');
            const settings = await window._loadCoinSettings();
            const tier = (settings.tiers || [])[tierIndex];
            const res = await _rpc('redeem_coin_tier', { p_tier_index: tierIndex });   // أخطاء: disabled / insufficient / invalid_tier
            await _refreshMe();
            window._notifyAdminsBot('coin_redemption', {
                studentName: window._botStudentName(), coins: tier ? tier.coins : 0, months: res.months, autoApproved: !!res.autoApprove
            });
            return { autoApprove: res.autoApprove, months: res.months };
        };

        /* ── التحديات ── */
        window._submitDailyChallengeAnswer = async (question, selectedIndex) => {
            if (!currentUid) throw new Error('Not logged in');
            const r = await _rpc('submit_challenge_answer', { p_question_id: question.id, p_selected: selectedIndex });  // أخطاء: already / locked ...
            try { window._atlClaimSoon && window._atlClaimSoon(); } catch (e) {}
            if (window._userData && r.coinsAwarded > 0) {
                window._userData.coins = (window._userData.coins || 0) + r.coinsAwarded;
                window._userData.coinsEarnedTotal = (window._userData.coinsEarnedTotal || 0) + r.coinsAwarded;
            }
            const d = window._userData || {};
            window._notifyAdminsBot('challenge_answer', {
                studentName: ((d.firstName || '') + ' ' + (d.lastName || '')).trim() || 'User',
                correct: r.correct, coinsAwarded: r.coinsAwarded, challengeType: question.type || 'daily'
            });
            return { correct: r.correct, coinsAwarded: r.coinsAwarded, weeklyBonus: null, correctIndex: r.correctIndex };
        };
        window._maybeAwardWeeklyBonus = async () => null;   // الصندوق الأسبوعي هو المكافأة
        window._dcSyncClock = async function (force) {
            const st = window._dcClock = window._dcClock || { base: null, perf: 0, syncedAt: 0 };
            try {
                if (!force && st.base !== null && performance.now() - st.syncedAt < 5 * 60 * 1000) return true;
                const work = (async () => {
                    const t0 = performance.now();
                    const iso = await _rpc('server_now');
                    const t1 = performance.now();
                    st.base = new Date(iso).getTime() + (t1 - t0) / 2; st.perf = t1; st.syncedAt = t1;
                    return true;
                })();
                return await Promise.race([work, new Promise(r => setTimeout(() => r(false), 4000))]);
            } catch (e) { console.error('server clock sync failed, using device clock:', e); return false; }
        };

        /* ── عجلة الحظ ── */
        const _wheelName = () => ((window._userData?.firstName || '') + ' ' + (window._userData?.lastName || '')).trim() || window._userData?.email || 'User';
        window._spinBasicWheel = async (usingExtraSpin) => {
            if (!currentUid) throw new Error('Not logged in');
            let r;
            try { r = await _rpc('spin_basic_wheel', { p_use_extra: !!usingExtraSpin }); }
            catch (e) { if (e.code === 'no_extra') e.code = 'no-extra'; throw e; }       // disabled / cooldown / no-extra
            await _refreshMe();
            if (r.type === 'gift') window._giftSpinAllowed = true;
            window._notifyAdminsBot('wheel_spin', { studentName: _wheelName(), wheelType: 'basic', resultType: r.type });
            return { type: r.type, coinsAwarded: r.coinsAwarded };
        };
        window._spinGiftWheel = async () => {
            if (!currentUid) throw new Error('Not logged in');
            let r;
            try { r = await _rpc('spin_gift_wheel'); }
            catch (e) { if (e.code === 'no_gift') e.code = 'no-gift'; throw e; }
            window._giftSpinAllowed = false;
            if (r.type === 'discount' && r.expiresAt) r.expiresAt = new Date(r.expiresAt);
            await _refreshMe();
            if (r.type === 'discount') window._notifyAdminsBot('discount_issued', { studentName: window._botStudentName(), code: r.code, percent: r.percent, requiredMonths: r.requiredMonths });
            window._notifyAdminsBot('wheel_spin', { studentName: _wheelName(), wheelType: 'gift', resultType: r.type });
            return r;
        };

        /* ── عدّادات وتفاعلات ── */
        window._blockCopyAttempt = function (ev) {
            try { if (currentUid) _rpc('record_copy_attempt').catch(() => {}); } catch (e) {}
            return false;
        };
        window._rateBook = async (bookId, uid, value, title) => {
            await _rpc('rate_book', { p_book: bookId, p_value: value });
            window._notifyAdminsBot('book_rating', { studentName: window._botStudentName(), title: title || '', value });
        };
        window._toggleTipLike = async (tipId, liked) => {
            if (!currentUid) throw new Error('Not logged in');
            await _rpc('toggle_tip_like', { p_tip: tipId, p_liked: !!liked });
            if (window._userData) {
                const arr = window._userData.tipLikes || [];
                window._userData.tipLikes = liked ? [...new Set([...arr, tipId])] : arr.filter(x => x !== tipId);
            }
        };
        window._trackTipShare = async (tipId) => {
            if (!currentUid) return;
            await _rpc('track_tip_share', { p_tip: tipId });
            if (window._userData) { const arr = window._userData.tipShares || []; window._userData.tipShares = [...new Set([...arr, tipId])]; }
        };
        window._toggleMessageReaction = async (groupId, messageId, emoji) => {
            await _rpc('toggle_reaction', { p_msg: messageId, p_emoji: emoji, p_reactor: window._communityReactorId() });
        };
        window._ensureCommunityMembership = async (groupId) => {
            const d = window._userData || {};
            const isAdminUser = window._isAdmin === true;
            const memberName = isAdminUser ? (window._adminProfile?.displayName || 'Atlasya Team')
                : ((((d.firstName || '') + ' ' + (d.lastName || '')).trim()) || 'Member');
            const memberId = isAdminUser ? ('admin_' + (window._adminProfile?.username || 'team')) : (currentUid || 'guest');
            try {
                const memberRef = doc(db, 'community_groups', groupId, 'members', memberId);
                if ((await getDoc(memberRef)).exists()) return;
                await setDoc(memberRef, {
                    uid: isAdminUser ? null : (currentUid || null), name: memberName,
                    email: isAdminUser ? (window._adminProfile?.email || '') : (d.email || ''),
                    isAdmin: isAdminUser, joinedAt: serverTimestamp()
                });   // عدّاد الأعضاء بيتحدّث تلقائيًا من قاعدة البيانات
            } catch (e) {}
        };

        /* ── حسابات الشركات ── */
        window._companySignUp = async (data) => {
            const cred = await createUserWithEmailAndPassword(companyAuth, data.email, data.password, {
                account_type: 'company', companyName: data.companyName || '', phone: data.phone || '', whatsapp: data.whatsapp || '',
                website: data.website || '', facebook: data.facebook || '', linkedin: data.linkedin || '', instagram: data.instagram || ''
            });
            if (cred.user._pending) {
                try { await signOut(companyAuth); } catch (e) {}
                alert('تم إنشاء حساب الشركة ✅\nفعّل بريدك الإلكتروني من الرسالة اللي وصلتلك، وبعدها سجّل دخولك.');
            }
            return cred.user.uid;
        };


        (function () {
            'use strict';
            const COL = 'user_streaks';

            /*STREAK_CORE_START*/
            const core = (function () {
                const TZ = 'Africa/Cairo';
                const KEEP_DATES = 60;
                // مكافآت الـ Milestones — تُمنح مرة واحدة فقط لكل Milestone
                const MILESTONES = [
                    { days: 3,  coins: 10,  badge: null },
                    { days: 7,  coins: 30,  badge: null },
                    { days: 14, coins: 75,  badge: null },
                    { days: 30, coins: 150, badge: 'streak_30' }
                ];
                const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

                const _fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
                // YYYY-MM-DD حسب توقيت القاهرة (بيتعامل مع التوقيت الصيفي تلقائيًا)
                function cairoDateKey(ms) {
                    const p = {};
                    _fmt.formatToParts(new Date(ms)).forEach(x => { p[x.type] = x.value; });
                    return p.year + '-' + p.month + '-' + p.day;
                }
                function dayNum(key) {
                    const a = key.split('-').map(Number);
                    return Math.round(Date.UTC(a[0], a[1] - 1, a[2]) / 86400000);
                }
                function keyFromDayNum(n) { return new Date(n * 86400000).toISOString().slice(0, 10); }
                function num(v) { v = Number(v); return (isFinite(v) && v > 0) ? Math.floor(v) : 0; }
                function validKey(k) { return typeof k === 'string' && DATE_RE.test(k); }

                function normalizeState(raw) {
                    raw = raw || {};
                    return {
                        currentStreak: num(raw.currentStreak),
                        longestStreak: num(raw.longestStreak),
                        lastActiveDate: validKey(raw.lastActiveDate) ? raw.lastActiveDate : null,
                        totalActiveDays: num(raw.totalActiveDays),
                        activeDates: Array.isArray(raw.activeDates) ? raw.activeDates.filter(validKey).slice(-KEEP_DATES) : [],
                        claimedMilestones: Array.isArray(raw.claimedMilestones)
                            ? raw.claimedMilestones.map(Number).filter(n => MILESTONES.some(m => m.days === n)) : [],
                        badges: Array.isArray(raw.badges)
                            ? raw.badges.filter(b => b && b.id).map(b => ({ id: String(b.id), earnedDate: String(b.earnedDate || '') })) : [],
                        pendingRewards: Array.isArray(raw.pendingRewards)
                            ? raw.pendingRewards.filter(p => p && num(p.coins) > 0).map(p => ({
                                id: String(p.id || ('m' + num(p.milestone))),
                                milestone: num(p.milestone),
                                coins: num(p.coins),
                                createdDate: validKey(p.createdDate) ? p.createdDate : '0000-00-00'
                            })) : []
                    };
                }

                // الـ Streak اللي يُعرض فعليًا: لو فات أكثر من يوم كامل بدون نشاط يبقى 0
                function effectiveStreak(st, today) {
                    if (!st.lastActiveDate || !st.currentStreak) return 0;
                    return (dayNum(today) - dayNum(st.lastActiveDate)) <= 1 ? st.currentStreak : 0;
                }
                function isBroken(st, today) {
                    return !!st.lastActiveDate && st.currentStreak > 0 && (dayNum(today) - dayNum(st.lastActiveDate)) > 1;
                }

                // تسجيل يوم جديد (Pure — بدون أي I/O). لو اليوم اتسجّل قبل كده → no-op.
                function computeDayUpdate(raw, today) {
                    const s = normalizeState(raw);
                    const out = { state: s, isNewDay: false, streakBroken: false, newMilestones: [] };
                    if (s.lastActiveDate) {
                        const diff = dayNum(today) - dayNum(s.lastActiveDate);
                        if (diff <= 0) return out;                  // نفس اليوم (أو ساعة رجعت لورا) → مفيش تغيير
                        if (diff === 1) { s.currentStreak += 1; }
                        else { out.streakBroken = s.currentStreak > 0; s.currentStreak = 1; }   // يوم كامل فات → يبدأ من جديد
                    } else {
                        s.currentStreak = 1;
                    }
                    out.isNewDay = true;
                    s.lastActiveDate = today;
                    s.totalActiveDays += 1;
                    s.longestStreak = Math.max(s.longestStreak, s.currentStreak);
                    if (s.activeDates.indexOf(today) === -1) s.activeDates.push(today);
                    s.activeDates = s.activeDates.slice(-KEEP_DATES);
                    MILESTONES.forEach(m => {
                        if (s.currentStreak >= m.days && s.claimedMilestones.indexOf(m.days) === -1) out.newMilestones.push(m);
                    });
                    return out;
                }

                // توزيع المكافآت مع احترام الحد اليومي للعملات (cap = Infinity لو مفيش حد).
                // القديمة المؤجلة (createdDate < today) الأول، بعدين الجديدة. اللي مايتمنحش يفضل Pending.
                function settleRewards(pending, newItems, today, cap) {
                    let remaining = (cap === Infinity) ? Infinity : Math.max(0, cap);
                    const results = [], nextPending = [];
                    const take = (item, fromPending) => {
                        const give = Math.min(item.coins, remaining);
                        if (remaining !== Infinity) remaining -= give;
                        const left = item.coins - give;
                        results.push({ id: item.id, milestone: item.milestone, granted: give, left, fromPending });
                        if (left > 0) nextPending.push({ id: item.id, milestone: item.milestone, coins: left, createdDate: item.createdDate });
                    };
                    pending.forEach(p => { if (p.createdDate < today) take(p, true); else nextPending.push(p); });
                    newItems.forEach(n => take(n, false));
                    return { results, nextPending };
                }

                // 7 خلايا للأسبوع الحالي (الأحد → السبت) زي نظام التحديات الأسبوعية
                function weekCells(st, today) {
                    const t = dayNum(today);
                    const start = t - new Date(t * 86400000).getUTCDay();
                    const done = new Set(st.activeDates);
                    const cells = [];
                    for (let i = 0; i < 7; i++) {
                        const n = start + i, key = keyFromDayNum(n);
                        cells.push({ key, dow: i, isToday: n === t, status: n > t ? 'future' : (done.has(key) ? 'done' : 'empty') });
                    }
                    return cells;
                }

                function arDaysWord(n) {
                    if (n === 1) return 'يوم واحد';
                    if (n === 2) return 'يومين';
                    return n <= 10 ? (n + ' أيام') : (n + ' يومًا');
                }

                return { TZ, MILESTONES, cairoDateKey, dayNum, keyFromDayNum, normalizeState, effectiveStreak,
                         isBroken, computeDayUpdate, settleRewards, weekCells, arDaysWord };
            })();
            /*STREAK_CORE_END*/
            window._streakCore = core;

            /* ─── حالة الجلسة (في الذاكرة فقط — مش مصدر الحقيقة، مصدرها Firestore) ─── */
            let _clock = null;          // { serverMs, perfMs } — ساعة السيرفر + عدّاد متصفح لا يتأثر بتغيير تاريخ الجهاز
            let _state = null, _stateUid = null, _status = 'loading';
            let _initPromise = null, _inflight = null;

            const sleep = (ms) => new Promise(r => setTimeout(r, ms));
            const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('streak-timeout')), ms))]);
            const nowMs = () => _clock ? _clock.serverMs + (performance.now() - _clock.perfMs) : null;
            const todayKey = () => { const n = nowMs(); return n == null ? null : core.cairoDateKey(n); };
            const curUid = () => (auth.currentUser && auth.currentUser.uid) || null;
            const hasDue = (st, today) => st.pendingRewards.some(p => p.createdDate < today);

            // وقت السيرفر الحقيقي من قاعدة البيانات (لو فشل → ما بنسجّل: fail-closed)
            async function syncClock(uid, force) {
                if (!force && _clock && (performance.now() - _clock.perfMs) < 15 * 60 * 1000) return;
                const t0 = performance.now();
                const iso = await withTimeout(rpc(db, 'server_now'), 10000);
                const t1 = performance.now();
                const ms = new Date(iso).getTime();
                if (!ms) throw new Error('streak: no server time');
                _clock = { serverMs: ms + (t1 - t0) / 2, perfMs: t1 };
            }

            // الحد اليومي للعملات بيتطبق جوه الدالة على السيرفر
            async function getRemainingCap() { return Infinity; }

            // كل العملية (تسجيل اليوم + المكافآت + العملات + السجل) بتتنفذ ذرّيًا على السيرفر
            async function commit(uid, today, cap, countDay) {
                const r = await rpc(db, 'streak_commit', { p_count_day: !!countDay });
                if (!r || r.skipped) return { isNewDay: false, state: core.normalizeState({}), milestones: [], payouts: [], totalGranted: 0, wrote: false };
                return { isNewDay: !!r.isNewDay, streakBroken: !!r.streakBroken, state: core.normalizeState(r.state),
                         milestones: r.milestones || [], payouts: r.payouts || [], totalGranted: r.totalGranted || 0, wrote: !!r.wrote };
            }

            function applyResult(res) {
                _state = res.state;
                if (res.totalGranted > 0 && window._userData) {
                    window._userData.coins = (window._userData.coins || 0) + res.totalGranted;
                    window._userData.coinsEarnedTotal = (window._userData.coinsEarnedTotal || 0) + res.totalGranted;
                }
            }

            function emit(kind, extra) {
                try { window.dispatchEvent(new CustomEvent('atlasya:streak', { detail: Object.assign({ kind }, extra || {}) })); } catch (e) {}
            }

            window._streakGetView = function () {
                const today = todayKey();
                const st = _state || core.normalizeState({});
                const ready = !!_state && !!today;
                const eff = ready ? core.effectiveStreak(st, today) : 0;
                return {
                    ready, status: _status, today, state: st,
                    currentStreak: eff,
                    longestStreak: Math.max(st.longestStreak, eff),
                    totalActiveDays: st.totalActiveDays,
                    doneToday: ready && st.lastActiveDate === today,
                    week: ready ? core.weekCells(st, today) : [],
                    milestones: core.MILESTONES.map(m => ({
                        days: m.days, coins: m.coins, badge: m.badge,
                        claimed: st.claimedMilestones.indexOf(m.days) !== -1,
                        pending: st.pendingRewards.filter(p => p.milestone === m.days).reduce((s, p) => s + p.coins, 0)
                    })),
                    badges: st.badges,
                    pendingTotal: st.pendingRewards.reduce((s, p) => s + p.coins, 0)
                };
            };

            async function waitForStudent(uid) {
                for (let i = 0; i < 50; i++) {
                    if (curUid() !== uid) return false;
                    if (window._isAdmin) return false;              // جلسة أدمن → لا Streak
                    if (window._userData) return true;
                    await sleep(300);
                }
                return false;
            }

            // بيتنادى عند تسجيل دخول الطالب: يقرأ الحالة، يكسر الـ Streak لو فات يوم كامل، ويصرف المؤجل
            async function init(uid) {
                try {
                    if (!(await waitForStudent(uid))) { _status = 'off'; emit('state'); return; }
                    await syncClock(uid, true);
                    const snap = await withTimeout(getDoc(doc(db, COL, uid)), 10000);
                    if (curUid() !== uid) return;
                    _state = core.normalizeState(snap.exists() ? snap.data() : {});
                    _stateUid = uid; _status = 'ready';
                    emit('state');
                    const today = todayKey();
                    if (core.isBroken(_state, today) || hasDue(_state, today)) {
                        const cap = hasDue(_state, today) ? await getRemainingCap(uid, today) : Infinity;
                        const res = await commit(uid, today, cap, false);
                        if (res.wrote) { applyResult(res); emit('state', { payouts: res.payouts, totalGranted: res.totalGranted }); }
                    }
                } catch (e) {
                    _status = 'error';
                    console.warn('[streak] init failed — تأكد من إضافة قواعد Firestore لـ user_streaks (شوف firestore.rules.streak.txt):', e);
                    emit('state');
                }
            }

            // نقطة التسجيل الوحيدة: بتتنادى من أي نشاط حقيقي. مرة واحدة فقط في اليوم لكل مستخدم.
            window._streakRecordActivity = function (type) {
                if (_inflight) return _inflight;
                const uid = curUid();
                if (!uid || window._isAdmin || !window._userData) return Promise.resolve(null);
                _inflight = (async () => {
                    try {
                        if (_initPromise) { try { await _initPromise; } catch (e) {} }
                        if (curUid() !== uid) return null;
                        await syncClock(uid, false);
                        const today = todayKey();
                        // مسار سريع: اليوم متسجّل فعلًا ومفيش مؤجل مستحق → مفيش أي قراءة/كتابة
                        if (_state && _stateUid === uid && _state.lastActiveDate === today && !hasDue(_state, today)) return null;
                        const cap = await getRemainingCap(uid, today);
                        const res = await commit(uid, today, cap, true);
                        if (!res.wrote) { _state = res.state; _stateUid = uid; emit('state'); return res; }
                        applyResult(res); _stateUid = uid; _status = 'ready';
                        emit(res.isNewDay ? 'day' : 'state', { type, milestones: res.milestones, payouts: res.payouts, totalGranted: res.totalGranted, streak: res.state.currentStreak });
                        return res;
                    } catch (e) {
                        console.warn('[streak] record failed:', e);
                        return null;
                    } finally { _inflight = null; }
                })();
                return _inflight;
            };

            onAuthStateChanged(auth, (user) => {
                _clock = null; _state = null; _stateUid = null; _inflight = null; _initPromise = null; _status = 'loading';
                emit('reset');
                if (user && !(user._raw && user._raw.is_anonymous === true)) _initPromise = init(user.uid);   // الضيف (من لينك مسابقة) مالوش ستريك
            });

            /* ─── ربط التحدي اليومي (دالة موجودة) — بنلفّها فقط ولا نعدّل جسمها ─── */
            const _origSubmit = window._submitDailyChallengeAnswer;
            if (typeof _origSubmit === 'function') {
                window._submitDailyChallengeAnswer = async function () {
                    const r = await _origSubmit.apply(this, arguments);      // لو رمت خطأ (already/…) يفضل يترمي زي ما هو ومش بيتسجل
                    try { window._streakRecordActivity('challenge'); } catch (e) {}
                    return r;
                };
            }
        })();
    