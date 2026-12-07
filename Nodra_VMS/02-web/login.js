'use strict';

const loginForm = document.querySelector('#login-form');
const submit = loginForm.querySelector('button');
const statusText = document.querySelector('#login-status');
const password = loginForm.elements.password;
let setup = false;

async function initializeLogin() {
 const response = await fetch('/api/session');
 if (!response.ok) throw Error(t('بررسی وضعیت ورود انجام نشد. صفحه را دوباره بار کنید.'));
 const session = await response.json();
 if (session.user) {
  location.reload();
  return;
 }
 setup = session.setup;
 if (setup) {
  document.querySelector('#login-title').textContent = t('ساخت حساب مدیر');
  document.querySelector('#login-description').hidden = false;
  document.querySelector('#login-description').textContent = t('برای راه‌اندازی نودرا، حساب مدیر را بسازید.');
  password.autocomplete = 'new-password';
  password.minLength = 12;
  submit.textContent = t('ساخت حساب و ورود');
 }
 submit.disabled = false;
 loginForm.elements.name.focus();
}

loginForm.addEventListener('submit', async event => {
 event.preventDefault();
 if (submit.disabled) return;
 submit.disabled = true;
 statusText.textContent = t('در حال بررسی…');
 try {
  const response = await fetch(setup ? '/api/setup' : '/api/login', {
   method: 'POST',
   headers: {'Content-Type': 'application/json'},
   body: JSON.stringify(Object.fromEntries(new FormData(loginForm)))
  });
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

initializeLogin().catch(error => { statusText.textContent = t(error.message); });
