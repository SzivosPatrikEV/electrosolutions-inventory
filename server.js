require("dotenv").config();
const express = require("express");
const path = require("path");
const mysql = require("mysql2/promise");
const crypto = require("crypto");

const app = express();
app.use(express.json({limit:"1mb"}));
app.use(express.static(path.join(__dirname,"public")));
const categories = ["Áramtechnika","Motorok","Audio – új","Fénytechnika – új","LED-falak","Gépjárművek","Gépjármű-alkatrészek","Egyéb eszközök","Hidak"];
const pool = mysql.createPool({
  host:process.env.DB_HOST||"127.0.0.1", port:Number(process.env.DB_PORT||8889),
  user:process.env.DB_USER||"root", password:process.env.DB_PASSWORD??"root",
  database:process.env.DB_NAME||"electrosolutions_inventory", waitForConnections:true,
  connectionLimit:10, charset:"utf8mb4"
});
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const cookie = (res,token) => res.cookie("es_session",token,{httpOnly:true,sameSite:"lax",secure:process.env.COOKIE_SECURE==="true",path:"/",maxAge:Number(process.env.SESSION_DAYS||7)*86400000});
function hashPassword(password){
  const salt=crypto.randomBytes(16).toString("hex");
  const hash=crypto.scryptSync(password,salt,64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}
function verifyPassword(password,stored){
  const [kind,salt,hash]=String(stored||"").split(":");
  if(kind!=="scrypt"||!salt||!hash)return false;
  const actual=crypto.scryptSync(password,salt,64);
  const expected=Buffer.from(hash,"hex");
  return actual.length===expected.length && crypto.timingSafeEqual(actual,expected);
}
async function auth(req,res,next){
  try{
    const token=(req.headers.authorization||"").replace(/^Bearer\s+/i,"") || req.cookies?.es_session;
    if(!token)return res.status(401).json({error:"Jelentkezz be."});
    const [rows]=await pool.execute(
      `SELECT u.id,u.user_code,u.full_name,u.role,u.active FROM app_sessions s
       JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>NOW()`,
      [sha(token)]);
    if(!rows.length||!rows[0].active)return res.status(401).json({error:"A munkamenet lejárt. Jelentkezz be újra."});
    req.user=rows[0]; next();
  }catch(e){console.error(e);res.status(500).json({error:"Hitelesítési hiba."});}
}
function admin(req,res,next){if(req.user.role!=="admin")return res.status(403).json({error:"Ehhez admin jogosultság szükséges."});next();}
app.use((req,res,next)=>{
  const raw=req.headers.cookie||"";
  const m=raw.match(/(?:^|;\s*)es_session=([^;]+)/);
  req.cookies={es_session:m?decodeURIComponent(m[1]):null};next();
});
app.get("/api/health",async(_req,res)=>{try{await pool.query("SELECT 1");res.json({ok:true});}catch{res.status(503).json({ok:false,error:"Nincs MySQL-kapcsolat."});}});
app.get("/api/setup/status",async(_req,res)=>{try{const [r]=await pool.query("SELECT COUNT(*) n FROM users");res.json({needsSetup:r[0].n===0});}catch(e){console.error(e);res.status(500).json({error:"Adatbázis-hiba. Futtasd a database-upgrade.sql fájlt."});}});
app.post("/api/setup",async(req,res)=>{
  const {user_code,full_name,password}=req.body||{};
  if(!user_code?.trim()||!full_name?.trim()||!password||password.length<10)return res.status(400).json({error:"Az első adminhoz ID, név és legalább 10 karakteres jelszó szükséges."});
  const c=await pool.getConnection();
  try{
    await c.beginTransaction();const [r]=await c.query("SELECT COUNT(*) n FROM users");
    if(r[0].n!==0){await c.rollback();return res.status(409).json({error:"Az adminfiók már létrejött."});}
    const [ins]=await c.execute("INSERT INTO users(user_code,full_name,password_hash,role) VALUES(?,?,?,'admin')",[user_code.trim(),full_name.trim(),hashPassword(password)]);
    const token=crypto.randomBytes(32).toString("hex");
    await c.execute("INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES(?,?,DATE_ADD(NOW(),INTERVAL ? DAY))",[sha(token),ins.insertId,Number(process.env.SESSION_DAYS||7)]);
    await c.commit();cookie(res,token);res.status(201).json({user:{user_code:user_code.trim(),full_name:full_name.trim(),role:"admin"}});
  }catch(e){await c.rollback();if(e.code==="ER_DUP_ENTRY")return res.status(409).json({error:"Ez a felhasználói ID már foglalt."});console.error(e);res.status(500).json({error:"Nem sikerült létrehozni az admint."});}finally{c.release();}
});
app.post("/api/login",async(req,res)=>{
  const {user_code,password}=req.body||{};
  try{
    const [r]=await pool.execute("SELECT * FROM users WHERE user_code=? AND active=1",[String(user_code||"").trim()]);
    if(!r.length||!verifyPassword(String(password||""),r[0].password_hash))return res.status(401).json({error:"Hibás felhasználói ID vagy jelszó."});
    const token=crypto.randomBytes(32).toString("hex");
    await pool.execute("INSERT INTO app_sessions(token_hash,user_id,expires_at) VALUES(?,?,DATE_ADD(NOW(),INTERVAL ? DAY))",[sha(token),r[0].id,Number(process.env.SESSION_DAYS||7)]);
    cookie(res,token);res.json({user:{user_code:r[0].user_code,full_name:r[0].full_name,role:r[0].role}});
  }catch(e){console.error(e);res.status(500).json({error:"Nem sikerült belépni."});}
});
app.post("/api/logout",auth,async(req,res)=>{const token=req.cookies.es_session;if(token)await pool.execute("DELETE FROM app_sessions WHERE token_hash=?",[sha(token)]);res.clearCookie("es_session",{path:"/"});res.json({ok:true});});
app.get("/api/me",auth,(req,res)=>res.json({user:req.user}));
app.get("/api/users",auth,admin,async(_req,res)=>{const [r]=await pool.query("SELECT id,user_code,full_name,role,active,created_at FROM users ORDER BY user_code");res.json(r);});
app.post("/api/users",auth,admin,async(req,res)=>{
  const {user_code,full_name,password,role="worker"}=req.body||{};
  if(!user_code?.trim()||!full_name?.trim()||!password||password.length<10||!["admin","worker"].includes(role))return res.status(400).json({error:"ID, név, legalább 10 karakteres jelszó és érvényes szerepkör szükséges."});
  try{const [r]=await pool.execute("INSERT INTO users(user_code,full_name,password_hash,role) VALUES(?,?,?,?)",[user_code.trim(),full_name.trim(),hashPassword(password),role]);res.status(201).json({id:r.insertId,user_code,full_name,role});}
  catch(e){if(e.code==="ER_DUP_ENTRY")return res.status(409).json({error:"Ez a felhasználói ID már foglalt."});console.error(e);res.status(500).json({error:"Nem sikerült létrehozni a felhasználót."});}
});
app.get("/api/categories",auth,(_req,res)=>res.json(categories));
app.get("/api/products",auth,async(req,res)=>{
 try{const {search="",category=""}=req.query;let sql="SELECT id,name,category,quantity,unit,location,barcode FROM products WHERE 1=1";const p=[];
 if(category){sql+=" AND category=?";p.push(category);}if(search.trim()){sql+=" AND (name LIKE ? OR location LIKE ? OR barcode LIKE ?)";const t=`%${search.trim()}%`;p.push(t,t,t);}
 sql+=" ORDER BY category,name";const [r]=await pool.execute(sql,p);res.json(r);
 }catch(e){console.error(e);res.status(500).json({error:"Nem sikerült lekérni a termékeket."});}
});
app.post("/api/products",auth,async(req,res)=>{
 try{const {name,category,quantity,unit,location,barcode}=req.body;if(!name?.trim()||!categories.includes(category)||!Number.isInteger(Number(quantity))||Number(quantity)<0||!["db","doboz"].includes(unit)||!location?.trim())return res.status(400).json({error:"Ellenőrizd a kötelező mezőket."});
 const [r]=await pool.execute("INSERT INTO products(name,category,quantity,unit,location,barcode) VALUES(?,?,?,?,?,?)",[name.trim(),category,Number(quantity),unit,location.trim(),barcode?.trim()||null]);res.status(201).json({id:r.insertId});}
 catch(e){if(e.code==="ER_DUP_ENTRY")return res.status(409).json({error:"Ez a vonalkód már szerepel."});console.error(e);res.status(500).json({error:"Nem sikerült menteni."});}
});
app.put("/api/products/:id",auth,async(req,res)=>{
 try{const {name,category,quantity,unit,location,barcode}=req.body;if(!name?.trim()||!categories.includes(category)||!Number.isInteger(Number(quantity))||Number(quantity)<0||!["db","doboz"].includes(unit)||!location?.trim())return res.status(400).json({error:"Ellenőrizd a kötelező mezőket."});
 const [r]=await pool.execute("UPDATE products SET name=?,category=?,quantity=?,unit=?,location=?,barcode=? WHERE id=?",[name.trim(),category,Number(quantity),unit,location.trim(),barcode?.trim()||null,req.params.id]);if(!r.affectedRows)return res.status(404).json({error:"A termék nem található."});res.json({ok:true});}
 catch(e){if(e.code==="ER_DUP_ENTRY")return res.status(409).json({error:"Ez a vonalkód már szerepel."});console.error(e);res.status(500).json({error:"Nem sikerült módosítani."});}
});
app.delete("/api/products/:id",auth,admin,async(req,res)=>{try{const [r]=await pool.execute("DELETE FROM products WHERE id=?",[req.params.id]);if(!r.affectedRows)return res.status(404).json({error:"A termék nem található."});res.json({ok:true});}catch(e){res.status(409).json({error:"A termék már szerepelhet kiadási naplóban; inkább ne töröld."});}});
app.get("/api/events",auth,async(_req,res)=>{const [r]=await pool.query(`SELECT e.*,u.user_code created_by_code FROM events e JOIN users u ON u.id=e.created_by ORDER BY e.created_at DESC`);res.json(r);});
app.post("/api/events",auth,admin,async(req,res)=>{
 const {name,location,starts_on,ends_on,requirements=[]}=req.body||{};
 if(!name?.trim())return res.status(400).json({error:"Az esemény neve kötelező."});
 if(!Array.isArray(requirements)||requirements.length===0)return res.status(400).json({error:"Adj meg legalább egy szükséges terméket és mennyiséget."});
 const clean=requirements.map(x=>({product_id:Number(x.product_id),quantity:Number(x.quantity)}));
 if(clean.some(x=>!Number.isInteger(x.product_id)||x.product_id<1||!Number.isInteger(x.quantity)||x.quantity<1)||new Set(clean.map(x=>x.product_id)).size!==clean.length)return res.status(400).json({error:"A termékek legyenek egyediek, a mennyiség pedig legalább 1 egész szám."});
 const c=await pool.getConnection();try{await c.beginTransaction();
  const [ins]=await c.execute("INSERT INTO events(name,location,starts_on,ends_on,created_by) VALUES(?,?,?,?,?)",[name.trim(),location?.trim()||null,starts_on||null,ends_on||null,req.user.id]);
  for(const item of clean){const [pr]=await c.execute("SELECT id FROM products WHERE id=?",[item.product_id]);if(!pr.length)throw new Error("A megadott termékek egyike nem található.");await c.execute("INSERT INTO event_requirements(event_id,product_id,required_quantity) VALUES(?,?,?)",[ins.insertId,item.product_id,item.quantity]);}
  await c.commit();res.status(201).json({id:ins.insertId});
 }catch(e){await c.rollback();console.error(e);res.status(400).json({error:e.message||"Nem sikerült létrehozni az eseményt."});}finally{c.release();}
});
app.get("/api/events/:id/requirements",auth,async(req,res)=>{
 const [r]=await pool.execute(`SELECT er.id,er.product_id,er.required_quantity,p.name product_name,p.unit,p.location,COALESCE(SUM(ep.quantity-ep.returned_quantity-COALESCE(ep.consumed_quantity,0)),0) AS event_quantity FROM event_requirements er JOIN products p ON p.id=er.product_id LEFT JOIN event_products ep ON ep.event_id=er.event_id AND ep.product_id=er.product_id WHERE er.event_id=? GROUP BY er.id,er.product_id,er.required_quantity,p.name,p.unit,p.location ORDER BY p.name`,[req.params.id]);
 res.json(r.map(x=>({...x,checked:Number(x.event_quantity)>=Number(x.required_quantity)})));
});
app.get("/api/events/:id/products",auth,async(req,res)=>{const [r]=await pool.execute(`SELECT ep.id,ep.quantity,ep.returned_quantity,COALESCE(ep.consumed_quantity,0) consumed_quantity,ep.unit,ep.added_at,u.user_code,u.full_name,p.name product_name,p.location FROM event_products ep JOIN users u ON u.id=ep.added_by JOIN products p ON p.id=ep.product_id WHERE ep.event_id=? ORDER BY ep.added_at DESC`,[req.params.id]);res.json(r);});
app.post("/api/events/:id/dispatch",auth,async(req,res)=>{
 const {product_id,quantity,note=""}=req.body||{};const q=Number(quantity);if(!Number.isInteger(q)||q<1)return res.status(400).json({error:"A mennyiség legalább 1 legyen."});
 const c=await pool.getConnection();try{await c.beginTransaction();
 const [ev]=await c.execute("SELECT id,status FROM events WHERE id=? FOR UPDATE",[req.params.id]);if(!ev.length||ev[0].status!=="active")throw new Error("Az esemény nem található vagy már lezárt.");
 const [pr]=await c.execute("SELECT id,name,quantity,unit FROM products WHERE id=? FOR UPDATE",[product_id]);if(!pr.length)throw new Error("A termék nem található.");const [reqs]=await c.execute("SELECT required_quantity FROM event_requirements WHERE event_id=? AND product_id=?",[req.params.id,product_id]);if(!reqs.length)throw new Error("Ez a termék nincs felvéve az esemény szükséges termékei közé.");const [issued]=await c.execute("SELECT COALESCE(SUM(quantity-returned_quantity-COALESCE(consumed_quantity,0)),0) total FROM event_products WHERE event_id=? AND product_id=?",[req.params.id,product_id]);if(Number(issued[0].total)+q>Number(reqs[0].required_quantity))throw new Error(`A szükséges mennyiség ${reqs[0].required_quantity}. Már kiadva: ${issued[0].total}.`);if(pr[0].quantity<q)throw new Error(`Nincs elegendő készlet. Elérhető: ${pr[0].quantity} ${pr[0].unit}.`);
 await c.execute("UPDATE products SET quantity=quantity-? WHERE id=?",[q,product_id]);
 const [ep]=await c.execute("INSERT INTO event_products(event_id,product_id,quantity,unit,added_by) VALUES(?,?,?,?,?)",[req.params.id,product_id,q,pr[0].unit,req.user.id]);
 await c.execute("INSERT INTO stock_movements(product_id,event_id,event_product_id,user_id,movement_type,quantity,unit,note) VALUES(?,?,?,?, 'dispatch',?,?,?)",[product_id,req.params.id,ep.insertId,req.user.id,q,pr[0].unit,note||null]);
 await c.commit();res.status(201).json({ok:true,message:`${q} ${pr[0].unit} kiadva: ${pr[0].name}`});
 }catch(e){await c.rollback();res.status(400).json({error:e.message||"Nem sikerült a kiadás."});}finally{c.release();}
});
app.post("/api/event-products/:id/return",auth,async(req,res)=>{
 const q=Number(req.body.quantity);if(!Number.isInteger(q)||q<1)return res.status(400).json({error:"A mennyiség legalább 1 legyen."});
 const c=await pool.getConnection();try{await c.beginTransaction();
 const [r]=await c.execute(`SELECT ep.*,p.id pid FROM event_products ep JOIN products p ON p.id=ep.product_id WHERE ep.id=? FOR UPDATE`,[req.params.id]);
 if(!r.length)throw new Error("A rendezvénytermék nem található.");const ep=r[0];const outstanding=ep.quantity-ep.returned_quantity-Number(ep.consumed_quantity||0);if(q>outstanding)throw new Error(`Legfeljebb ${outstanding} adható vissza.`);
 await c.execute("UPDATE event_products SET returned_quantity=returned_quantity+? WHERE id=?",[q,ep.id]);
 await c.execute("UPDATE products SET quantity=quantity+? WHERE id=?",[q,ep.pid]);
 await c.execute("INSERT INTO stock_movements(product_id,event_id,event_product_id,user_id,movement_type,quantity,unit) VALUES(?,?,?,?, 'return',?,?)",[ep.product_id,ep.event_id,ep.id,req.user.id,q,ep.unit]);
 await c.commit();res.json({ok:true,message:`${q} ${ep.unit} visszavétele rögzítve.`});
 }catch(e){await c.rollback();res.status(400).json({error:e.message||"Nem sikerült a visszavétel."});}finally{c.release();}
});
app.post("/api/event-products/:id/consume",auth,async(req,res)=>{
 const q=Number(req.body.quantity);const note=String(req.body.note||"").trim();if(!Number.isInteger(q)||q<1)return res.status(400).json({error:"A felhasznált mennyiség legalább 1 legyen."});
 const c=await pool.getConnection();try{await c.beginTransaction();
  const [rows]=await c.execute("SELECT * FROM event_products WHERE id=? FOR UPDATE",[req.params.id]);if(!rows.length)throw new Error("Az eseménytermék nem található.");const ep=rows[0];const available=ep.quantity-ep.returned_quantity-Number(ep.consumed_quantity||0);if(q>available)throw new Error(`Legfeljebb ${available} ${ep.unit} használható fel.`);
  await c.execute("UPDATE event_products SET consumed_quantity=COALESCE(consumed_quantity,0)+? WHERE id=?",[q,ep.id]);
  await c.execute("INSERT INTO stock_movements(product_id,event_id,event_product_id,user_id,movement_type,quantity,unit,note) VALUES(?,?,?,?,'consume',?,?,?)",[ep.product_id,ep.event_id,ep.id,req.user.id,q,ep.unit,note||null]);
  await c.commit();res.json({ok:true,message:`${q} ${ep.unit} felhasználása rögzítve.`});
 }catch(e){await c.rollback();res.status(400).json({error:e.message||"Nem sikerült rögzíteni a felhasználást."});}finally{c.release();}
});
app.get("/api/movements",auth,async(req,res)=>{const [r]=await pool.query(`SELECT sm.id,sm.movement_type,sm.quantity,sm.unit,sm.note,sm.created_at,p.name product_name,e.name event_name,u.user_code,u.full_name FROM stock_movements sm JOIN products p ON p.id=sm.product_id LEFT JOIN events e ON e.id=sm.event_id JOIN users u ON u.id=sm.user_id ORDER BY sm.created_at DESC LIMIT 300`);res.json(r);});
const port=Number(process.env.PORT||3000);
app.listen(port,"0.0.0.0",()=>console.log(`Leltárprogram: http://localhost:${port}`));
