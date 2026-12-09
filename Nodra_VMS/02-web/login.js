'use strict';

const loginForm = document.querySelector('#login-form');
const submit = loginForm.querySelector('button');
const statusText = document.querySelector('#login-status');
const password = loginForm.elements.password;
let setup = false;
let changePassword = false;

async function initializeLogin() {
  const response = await fetch('/api/session');
  if (!response.ok) throw Error(t('بررسی وضعیت ورود انجام نشد. صفحه را دوباره بار کنید.'));
  const session = await response.json();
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
        method: 'POST',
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
