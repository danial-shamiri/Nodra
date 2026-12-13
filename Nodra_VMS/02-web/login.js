'use strict';

const loginForm = document.querySelector('#login-form');
const submit = loginForm.querySelector('button');
const statusText = document.querySelector('#login-status');
const password = loginForm.elements.password;
let setup = false;
let changePassword = false;

async function initializeLogin() {
  const response = await fetch('/api/session',{signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error(t('بررسی وضعیت ورود انجام نشد. صفحه را دوباره بار کنید.'));
  const session = await response.json();
  if (session.phase && session.phase !== 'password') return showMfa(await mfaRequest('status'));
  changePassword = session.must_change_password;
  if (session.user && !changePassword) {
    location.reload();
    return;
  }
  setup = session.setup;
  if (changePassword) {
    const username = loginForm.elements.name;
    username.disabled = true;
    username.closest('label').hidden = true;
    document.querySelector('#login-title').textContent = t('تغییر رمز اولیه');
    document.querySelector('#login-description').hidden = false;
    document.querySelector('#login-description').textContent = t('پیش از ورود، رمز جدیدی انتخاب کنید.');
    password.autocomplete = 'new-password';
    password.minLength = 12;
    const label = document.createElement('label');
    label.textContent = t('تکرار رمز جدید');
    const confirmation = document.createElement('input');
    confirmation.type = 'password';
    confirmation.name = 'confirmation';
    confirmation.autocomplete = 'new-password';
    confirmation.required = true;
    label.append(confirmation);
    statusText.before(label);
    submit.textContent = t('ذخیرهٔ رمز و ورود');
  } else if (setup) {
    document.querySelector('#login-title').textContent = t('ساخت حساب مدیر');
    document.querySelector('#login-description').hidden = false;
    document.querySelector('#login-description').textContent = t(
      'برای راه‌اندازی نودرا، حساب مدیر را بسازید.',
    );
    password.autocomplete = 'new-password';
    password.minLength = 12;
    submit.textContent = t('ساخت حساب و ورود');
  }
  submit.disabled = false;
  (changePassword ? password : loginForm.elements.name).focus();
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (submit.disabled) return;
  if (changePassword && password.value !== loginForm.elements.confirmation.value) {
    statusText.textContent = t('رمز جدید و تکرار آن یکسان نیستند.');
    return;
  }
  submit.disabled = true;
  statusText.textContent = t('در حال بررسی…');
  try {
    const response = await fetch(
      changePassword ? '/api/password' : setup ? '/api/setup' : '/api/login',
      {
        method: 'POST', signal: AbortSignal.timeout(10000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.fromEntries(new FormData(loginForm))),
      },
    );
    const result = await response.json();
    if (!response.ok) {
      if (setup && response.status === 409) {
        location.reload();
        return;
      }
      throw Error(t(result.error || 'ورود انجام نشد. دوباره تلاش کنید.'));
    }
    location.reload();
  } catch (error) {
    statusText.textContent = t(error.message);
    password.select();
    submit.disabled = false;
  }
});

initializeLogin().catch((error) => {
  statusText.textContent = t(error.message);
});

async function mfaRequest(action, data) {
  const response = await fetch('/api/mfa/' + action, {
    method: data ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(10000),
    headers: data ? {'Content-Type':'application/json'} : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Authentication failed');
  return result;
}

async function showMfa(info, codes) {
  loginForm.hidden = true;
  loginForm.style.display = 'none';
  let section = document.querySelector('#mfa-step');
  if (!section) {
    section = document.createElement('section');
    section.id = 'mfa-step';
    loginForm.after(section);
  }
  section.replaceChildren();
  const en = document.documentElement.lang === 'en';
  const label = (fa, english) => en ? english : fa;
  const element = (tag, text, parent = section) => {
    const node = document.createElement(tag);
    node.textContent = text || '';
    parent.append(node);
    return node;
  };
  document.querySelector('#login-title').textContent = info.phase === 'codes'
    ? label('کدهای بازیابی','Recovery codes') : 'Google Authenticator';
  const message = element('p');
  message.setAttribute('role','status');
  let busy = false;
  function button(text, handler, parent = section) {
    const b = element('button', text, parent);
    b.className = 'secondary';
    b.type = 'button';
    b.onclick = async () => {
      if (busy) return;
      busy = b.disabled = true;
      try { await handler(); } catch (error) { message.textContent = error.message; }
      finally { busy = b.disabled = false; }
    };
    return b;
  }
  if (info.phase === 'codes') {
    if (codes) {
      element('p',label('این ده کد یک‌بارمصرف را در جای امن نگه دارید.','Keep these ten single-use codes in a safe place.'));
      for (const code of codes) {
        const row = element('div');
        element('code',code,row);
        button(label('کپی','Copy'),()=>navigator.clipboard.writeText(code),row);
      }
      button(label('کپی همه','Copy all'),()=>navigator.clipboard.writeText(codes.join('\n')));
      button(label('دانلود','Download'),()=>{
        const a = element('a');
        a.href = URL.createObjectURL(new Blob([codes.join('\n')],{type:'text/plain'}));
        a.download = 'nodra-recovery-codes.txt';
        a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),1000);
        a.remove();
      });
      button(label('کدها را ذخیره کردم','I saved the codes'),async()=>{
        await mfaRequest('acknowledge',{stored:true});
        location.replace('/');
      });
    } else button(label('صدور کدهای جایگزین','Generate replacement codes'), async()=>{
      const result = await mfaRequest('regenerate',{});
      await showMfa(info,result.codes);
    });
  } else {
    if (info.phase === 'enroll') {
      element('p',label('در Authenticator علامت + را بزنید و تصویر را اسکن کنید یا کلید زیر را با حالت زمان‌محور وارد کنید.','In Authenticator tap + and scan the QR code or enter the key as time based.'));
      const img = element('img');
      img.alt = 'Authenticator QR';
      img.width = img.height = 200;
      img.src = info.qr;
      element('code',info.key);
    }
    const field = element('label',label('کد شش رقمی','Six-digit code'));
    const input = element('input',null,field);
    input.inputMode = 'numeric';
    input.autocomplete = 'one-time-code';
    input.dir = 'ltr';
    input.maxLength = 6;
    let recovery = false;
    const verify = button(label('تأیید','Verify'), async()=>{
      const result = await mfaRequest(recovery?'recovery':'otp',{code:input.value.trim()});
      input.value = '';
      if (result.codes) await showMfa({phase:'codes',expires:result.expires},result.codes);
      else location.replace('/');
    });
    input.onkeydown = e=>{ if(e.key==='Enter') verify.click(); };
    if (info.phase === 'verify') button(label('کد بازیابی / Authenticator','Recovery code / Authenticator'),()=>{
      recovery = !recovery;
      input.value = '';
      input.maxLength = recovery ? 20 : 6;
      input.inputMode = recovery ? 'text' : 'numeric';
      field.firstChild.textContent = recovery ? label('کد بازیابی','Recovery code') : label('کد شش رقمی','Six-digit code');
      input.focus();
    });
    input.focus();
  }
  const clock = element('p');
  const tick = () => {
    if (!clock.isConnected) return;
    const seconds = Math.max(0,info.expires-Math.floor(Date.now()/1000));
    clock.textContent = label('زمان باقی‌مانده ','Seconds remaining ') + seconds;
    if (seconds) setTimeout(tick,1000);
    else {
      section.replaceChildren();
      element('p',label('زمان ورود تمام شد.','Sign-in expired.'));
      button(label('ورود مجدد','Sign in again'),()=>location.replace('/'));
    }
  };
  tick();
  button(label('انصراف','Cancel'),async()=>{ await mfaRequest('cancel',{}); location.replace('/'); });
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
