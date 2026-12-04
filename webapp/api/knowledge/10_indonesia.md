# Indonesia: market research and a simulation

Source: `freshops.indonesia` -> `webapp/data/indonesia.json`. This file is written by the same builder
(`make indonesia`) and is not edited by hand. Console tab: `indonesia`.

## What is real and what is simulated
- This console's sales data is FreshRetailNet-50K from Dingdong Maicai in China.
  There is no Indonesian sales data here.
- Real: the market facts below (each with a source), the official calendar dates and the public prices.
- Simulated: an ordering replay for one illustrative store on Indonesian dates and prices. Demand, margins,
  shelf lives, the Ramadan ramp and the mudik dip are assumptions. It compares ordering rules;
  it does not forecast a retailer's gain.
- Say which kind of statement an answer rests on: a sourced fact, a simulation result or an assumption.

## Market facts
- Grocery retail sales: 102 USD billion (2025). Source: USDA FAS GAIN, Exporter Guide Annual ID2026-0025 (3 Jul 2026) (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Exporter+Guide+Annual_Jakarta_Indonesia_ID2026-0025); verified. Note: The fas.usda.gov/data/gain-report URL used before returns 403; this GAIN API URL serves the same report.
- Traditional retailers' share of grocery sales: 73-76 % (2025). Source: USDA FAS GAIN ID2026-0025 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Exporter+Guide+Annual_Jakarta_Indonesia_ID2026-0025); verified. Note: The report gives both 76% and 73%; publish as a range or say 'about three quarters'.
- Modern grocery retail sales: 24 USD billion (2025). Source: USDA FAS GAIN ID2026-0025, Food Industry by Channels table (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Exporter+Guide+Annual_Jakarta_Indonesia_ID2026-0025); verified. Note: Channel rows (24 + 5 + 77) sum to more than the 102 total; treat as rough.
- Food e-commerce sales: 5 USD billion (2025). Source: USDA FAS GAIN ID2026-0025, Food Industry by Channels table (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Exporter+Guide+Annual_Jakarta_Indonesia_ID2026-0025); verified.
- Traditional grocers' sales: 77 USD billion (2025). Source: USDA FAS GAIN ID2026-0025, Food Industry by Channels table (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Exporter+Guide+Annual_Jakarta_Indonesia_ID2026-0025); verified.
- Population: 284 million (2025). Source: USDA FAS GAIN ID2026-0025 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Exporter+Guide+Annual_Jakarta_Indonesia_ID2026-0025); verified. Note: New fact. A BPS page stating the total was not found (SUPAS 2025 figure 284.67 m appears only in news), so USDA is cited.
- Grocery retail sales, 2023 to 2024: 102 (2023); 101 (2024) USD billion (2023-2024). Source: USDA FAS GAIN, Retail Foods Annual ID2025-0036 (21 Nov 2025) (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified.
- Traditional channel: share and store count: 73% / nearly 4 million stores % / stores (2024). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified.
- Convenience store (minimarket) outlets: 48158 outlets (2024 (68,978 projected for 2029)). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified.
- Supermarket outlets: 1585 outlets (2024 (1,427 in 2019; 1,762 projected for 2029)). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: 2029 projection is new.
- Hypermarket outlets: 244 outlets (2024 (336 in 2019)). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified.
- Supermarket + hypermarket outlets (derived): 1829 outlets (2024). Source: USDA FAS GAIN ID2025-0036 (derived sum) (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: Derived: 1,585 + 244. Label as computed.
- Modern grocery outlets, all formats (derived): 49987 outlets (2024). Source: USDA FAS GAIN ID2025-0036 (derived sum) (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: Derived sum of the three formats.
- Lulu Hypermarket exit: 2025-04-30 date (2025). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified.
- GS Supermarket outlets closed: 31 outlets (2025-05-31). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: The takeover by The Foodhall ('Daily Supermarket') was not re-checked and is not included.
- Mandatory halal certification for most food starts: 2026-10-17 date (2026). Source: USDA FAS GAIN ID2025-0036 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified.
- Frozen food market (industry association forecast): 200 IDR trillion (2025 (forecast)). Source: USDA FAS GAIN ID2025-0036, citing ARPI (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: A forecast, not a measured value.
- Sales of selected grocery retailers: Alfamart 7,429; Indomaret 7,061; The Foodhall 150; Grand Lucky 110 USD million (2024). Source: USDA FAS GAIN ID2025-0036, Table 3 (Profile of Selected Indonesian Grocery Retailers, 2024) (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: Alfamart's $7,429 is from the same table.
- Fresh share of revenue, premium supermarkets (Ranch Market, The Gourmet): 40+ % of revenue (2024). Source: USDA FAS GAIN ID2025-0036, Table 3 (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods+Annual_Jakarta_Indonesia_ID2025-0036); verified. Note: Supra Boga's own 2025 annual report does not state it; cite USDA.
- Fresh share of revenue: modern outlets vs high-end outlets: about 20% (modern overall); about 40% (high-end) % of revenue (2019-2020). Source: USDA FAS GAIN, Retail Foods ID2020-0012 (7 Jul 2020) (https://apps.fas.usda.gov/newgainapi/api/Report/DownloadReportByFileName?fileName=Retail+Foods_Jakarta_Indonesia_06-30-2020); verified.
- Share of fresh food bought in traditional markets: 53% vegetables; 70% meat; 67% fish % (2010). Source: USDA FAS GAIN Retail Report Update (13 Dec 2013), citing a 2010 Nielsen Shopper Trends survey (https://apps.fas.usda.gov/newgainapi/api/report/downloadreportbyfilename?filename=Retail+Foods_Jakarta_Indonesia_12-13-2013.pdf); verified. Note: 16 years old; show the year prominently. No newer fresh-by-channel split was found.
- Food loss and waste per year: 23-48 million tonnes (115-184 kg per person) tonnes/year (2000-2019 average). Source: Bappenas (Low Carbon Development Indonesia), FLW study press release, 10 Jun 2021 (https://lcdi-indonesia.id/bappenas-jabarkan-pentingnya-kelola-food-loss-and-waste-untuk-pembangunan-rendah-karbon-dan-ekonomi-sirkular); verified. Note: Same figures in Antara (9 Jun 2021). The full report PDF used earlier returns 404; copies exist at lcdi-indonesia.id/wp-content/uploads/2023/04/Report-Kajian-FLW-FINAL-4.pdf (not opened, >10 MB).
- Economic loss from food loss and waste: 213-551 (4-5% of GDP) IDR trillion/year (2000-2019). Source: Bappenas (LCDI), FLW study press release, 10 Jun 2021 (https://lcdi-indonesia.id/bappenas-jabarkan-pentingnya-kelola-food-loss-and-waste-untuk-pembangunan-rendah-karbon-dan-ekonomi-sirkular); verified. Note: One search snippet suggested 107-346 in an executive summary; no page confirming it was found, and Bappenas/Bapanas keep citing 213-551.
- Greenhouse gas emissions from food loss and waste: 1702.9 Mt CO2-eq (total over 20 years) (2000-2019). Source: Bappenas (LCDI), FLW study press release, 10 Jun 2021 (https://lcdi-indonesia.id/bappenas-jabarkan-pentingnya-kelola-food-loss-and-waste-untuk-pembangunan-rendah-karbon-dan-ekonomi-sirkular); verified. Note: 20-year total, not per year.
- Vegetables lost or wasted, share of domestic supply: 62.8 % (2000-2019). Source: Bappenas (LCDI), FLW study press release, 10 Jun 2021 (https://lcdi-indonesia.id/bappenas-jabarkan-pentingnya-kelola-food-loss-and-waste-untuk-pembangunan-rendah-karbon-dan-ekonomi-sirkular); verified. Note: Was [verify] (search snippet only); now confirmed on the Bappenas page.
- Food loss and waste by supply-chain stage: production 7-12.3; post-harvest and storage 6.1-9.9; processing and packaging 1.1-1.8; distribution and marketing 3.2-7.6; consumption 5-19 million tonnes/year (2000-2019). Source: Databoks (Katadata), 19 Oct 2023, citing the Bappenas/Waste4Change/WRI 2021 report (https://databoks.katadata.co.id/en/environment/statistics/66daab966429d/indonesia-wastes-millions-of-tons-of-food-waste-from-production-to-consumption); verified. Note: Secondary source; 'distribution and marketing' mixes wholesale, wet markets and modern retail, so it is not supermarket waste.
- Retailer fresh-food wastage in Indonesia (benchmark study): fruit and vegetables 9.89%; seafood 9.11%; meat 7.19% % wastage (known plus unknown shrink) (2005). Source: FMI / ACNielsen, Fresh Foods Wastage Benchmarking Study (2006) (https://www.fmi.org/docs/international/FMI_Fresh_Foods_Wastage_Presentation.pdf); verified. Note: 2005 data; the denominator is not defined in the slides. Show the year.
- Extra fresh wastage in the wet season: 2-4 % (as stated) (2005). Source: FMI / ACNielsen (2006) (https://www.fmi.org/docs/international/FMI_Fresh_Foods_Wastage_Presentation.pdf); verified. Note: Source writes '2-4%'; reading it as percentage points is an inference.
- Household FMCG spending in Ramadan vs the weeks before: 12.8 % higher (2026). Source: Worldpanel by Numerator, 'Indonesia Ramadan 2026' (https://worldpanelbynumerator.com/insights/indonesia-ramadan-2026); changed. Note: Same figure, new source: the Jakarta Post article is paywalled, Worldpanel's own page states it. Also +3.3% year on year.
- Indomaret stores: 24646 stores (2026-09). Source: Databoks (Katadata), compiled from Alfamart (AMRT) data (https://databoks.katadata.co.id/perdagangan/statistik/6afe5faf8fcde/indomaret-pimpin-jumlah-gerai-minimarket-di-indonesia-pada-september-2026); changed. Note: Was 24,351 (end-Jun 2026, Mordor Intelligence). Indomaret's own count is not published; sources disagree by several hundred stores.
- Alfamart stores, end-2025: 21120 stores (2025-12-31). Source: Katadata (https://katadata.co.id/finansial/bursa/6a74479a70398/aksi-alfamart-amrt-tambah-323-minimarket-di-semester-i-2026-laba-naik-7-44); verified. Note: 15,322 owned + 5,798 franchised = 21,120.
- Alfamart stores, mid-2026: 21442 stores (2026-06-30). Source: Katadata (https://katadata.co.id/finansial/bursa/6a74479a70398/aksi-alfamart-amrt-tambah-323-minimarket-di-semester-i-2026-laba-naik-7-44); verified. Note: Databoks gives 21,613 for Sep 2026.
- Alfamart group stores, all banners: 24436 stores (FY2025). Source: KB Valbury Sekuritas research note, 15 Apr 2026 (https://www.kbvalbury.com/cfind/source/files/amrt-fy25-results.pdf); verified. Note: Broker note; the IDX annual report returned 403.
- Alfamart (AMRT) revenue: 126.74 IDR trillion (FY2025). Source: KB Valbury Sekuritas research note, 15 Apr 2026 (https://www.kbvalbury.com/cfind/source/files/amrt-fy25-results.pdf); verified.
- Alfamart + Indomaret stores combined: 44366 stores (2025-Q3). Source: CNBC Indonesia, 27 Feb 2026 (https://www.cnbcindonesia.com/research/20260227135842-128-714558/diultimatum-2-menteri-gurita-alfamart-indomaret-tembus-44366-gerai); verified. Note: Counts are for Q3 2025. Same article: ministers to review new modern-retail permits in villages.
- Alfamidi stores (all formats): 2662 stores (2026-06-30). Source: StockWatch, 27 Jul 2026 (https://stockwatch.id/laba-bersih-alfamidi-midi-melesat-244-jadi-rp48597-miliar-di-semester-i-2026/); verified. Note: Supermarket-format stores: 86 (85 owned + 1 franchise), not 85.
- Alfamidi (MIDI) revenue: 11.25 IDR trillion (2026-H1). Source: StockWatch, 27 Jul 2026 (https://stockwatch.id/laba-bersih-alfamidi-midi-melesat-244-jadi-rp48597-miliar-di-semester-i-2026/); verified.
- Alfamidi fresh-food share of revenue (derived): 15.2 % of revenue (2026-H1). Source: StockWatch, 27 Jul 2026 (https://stockwatch.id/laba-bersih-alfamidi-midi-melesat-244-jadi-rp48597-miliar-di-semester-i-2026/); verified. Note: Derived: 1.71 / 11.25.
- Super Indo stores, end-2025: 259 stores (2025-12-31). Source: Databoks (Katadata), compiled from AMRT data (https://databoks.katadata.co.id/en/trade/statistics/69dca2320743c/superindo-dominates-supermarket-outlets-in-indonesia-until-the-end-of-2025); verified.
- Super Indo stores, Sep 2026: 283 stores (2026-09). Source: Databoks (Katadata), compiled from AMRT data (https://databoks.katadata.co.id/en/trade/statistics/6afe64a3dd302/superindo-leads-in-number-of-supermarket-outlets-in-indonesia-as-of-september-2026); changed. Note: Was 277 (end-Jun 2026). Super Indo's press release of 18 Jun 2026 only says 'gerai ke-278' (an opening number, not a net count).
- Ahold Delhaize stake in Super Indo: 51 % (FY2025). Source: Ahold Delhaize Annual Report 2025 (https://aholddelhaize.com/digitalannualreport/2025/documents/Financial-statements-and-sustainability-notes---annual-report-2025.pdf); changed. Note: Primary source replaces the company website. The Salim Group 49% was not verified and is dropped.
- Matahari Putra Prima (Hypermart) net sales: 7.25 IDR trillion (FY2025). Source: Warta Ekonomi (https://wartaekonomi.co.id/read601438/penjualan-naik-tapi-pengelola-hypermart-mppa-masih-tekor-rp152-miliar-di-2025); verified. Note: IDX filing returned 403; press source.
- Matahari Putra Prima net loss: 152.21 IDR billion (FY2025). Source: Warta Ekonomi (https://wartaekonomi.co.id/read601438/penjualan-naik-tapi-pengelola-hypermart-mppa-masih-tekor-rp152-miliar-di-2025); verified.
- Matahari Putra Prima fresh share of sales: 27.5 % of sales (2021). Source: Investor.id, 6 Mar 2023 (https://investor.id/market-and-corporate/323659/matahari-putra-prima-mppa-raih-pendapatan-rp-7-triliun); verified. Note: The 24% for 2019 was not re-checked and is not included.
- Supra Boga Lestari stores (Ranch Market, Farmers Market and others): 57 stores (2025-12-31). Source: Supra Boga Lestari Annual Report 2025 (https://ranchmarket.co.id/cfind/source/files/ar-sr-2025_final.pdf); verified. Note: 60 in 2024.
- Supra Boga Lestari net revenue: 2.91 IDR trillion (FY2025). Source: Supra Boga Lestari Annual Report 2025 (https://ranchmarket.co.id/cfind/source/files/ar-sr-2025_final.pdf); verified.
- Hero supermarket business sold; listed company renamed: PT DFI Retail Nusantara Tbk  (2024). Source: CNBC Indonesia, 8 Dec 2024 (https://www.cnbcindonesia.com/market/20241208173611-17-594279/lepas-bisnis-supermarket-hero-ganti-nama-jadi-dfi-retail-nusantara); verified.
- Supermarket stores by chain, Sep 2026: Super Indo 283; Foodhall 49; Farmers Market 39; Hero 25; Ranch Market 21; Foodmart Super 19; Aeon 14 stores (2026-09). Source: Databoks (Katadata), compiled from AMRT data (https://databoks.katadata.co.id/en/trade/statistics/6afe64a3dd302/superindo-leads-in-number-of-supermarket-outlets-in-indonesia-as-of-september-2026); changed. Note: Replaces the earlier mix of dates (Foodhall 43, Hero 22/23, Aeon 13 at end-2025). Compiled by a competitor (AMRT); say so.
- Supermarket stores in named chains with verified counts (derived): 450 stores (2026-09). Source: Databoks (Katadata), compiled from AMRT data (derived sum) (https://databoks.katadata.co.id/en/trade/statistics/6afe64a3dd302/superindo-leads-in-number-of-supermarket-outlets-in-indonesia-as-of-september-2026); changed. Note: Was ~633 (range 463-718). Now 450 = sum of the seven verified counts; 536 adding Alfamidi Super (86). Excluded for lack of a verified count: Hypermart, Hyfresh, Transmart, Lotte, Grand Lucky, regional chains. A lower bound, not a market size.
- 1 Ramadan 1445 H: 2024-03-12 date (2024). Source: Kementerian Agama (https://kemenag.go.id/pers-rilis/pemerintah-tetapkan-1-ramadan-1445-h-jatuh-pada-12-maret-2024-6LqLP); verified. Note: Muhammadiyah began 11 Mar (not re-checked).
- Idul Fitri 1445 H (government date): 2024-04-10 date (2024). Source: Kementerian Agama, via NU Online (https://nu.or.id/nasional/kemenag-tetapkan-1-syawal-1445-h-jatuh-pada-rabu-10-april-2024-8ooFL); verified. Note: Same date; source replaced (dki.kemenag page did not show the date).
- 1 Ramadan 1446 H: 2025-03-01 date (2025). Source: Kementerian Agama (https://kemenag.go.id/pers-rilis/pemerintah-tetapkan-1-ramadan-1446-h-jatuh-pada-1-maret-2025-YzheO); verified.
- Idul Fitri 1446 H (government date): 2025-03-31 date (2025). Source: Kementerian Agama NTT (https://ntt.kemenag.go.id/berita/529267/pemerintah-tetapkan-1-syawal-1446-h-jatuh-pada-31-maret-2025); verified. Note: Same date; source replaced (sulbar.kemenag returned 500).
- 1 Ramadan 1447 H: 2026-02-19 date (2026). Source: Kementerian Agama (https://kemenag.go.id/pers-rilis/pemerintah-tetapkan-1-ramadan-1447-h-jatuh-pada-19-februari-2026-ELDWq); verified.
- Idul Fitri 1447 H (government date): 2026-03-21 date (2026). Source: Kementerian Agama isbat, reported by AcehPortal (https://www.acehportal.com/news/resmi-hasil-sidang-isbat-kemenag-tetapkan-1-syawal-1447-h-jatuh-pada-sabtu-21-maret-2026/index.html); verified. Note: Press report of the isbat; a kemenag.go.id release would be a better citation.
- 1 Ramadan 1448 H (estimate): 2027-02-08 date (2027). Source: detik.com, citing the Kemenag Hijri calendar (https://www.detik.com/kalimantan/berita/d-8770824/kapan-ramadan-2027-ini-perkiraan-awal-puasa-dan-jadwal-lebaran-1448-h); verified. Note: Estimate; the isbat (moon-sighting session) has not happened. Publish as 'expected'.
- Idul Fitri 1448 H (holiday decree date): 2027-03-10 date (2027). Source: Kementerian Sekretariat Negara (SKB 3 Menteri 2027) (https://setneg.go.id/baca/index/inilah_skb_3_menteri_libur_nasional_dan_cuti_bersama_2027); verified. Note: Subject to the Kemenag isbat; can move by a day.
- Lebaran moves earlier each Gregorian year (derived): about 10-11 days/year (2024-2027). Source: Derived from the dates above (https://setneg.go.id/baca/index/inilah_skb_3_menteri_libur_nasional_dan_cuti_bersama_2027); verified. Note: Derived: gaps of 10, 10 and 11 days.
- Religious holiday bonus (THR) must be paid at least 7 days before the holiday: 7 days before Idul Fitri (2016 regulation). Source: Kementerian Ketenagakerjaan, Permenaker No. 6/2016 (https://jdih.kemnaker.go.id/peraturan/detail/1207/peraturan-menteri-ketenagakerjaan-nomor-6-tahun-2016); verified. Note: Quote is from the JDIH page's regulation summary (Ringkasan Peraturan); the article text (Art. 5(4)) is in the attached PDF, not opened.
- Curly red chili, traditional markets: Papua vs DKI Jakarta (5 Oct 2026): DKI Jakarta 68,300; Papua 117,150 (+72%) IDR/kg (2026-10-05). Source: Bank Indonesia, PIHPS Nasional (prices/pihps_daily_2021_2026.csv) (https://www.bi.go.id/hargapangan); changed. Note: Earlier draft compared the Java six-province mean (62,783) with Papua + Papua Barat (117,325), +87%, from a two-date mirror. The daily PIHPS fetch matches the mirror for DKI (68,300) and Papua (117,150); the fetch covers only 3 Java provinces, so the comparison is restated as Papua vs DKI.
- Papua vs DKI Jakarta traditional-market prices (3 Dec 2026): curly red chili 109,150 vs 71,600 (+52%); shallot 61,250 vs 41,000 (+49%); egg 37,500 vs 26,350 (+42%); chicken 50,400 vs 38,000 (+33%); medium rice 19,750 vs 17,050 (+16%) IDR/kg (2026-12-03). Source: Bank Indonesia, PIHPS Nasional (prices/pihps_daily_2021_2026.csv) (https://www.bi.go.id/hargapangan); verified. Note: New, derived from the daily series.
- Curly red chili, national: Lebaran week vs the week ending 30 days before Ramadan: 2021 -17.2%; 2022 -8.7%; 2023 -0.5%; 2024 -8.8%; 2025 +6.4%; 2026 +34.6% % change (2021-2026). Source: Bank Indonesia, PIHPS Nasional (derived) (https://www.bi.go.id/hargapangan); changed. Note: Replaces the Depok series result (-44% to +44%, 2021-2025), whose source was undocumented and is dropped. Base = mean of trading days in [R-36, R-30]; Lebaran week = mean of trading days in [L-6, L] (3-5 trading days; markets close around Lebaran).
- Red bird's-eye chili, national: Lebaran week vs 30 days before Ramadan: 2021 -24.3%; 2022 -17.6%; 2023 -23.7%; 2024 +16.0%; 2025 +35.2%; 2026 +69.5% % change (2021-2026). Source: Bank Indonesia, PIHPS Nasional (derived) (https://www.bi.go.id/hargapangan); verified. Note: New. Same windows as above. The sign of the move changes year to year.
- Shallot, national: Lebaran week vs 30 days before Ramadan: 2021 -6.9%; 2022 +3.0%; 2023 -9.0%; 2024 +10.8%; 2025 +20.0%; 2026 -3.8% % change (2021-2026). Source: Bank Indonesia, PIHPS Nasional (derived) (https://www.bi.go.id/hargapangan); verified. Note: New.
- Broiler chicken, national: Lebaran week vs 30 days before Ramadan: 2021 +5.0%; 2022 +19.9%; 2023 +3.5%; 2024 +4.7%; 2025 -3.1%; 2026 +5.5% % change (2021-2026). Source: Bank Indonesia, PIHPS Nasional (derived) (https://www.bi.go.id/hargapangan); verified. Note: New. Up in 5 of 6 years, unlike chili.
- Eggs, national: Lebaran week vs 30 days before Ramadan: 2021 -4.5%; 2022 +15.0%; 2023 +3.2%; 2024 +9.3%; 2025 +0.7%; 2026 +4.9% % change (2021-2026). Source: Bank Indonesia, PIHPS Nasional (derived) (https://www.bi.go.id/hargapangan); verified. Note: New.

Store funnel (sums are derived from the facts above):
- Modern stores: 49,987
- Supermarkets and hypermarkets: 1,829
- Named supermarket chains (counted, a lower bound): 450

Held back from the page: 7 not verified, 0 without a source link.

## Calendar 2025 to 2027
Lebaran moves about 11 days earlier each year (2025: 2025-03-31, 2026: 2026-03-21, 2027: 2027-03-10).
- 2025-01-01: Tahun Baru 2025 Masehi (national holiday) (christmas); source kemenkopmk.go.id
- 2025-01-29: Tahun Baru Imlek 2576 Kongzili (national holiday) (imlek); source kemenkopmk.go.id
- 2025-03-01 to 2025-03-30: Ramadan 1446 H (1 Ramadan per Kemenag isbat; ends day before 1 Syawal) (ramadan); source kemenag.go.id
- 2025-03-24: THR deadline (H-7 before Idul Fitri, Permenaker 6/2016 Art. 5(4)) (thr); source jdih.kemnaker.go.id
- 2025-03-31 to 2025-04-01: Idul Fitri 1446 H (national holiday; 1 Syawal confirmed by Kemenag isbat) (lebaran); source ntt.kemenag.go.id
- 2025-04-02 to 2025-04-04: Cuti bersama Idul Fitri (cuti); source kemenkopmk.go.id
- 2025-04-07: Cuti bersama Idul Fitri (cuti); source kemenkopmk.go.id
- 2025-06-06: Idul Adha 1446 H (national holiday; confirmed by Kemenag isbat) (adha); source infopublik.id
- 2025-12-20 to 2026-01-03: DKI Jakarta school holiday: Libur Semester 1, TA 2025/2026 (Kadisdik 113/2026 amending 89/2025) (school); source edu.jakarta.go.id
- 2025-12-25: Kelahiran Yesus Kristus / Natal (national holiday) (christmas); source kemenkopmk.go.id
- 2026-01-01: Tahun Baru 2026 Masehi (national holiday) (christmas); source setneg.go.id
- 2026-02-17: Tahun Baru Imlek 2577 Kongzili (national holiday) (imlek); source setneg.go.id
- 2026-02-18 to 2026-02-20: DKI Jakarta school holiday: Libur awal Ramadan, 1 day before + first 2 days of Ramadan 1447 H (Kadisdik 113/2026 rule applied to 1 Ramadan 19 Feb 2026) (school); source edu.jakarta.go.id
- 2026-02-19 to 2026-03-20: Ramadan 1447 H (1 Ramadan per Kemenag isbat; ends day before 1 Syawal) (ramadan); source kemenag.go.id
- 2026-03-14: THR deadline (H-7 before Idul Fitri, Permenaker 6/2016 Art. 5(4)) (thr); source jdih.kemnaker.go.id
- 2026-03-15 to 2026-03-27: DKI Jakarta school holiday: Libur Hari Raya Idulfitri, 6 days before and after 1 Syawal 1447 H (Kadisdik 113/2026 rule applied to 21 Mar 2026) (school); source edu.jakarta.go.id
- 2026-03-20: Cuti bersama Idul Fitri (cuti); source setneg.go.id
- 2026-03-21 to 2026-03-22: Idul Fitri 1447 H (national holiday; 1 Syawal confirmed by Kemenag isbat) (lebaran); source acehportal.com
- 2026-03-23 to 2026-03-24: Cuti bersama Idul Fitri (cuti); source setneg.go.id
- 2026-05-27: Idul Adha 1447 H (national holiday; confirmed by Kemenag isbat) (adha); source suarasurabaya.net
- 2026-06-27 to 2026-07-11: DKI Jakarta school holiday: Libur Semester 2 / end of school year 2025/2026 (Kadisdik 113/2026) (school); source edu.jakarta.go.id
- 2026-12-19 to 2027-01-02: DKI Jakarta school holiday: Libur Semester 1, TA 2026/2027 (Kadisdik 346/2026) (school); source edu.jakarta.go.id
- 2026-12-25: Kelahiran Yesus Kristus / Natal (national holiday) (christmas); source setneg.go.id
- 2027-01-01: Tahun Baru 2027 Masehi (national holiday) (christmas); source setneg.go.id
- 2027-02-06: Tahun Baru Imlek 2578 Kongzili (national holiday) (imlek); source setneg.go.id
- 2027-02-08 to 2027-03-09: Ramadan 1448 H: 1 Ramadan 1448 H estimated, isbat pending (Kemenag Hijri calendar estimate; end assumes 30 days to SKB Idulfitri date) (ramadan); source detik.com
- 2027-03-03: THR deadline (H-7 before Idul Fitri, Permenaker 6/2016 Art. 5(4)) (thr); source jdih.kemnaker.go.id
- 2027-03-09: Cuti bersama Idul Fitri (cuti); source setneg.go.id
- 2027-03-10 to 2027-03-11: Idul Fitri 1448 H (national holiday; SKB date; subject to Kemenag isbat) (lebaran); source setneg.go.id
- 2027-03-12: Cuti bersama Idul Fitri (cuti); source setneg.go.id
- 2027-03-15: Cuti bersama Idul Fitri (cuti); source setneg.go.id
- 2027-05-17: Idul Adha 1448 H (national holiday; SKB date; subject to Kemenag isbat) (adha); source setneg.go.id
- 2027-06-26 to 2027-07-10: DKI Jakarta school holiday: Libur Semester 2 / end of school year 2026/2027 (Kadisdik 346/2026) (school); source edu.jakarta.go.id
- 2027-12-25: Kelahiran Yesus Kristus / Natal (national holiday) (christmas); source setneg.go.id
- Also 58 other national holidays and joint-leave days (cuti bersama), with sources on the page.
Assumed in the simulation, not measured: demand ramps from 1.0 to 1.4 across Ramadan and falls to 0.6 for Lebaran day and the 6 days after (the mudik dip).

## Prices
- chili_red_curly: 309 weekly points, 2021-01-04 to 2026-12-03; last 79,200 Rp/kg.
- shallot_medium: 309 weekly points, 2021-01-04 to 2026-12-03; last 39,100 Rp/kg.
- egg_broiler: 309 weekly points, 2021-01-04 to 2026-12-03; last 29,400 Rp/kg.
- chicken_broiler: 309 weekly points, 2021-01-04 to 2026-12-03; last 38,500 Rp/kg.
- Regional spread, chili_red_curly on 2026-11-15 (price csv): cheapest Bali 42,500, dearest Maluku 137,500 Rp/kg (3.2 times), 33 regions.
- Regional spread, shallot_medium on 2026-11-15 (price csv): cheapest Bali 24,750, dearest Papua 60,750 Rp/kg (2.5 times), 33 regions.
- Regional spread, egg on 2026-11-15 (price csv): cheapest Jawa Timur 23,000, dearest Maluku Utara 41,225 Rp/kg (1.8 times), 33 regions.
- Regional spread, chicken on 2026-11-15 (price csv): cheapest Riau 27,250, dearest Papua 50,000 Rp/kg (1.8 times), 33 regions.
Sources: Bank Indonesia PIHPS Nasional, traditional markets; WFP VAM via HDX (wfp-food-prices-for-indonesia), median of market prices. These are traditional-market prices, not supermarket costs.

## Simulation (assumed demand, real dates and prices)
Monte Carlo replay of ordering policies for one illustrative store. Real: the dates and the starting prices. Assumed: demand, margins, shelf lives, the Ramadan ramp, the mudik dip and, for chili, a replayed cost path whose source is undocumented.
Window: 1 Ramadan - 30 days to Lebaran + 14 days, years 2021-2025. Sumber: Bank Indonesia, PIHPS Nasional (https://www.bi.go.id/hargapangan); curated by Ruang Data (dataruang.my.id)

Central case per commodity: thrown away (% of kg bought) / shelf served (% of demand) / profit (Rp thousand a day).
- Chili (shelf life 4 days, margin 25%, cost path a replayed chili series, source undocumented (illustrative)): Last week's sales 0.1 / 86.7 / 472; Fixed 95% service 0.3 / 97.8 / 530; Cost-aware 0.3 / 98.0 / 530; Cost-aware, with the calendar 0.0 / 98.4 / 536
- Shallot (shelf life 10 days, margin 20%, cost path flat): Last week's sales 0.0 / 87.0 / 275; Fixed 95% service 0.0 / 97.8 / 309; Cost-aware 0.0 / 97.5 / 308; Cost-aware, with the calendar 0.0 / 98.0 / 310
- Eggs (shelf life 12 days, margin 12%, cost path flat): Last week's sales 0.0 / 87.4 / 283; Fixed 95% service 0.0 / 97.9 / 317; Cost-aware 0.0 / 96.5 / 312; Cost-aware, with the calendar 0.0 / 97.2 / 314
- Chicken (shelf life 2 days, margin 15%, cost path flat): Last week's sales 1.5 / 83.1 / 395; Fixed 95% service 5.5 / 97.9 / 341; Cost-aware 3.7 / 96.4 / 392; Cost-aware, with the calendar 2.4 / 97.1 / 433

Order level (critical ratio) in an illustrative 44.4% cost jump before Lebaran, margin 25% on the shelf price:
- before the move: 0.29
- shelf price follows fully: 0.22
- shelf price follows half: 0.11
- shelf price frozen: 0.00

## Price moves into Lebaran (Bank Indonesia PIHPS, national traditional-market prices)
Change from the week ending 30 days before Ramadan to Lebaran week, by year; the sign changes from year to year.
- Chili: 2021 -17.2%, 2022 -8.7%, 2023 -0.5%, 2024 -8.8%, 2025 +6.4%, 2026 +34.6%
- Chicken: 2021 +5.0%, 2022 +19.9%, 2023 +3.5%, 2024 +4.7%, 2025 -3.1%, 2026 +5.5%
- Shallot: 2021 -6.9%, 2022 +3.0%, 2023 -9.0%, 2024 +10.8%, 2025 +20.0%, 2026 -3.8%
- Eggs: 2021 -4.5%, 2022 +15.0%, 2023 +3.2%, 2024 +9.3%, 2025 +0.7%, 2026 +4.9%

## First pilot (a proposal, not a result)
One category, 5 to 10 stores plus matched control stores, shadow mode (daily proposals, no action) through Ramadan,
live after the Lebaran dip. ROI is the change in waste and empty shelves in pilot stores minus the same change
in control stores (difference-in-differences), never a normal-weeks baseline against a Ramadan period.
Next window: shadow from 2027-02-08 to 2027-03-10, live from 2027-03-17. Islamic dates can move by a day after the moon-sighting decision.

## How to answer
Quote sourced facts with their source names; mark simulation numbers as simulated and assumptions as assumptions.
If a section above says pending, say the evidence is not loaded yet.
