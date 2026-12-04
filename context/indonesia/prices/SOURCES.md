# Price series: sources, licences, how they were fetched

Accessed 2026-12-04. All files are long format: `date,commodity,region,price_idr_per_kg,source`.

## 1. `pihps_daily_2021_2026.csv` (daily, primary series)

- **Publisher:** Bank Indonesia, *Pusat Informasi Harga Pangan Strategis (PIHPS) Nasional*, https://www.bi.go.id/hargapangan
- **What it is:** daily average retail prices in **traditional markets** (`price_type_id=1`), Rp per kg, working days only (no rows on weekends and public holidays). National average plus six provinces.
- **Coverage:** 2021-01-04 to 2026-12-03 (six Ramadan/Lebaran periods, 2021 to 2026), 83,315 rows, about 1,535 trading days per series. Sumatera Utara has no `chili_red_large`. Values are as published, not cleaned: a few single-day jumps exist (e.g. Papua eggs Rp 81,250 on 2022-09-20).
- **Regions:** Indonesia (national), DKI Jakarta, Jawa Barat, Jawa Timur, Sumatera Utara, Sulawesi Selatan, Papua.
- **Commodities (PIHPS name → slug):** Cabai Merah Keriting → `chili_red_curly`; Cabai Merah Besar → `chili_red_large`; Cabai Rawit Merah → `chili_birdseye_red`; Cabai Rawit Hijau → `chili_birdseye_green`; Bawang Merah Ukuran Sedang → `shallot_medium`; Beras Kualitas Medium I → `rice_medium_i`; Daging Ayam Ras Segar → `chicken_broiler`; Telur Ayam Ras Segar → `egg_broiler`.
- **Licence:** no open licence is published. The site has a privacy policy (https://www.bi.go.id/hargapangan/PrivacyPolicy) but no terms of reuse. Attribute every chart and table as **"Sumber: Bank Indonesia, PIHPS Nasional (bi.go.id/hargapangan), diakses 4 Des 2026"**. For a public page, publish charts and derived statistics with that attribution; redistributing the raw CSV is not explicitly permitted, so keep the CSV in the repo as a working file and link to PIHPS for the raw data.
- **How fetched:** the public, unauthenticated JSON endpoint that backs the PIHPS "Tabel Harga" page (no key, no login), one request per region and calendar year, 1.5 s pause between requests (42 requests):

  ```
  GET https://www.bi.go.id/hargapangan/WebSite/TabelHarga/GetGridDataDaerah
      ?price_type_id=1
      &comcat_id=com_3,com_7,com_10,com_11,com_13,com_14,com_15,com_16
      &province_id=<''=national | 13 DKI | 12 Jabar | 16 Jatim | 2 Sumut | 26 Sulsel | 33 Papua>
      &regency_id=&market_id=&tipe_laporan=1
      &start_date=YYYY-01-01&end_date=YYYY-12-31
  ```

  Commodity and province ids: `GetRefCommodityAndCategory` and `Home/GetProvinceAll` under the same path. The response is one row per commodity with `DD/MM/YYYY` keys and values like `"45,000"` (`"-"` = no data, dropped). Only level-2 (specific commodity) rows are kept.
- **Reproduce:** `python3 -I fetch_pihps.py <raw_dir>` then `uv run --with pandas python -I convert.py <raw_dir> prices/`. Both scripts are copied next to this file. The server sometimes resets TLS connections; the fetcher retries with back-off.

## 2. `wfp_monthly_2007_2026.csv` (monthly, long history, fallback)

- **Publisher:** World Food Programme (WFP VAM), via the Humanitarian Data Exchange (HDX): dataset `wfp-food-prices-for-indonesia`, https://data.humdata.org/dataset/wfp-food-prices-for-indonesia (resource last modified 2026-11-22).
- **Licence:** Creative Commons Attribution for Intergovernmental Organisations (**CC BY-IGO**). Attribute "WFP, via HDX".
- **What it is:** monthly retail prices (dated the 15th), 223 markets in 34 provinces. The Indonesian WFP series are themselves compiled from national price monitoring; many legacy commodity names stop in May 2024, while `Chili (red, curly)`, `Chili (red, large)`, `Onions (shallot, medium)`, `Rice (medium quality)`, `Meat (chicken)` and `Eggs` run to 2026-11-15, with gaps after 2023 (e.g. curly red chili has only 11 monthly dates from 2023 on).
- **Transformation:** kept the six commodities above (unit KG, retail); `region` = province (`admin1`) with the price as the median across that province's markets, plus a national row = median across all markets. Slugs: `chili_red_curly`, `chili_red_large`, `shallot_medium`, `rice_medium`, `chicken`, `egg`.
- **How fetched:** HDX CKAN API (official open-data API):
  `GET https://data.humdata.org/api/3/action/package_show?id=wfp-food-prices-for-indonesia` → resource CSV
  `https://data.humdata.org/dataset/72cc0659-142b-41af-821a-cb981a852617/resource/2c0e732c-1d93-4366-8f19-0397064ac5d7/download/wfp_food_prices_idn.csv` (first data row is an HXL tag row and is skipped).

## 3. Not used / needs a browser

- **Badan Pangan Nasional, Panel Harga Pangan** (https://panelharga.badanpangan.go.id): daily consumer prices by province and city. Its API (`https://api-panelhargav2.badanpangan.go.id/api/front/...`) returns `401 Unauthorized. Invalid or missing API key.` without the web app's key, so it was not scraped. To use it, export the "Harga Pangan Tingkat Konsumen" table to Excel from the website in a browser and drop it here.
- **Depok chili series** (Hugging Face space `abzhorrr/api-prediksi-cabai-kota-depok`) used in earlier drafts: provenance undocumented, **not used** for anything public. The PIHPS series replaces it.
- **Hugging Face mirror** `pohonmaple/pihps-harga-pangan-harian`: only two dates (2 and 5 Oct 2026); superseded by the daily PIHPS fetch.
