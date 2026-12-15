'use strict';

// Only the public project URL and publishable browser key belong here.
const projectUrl = 'https://ukcvwwlqoyejofkmdzis.supabase.co';
const publishableKey = 'sb_publishable_O_oVeyfhLzz3cY-q1QMPPw_qcynkVVA';

async function startAccounts() {
  const byId = id => document.getElementById(id);
  const welcome = byId('welcome');
  const issue = byId('syncIssue');
  const dialog = byId('importDialog');
  const message = byId('accountMessage');
  const status = byId('syncStatus');
  const logout = byId('signOut');
  const guest = byId('guestEntry');
  const guestSessionKey = 'pu:guest-session';
  const retry = byId('retrySync');
  const form = byId('accountForm');
  const password = byId('accountPassword');
  const submit = byId('authSubmit');
  const login = byId('loginMode');
  const signup = byId('signupMode');
  const guestCopy = byId('importGuest');
  const shell = document.querySelector('.app-shell');
  let client;
  let user;
  let revision = null;
  let pending = null;
  let writing = false;
  let conflict = false;
  let timer;
  let registering = false;
  let signingOut = false;

  function redraw() {
    targetFieldsTouched = false;
    document.querySelectorAll('#viewQuick input').forEach(input => input.value = input.defaultValue);
    byId('qcResultBox').hidden = true;
    byId('targetResultCard').hidden = true;
    byId('printTranscript').replaceChildren();
    renderActiveSemesterSubjects();
    updateAllCalculations();
  }

  function queueSave(record) {
    pending = structuredClone(record);
    if (conflict) return;
    issue.hidden = true;
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  }

  async function flush() {
    if (writing || !pending || conflict) return;
    writing = true;
    const snapshot = pending;
    const next = { record: snapshot, revision: crypto.randomUUID() };
    try {
      const table = client.from('gpa_records');
      const query = revision
        ? table.update(next).eq('user_id', user.id).eq('revision', revision)
        : table.insert({ ...next, user_id: user.id });
      const { data, error } = await query.select('revision').maybeSingle();
      if (error && error.code !== '23505') throw error;
      if (!data) {
        conflict = true;
        status.textContent = 'Another save exists. Copy your edits before reloading.';
        retry.textContent = 'Reload saved results';
        issue.hidden = false;
        return;
      }
      revision = data.revision;
      if (pending === snapshot) {
        pending = null;
        issue.hidden = true;
      }
    } catch {
      status.textContent = 'Unsaved changes. Check your connection.';
      issue.hidden = false;
    } finally {
      writing = false;
      if (pending && pending !== snapshot && !conflict) flush();
    }
  }

  retry.onclick = () => {
    if (conflict || !window.saveAccountRecord) location.reload();
    else flush();
  };
  window.addEventListener('beforeunload', event => {
    if (!pending) return;
    event.preventDefault();
    event.returnValue = true;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) flush();
  });
  window.addEventListener('online', flush);

  const feedback = byId('authFeedback');
  const resend = byId('resendEmail');
  const email = byId('accountEmail');
  const redirect = { emailRedirectTo: location.origin + '/' };
  const toggle = byId('togglePassword');
  function showFeedback(text, notice = false) {
    feedback.textContent = text;
    feedback.classList.toggle('notice', notice);
    feedback.hidden = !text;
    resend.hidden = true;
  }
  function revealPassword(visible) {
    password.type = visible ? 'text' : 'password';
    toggle.textContent = visible ? 'Hide' : 'Show';
    toggle.setAttribute('aria-label', toggle.textContent + ' password');
  }
  toggle.onclick = () => revealPassword(password.type === 'password');
  form.oninput = () => showFeedback('');
  resend.onclick = async () => {
    if (!email.reportValidity()) return;
    const address = email.value.trim();
    resend.disabled = true;
    try {
      const { error } = await client.auth.resend({ type: 'signup', email: address, options: redirect });
      if (address !== email.value.trim() || resend.hidden) return;
      if (error) throw error;
      showFeedback('Check your inbox and spam folder for a new confirmation link. Then log in here.', true);
    } catch {
      showFeedback('Could not send a confirmation link. Please wait a few minutes and try again.');
      resend.hidden = false;
    } finally {
      resend.disabled = false;
    }
  };
  function setMode(create) {
    showFeedback('');
    revealPassword(false);
    registering = create;
    guest.hidden = byId('guestHint').hidden = create;
    login.setAttribute('aria-pressed', String(!create));
    signup.setAttribute('aria-pressed', String(create));
    byId('accountTitle').textContent = create ? 'Create your account' : 'Welcome back';
    submit.textContent = create ? 'Create account' : 'Log in';
    password.autocomplete = create ? 'new-password' : 'current-password';
    password.minLength = create ? 8 : 1;
    password.placeholder = create ? 'At least 8 characters' : 'Enter your password';
    message.textContent = create ? 'Save your semesters and access them on any device.' : 'Log in to access your saved results.';
  }
  function openCalculator() {
    welcome.hidden = true;
    shell.hidden = false;
    logout.hidden = !user;
    if (location.hash === '#marks-to-grade') {
      const lookup = byId('marks-to-grade');
      lookup.querySelector('a').parentElement.hidden = true;
      byId('viewCalculator').prepend(lookup);
      lookup.scrollIntoView({ block: 'center' });
    } else {
      window.scrollTo(0, 0);
    }
    updateTopbarScrollState();
  }
  async function enterAccount(session, localOnly) {
    user = session.user;
    form.reset();
    revealPassword(false);
    submit.textContent = 'Loading your results…';
    try {
      client.auth.onAuthStateChange((event, current) => {
        if (event === 'SIGNED_OUT' || (current && current.user.id !== user.id)) {
          shell.hidden = true;
          window.saveAccountRecord = null;
          sessionStorage.removeItem(guestSessionKey);
          if (!signingOut) location.reload();
        }
      });
      if (localOnly) {
        sessionStorage.setItem(guestSessionKey, user.id);
        const key = STORAGE_KEY + ':guest:' + user.id;
        const saved = localStorage.getItem(key);
        if (saved) restoreRecord(JSON.parse(saved));
        else resetStateToDefaults();
        redraw();
        window.saveAccountRecord = record => {
          try {
            localStorage.setItem(key, JSON.stringify(record));
          } catch {
            showToast('Guest results could not be saved. Check browser storage.');
          }
        };
        form.hidden = true;
        openCalculator();
        showToast('Guest mode · Results stay on this device');
        return;
      }
      sessionStorage.removeItem(guestSessionKey);
      const result = await client.from('gpa_records').select('record,revision')
        .eq('user_id', user.id).maybeSingle();
      if (result.error) throw result.error;
      if (result.data) {
        restoreRecord(result.data.record);
        revision = result.data.revision;
      } else {
        resetStateToDefaults();
      }
      redraw();
      window.saveAccountRecord = queueSave;
      form.hidden = true;
      openCalculator();
      if (!revision && appHasGuestResults()) dialog.showModal();
    } catch {
      form.hidden = true;
      byId('loadProblem').hidden = false;
    }
  }

  login.onclick = () => setMode(false);
  signup.onclick = () => setMode(true);
  byId('skipImport').onclick = () => dialog.close();
  byId('reloadAccount').onclick = () => location.reload();
  form.onsubmit = async event => {
    event.preventDefault();
    if (user || submit.disabled) return;
    const localOnly = !registering && event.submitter === guest;
    submit.disabled = login.disabled = signup.disabled = guest.disabled = true;
    showFeedback('');
    if (localOnly) guest.textContent = 'Logging in…';
    else submit.textContent = registering ? 'Creating account…' : 'Logging in…';
    const details = { email: email.value.trim(), password: password.value };
    try {
      const { data, error } = registering
        ? await client.auth.signUp({ ...details, options: redirect })
        : await client.auth.signInWithPassword(details);
      if (error) throw error;
      if (data.session?.user?.id) return await enterAccount(data.session, localOnly);
      if (!registering) throw new Error('Login did not complete. Please try again.');
      setMode(false);
      password.value = '';
      showFeedback('Check your inbox and spam folder for a confirmation link. After confirming, log in here. If you already have an account, log in now.', true);
      resend.hidden = false;
    } catch (error) {
      const messages = {
        invalid_credentials: 'Email or password is incorrect. Check both or choose Sign up to create an account.',
        email_not_confirmed: 'Confirm your email before logging in. Check your inbox and spam folder.',
        user_already_exists: 'This email is registered. Choose Log in to continue.',
        email_address_not_authorized: 'Email delivery is unavailable for this address. Please try again later.',
        over_email_send_rate_limit: 'Email limit reached. Please wait before requesting another confirmation.',
        over_request_rate_limit: 'Too many attempts. Please wait a few minutes and try again.',
        weak_password: 'Choose a stronger password with at least 8 characters.'
      };
      showFeedback(messages[error.code] || (error.status ? error.message : 'Unable to connect. Check your internet connection and try again.'));
      resend.hidden = error.code !== 'email_not_confirmed';
    } finally {
      guest.textContent = 'Log in for guest mode';
      submit.textContent = registering ? 'Create account' : 'Log in';
      submit.disabled = login.disabled = signup.disabled = guest.disabled = false;
    }
  };
  logout.onclick = byId('leaveAccount').onclick = async () => {
    if (writing) return showToast('Finishing your save. Try Logout again in a moment.');
    await flush();
    if (pending) {
      showToast('Changes are unsaved. Please retry the save before logging out.');
      return;
    }
    signingOut = true;
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) {
      signingOut = false;
      showToast('Logout failed. Please try again.');
    } else {
      sessionStorage.removeItem(guestSessionKey);
      location.reload();
    }
  };
  guestCopy.onclick = () => {
    if (revision || pending) return;
    try {
      restoreRecord(JSON.parse(localStorage.getItem(STORAGE_KEY)));
      redraw();
      saveStateToStorage();
      guestCopy.hidden = true;
      dialog.close();
      showToast('Copied. Guest results also remain on this device.');
    } catch {
      dialog.close();
      showToast('Could not read guest results.');
    }
  };


  try {
    const sdk = document.createElement('script');
    sdk.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js';
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(reject, 8000);
      sdk.onload = () => { clearTimeout(timeout); resolve(); };
      sdk.onerror = () => { clearTimeout(timeout); reject(); };
      document.head.append(sdk);
    });
    client = window.supabase.createClient(projectUrl, publishableKey, {
      global: { fetch: (url, options = {}) => {
        if (!AbortSignal.timeout || !AbortSignal.any) return fetch(url, options);
        const timeout = AbortSignal.timeout(20000);
        const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
        return fetch(url, { ...options, signal });
      } },
      auth: { storage: sessionStorage, flowType: 'pkce' }
    });
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    if (data.session) {
      const verified = await client.auth.getUser();
      if (verified.error || !verified.data.user || verified.data.user.id !== data.session.user.id) {
        showFeedback('Your session could not be verified. Log in again.');
        submit.disabled = guest.disabled = false;
        return;
      }
      await enterAccount(data.session, sessionStorage.getItem(guestSessionKey) === verified.data.user.id);
    } else {
      sessionStorage.removeItem(guestSessionKey);
      submit.disabled = guest.disabled = false;
    }
  } catch {
    if (user) {
      byId('loadProblem').hidden = false;
    } else {
      login.disabled = signup.disabled = true;
      submit.disabled = guest.disabled = true;
      message.textContent = 'Login is unavailable. Check your connection and refresh to retry.';
    }
  }
}

function appHasGuestResults() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY))?.semesters.some(semester =>
      semester.courses.some(course => course.code || course.rawMarks || course.mode === 'grade'));
  } catch {
    return false;
  }
}

if (projectUrl && publishableKey) document.addEventListener('DOMContentLoaded', startAccounts);
