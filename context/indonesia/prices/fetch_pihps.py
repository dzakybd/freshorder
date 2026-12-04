"""Fetch daily PIHPS (Bank Indonesia) traditional-market prices, store raw JSON per region-year."""

import json
import os
import sys
import time
import urllib.parse
import urllib.request

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
H = {
    "User-Agent": "Mozilla/5.0 (data-research)",
    "Accept": "application/json, text/plain, */*",
    "X-Requested-With": "XMLHttpRequest",
}
COMS = "com_3,com_7,com_10,com_11,com_13,com_14,com_15,com_16"
REGIONS = {
    "": "Indonesia (national)",
    "13": "DKI Jakarta",
    "12": "Jawa Barat",
    "16": "Jawa Timur",
    "2": "Sumatera Utara",
    "26": "Sulawesi Selatan",
    "33": "Papua",
}


def get(u, tries=6):
    for i in range(tries):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=180).read())
        except Exception as e:
            err = e
            time.sleep(3 + 3 * i)
    raise err


for pid in REGIONS:
    for y in range(2021, 2027):
        fn = f"{OUT}/pihps_p{pid or 0}_{y}.json"
        if os.path.exists(fn):
            continue
        end = f"{y}-12-31" if y < 2026 else "2026-12-03"
        q = dict(
            price_type_id=1,
            comcat_id=COMS,
            province_id=pid,
            regency_id="",
            market_id="",
            tipe_laporan=1,
            start_date=f"{y}-01-01",
            end_date=end,
        )
        u = "https://www.bi.go.id/hargapangan/WebSite/TabelHarga/GetGridDataDaerah?" + urllib.parse.urlencode(q)
        d = get(u)
        d["_url"] = u
        d["_region"] = REGIONS[pid]
        json.dump(d, open(fn, "w"), ensure_ascii=False)
        print(pid, y, len(d["data"]), flush=True)
        time.sleep(1.5)
