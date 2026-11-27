const express = require("express");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");

const app = express();
const db = new Database("fitzone.db");

const SECRET = "fitzone_demo_secret_change_later";
const ADMIN_KEY = "FITZONE-ADMIN-2026";

app.use(cors());
app.use(express.json());
app.use(express.static(__dirname));

// DATABASE TABLES
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT UNIQUE NOT NULL,
 password TEXT NOT NULL,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS foods (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER,
 food TEXT,
 quantity REAL DEFAULT 1,
 calories REAL DEFAULT 0,
 protein REAL DEFAULT 0,
 meal TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS feedback (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER,
 name TEXT,
 rating INTEGER DEFAULT 5,
 message TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS water (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER,
 glasses INTEGER DEFAULT 0,
 date TEXT
);

CREATE TABLE IF NOT EXISTS workouts (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER,
 workout TEXT,
 minutes INTEGER,
 completed INTEGER DEFAULT 0,
 date TEXT
);
`);

// SAFE DATABASE MIGRATION
function addColumn(table, column, definition) {
 const columns = db.prepare(`PRAGMA table_info(${table})`).all();
 if (!columns.some(c => c.name === column)) {
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
 }
}

addColumn("foods", "quantity", "REAL DEFAULT 1");
addColumn("feedback", "name", "TEXT");
addColumn("feedback", "rating", "INTEGER DEFAULT 5");
addColumn("workouts", "completed", "INTEGER DEFAULT 0");

// DATE
function today() {
 const d = new Date();
 const offset = d.getTimezoneOffset();
 return new Date(d.getTime() - offset * 60000)
  .toISOString().slice(0, 10);
}

// AUTHENTICATION
function auth(req, res, next) {
 try {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) {
   return res.status(401).json({ error: "Login required" });
  }

  req.user = jwt.verify(token, SECRET);
  next();
 } catch {
  res.status(401).json({ error: "Invalid or expired login" });
 }
}

// HEALTH CHECK
app.get("/api/health", (req, res) => {
 res.json({ status: "FITZONE backend is working" });
});

// REGISTER
app.post("/api/register", async (req, res) => {
 try {
  const { name, email, password } = req.body;

  if (!name?.trim() || !email?.trim() || !password || password.length < 6) {
   return res.status(400).json({
    error: "Enter name, email and password of at least 6 characters"
   });
  }

  const hash = await bcrypt.hash(password, 10);

  const result = db.prepare(
   "INSERT INTO users (name,email,password) VALUES (?,?,?)"
  ).run(name.trim(), email.trim().toLowerCase(), hash);

  res.json({
   message: "Account created successfully",
   userId: result.lastInsertRowid
  });
 } catch {
  res.status(400).json({
   error: "Email already registered or invalid details"
  });
 }
});

// LOGIN
app.post("/api/login", async (req, res) => {
 try {
  const { email, password } = req.body;

  const user = db.prepare(
   "SELECT * FROM users WHERE email=?"
  ).get((email || "").trim().toLowerCase());

  if (!user || !(await bcrypt.compare(password || "", user.password))) {
   return res.status(401).json({ error: "Incorrect email or password" });
  }

  const token = jwt.sign(
   { id: user.id, name: user.name },
   SECRET,
   { expiresIn: "7d" }
  );

  res.json({
   message: "Login successful",
   token,
   name: user.name
  });
 } catch {
  res.status(500).json({ error: "Login failed" });
 }
});

// PROFILE
app.get("/api/me", auth, (req, res) => {
 const user = db.prepare(
  "SELECT id,name,email,created_at FROM users WHERE id=?"
 ).get(req.user.id);

 res.json(user || {});
});

// FOOD: GET
app.get("/api/food", auth, (req, res) => {
 const rows = db.prepare(`
  SELECT id,food AS name,quantity AS qty,
  calories,protein,meal,
  substr(created_at,1,10) AS date
  FROM foods
  WHERE user_id=?
  ORDER BY id ASC
 `).all(req.user.id);

 res.json(rows);
});

// FOOD: ADD
app.post("/api/food", auth, (req, res) => {
 const { name, food, quantity, qty, calories, protein, meal } = req.body;

 const foodName = (name || food || "").trim();
 const foodQty = Number(qty ?? quantity ?? 1);
 const cal = Number(calories);
 const pro = Number(protein);

 if (!foodName || !Number.isFinite(foodQty) || foodQty <= 0 ||
     !Number.isFinite(cal) || cal < 0 ||
     !Number.isFinite(pro) || pro < 0) {
  return res.status(400).json({ error: "Valid food details required" });
 }

 const result = db.prepare(`
  INSERT INTO foods
  (user_id,food,quantity,calories,protein,meal,created_at)
  VALUES (?,?,?,?,?,?,?)
 `).run(
  req.user.id,
  foodName,
  foodQty,
  cal,
  pro,
  meal || "Other",
  new Date().toISOString()
 );

 res.json({ message: "Food saved", id: result.lastInsertRowid });
});

// FOOD: DELETE
app.delete("/api/food/:id", auth, (req, res) => {
 const result = db.prepare(
  "DELETE FROM foods WHERE id=? AND user_id=?"
 ).run(Number(req.params.id), req.user.id);

 if (!result.changes) {
  return res.status(404).json({ error: "Food entry not found" });
 }

 res.json({ message: "Food deleted" });
});

// WORKOUT: GET
app.get("/test-workout", (req, res) => {
  res.send("WORKOUT ROUTE WORKING");
});
app.get("/api/workouts", auth, (req, res) => {
 const rows = db.prepare(`
  SELECT id,workout AS name,minutes AS duration,
  completed,date
  FROM workouts
  WHERE user_id=?
  ORDER BY id ASC
 `).all(req.user.id);

 res.json(rows.map(x => ({ ...x, completed: !!x.completed })));
});

// WORKOUT: ADD
app.post("/api/workouts", auth, (req, res) => {
 const { name, duration } = req.body;
 const minutes = Number(duration);

 if (!name?.trim() || !Number.isInteger(minutes) ||
     minutes < 1 || minutes > 600) {
  return res.status(400).json({ error: "Enter valid workout and duration" });
 }

 const result = db.prepare(`
  INSERT INTO workouts
  (user_id,workout,minutes,completed,date)
  VALUES (?,?,?,?,?)
 `).run(req.user.id, name.trim(), minutes, 0, today());

 res.json({ message: "Workout saved", id: result.lastInsertRowid });
});

// WORKOUT: COMPLETE
app.patch("/api/workouts/:id", auth, (req, res) => {
 const result = db.prepare(`
  UPDATE workouts SET completed=1
  WHERE id=? AND user_id=?
 `).run(Number(req.params.id), req.user.id);

 if (!result.changes) {
  return res.status(404).json({ error: "Workout not found" });
 }

 res.json({ message: "Workout completed" });
});

// WORKOUT: DELETE
app.delete("/api/workouts/:id", auth, (req, res) => {
 const result = db.prepare(
  "DELETE FROM workouts WHERE id=? AND user_id=?"
 ).run(Number(req.params.id), req.user.id);

 if (!result.changes) {
  return res.status(404).json({ error: "Workout not found" });
 }

 res.json({ message: "Workout deleted" });
});

// WATER: GET
app.get("/api/water", auth, (req, res) => {
 const rows = db.prepare(`
  SELECT id,glasses*250 AS amount,date
  FROM water
  WHERE user_id=?
  ORDER BY id ASC
 `).all(req.user.id);

 res.json(rows);
});

// WATER: ADD
app.post("/api/water", auth, (req, res) => {
 const amount = Number(req.body.amount);

 if (!Number.isInteger(amount) || amount <= 0 || amount > 7500 ||
     amount % 250 !== 0) {
  return res.status(400).json({ error: "Invalid water amount" });
 }

 const result = db.prepare(`
  INSERT INTO water (user_id,glasses,date)
  VALUES (?,?,?)
 `).run(req.user.id, amount / 250, today());

 res.json({ message: "Water saved", id: result.lastInsertRowid });
});

// WATER: DELETE
app.delete("/api/water/:id", auth, (req, res) => {
 const result = db.prepare(
  "DELETE FROM water WHERE id=? AND user_id=?"
 ).run(Number(req.params.id), req.user.id);

 if (!result.changes) {
  return res.status(404).json({ error: "Water entry not found" });
 }

 res.json({ message: "Water entry deleted" });
});

// FEEDBACK: GET
app.get("/api/feedback", auth, (req, res) => {
 const rows = db.prepare(`
  SELECT id,name,rating,message,created_at AS date
  FROM feedback WHERE user_id=?
  ORDER BY id ASC
 `).all(req.user.id);

 res.json(rows);
});

// FEEDBACK: ADD
app.post("/api/feedback", auth, (req, res) => {
 const { name, rating, message } = req.body;
 const stars = Number(rating);

 if (!name?.trim() || !message?.trim() ||
     !Number.isInteger(stars) || stars < 1 || stars > 5) {
  return res.status(400).json({ error: "Enter name, rating and feedback" });
 }

 const result = db.prepare(`
  INSERT INTO feedback (user_id,name,rating,message,created_at)
  VALUES (?,?,?,?,?)
 `).run(
  req.user.id,
  name.trim(),
  stars,
  message.trim(),
  new Date().toISOString()
 );

 res.json({ message: "Feedback saved", id: result.lastInsertRowid });
});

// ADMIN STATS
app.get("/api/admin/stats", auth, (req, res) => {
 if (req.headers["x-admin-key"] !== ADMIN_KEY) {
  return res.status(403).json({ error: "Admin access denied" });
 }

 const totalFoodEntries = db.prepare(
  "SELECT COUNT(*) AS total FROM foods"
 ).get().total;

 const totalWorkouts = db.prepare(
  "SELECT COUNT(*) AS total FROM workouts"
 ).get().total;

 const completedWorkouts = db.prepare(
  "SELECT COUNT(*) AS total FROM workouts WHERE completed=1"
 ).get().total;

 const totalFeedback = db.prepare(
  "SELECT COUNT(*) AS total FROM feedback"
 ).get().total;

 res.json({
  totalFoodEntries,
  totalWorkouts,
  completedWorkouts,
  totalFeedback
 });
});

// ADMIN FEEDBACK
app.get("/api/admin/feedback", auth, (req, res) => {
 if (req.headers["x-admin-key"] !== ADMIN_KEY) {
  return res.status(403).json({ error: "Admin access denied" });
 }

 const rows = db.prepare(`
  SELECT feedback.id,feedback.name,feedback.rating,
  feedback.message,feedback.created_at AS date
  FROM feedback
  ORDER BY feedback.id DESC
 `).all();

 res.json(rows);
});

// START SERVER
app.listen(3000, () => {
 console.log("FITZONE backend running on http://localhost:3000");
});