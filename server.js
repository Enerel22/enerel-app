#!/usr/bin/env node
'use strict';

const http   = require('node:http');
const fs     = require('node:fs');
const path   = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { execFile } = require('node:child_process');

const PORT    = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'enerel.db');
const db      = new DatabaseSync(DB_PATH, { open: true });
process.removeAllListeners('warning');

db.exec(`
`);


const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.ico':  'image/x-icon',
};

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}
function parseQuery(url) {
  const idx = url.indexOf('?');
  return idx === -1 ? {} : Object.fromEntries(new URLSearchParams(url.slice(idx + 1)));
}
function serveStatic(res, filePath) {
  const ext = path.extname(filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// ── STATS ────────────────────────────────────────────────────
function apiStats(req, res) {
  const q = parseQuery(req.url);
  const yf = parseInt(q.yearFrom)||0, yt = parseInt(q.yearTo)||9999;
  const authors = db.prepare('SELECT COUNT(*) as c FROM author').get().c;
  const affils  = db.prepare("SELECT COUNT(DISTINCT affil_current) as c FROM scopus WHERE affil_current IS NOT NULL").get().c;
  const yc = yf>0||yt<9999;
  const yWhere = yc ? " WHERE CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) BETWEEN ? AND ?" : '';
  const yp = yc ? [yf, yt] : [];
  const docs  = db.prepare(`SELECT COUNT(*) as c FROM scopus_doc${yWhere}`).get(...yp).c;
  const cited = db.prepare(`SELECT SUM(cite_count) as c FROM scopus_doc${yWhere}`).get(...yp).c || 0;
  const maxH  = db.prepare('SELECT MAX(h_index) as m FROM scopus').get().m || 0;
  const yearDist = db.prepare(`SELECT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr, COUNT(*) as cnt FROM scopus_doc WHERE cover_date>0 GROUP BY yr ORDER BY yr`).all();
  const typeDist = db.prepare(`SELECT pub_type, COUNT(*) as cnt FROM scopus_doc WHERE pub_type IS NOT NULL GROUP BY pub_type ORDER BY cnt DESC`).all();
  const topAuthors = db.prepare(`SELECT a.id,a.ovog,a.ner,s.auid,s.doc_count,s.cited_by_count,s.h_index,s.indexed_name,s.affil_current FROM author a JOIN scopus s ON a.id=s.author_id ORDER BY s.cited_by_count DESC LIMIT 10`).all();
  json(res, { authors, docs, cited, affils, maxH, yearDist, typeDist, topAuthors });
}

// ── AUTHORS ──────────────────────────────────────────────────
function apiAuthors(req, res) {
  const q = parseQuery(req.url);
  const page  = Math.max(1, parseInt(q.page)||1);
  const limit = Math.min(100, parseInt(q.limit)||15);
  const offset = (page-1)*limit;
  const search = (q.search||'').trim();
  const ner    = (q.ner||'').trim();      // нэрээр хайх
  const ovog   = (q.ovog||'').trim();     // овгоор хайх
  const affil  = (q.affil||'').trim();
  const sort   = ['cited_by_count','doc_count','h_index','citation_count'].includes(q.sort) ? q.sort : 'cited_by_count';

  let where = 'WHERE 1=1';
  const params = [];
  // Ерөнхий хайлт
  if (search) {
    where += ` AND (LOWER(a.ner) LIKE ? OR LOWER(a.ovog) LIKE ? OR LOWER(s.indexed_name) LIKE ? OR LOWER(s.sur_name) LIKE ?)`;
    const t = `%${search.toLowerCase()}%`;
    params.push(t, t, t, t);
  }
  // Нэрээр тусад нь
  if (ner) {
    where += ` AND LOWER(a.ner) LIKE ?`;
    params.push(`%${ner.toLowerCase()}%`);
  }
  // Овгоор тусад нь
  if (ovog) {
    where += ` AND (LOWER(a.ovog) LIKE ? OR LOWER(s.sur_name) LIKE ?)`;
    params.push(`%${ovog.toLowerCase()}%`, `%${ovog.toLowerCase()}%`);
  }
  if (affil) { where += ' AND s.affil_current=?'; params.push(affil); }

  const total = db.prepare(`SELECT COUNT(*) as c FROM author a JOIN scopus s ON a.id=s.author_id ${where}`).get(...params).c;
  const rows  = db.prepare(`SELECT a.id,a.ovog,a.ner,s.auid,s.doc_count,s.cited_by_count,s.citation_count,s.indexed_name,s.affil_current,s.h_index FROM author a JOIN scopus s ON a.id=s.author_id ${where} ORDER BY s.${sort} DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  json(res, { data: rows, total, page, limit, totalPages: Math.ceil(total/limit) });
}

function apiAuthorDetail(req, res, id) {
  const q = parseQuery(req.url);
  const page = Math.max(1, parseInt(q.page)||1);
  const limit = Math.min(50, parseInt(q.limit)||20);
  const offset = (page-1)*limit;
  const yf = parseInt(q.yearFrom)||0, yt = parseInt(q.yearTo)||9999;

  const author = db.prepare(`SELECT a.id,a.ovog,a.ner,s.auid,s.doc_count,s.cited_by_count,s.citation_count,s.indexed_name,s.affil_current,s.affil_history,s.h_index FROM author a JOIN scopus s ON a.id=s.author_id WHERE a.id=?`).get(id);
  if (!author) { json(res, { error: 'Not found' }, 404); return; }

  const yWhere = (yf>0||yt<9999) ? " AND CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) BETWEEN ? AND ?" : '';
  const yp = (yf>0||yt<9999) ? [yf, yt] : [];

  const totalDocs = db.prepare(`SELECT COUNT(*) as c FROM scopus_doc WHERE auid=?${yWhere}`).get(author.auid, ...yp).c;
  const docs = db.prepare(`SELECT id,doc_title,pub_name,cover_date,doi,pub_type,cite_count,CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as year FROM scopus_doc WHERE auid=?${yWhere} ORDER BY cite_count DESC LIMIT ? OFFSET ?`).all(author.auid, ...yp, limit, offset);
  const yearDist = db.prepare(`SELECT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as cnt FROM scopus_doc WHERE auid=? AND cover_date>0 GROUP BY yr ORDER BY yr`).all(author.auid);
  const typeDist = db.prepare(`SELECT pub_type,COUNT(*) as cnt FROM scopus_doc WHERE auid=? AND pub_type IS NOT NULL GROUP BY pub_type ORDER BY cnt DESC`).all(author.auid);
  const topDoc   = db.prepare(`SELECT doc_title,cite_count FROM scopus_doc WHERE auid=? ORDER BY cite_count DESC LIMIT 1`).get(author.auid);
  // Top journals for this author
  const topJournals = db.prepare(`SELECT pub_name,COUNT(*) as cnt,SUM(cite_count) as cited FROM scopus_doc WHERE auid=? AND pub_name IS NOT NULL GROUP BY pub_name ORDER BY cnt DESC LIMIT 5`).all(author.auid);

  json(res, { author, docs, yearDist, typeDist, totalDocs, topDoc, topJournals, page, limit, totalPages: Math.ceil(totalDocs/limit) });
}

// ── AFFILIATIONS ─────────────────────────────────────────────
function apiAffiliations(req, res) {
  const rows = db.prepare(`
    SELECT s.affil_current AS name,
           COUNT(*) AS author_count,
           SUM(s.doc_count) AS total_docs,
           SUM(s.cited_by_count) AS total_cited,
           ROUND(AVG(s.h_index),1) AS avg_h,
           MAX(s.h_index) AS max_h,
           MIN(s.h_index) AS min_h,
           ROUND(CAST(SUM(s.cited_by_count) AS REAL)/NULLIF(SUM(s.doc_count),0),2) AS cite_per_doc
    FROM scopus s WHERE s.affil_current IS NOT NULL
    GROUP BY s.affil_current ORDER BY total_cited DESC
  `).all();
  json(res, rows);
}

function apiAffilDetail(req, res, name) {
  const authors = db.prepare(`SELECT a.id,a.ovog,a.ner,s.auid,s.indexed_name,s.doc_count,s.cited_by_count,s.citation_count,s.h_index FROM author a JOIN scopus s ON a.id=s.author_id WHERE s.affil_current=? ORDER BY s.cited_by_count DESC`).all(name);
  const auids = authors.map(a=>a.auid).filter(Boolean);
  let topDocs=[], topJournals=[], yearDist=[], typeDist=[];
  if (auids.length) {
    const ph = auids.map(()=>'?').join(',');
    topDocs     = db.prepare(`SELECT doc_title,pub_name,doi,pub_type,cite_count,CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as year FROM scopus_doc WHERE auid IN(${ph}) ORDER BY cite_count DESC LIMIT 10`).all(...auids);
    topJournals = db.prepare(`SELECT pub_name,COUNT(*) as cnt,SUM(cite_count) as cited,ROUND(AVG(cite_count),1) as avg_cite FROM scopus_doc WHERE auid IN(${ph}) AND pub_name IS NOT NULL GROUP BY pub_name ORDER BY cnt DESC LIMIT 8`).all(...auids);
    yearDist    = db.prepare(`SELECT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as cnt FROM scopus_doc WHERE auid IN(${ph}) AND cover_date>0 GROUP BY yr ORDER BY yr`).all(...auids);
    typeDist    = db.prepare(`SELECT pub_type,COUNT(*) as cnt FROM scopus_doc WHERE auid IN(${ph}) AND pub_type IS NOT NULL GROUP BY pub_type ORDER BY cnt DESC`).all(...auids);
  }
  // h-index stats
  const hStats = db.prepare(`SELECT MIN(h_index) as mn,MAX(h_index) as mx,ROUND(AVG(h_index),1) as avg FROM scopus WHERE affil_current=?`).get(name);
  json(res, { name, authors, topDocs, topJournals, yearDist, typeDist, hStats });
}

// ── DOCUMENTS ────────────────────────────────────────────────
function apiDocuments(req, res) {
  const q = parseQuery(req.url);
  const page   = Math.max(1, parseInt(q.page)||1);
  const limit  = Math.min(50, parseInt(q.limit)||20);
  const offset = (page-1)*limit;
  const search  = (q.search||'').trim();
  const pubType = (q.type||'').trim();
  const yf = parseInt(q.yearFrom)||0, yt = parseInt(q.yearTo)||9999;
  const sortBy = ['cite_count','cover_date'].includes(q.sort) ? q.sort : 'cite_count';

  let where = 'WHERE 1=1';
  const params = [];
  if (search) { where += ' AND (LOWER(doc_title) LIKE ? OR LOWER(pub_name) LIKE ?)'; params.push(`%${search.toLowerCase()}%`,`%${search.toLowerCase()}%`); }
  if (pubType) { where += ' AND pub_type=?'; params.push(pubType); }
  if (yf>0||yt<9999) { where += " AND CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) BETWEEN ? AND ?"; params.push(yf,yt); }

  const total = db.prepare(`SELECT COUNT(*) as c FROM scopus_doc ${where}`).get(...params).c;
  const docs  = db.prepare(`SELECT id,auid,doc_title,pub_name,doi,pub_type,cite_count,CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as year,author_name FROM scopus_doc ${where} ORDER BY ${sortBy} DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  json(res, { data: docs, total, page, limit, totalPages: Math.ceil(total/limit) });
}

// ── COMPARE ──────────────────────────────────────────────────
function apiCompare(req, res) {
  const q = parseQuery(req.url);
  const ids = (q.ids||'').split(',').map(Number).filter(Boolean).slice(0,4);
  if (ids.length < 2) { json(res, { error: 'ids=1,2 шаардлагатай' }, 400); return; }

  const authors = ids.map(id => {
    const a = db.prepare(`SELECT a.id,a.ovog,a.ner,s.auid,s.doc_count,s.cited_by_count,s.citation_count,s.indexed_name,s.affil_current,s.h_index FROM author a JOIN scopus s ON a.id=s.author_id WHERE a.id=?`).get(id);
    if (!a) return null;
    const yearDist = db.prepare(`SELECT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as cnt FROM scopus_doc WHERE auid=? AND cover_date>0 GROUP BY yr ORDER BY yr`).all(a.auid);
    const typeDist = db.prepare(`SELECT pub_type,COUNT(*) as cnt FROM scopus_doc WHERE auid=? AND pub_type IS NOT NULL GROUP BY pub_type ORDER BY cnt DESC`).all(a.auid);
    const topDocs  = db.prepare(`SELECT doc_title,pub_name,cite_count,pub_type,CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as year FROM scopus_doc WHERE auid=? ORDER BY cite_count DESC LIMIT 3`).all(a.auid);
    const activeYears = db.prepare(`SELECT COUNT(DISTINCT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER)) as cnt FROM scopus_doc WHERE auid=? AND cover_date>0`).get(a.auid).cnt;
    const citePerDoc = a.doc_count>0 ? Math.round(a.cited_by_count/a.doc_count*10)/10 : 0;
    return { ...a, yearDist, typeDist, topDocs, activeYears, citePerDoc };
  });

  if (authors.includes(null)) { json(res, { error: 'Судлаач олдсонгүй' }, 404); return; }
  json(res, { authors });
}

// ── REPORTS ──────────────────────────────────────────────────
function apiReports(req, res) {
  const q    = parseQuery(req.url);
  const type = q.type || 'overview';
  let data   = {};

  // Affiliation filter (applies to all report types)
  const affilFilter = q.affil ? q.affil.trim() : '';
  const affilJoin   = affilFilter ? `JOIN scopus s2 ON d.auid=s2.auid` : '';
  const affilWhere  = affilFilter ? `AND s2.affil_current=?` : '';
  const affilParam  = affilFilter ? [affilFilter] : [];

  if (type === 'overview') {
    data.yearTrend = affilFilter
      ? db.prepare(`SELECT CAST(strftime('%Y',datetime(d.cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as docs,SUM(d.cite_count) as cited,COUNT(DISTINCT d.auid) as active_authors FROM scopus_doc d JOIN scopus s2 ON d.auid=s2.auid WHERE d.cover_date>0 AND yr>=2000 AND s2.affil_current=? GROUP BY yr ORDER BY yr`).all(affilFilter)
      : db.prepare(`SELECT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as docs,SUM(cite_count) as cited,COUNT(DISTINCT auid) as active_authors FROM scopus_doc WHERE cover_date>0 AND yr>=2000 GROUP BY yr ORDER BY yr`).all();
    data.typeSummary = db.prepare(`SELECT pub_type,COUNT(*) as cnt,SUM(cite_count) as total_cited,ROUND(AVG(cite_count),1) as avg_cited FROM scopus_doc WHERE pub_type IS NOT NULL GROUP BY pub_type ORDER BY cnt DESC`).all();
    data.hIndexDist  = db.prepare(`SELECT h_index,COUNT(*) as cnt FROM scopus GROUP BY h_index ORDER BY h_index`).all();
  }
  if (type === 'affiliation') {
    data.affiliations = db.prepare(`SELECT s.affil_current AS name,COUNT(*) AS author_count,SUM(s.doc_count) AS total_docs,SUM(s.cited_by_count) AS total_cited,ROUND(AVG(s.h_index),1) AS avg_h,MAX(s.h_index) AS max_h,ROUND(CAST(SUM(s.cited_by_count) AS REAL)/NULLIF(SUM(s.doc_count),0),2) AS cite_per_doc FROM scopus s WHERE s.affil_current IS NOT NULL GROUP BY s.affil_current ORDER BY total_cited DESC`).all();
    // Affil yearly trend for line chart
    data.affilTrend  = db.prepare(`SELECT s.affil_current as name,CAST(strftime('%Y',datetime(d.cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as cnt FROM scopus_doc d JOIN scopus s ON d.auid=s.auid WHERE yr>=2015 AND s.affil_current IS NOT NULL GROUP BY s.affil_current,yr ORDER BY s.affil_current,yr`).all();
  }
  if (type === 'yearly') {
    const yr = parseInt(q.year)||2024;
    data.year = yr;
    data.docs = db.prepare(`SELECT d.doc_title,d.pub_name,d.pub_type,d.cite_count,d.doi,d.author_name,CAST(strftime('%Y',datetime(d.cover_date,'unixepoch')) AS INTEGER) as year FROM scopus_doc d WHERE year=? ORDER BY d.cite_count DESC LIMIT 50`).all(yr);
    data.topAuthors = db.prepare(`SELECT a.id,a.ovog,a.ner,s.indexed_name,s.affil_current,COUNT(d.id) as docs_this_year,SUM(d.cite_count) as cited_this_year FROM scopus_doc d JOIN scopus s ON d.auid=s.auid JOIN author a ON s.author_id=a.id WHERE CAST(strftime('%Y',datetime(d.cover_date,'unixepoch')) AS INTEGER)=? GROUP BY a.id ORDER BY docs_this_year DESC LIMIT 10`).all(yr);
    data.stats = db.prepare(`SELECT COUNT(*) as total_docs,SUM(cite_count) as total_cited,MAX(cite_count) as max_cited FROM scopus_doc WHERE CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER)=?`).get(yr);
    data.typeDist = db.prepare(`SELECT pub_type,COUNT(*) as cnt FROM scopus_doc WHERE CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER)=? AND pub_type IS NOT NULL GROUP BY pub_type ORDER BY cnt DESC`).all(yr);
  }
  if (type === 'top') {
    data.topCited   = db.prepare(`SELECT d.doc_title,d.pub_name,d.pub_type,d.cite_count,d.doi,d.author_name,CAST(strftime('%Y',datetime(d.cover_date,'unixepoch')) AS INTEGER) as year FROM scopus_doc d ORDER BY d.cite_count DESC LIMIT 20`).all();
    data.topAuthors = db.prepare(`SELECT a.id,a.ovog,a.ner,s.indexed_name,s.affil_current,s.doc_count,s.cited_by_count,s.h_index FROM author a JOIN scopus s ON a.id=s.author_id ORDER BY s.cited_by_count DESC LIMIT 20`).all();
  }
  if (type === 'journals') {
    data.journals = db.prepare(`SELECT pub_name,COUNT(*) as cnt,SUM(cite_count) as total_cited,ROUND(AVG(cite_count),1) as avg_cite,COUNT(DISTINCT auid) as author_count FROM scopus_doc WHERE pub_name IS NOT NULL GROUP BY pub_name ORDER BY cnt DESC LIMIT 30`).all();
    data.journalTrend = db.prepare(`SELECT pub_name,CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as cnt FROM scopus_doc WHERE pub_name IN(SELECT pub_name FROM scopus_doc GROUP BY pub_name ORDER BY COUNT(*) DESC LIMIT 6) AND yr>=2015 GROUP BY pub_name,yr ORDER BY pub_name,yr`).all();
  }
  if (type === 'hindex') {
    data.hDist  = db.prepare(`SELECT h_index,COUNT(*) as cnt FROM scopus GROUP BY h_index ORDER BY h_index`).all();
    data.groups = db.prepare(`SELECT CASE WHEN h_index<=5 THEN '1–5' WHEN h_index<=10 THEN '6–10' WHEN h_index<=20 THEN '11–20' ELSE '21+' END as grp,COUNT(*) as cnt,ROUND(AVG(doc_count),1) as avg_docs,ROUND(AVG(cited_by_count),0) as avg_cited,MAX(h_index) as max_h FROM scopus GROUP BY grp ORDER BY MIN(h_index)`).all();
    data.topByH = db.prepare(`SELECT a.id,a.ovog,a.ner,s.indexed_name,s.affil_current,s.h_index,s.doc_count,s.cited_by_count FROM author a JOIN scopus s ON a.id=s.author_id ORDER BY s.h_index DESC LIMIT 15`).all();
  }
  if (type === 'growth') {
    data.yearly = db.prepare(`SELECT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as docs,SUM(cite_count) as cited,COUNT(DISTINCT auid) as active_authors FROM scopus_doc WHERE cover_date>0 AND yr>=2010 GROUP BY yr ORDER BY yr`).all();
    data.affilGrowth = db.prepare(`SELECT s.affil_current as name,CAST(strftime('%Y',datetime(d.cover_date,'unixepoch')) AS INTEGER) as yr,COUNT(*) as cnt FROM scopus_doc d JOIN scopus s ON d.auid=s.auid WHERE yr>=2015 AND s.affil_current IS NOT NULL GROUP BY s.affil_current,yr ORDER BY s.affil_current,yr`).all();
  }

  // Always include affil list for filter dropdown
  data.affilList = db.prepare(`SELECT affil_current as name, COUNT(*) as n FROM scopus WHERE affil_current IS NOT NULL GROUP BY affil_current ORDER BY n DESC`).all();
  json(res, { type, ...data });
}

// ── SEARCH (нэр/овог тусад нь) ────────────────────────────────
function apiSearch(req, res) {
  const q    = parseQuery(req.url);
  const term = (q.q||'').trim().toLowerCase();
  const by   = q.by || 'all'; // 'all' | 'ner' | 'ovog'
  if (term.length < 2) { json(res, []); return; }

  let where = '';
  if (by === 'ner') {
    where = 'AND LOWER(a.ner) LIKE ?';
  } else if (by === 'ovog') {
    where = 'AND (LOWER(a.ovog) LIKE ? OR LOWER(s.sur_name) LIKE ?)';
  } else {
    where = 'AND (LOWER(a.ner) LIKE ? OR LOWER(a.ovog) LIKE ? OR LOWER(s.indexed_name) LIKE ? OR LOWER(s.sur_name) LIKE ?)';
  }

  const t = `%${term}%`;
  let params;
  if (by === 'ner')  params = [t];
  else if (by === 'ovog') params = [t, t];
  else params = [t, t, t, t];

  const rows = db.prepare(`SELECT a.id,a.ovog,a.ner,s.indexed_name,s.affil_current,s.cited_by_count,s.h_index FROM author a JOIN scopus s ON a.id=s.author_id WHERE 1=1 ${where} ORDER BY s.cited_by_count DESC LIMIT 8`).all(...params);
  json(res, rows);
}

// ── YEARS ─────────────────────────────────────────────────────
function apiYears(req, res) {
  const rows = db.prepare(`SELECT DISTINCT CAST(strftime('%Y',datetime(cover_date,'unixepoch')) AS INTEGER) as yr FROM scopus_doc WHERE cover_date>0 AND yr>=2000 ORDER BY yr DESC`).all();
  json(res, rows.map(r=>r.yr));
}

// ── USER DOCS CRUD ────────────────────────────────────────────
async function apiUserDocs(req, res) {
  const session = requireAuth(req, res); if (!session) return;
  if (req.method === 'GET') {
    json(res, db.prepare('SELECT * FROM user_docs WHERE user_id=? ORDER BY created_at DESC').all(session.user_id));
    return;
  }
  if (req.method === 'POST') {
    const b = await bodyJSON(req);
    if (!b.doc_title) { json(res, { error: 'Гарчиг шаардлагатай' }, 400); return; }
    const r = db.prepare(`INSERT INTO user_docs(user_id,auid,doc_title,pub_name,pub_type,pub_year,doi,cite_count) VALUES(?,?,?,?,?,?,?,?)`).run(session.user_id, b.auid||'', b.doc_title, b.pub_name||'', b.pub_type||'', b.pub_year||null, b.doi||'', b.cite_count||0);
    json(res, { ok: true, id: r.lastInsertRowid });
  }
}
async function apiUserDocById(req, res, id) {
  const session = requireAuth(req, res); if (!session) return;
  const doc = db.prepare('SELECT * FROM user_docs WHERE id=?').get(id);
  if (!doc) { json(res, { error: 'Олдсонгүй' }, 404); return; }
  if (doc.user_id !== session.user_id && session.role !== 'admin') { json(res, { error: 'Зөвшөөрөл хүрэлцэхгүй' }, 403); return; }
  if (req.method === 'PUT') {
    const b = await bodyJSON(req);
    db.prepare(`UPDATE user_docs SET doc_title=?,pub_name=?,pub_type=?,pub_year=?,doi=?,cite_count=? WHERE id=?`).run(b.doc_title, b.pub_name, b.pub_type, b.pub_year, b.doi, b.cite_count, id);
    json(res, { ok: true });
  }
  if (req.method === 'DELETE') {
    db.prepare('DELETE FROM user_docs WHERE id=?').run(id);
    json(res, { ok: true });
  }
}

// ── Python path helper ───────────────────────────────────────
function getPython() {
  // 1. PYTHON env var-аар тодорхой заасан бол ашиглах
  if (process.env.PYTHON) return process.env.PYTHON;
  // 2. venv/__dirname/venv/bin/python3 байвал ашиглах
  const venvPy = path.join(__dirname, 'venv', 'bin', 'python3');
  if (fs.existsSync(venvPy)) return venvPy;
  // 3. Системийн python3
  return 'python3';
}

// ── SYNC API ─────────────────────────────────────────────────
function getLastSync() {
  try {
    return db.prepare("SELECT * FROM sync_log ORDER BY id DESC LIMIT 1").get() || null;
  } catch { return null; }
}

function apiSyncStatus(req, res) {
  const last = getLastSync();
  const hasKey = !!process.env.SCOPUS_KEY;
  json(res, { hasKey, last });
}

function apiSyncRun(req, res) {
  if (!process.env.SCOPUS_KEY) {
    json(res, { error: 'SCOPUS_KEY тохируулаагүй байна' }, 400);
    return;
  }
  json(res, { ok: true, message: 'Sync эхэллээ...' });
  const args = ['sync.py', '--key', process.env.SCOPUS_KEY];
  const proc = execFile(getPython(), args, { cwd: __dirname });
  proc.stdout.on('data', d => process.stdout.write(d));
  proc.stderr.on('data', d => process.stderr.write(d));
  proc.on('exit', code => console.log(`[Sync] Python process exited: ${code}`));
}

// ── ROUTER ───────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const pathname = req.url.split('?')[0];
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type,Authorization','Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,OPTIONS' });
    res.end(); return;
  }
  if (pathname === '/api/stats')            return apiStats(req, res);
  if (pathname === '/api/authors')          return apiAuthors(req, res);
  if (pathname === '/api/documents')        return apiDocuments(req, res);
  if (pathname === '/api/affiliations')     return apiAffiliations(req, res);
  if (pathname === '/api/compare')          return apiCompare(req, res);
  if (pathname === '/api/reports')          return apiReports(req, res);
  if (pathname === '/api/search')           return apiSearch(req, res);
  if (pathname === '/api/years')            return apiYears(req, res);
  if (pathname === '/api/sync/status')      return apiSyncStatus(req, res);
  if (pathname === '/api/sync/run' && req.method === 'POST') return apiSyncRun(req, res);

  const aM = pathname.match(/^\/api\/authors\/(\d+)$/);
  if (aM) return apiAuthorDetail(req, res, parseInt(aM[1]));
  const afM = pathname.match(/^\/api\/affiliations\/(.+)$/);
  if (afM) return apiAffilDetail(req, res, decodeURIComponent(afM[1]));

  if (pathname === '/' || pathname === '/index.html')
    return serveStatic(res, path.join(__dirname, 'public', 'index.html'));
  const fp = path.join(__dirname, 'public', pathname);
  if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return serveStatic(res, fp);
  serveStatic(res, path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, () => {
  console.log(`\n  ✦ Судлаачдын Бүтээлийн Портал`);
  console.log(`  ➜  http://localhost:${PORT}\n`);


});
