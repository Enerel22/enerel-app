#!/usr/bin/env node
/**
 * Scopus Sync — 103 судлаачийн шинэ бүтээлийг татаж DB-д хадгалдаг
 * Scopus API key: https://dev.elsevier.com дээр авна
 * Usage: SCOPUS_KEY=xxxx node sync.js
 *        эсвэл server.js-аас автоматаар дуудагдана
 */
'use strict';

const https  = require('node:https');
const { DatabaseSync } = require('node:sqlite');
const path   = require('node:path');

const DB_PATH   = path.join(__dirname, 'enerel.db');
const API_KEY   = process.env.SCOPUS_KEY || '';
const DELAY_MS  = 350; // rate limit: ~3 req/sec

const db = new DatabaseSync(DB_PATH, { open: true });

// ── Sync log table ────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS sync_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at  INTEGER DEFAULT (unixepoch()),
    finished_at INTEGER,
    authors_checked INTEGER DEFAULT 0,
    docs_added      INTEGER DEFAULT 0,
    docs_updated    INTEGER DEFAULT 0,
    status      TEXT DEFAULT 'running',
    message     TEXT
  );
`);

// ── HTTP helper ───────────────────────────────────────────────
function httpGet(url, headers={}) {
  return new Promise((resolve, reject) => {
    const opts = { headers: { 'Accept': 'application/json', ...headers } };
    https.get(url, opts, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (res.statusCode === 200) {
          try { resolve(JSON.parse(data)); }
          catch(e) { reject(new Error('JSON parse error: '+data.slice(0,100))); }
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0,200)}`));
        }
      });
    }).on('error', reject);
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Fetch author docs from Scopus API ────────────────────────
async function fetchAuthorDocs(auid, since) {
  // Scopus Author Retrieval API + Search API
  const dateFilter = since ? `&date=${since}-${new Date().getFullYear()}` : '';
  const url = `https://api.elsevier.com/content/search/scopus?query=AU-ID(${auid})&count=25&sort=coverDate,desc${dateFilter}&field=dc:title,prism:publicationName,prism:coverDate,prism:doi,subtypeDescription,citedby-count,dc:identifier`;

  const res = await httpGet(url, {
    'X-ELS-APIKey': API_KEY,
    'X-ELS-Insttoken': process.env.SCOPUS_INST || '',
  });

  const entries = res?.['search-results']?.entry || [];
  return entries.map(e => ({
    doc_id:     (e['dc:identifier'] || '').replace('SCOPUS_ID:', ''),
    auid:       auid,
    doc_title:  e['dc:title'] || '',
    pub_name:   e['prism:publicationName'] || '',
    cover_date: e['prism:coverDate'] ? Math.floor(new Date(e['prism:coverDate']).getTime()/1000) : 0,
    doi:        e['prism:doi'] || '',
    pub_type:   e['subtypeDescription'] || '',
    cite_count: parseInt(e['citedby-count']) || 0,
    scopus_id:  (e['dc:identifier'] || '').replace('SCOPUS_ID:', ''),
  }));
}

// ── Fetch updated author metrics ──────────────────────────────
async function fetchAuthorMetrics(auid) {
  const url = `https://api.elsevier.com/content/author/author_id/${auid}?field=document-count,cited-by-count,citation-count,h-index`;
  const res = await httpGet(url, {
    'X-ELS-APIKey': API_KEY,
    'X-ELS-Insttoken': process.env.SCOPUS_INST || '',
  });
  const profile = res?.['author-retrieval-response']?.[0]?.['coredata'];
  if (!profile) return null;
  return {
    doc_count:      parseInt(profile['document-count']) || 0,
    cited_by_count: parseInt(profile['cited-by-count']) || 0,
    citation_count: parseInt(profile['citation-count']) || 0,
    h_index:        parseInt(res?.['author-retrieval-response']?.[0]?.['h-index']) || 0,
  };
}

// ── Upsert doc into DB ────────────────────────────────────────
function upsertDoc(doc) {
  const existing = db.prepare('SELECT id, cite_count FROM scopus_doc WHERE doc_id=? AND auid=?').get(doc.doc_id, doc.auid);

  if (!existing) {
    db.prepare(`
      INSERT INTO scopus_doc(scopus_id,auid,doc_id,doc_title,pub_name,cover_date,doi,pub_type,cite_count,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,unixepoch())
    `).run(doc.scopus_id, doc.auid, doc.doc_id, doc.doc_title, doc.pub_name, doc.cover_date, doc.doi, doc.pub_type, doc.cite_count);
    return 'added';
  }

  // Update cite_count if changed
  if (existing.cite_count !== doc.cite_count) {
    db.prepare('UPDATE scopus_doc SET cite_count=?, updated_at=unixepoch() WHERE id=?').run(doc.cite_count, existing.id);
    return 'updated';
  }
  return 'unchanged';
}

// ── Main sync function ────────────────────────────────────────
async function runSync(options = {}) {
  if (!API_KEY) {
    console.log('[Sync] SCOPUS_KEY тохируулаагүй байна — sync алгасав');
    return { skipped: true, reason: 'no_api_key' };
  }

  const logId = db.prepare("INSERT INTO sync_log(status) VALUES('running')").run().lastInsertRowid;
  const authors = db.prepare('SELECT auid, indexed_name, doc_count FROM scopus WHERE auid IS NOT NULL').all();

  console.log(`[Sync] Эхлэв — ${authors.length} судлаач шалгана...`);

  let totalAdded = 0, totalUpdated = 0, checked = 0;
  const errors = [];

  for (const author of authors) {
    try {
      // Get last doc date for this author to only fetch new ones
      const lastDoc = db.prepare('SELECT MAX(cover_date) as last FROM scopus_doc WHERE auid=?').get(author.auid);
      const lastYear = lastDoc?.last ? new Date(lastDoc.last * 1000).getFullYear() : null;

      // Fetch new docs
      const docs = await fetchAuthorDocs(author.auid, lastYear);
      let added = 0, updated = 0;

      for (const doc of docs) {
        if (!doc.doc_id) continue;
        const result = upsertDoc(doc);
        if (result === 'added')   added++;
        if (result === 'updated') updated++;
      }

      // Update author metrics if we found new docs
      if (added > 0) {
        const metrics = await fetchAuthorMetrics(author.auid);
        if (metrics) {
          db.prepare(`
            UPDATE scopus SET doc_count=?, cited_by_count=?, citation_count=?, h_index=?, updated_at=unixepoch()
            WHERE auid=?
          `).run(metrics.doc_count, metrics.cited_by_count, metrics.citation_count, metrics.h_index, author.auid);
        }
        await sleep(DELAY_MS);
      }

      totalAdded   += added;
      totalUpdated += updated;
      checked++;

      if (added > 0 || updated > 0) {
        console.log(`  ✓ ${author.indexed_name}: +${added} шинэ, ${updated} шинэчлэгдсэн`);
      }

      await sleep(DELAY_MS);
    } catch(e) {
      errors.push({ auid: author.auid, name: author.indexed_name, error: e.message });
      console.error(`  ✗ ${author.indexed_name}: ${e.message}`);
    }
  }

  const summary = {
    authors_checked: checked,
    docs_added:      totalAdded,
    docs_updated:    totalUpdated,
    errors:          errors.length,
  };

  db.prepare(`
    UPDATE sync_log SET finished_at=unixepoch(), authors_checked=?, docs_added=?, docs_updated=?, status='done', message=?
    WHERE id=?
  `).run(checked, totalAdded, totalUpdated, JSON.stringify(summary), logId);

  console.log(`[Sync] Дууслаа — +${totalAdded} шинэ бүтээл, ${totalUpdated} шинэчлэгдсэн, ${errors.length} алдаа`);
  return summary;
}

// ── Sync log query ────────────────────────────────────────────
function getLastSync() {
  return db.prepare('SELECT * FROM sync_log ORDER BY id DESC LIMIT 1').get() || null;
}

function getSyncHistory() {
  return db.prepare('SELECT * FROM sync_log ORDER BY id DESC LIMIT 10').all();
}

module.exports = { runSync, getLastSync, getSyncHistory };

// Run directly if called as script
if (require.main === module) {
  runSync().then(r => {
    console.log('Result:', r);
    process.exit(0);
  }).catch(e => {
    console.error(e);
    process.exit(1);
  });
}
