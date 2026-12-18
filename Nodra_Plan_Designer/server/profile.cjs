const sharp=require('sharp');
const {check,transaction}=require('./db.cjs');
const fonts=new Set(['vazir','tahoma','system','cairo','changa','ibm','estedad']);
const fontSizes=new Set([12,14,16,18,20,22]);
const colorThemes=new Set(['turquoise','petrol','blue','orange','purple','green']);
const allowedValues=values=>[...values].map(value=>typeof value==='number'?value:"'"+value+"'").join(',');

async function initializeProfile(){
 await transaction(async client=>{
  await client.query('SELECT pg_advisory_xact_lock(4808790)');
  await client.query(`CREATE TABLE IF NOT EXISTS user_profiles (
   user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
   first_name text NOT NULL DEFAULT '', last_name text NOT NULL DEFAULT '',
   phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '', photo bytea
  )`);
  await client.query(`ALTER TABLE user_preferences
   ADD COLUMN IF NOT EXISTS font text NOT NULL DEFAULT 'vazir',
   ADD COLUMN IF NOT EXISTS font_size smallint NOT NULL DEFAULT 16 CHECK(font_size IN (${allowedValues(fontSizes)})),
   ADD COLUMN IF NOT EXISTS color_theme text NOT NULL DEFAULT 'turquoise' CHECK(color_theme IN (${allowedValues(colorThemes)})),
   ADD COLUMN IF NOT EXISTS line_width double precision NOT NULL DEFAULT 18.7 CHECK(line_width BETWEEN 1 AND 60),
   ADD COLUMN IF NOT EXISTS line_color text NOT NULL DEFAULT '' CHECK(line_color='' OR line_color ~ '^#[0-9a-fA-F]{6}$'),
   DROP CONSTRAINT IF EXISTS user_preferences_font_check, DROP CONSTRAINT IF EXISTS user_preferences_ui_font_check`);
  const {rowCount}=await client.query("SELECT 1 FROM pg_constraint WHERE conrelid='user_preferences'::regclass AND conname='user_preferences_typeface_check'");
  if(!rowCount)await client.query(`ALTER TABLE user_preferences ADD CONSTRAINT user_preferences_typeface_check CHECK(font IN (${allowedValues(fonts)}))`);
 });
}

async function profile(client,user){
 const row=(await client.query('SELECT first_name,last_name,phone,email,photo FROM user_profiles WHERE user_id=$1',[user])).rows[0];
 if(!row)return {};
 return {...row,photo:row.photo?'data:image/jpeg;base64,'+row.photo.toString('base64'):null};
}

async function updateProfile(client,user,body){
 function text(key,max){
  check(typeof body[key]==='string'&&body[key].length<=max);
  return body[key].trim();
 }
 const first=text('first_name',80),last=text('last_name',80),phone=text('phone',40),email=text('email',254);
 check(!email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),400,'نشانی ایمیل را بررسی کنید.');
 if(phone&&(!/^\+[1-9]\d{0,2} \d{4,14}$/.test(phone)||phone.length>17)){
  const {rows:[current]}=await client.query('SELECT phone FROM user_profiles WHERE user_id=$1',[user]);
  check(phone===current?.phone,400,'شماره را با کد کشور وارد کنید.');
 }
 let photo=null;
 if(body.photo!==undefined&&body.photo!==null){
  check(typeof body.photo==='string'&&body.photo.length<=2800000,400,'اندازهٔ عکس باید حداکثر ۲ مگابایت باشد.');
  const match=body.photo.match(/^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  check(match,400,'عکس باید JPG، PNG یا WebP باشد.');
  const input=Buffer.from(match[1],'base64');
  check(input.length<=2*1024*1024,400,'اندازهٔ عکس باید حداکثر ۲ مگابایت باشد.');
  try{
   const image=sharp(input,{limitInputPixels:16000000});
   const {format}=await image.metadata();
   if(!['jpeg','png','webp'].includes(format))throw new Error();
   photo=await image.rotate().resize(192,192,{fit:'cover'}).flatten({background:'#fff'}).jpeg({quality:84}).toBuffer();
  }catch{
   check(false,400,'عکس قابل خواندن نیست. عکس دیگری انتخاب کنید.');
  }
 }
 await client.query(`INSERT INTO user_profiles(user_id,first_name,last_name,phone,email,photo) VALUES($1,$2,$3,$4,$5,$6)
  ON CONFLICT(user_id) DO UPDATE SET first_name=excluded.first_name,last_name=excluded.last_name,phone=excluded.phone,
  email=excluded.email,photo=CASE WHEN $7 THEN excluded.photo ELSE user_profiles.photo END`,
 [user,first,last,phone,email,photo,body.photo!==undefined]);
 return profile(client,user);
}

module.exports={initializeProfile,profile,updateProfile,fonts,fontSizes,colorThemes};
