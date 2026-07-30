# Судлаачдын Бүтээлийн Портал

Монгол судлаачдын Scopus-д бүртгэлтэй бүтээл, ишлэл, h-индексийн нэгдсэн мэдээллийн портал.

## Шаардлага
- **Node.js v22+**
- `enerel.db` — энэ хавтсанд байх ёстой

## Ажиллуулах

### Энгийн (sync хийлгүй)
```bash
node server.js
# → http://localhost:3000
```

### Scopus sync-тэй
```bash
# 1. elsapy суулгах (нэг удаа)
pip install elsapy

# 2. API key авах: https://dev.elsevier.com → Create API Key
# 3. Ажиллуулах:
SCOPUS_KEY=your_api_key_here node server.js
```
Server эхлэх бүрд шинэ бүтээлийг автоматаар татна.
Header дээрх **Scopus Sync** товчоор гараар ч ажиллуулж болно.

### Sync-г тусад нь ажиллуулах
```bash
python3 sync.py --key your_api_key_here
```

## API Endpoints

### Мэдээлэл
| Endpoint | Тайлбар |
|----------|---------|
| `GET /api/stats` | Ерөнхий статистик |
| `GET /api/authors` | Судлаачид (search, ner, ovog, affil, sort, page) |
| `GET /api/authors/:id` | Судлаачийн дэлгэрэнгүй |
| `GET /api/documents` | Бүтээлүүд (search, type, sort, yearFrom, yearTo) |
| `GET /api/affiliations` | Байгууллагуудын жагсаалт |
| `GET /api/affiliations/:name` | Байгууллагын дэлгэрэнгүй |
| `GET /api/compare?ids=1,2` | 2–4 судлаачийн харьцуулалт |
| `GET /api/reports?type=...` | overview / affiliation / yearly / top / journals / hindex / growth |
| `GET /api/search?q=...&by=all\|ner\|ovog` | Хайлт |
| `GET /api/years` | Жилийн жагсаалт |

### Sync
| Endpoint | Тайлбар |
|----------|---------|
| `GET /api/sync/status` | Sync-ийн статус, сүүлийн ажиллалт |
| `POST /api/sync/run` | Sync эхлүүлэх |

## URL Deep Links
```
http://localhost:3000/#home
http://localhost:3000/#authors
http://localhost:3000/#author/8
http://localhost:3000/#affil/Монгол Улсын Их Сургууль
http://localhost:3000/#reports
```
