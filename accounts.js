'use strict';

// Only the public project URL and publishable browser key belong here.
const projectUrl = 'https://ukcvwwlqoyejofkmdzis.supabase.co';
const publishableKey = 'sb_publishable_O_oVeyfhLzz3cY-q1QMPPw_qcynkVVA';

async function startAccounts() {
  const byId = id => document.getElementById(id);
  const bar = byId('accountBar');
  const dialog = byId('accountDialog');
  const message = byId('accountMessage');
  const status = byId('syncStatus');
  const account = byId('accountButton');
  const retry = byId('retrySync');
  const form = byId('accountForm');
  const password = byId('accountPassword');
  const submit = byId('authSubmit');
  const mode = byId('authMode');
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
    status.textContent = 'Saving…';
    retry.hidden = true;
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
        retry.hidden = false;
        return;
      }
      revision = data.revision;
      guestCopy.hidden = true;
      if (pending === snapshot) {
        pending = null;
        status.textContent = 'Saved to your account';
        retry.hidden = true;
      }
    } catch {
      status.textContent = 'Unsaved changes. Check your connection.';
      retry.hidden = false;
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

  function setMode(create) {
    registering = create;
    byId('accountTitle').textContent = create ? 'Create an account' : 'Sign in to save your results';
    submit.textContent = create ? 'Create account' : 'Sign in';
    mode.textContent = create ? 'Already registered? Sign in' : 'New here? Sign up';
    password.autocomplete = create ? 'new-password' : 'current-password';
    password.minLength = create ? 8 : 1;
    message.textContent = create ? 'Use at least 8 characters.' : 'Access your saved semesters on any device.';
  }
  mode.onclick = () => setMode(!registering);
  byId('closeAccount').onclick = () => dialog.close();
  dialog.onclose = () => form.reset();
  account.onclick = () => {
    if (user) {
      byId('accountTitle').textContent = 'Your account';
      message.textContent = user.email;
    } else setMode(false);
    dialog.showModal();
  };
  form.onsubmit = async event => {
    event.preventDefault();
    if (user || submit.disabled) return;
    submit.disabled = mode.disabled = true;
    const details = { email: byId('accountEmail').value.trim(), password: password.value };
    try {
      const { data, error } = registering
        ? await client.auth.signUp({ ...details, options: { emailRedirectTo: location.origin + '/' } })
        : await client.auth.signInWithPassword(details);
      if (error) throw error;
      if (data.session) return location.reload();
      setMode(false);
      password.value = '';
      message.textContent = 'Check your email to confirm your account, then sign in.';
    } catch (error) {
      message.textContent = error.message || 'Sign-in failed. Please retry.';
    } finally {
      submit.disabled = mode.disabled = false;
    }
  };
  byId('signOut').onclick = async () => {
    await flush();
    if (pending) {
      message.textContent = 'Your changes are still unsaved. Close this panel and check the save status.';
      return;
    }
    signingOut = true;
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) {
      signingOut = false;
      message.textContent = 'Sign-out failed. Please retry.';
    } else location.reload();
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
      message.textContent = 'Could not read guest results.';
    }
  };

  bar.hidden = false;
  shell.inert = true;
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
      auth: { storage: sessionStorage, flowType: 'pkce' }
    });
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    user = data.session?.user;
    if (!user) {
      status.textContent = 'Guest · Saved on this device';
      return;
    }
    client.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_OUT' && !signingOut) location.reload();
    });
    account.textContent = 'My account';
    byId('credentials').hidden = true;
    byId('accountActions').hidden = false;
    const result = await client.from('gpa_records').select('record,revision')
      .eq('user_id', user.id).maybeSingle();
    if (result.error) throw result.error;
    if (result.data) {
      restoreRecord(result.data.record);
      revision = result.data.revision;
    } else {
      resetStateToDefaults();
      guestCopy.hidden = !localStorage.getItem(STORAGE_KEY);
    }
    redraw();
    window.saveAccountRecord = queueSave;
    status.textContent = revision ? 'Saved to your account' : 'Signed in · Auto-save on';
    if (!guestCopy.hidden) queueMicrotask(() => account.click());
  } catch {
    status.textContent = 'Cloud unavailable · Guest mode';
    retry.hidden = false;
    account.hidden = !user;
    loadStateFromStorage();
    redraw();
  } finally {
    shell.inert = false;
  }
}

if (projectUrl && publishableKey) document.addEventListener('DOMContentLoaded', startAccounts);
