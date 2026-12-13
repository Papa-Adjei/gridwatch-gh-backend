import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing. Configure it in .env or Render Environment.");
if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is missing.");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false }
});
const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const query = (text, params=[]) => pool.query(text, params);
const signToken = user => jwt.sign({ id:user.id, role:user.role }, process.env.JWT_SECRET, { expiresIn:"7d" });

async function auth(req,res,next) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i,"");
  if (!token) return res.status(401).json({error:"Please sign in first."});
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const result = await query("SELECT id,full_name,email,area,backup_setup,role FROM users WHERE id=$1",[payload.id]);
    if (!result.rowCount) return res.status(401).json({error:"Account not found."});
    req.user = result.rows[0]; next();
  } catch { return res.status(401).json({error:"Your session has expired. Please sign in again."}); }
}
function admin(req,res,next) {
  if (req.user?.role !== "admin") return res.status(403).json({error:"Administrator access required."});
  next();
}
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);

app.get("/api/health", asyncRoute(async (_req,res) => {
  await query("SELECT 1");
  res.json({ok:true,service:"GridWatch GH API",database:"connected"});
}));

app.post("/api/auth/register", asyncRoute(async (req,res) => {
  const {full_name,email,password } = req.body;
  if (!full_name?.trim() || !email?.trim() || !password || password.length < 8)
    return res.status(400).json({error:"Enter your name, email and a password of at least 8 characters."});
  const hash = await bcrypt.hash(password,12);
  try {
    const r = await query(
      "INSERT INTO users(full_name,email,password_hash) VALUES($1,lower($2),$3) RETURNING id,full_name,email,area,backup_setup,role",
      [full_name.trim(),email.trim(),hash]
    );
    const user = r.rows[0];
    res.status(201).json({token:signToken(user),user});
  } catch(e) {
    if (e.code==="23505") return res.status(409).json({error:"An account with this email already exists."});
    throw e;
  }
}));

app.post("/api/auth/login", asyncRoute(async (req,res) => {
  const {email,password}=req.body;
  const r=await query("SELECT * FROM users WHERE email=lower($1)",[email||""]);
  if (!r.rowCount || !(await bcrypt.compare(password||"",r.rows[0].password_hash)))
    return res.status(401).json({error:"Incorrect email or password."});
  const u=r.rows[0], user={id:u.id,full_name:u.full_name,email:u.email,area:u.area,backup_setup:u.backup_setup,role:u.role};
  res.json({token:signToken(user),user});
}));

app.get("/api/me",auth,(req,res)=>res.json({user:req.user}));
app.put("/api/me",auth,asyncRoute(async(req,res)=>{
  const {area,backup_setup}=req.body;
  const r=await query("UPDATE users SET area=$1,backup_setup=$2 WHERE id=$3 RETURNING id,full_name,email,area,backup_setup,role",
    [area||null,backup_setup||"None",req.user.id]);
  res.json({user:r.rows[0]});
}));

app.get("/api/reports",asyncRoute(async(req,res)=>{
  const {area,status,search,sort}=req.query;
  const params=[]; const where=["r.is_removed=false"];
  if(area && area!=="All areas"){params.push(area);where.push(`r.area=$${params.length}`);}
  if(status && status!=="All statuses"){params.push(status);where.push(`r.status=$${params.length}`);}
  if(search){params.push(`%${search}%`);where.push(`(r.area ILIKE $${params.length} OR COALESCE(r.notes,'') ILIKE $${params.length})`);}
  const order=sort==="oldest"?"ASC":"DESC";
  const r=await query(`SELECT r.id,r.area,r.status,r.estimated_duration,r.notes,r.is_verified,r.created_at,
    u.full_name,COUNT(v.id)::int AS vote_count
    FROM outage_reports r JOIN users u ON u.id=r.user_id
    LEFT JOIN report_votes v ON v.report_id=r.id
    WHERE ${where.join(" AND ")}
    GROUP BY r.id,u.full_name ORDER BY r.created_at ${order} LIMIT 300`,params);
  res.json({reports:r.rows});
}));

app.post("/api/reports",auth,asyncRoute(async(req,res)=>{
  const {area,status,estimated_duration,notes}=req.body;
  const valid=["Power On","Outage","Low Voltage","Fluctuating"];
  if(!area?.trim() || !valid.includes(status)) return res.status(400).json({error:"Choose an area and a valid power status."});
  const r=await query("INSERT INTO outage_reports(user_id,area,status,estimated_duration,notes) VALUES($1,$2,$3,$4,$5) RETURNING *",
    [req.user.id,area.trim(),status,estimated_duration||null,notes||null]);
  res.status(201).json({report:r.rows[0]});
}));

app.post("/api/reports/:id/vote",auth,asyncRoute(async(req,res)=>{
  const report=await query("SELECT id FROM outage_reports WHERE id=$1 AND is_removed=false",[req.params.id]);
  if(!report.rowCount)return res.status(404).json({error:"Report not found."});
  const existing=await query("SELECT id FROM report_votes WHERE report_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  if(existing.rowCount) await query("DELETE FROM report_votes WHERE report_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  else await query("INSERT INTO report_votes(report_id,user_id) VALUES($1,$2)",[req.params.id,req.user.id]);
  res.json({confirmed:!existing.rowCount});
}));

app.get("/api/tips",asyncRoute(async(req,res)=>{
  const r=await query("SELECT id,title,body,category,created_at FROM safety_tips WHERE is_published=true ORDER BY created_at DESC");
  res.json({tips:r.rows});
}));
app.post("/api/tips/:id/save",auth,asyncRoute(async(req,res)=>{
  const exists=await query("SELECT id FROM saved_tips WHERE tip_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  if(exists.rowCount)await query("DELETE FROM saved_tips WHERE tip_id=$1 AND user_id=$2",[req.params.id,req.user.id]);
  else await query("INSERT INTO saved_tips(tip_id,user_id) VALUES($1,$2)",[req.params.id,req.user.id]);
  res.json({saved:!exists.rowCount});
}));
app.get("/api/saved-tips",auth,asyncRoute(async(req,res)=>{
  const r=await query("SELECT tip_id FROM saved_tips WHERE user_id=$1",[req.user.id]);
  res.json({saved:r.rows.map(x=>x.tip_id)});
}));
app.get("/api/advisories",asyncRoute(async(req,res)=>{
  const r=await query("SELECT id,title,body,created_at FROM safety_advisories WHERE is_published=true ORDER BY created_at DESC LIMIT 10");
  res.json({advisories:r.rows});
}));

app.get("/api/admin/metrics",auth,admin,asyncRoute(async(req,res)=>{
  const r=await query(`SELECT
    (SELECT COUNT(*)::int FROM outage_reports WHERE is_removed=false) AS total_reports,
    (SELECT COUNT(DISTINCT area)::int FROM outage_reports WHERE is_removed=false AND status<>'Power On') AS active_areas,
    (SELECT COUNT(*)::int FROM users) AS registered_users,
    (SELECT COUNT(*)::int FROM safety_advisories WHERE is_published=true) AS advisories`);
  res.json(r.rows[0]);
}));
app.get("/api/admin/reports",auth,admin,asyncRoute(async(req,res)=>{
  const r=await query("SELECT r.*,u.full_name FROM outage_reports r JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 100");
  res.json({reports:r.rows});
}));
app.patch("/api/admin/reports/:id",auth,admin,asyncRoute(async(req,res)=>{
  const {is_verified,is_removed}=req.body;
  const r=await query("UPDATE outage_reports SET is_verified=COALESCE($1,is_verified),is_removed=COALESCE($2,is_removed) WHERE id=$3 RETURNING id",
    [typeof is_verified==="boolean"?is_verified:null,typeof is_removed==="boolean"?is_removed:null,req.params.id]);
  if(!r.rowCount)return res.status(404).json({error:"Report not found."});
  res.json({ok:true});
}));
app.post("/api/admin/tips",auth,admin,asyncRoute(async(req,res)=>{
  const {title,body,category}=req.body;
  if(!title?.trim()||!body?.trim())return res.status(400).json({error:"Title and guidance are required."});
  const r=await query("INSERT INTO safety_tips(title,body,category,created_by) VALUES($1,$2,$3,$4) RETURNING *",
    [title.trim(),body.trim(),category||"Energy saving",req.user.id]);
  res.status(201).json({tip:r.rows[0]});
}));
app.post("/api/admin/advisories",auth,asyncRoute(async(req,res)=>{
  const {title,body}=req.body;
  if(!title?.trim()||!body?.trim())return res.status(400).json({error:"Title and advisory text are required."});
  const r=await query("INSERT INTO safety_advisories(title,body,created_by) VALUES($1,$2,$3) RETURNING *",
    [title.trim(),body.trim(),req.user.id]);
  res.status(201).json({advisory:r.rows[0]});
}));

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.use((err,req,res,next)=>{
  console.error(err);
  res.status(500).json({error:"Something went wrong on the server. Check the server logs."});
});

async function start(){
  const schema=fs.readFileSync(path.join(__dirname,"database","schema.sql"),"utf8");
  await query(schema);
  const port=process.env.PORT||10000;
  app.listen(port,"0.0.0.0",()=>console.log(`GridWatch GH running on port ${port}`));
}
start().catch(err=>{console.error("Startup failed:",err);process.exit(1);});
