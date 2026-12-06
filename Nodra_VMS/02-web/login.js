'use strict';

const loginForm = document.querySelector('#login-form');
const submit = loginForm.querySelector('button');
const statusText = document.querySelector('#login-status');
const password = loginForm.elements.password;
let setup = false;

async function initializeLogin() {
 const response = await fetch('/api/session');
 if (!response.ok) throw Error('بررسی وضعیت ورود انجام نشد. صفحه را دوباره بار کنید.');
 const session = await response.json();
 if (session.user) {
  location.reload();
  return;
 }
 setup = session.setup;
 if (setup) {
  document.querySelector('#login-title').textContent = 'ساخت حساب مدیر';
  document.querySelector('#login-description').textContent = 'برای راه‌اندازی نودرا، حساب مدیر را بسازید.';
  password.autocomplete = 'new-password';
  password.minLength = 12;
  submit.textContent = 'ساخت حساب و ورود';
 }
 submit.disabled = false;
 loginForm.elements.name.focus();
}

loginForm.addEventListener('submit', async event => {
 event.preventDefault();
 if (submit.disabled) return;
 submit.disabled = true;
 statusText.textContent = 'در حال بررسی…';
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
   throw Error(result.error || 'ورود انجام نشد. دوباره تلاش کنید.');
  }
  location.reload();
 } catch (error) {
  statusText.textContent = error.message;
  password.select();
  submit.disabled = false;
 }
});

initializeLogin().catch(error => { statusText.textContent = error.message; });
