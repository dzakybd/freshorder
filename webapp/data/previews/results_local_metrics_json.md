```json
{
  "method": {
    "scope": "city 0, stores 18/182/235/263, 647 series, 2024-03-28..2024-07-02 (demand); all 18 cities (flag check, weather match)",
    "calendar": "context/local/calendar_cn_2024.csv; sources in context/local/sources.json",
    "day_off_rule": "off = weekend or public holiday, unless it is a make-up working day",
    "demand_baseline": "per series: mean recovered demand on promotion-free normal weekdays within 7 days either side, day excluded, >= 4 such days; day index = sum(demand)/sum(baseline) over promotion-free series-days",
    "demand_ci": "bootstrap over series; and over 7-day blocks of days for classes with >= 6 days",
    "city_match": "per dataset city: mean over its stores of daily weather; vs Open-Meteo archive daily weather at each candidate's geocoded coordinates. score = mean(Pearson r of temperature, Spearman of rain, Pearson r of humidity). daily scale: temperature/humidity anomalies vs the centred 15-day mean, raw daily rain. weekly scale: anomalies vs the centred 31-day mean, then centred 7-day means (rain: 7-day mean). Separation: share of 7-day block bootstraps of days keeping the top candidate (or its region) first. A city is named only if it is first at both scales in >= 95% of bootstraps.",
    "separation_threshold": 0.95,
    "n_boot": 300,
    "weather_attribution": "Weather data by Open-Meteo.com (https://open-meteo.com/), CC BY 4.0"
  },
  "calendar": [
    {
      "kind": "public_holiday",
      "name": "Qingming Festival",
      "start": "2024-04-04",
      "end": "2024-04-06",
      "source": "gov_2024_holidays",
      "verified": "yes",
      "note": "清明节：4月4日至6日放假调休，共3天",
      "source_url": "https://www.gov.cn/zhengce/content/202310/content_6911527.htm"
    },
    {
      "kind": "makeup_workday",
      "name": "Qingming make-up working day (Sun)",
      "start": "2024-04-07",
      "end": "2024-04-07",
      "source": "gov_2024_holidays",
      "verified": "yes",
      "note": "4月7日（星期日）上班",
      "source_url": "https://www.gov.cn/zhengce/content/202310/content_6911527.htm"
    },
    {
      "kind": "makeup_workday",
      "name": "Labour Day make-up working day (Sun)",
      "start": "2024-04-28",
      "end": "2024-04-28",
      "source": "gov_2024_holidays",
      "verified": "yes",
      "note": "4月28日（星期日）上班",
      "source_url": "https://www.gov.cn/zhengce/content/202310/content_6911527.htm"
    },
    {
      "kind": "public_holiday",
      "name": "Labour Day",
      "start": "2024-05-01",
      "end": "2024-05-05",
      "source": "gov_2024_holidays",
      "verified": "yes",
      "note": "劳动节：5月1日至5日放假调休，共5天",
      "source_url": "https://www.gov.cn/zhengce/content/202310/content_6911527.htm"
    },
    {
      "kind": "makeup_workday",
      "name": "Labour Day make-up working day (Sat)",
      "start": "2024-05-11",
      "end": "2024-05-11",
      "source": "gov_2024_holidays",
      "verified": "yes",
      "note": "5月11日（星期六）上班",
      "source_url": "https://www.gov.cn/zhengce/content/202310/content_6911527.htm"
    },
    {
      "kind": "public_holiday",
      "name": "Dragon Boat Festival",
      "start": "2024-06-08",
      "end": "2024-06-10",
      "source": "gov_2024_holidays",
      "verified": "yes",
      "note": "端午节：6月10日放假，与周末连休 (Jun 10 Mon off, joined to the Sat-Sun weekend; no make-up day)",
      "source_url": "https://www.gov.cn/zhengce/content/202310/content_6911527.htm"
    },
    {
      "kind": "commerce",
      "name": "618 festival: Tmall sales open (20:00)",
      "start": "2024-05-20",
      "end": "2024-05-20",
      "source": "cnbc_618_2024",
      "verified": "yes",
      "note": "Tmall started its 618 deals as early as May 20",
      "source_url": "https://www.cnbc.com/2024/06/20/chinas-618-e-commerce-festival-sees-a-decline-in-sales-for-the-first-time-in-8-years.html"
    },
    {
      "kind": "commerce",
      "name": "618 festival: JD sales open (20:00)",
      "start": "2024-05-31",
      "end": "2024-05-31",
      "source": "technode_jd_618_2024",
      "verified": "yes",
      "note": "JD kicks off at 8 p.m. on May 31; lasts more than two weeks",
      "source_url": "https://technode.com/2024/05/09/jd-to-start-618-shopping-event-on-may-31-with-streamlined-processes/"
    },
    {
      "kind": "commerce",
      "name": "618 day (JD founding date)",
      "start": "2024-06-18",
      "end": "2024-06-18",
      "source": "cnbc_618_2024",
      "verified": "yes",
      "note": "named after the June 18 founding date of JD.com",
      "source_url": "https://www.cnbc.com/2024/06/20/chinas-618-e-commerce-festival-sees-a-decline-in-sales-for-the-first-time-in-8-years.html"
    },
    {
      "kind": "commerce",
      "name": "Mother's Day (second Sunday of May)",
      "start": "2024-05-12",
      "end": "2024-05-12",
      "source": "calendar_rule",
      "verified": "computed",
      "note": "date by rule; observed informally in China; relevance to grocery demand [verify]",
      "source_url": null
    },
    {
      "kind": "commerce",
      "name": "Father's Day (third Sunday of June)",
      "start": "2024-06-16",
      "end": "2024-06-16",
      "source": "calendar_rule",
      "verified": "computed",
      "note": "date by rule; observed informally in China; relevance to grocery demand [verify]",
      "source_url": null
    },
    {
      "kind": "school",
      "name": "National college entrance exam (gaokao) starts",
      "start": "2024-06-07",
      "end": "2024-06-08",
      "source": "cctv_gaokao_2024",
      "verified": "partial",
      "note": "start 6月7日 verified (13.42 million examinees); the national papers end Jun 8, some provinces run 3-4 days [verify]",
      "source_url": "https://edu.cctv.com/2024/06/07/ARTIg9YL1ca41WaRkJxy2oeD240607.shtml"
    },
    {
      "kind": "weather_season",
      "name": "Shanghai enters plum-rain season (入梅)",
      "start": "2024-06-19",
      "end": "2024-06-19",
      "source": "cma_shanghai_meiyu_2024",
      "verified": "yes",
      "note": "上海于6月19日正式入梅 (Shanghai Meteorological Bureau via CMA); applies to Shanghai only",
      "source_url": "https://www.cma.gov.cn/ztbd/2024zt/20240613/2014072109/202406/t20240619_6361379.html"
    }
  ],
  "flag_vs_official": {
    "n_days": 97,
    "n_agree": 95,
    "by_official_type": {
      "workday": {
        "n_days": 63,
        "n_flagged": 0
      },
      "weekend": {
        "n_days": 20,
        "n_flagged": 20
      },
      "public_holiday": {
        "n_days": 11,
        "n_flagged": 11
      },
```
… 2,093 more lines in the file
