const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
(async()=>{
  const [origin,python] = process.argv.slice(2);
  const browser = await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--disable-background-networking']});
  try {
    const context = await browser.newContext({acceptDownloads:true,permissions:['clipboard-read','clipboard-write']});
    const external = [];
    await context.route('**/*',route=>{
      const url = new URL(route.request().url());
      if (url.protocol.startsWith('http') && url.origin !== origin) {
        external.push(url.hostname);
        return route.abort();
      }
      return route.continue();
    });
    const page = await context.newPage();
    const pass = crypto.randomBytes(24).toString('hex');
    await page.goto(origin);
    await page.locator('[name=name]').fill('browser-admin');
    await page.locator('[name=password]').fill(pass);
    await page.locator('#login-form button').click();
    const key = await page.locator('#mfa-step code').innerText();
    await page.reload();
    assert.equal(await page.locator('#mfa-step code').innerText(),key);
    await page.locator('#mfa-step img').evaluate(img=>img.decode());
    const otp = execFileSync(python,['-c','import pyotp,sys;print(pyotp.TOTP(sys.stdin.read()).now())'],{input:key}).toString().trim();
    await page.locator('#mfa-step input').fill(otp);
    await page.locator('#mfa-step input').press('Enter');
    await page.waitForFunction(()=>document.querySelectorAll('#mfa-step code').length===10);
    const codes = await page.locator('#mfa-step code').allTextContents();
    await page.getByRole('button',{name:/کپی همه|Copy all/}).click();
    assert.ok((await page.evaluate(()=>navigator.clipboard.readText())).replace(/\r\n/g,'\n') === codes.join('\n'), 'Clipboard contents differ');
    const download=page.waitForEvent('download');
    await page.getByRole('button',{name:/دانلود|Download/}).click();
    assert.equal((await download).suggestedFilename(),'nodra-recovery-codes.txt');
    await page.getByRole('button',{name:/کدها را ذخیره کردم|I saved/}).click();
    await page.locator('#dashboard').waitFor();
    await page.goto(origin+'/#mfa-admin');
    await page.locator('.mfa-users').getByText('browser-admin').waitFor();
    await context.clearCookies();
    await page.goto(origin);
    await page.locator('[name=name]').fill('browser-admin');
    await page.locator('[name=password]').fill(pass);
    await page.locator('#login-form button').click();
    await page.getByRole('button',{name:/کد بازیابی|Recovery code/}).click();
    await page.locator('#mfa-step input').fill(codes[0]);
    await page.locator('#mfa-step input').press('Enter');
    await page.locator('#dashboard').waitFor();
    assert.deepEqual(external,[]);
    console.log('PASS browser enrollment, local QR, manual key, refresh, copy, download, acknowledgment, admin view, and recovery sign-in with external browser requests blocked');
  } finally {await browser.close();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
