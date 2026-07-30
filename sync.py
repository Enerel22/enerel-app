#!/usr/bin/env python3
"""
Scopus Sync — elsapy ашиглан 103 судлаачийн шинэ бүтээлийг татна
Ажиллуулах: python3 sync.py --key YOUR_API_KEY
             эсвэл:  SCOPUS_KEY=xxx python3 sync.py
"""

import os, sys, time, json, sqlite3, argparse
from datetime import datetime
from pathlib import Path

try:
    from elsapy.elsclient import ElsClient
    from elsapy.elssearch import ElsSearch
except ImportError:
    print("elsapy суулгаагүй байна. Суулгах: pip install elsapy")
    sys.exit(1)

DB_PATH   = Path(__file__).parent / "enerel.db"
DELAY     = 0.35   # секунд — rate limit хамгаалалт

def get_db():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db.execute("""
        CREATE TABLE IF NOT EXISTS sync_log (
            id              INTEGER PRIMARY KEY AUTOINCREMENT,
            started_at      INTEGER DEFAULT (strftime('%s','now')),
            finished_at     INTEGER,
            authors_checked INTEGER DEFAULT 0,
            docs_added      INTEGER DEFAULT 0,
            docs_updated    INTEGER DEFAULT 0,
            status          TEXT DEFAULT 'running',
            message         TEXT
        )
    """)
    db.commit()
    return db

def upsert_doc(db, doc):
    """Бүтээл байвал шинэчлэх, байхгүй бол нэмэх"""
    existing = db.execute(
        "SELECT id, cite_count FROM scopus_doc WHERE doc_id=? AND auid=?",
        (doc["doc_id"], doc["auid"])
    ).fetchone()

    if not existing:
        db.execute("""
            INSERT INTO scopus_doc
                (scopus_id, auid, doc_id, doc_title, pub_name,
                 cover_date, doi, pub_type, cite_count,
                 created_at, updated_at)
            VALUES (?,?,?,?,?,?,?,?,?, strftime('%s','now'), strftime('%s','now'))
        """, (
            doc["doc_id"], doc["auid"], doc["doc_id"],
            doc["title"], doc["pub_name"],
            doc["cover_date"], doc["doi"],
            doc["pub_type"], doc["cite_count"]
        ))
        db.commit()
        return "added"

    if existing["cite_count"] != doc["cite_count"]:
        db.execute(
            "UPDATE scopus_doc SET cite_count=?, updated_at=strftime('%s','now') WHERE id=?",
            (doc["cite_count"], existing["id"])
        )
        db.commit()
        return "updated"

    return "unchanged"

def fetch_author_docs(client, auid, last_year=None):
    """Тухайн судлаачийн бүтээлүүдийг Scopus-аас татах"""
    query = f"AU-ID({auid})"
    if last_year:
        query += f" AND PUBYEAR > {last_year - 1}"

    search = ElsSearch(query, "scopus")
    search.execute(client, get_all=False)

    docs = []
    results = search.results or []

    for r in results:
        # cover_date → unix timestamp
        cover_str = r.get("prism:coverDate", "")
        try:
            cover_ts = int(datetime.strptime(cover_str, "%Y-%m-%d").timestamp())
        except:
            cover_ts = 0

        # doc_id
        raw_id = r.get("dc:identifier", "")
        doc_id = raw_id.replace("SCOPUS_ID:", "").strip()
        if not doc_id:
            continue

        docs.append({
            "doc_id":     doc_id,
            "auid":       auid,
            "title":      r.get("dc:title", ""),
            "pub_name":   r.get("prism:publicationName", ""),
            "cover_date": cover_ts,
            "doi":        r.get("prism:doi", ""),
            "pub_type":   r.get("subtypeDescription", ""),
            "cite_count": int(r.get("citedby-count", 0) or 0),
        })

    return docs

def update_author_metrics(db, client, auid):
    """Судлаачийн h-index, doc_count зэргийг шинэчлэх"""
    try:
        from elsapy.elsprofile import ElsAuthor
        author = ElsAuthor(uri=f"https://api.elsevier.com/content/author/author_id/{auid}")
        if author.read(client):
            data = author.data.get("coredata", {})
            db.execute("""
                UPDATE scopus
                SET doc_count=?, cited_by_count=?, citation_count=?,
                    updated_at=strftime('%s','now')
                WHERE auid=?
            """, (
                int(data.get("document-count", 0) or 0),
                int(data.get("cited-by-count",  0) or 0),
                int(data.get("citation-count",  0) or 0),
                auid
            ))
            db.commit()
    except Exception as e:
        pass  # metrics update is best-effort

def run_sync(api_key, verbose=True):
    db     = get_db()
    client = ElsClient(api_key)
    client.inst_token = os.environ.get("SCOPUS_INST", "")

    # Sync log эхлэх
    log_id = db.execute(
        "INSERT INTO sync_log(status) VALUES('running')"
    ).lastrowid
    db.commit()

    authors = db.execute(
        "SELECT auid, indexed_name FROM scopus WHERE auid IS NOT NULL"
    ).fetchall()

    if verbose:
        print(f"[Sync] Эхлэв — {len(authors)} судлаач шалгана...")

    total_added = total_updated = checked = errors = 0

    for author in authors:
        auid = author["auid"]
        name = author["indexed_name"] or auid

        try:
            # Тухайн судлаачийн хамгийн сүүлийн бүтээлийн он
            row = db.execute(
                "SELECT MAX(cover_date) as last FROM scopus_doc WHERE auid=?",
                (auid,)
            ).fetchone()
            last_year = None
            if row and row["last"] and row["last"] > 0:
                last_year = datetime.fromtimestamp(row["last"]).year

            docs  = fetch_author_docs(client, auid, last_year)
            added = updated = 0

            for doc in docs:
                result = upsert_doc(db, doc)
                if result == "added":   added   += 1
                if result == "updated": updated += 1

            if added > 0:
                update_author_metrics(db, client, auid)

            total_added   += added
            total_updated += updated
            checked       += 1

            if verbose and (added > 0 or updated > 0):
                print(f"  ✓ {name}: +{added} шинэ, {updated} шинэчлэгдсэн")
            elif verbose:
                pass  # чимээгүй алгасна

            time.sleep(DELAY)

        except Exception as e:
            errors += 1
            if verbose:
                print(f"  ✗ {name}: {e}")

    # Sync log дуусгах
    summary = json.dumps({
        "authors_checked": checked,
        "docs_added":      total_added,
        "docs_updated":    total_updated,
        "errors":          errors
    })
    db.execute("""
        UPDATE sync_log
        SET finished_at=strftime('%s','now'),
            authors_checked=?, docs_added=?, docs_updated=?,
            status='done', message=?
        WHERE id=?
    """, (checked, total_added, total_updated, summary, log_id))
    db.commit()

    if verbose:
        print(f"[Sync] Дууслаа — +{total_added} шинэ, {total_updated} шинэчлэгдсэн, {errors} алдаа")

    return {
        "docs_added":   total_added,
        "docs_updated": total_updated,
        "errors":       errors
    }

def get_last_sync():
    db = get_db()
    row = db.execute(
        "SELECT * FROM sync_log ORDER BY id DESC LIMIT 1"
    ).fetchone()
    return dict(row) if row else None

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Scopus Sync")
    parser.add_argument("--key", default=os.environ.get("SCOPUS_KEY", ""))
    args = parser.parse_args()

    if not args.key:
        print("API key шаардлагатай: --key YOUR_KEY эсвэл SCOPUS_KEY=xxx")
        sys.exit(1)

    run_sync(args.key)
