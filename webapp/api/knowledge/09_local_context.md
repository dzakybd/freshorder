# Where the data comes from: the 2024 China calendar and city 0

Source: `scripts/local_context.py` -> `results/local/metrics.json`; tables `local_days`, `city_match`, `city_weather`. Calendar and sources: `context/local/calendar_cn_2024.csv`, `context/local/sources.json`. Console tab: `local`.

## Origin
FreshRetailNet-50K comes from Dingdong Maicai, a Chinese online grocer headquartered in Shanghai. The 18 cities are anonymised (`city_id` 0-17); there are no coordinates. This console uses city 0, the city with the most stores (290 of 898).

## The official calendar (State Council notice for 2024)
- Qingming: Apr 4-6 off; Sunday Apr 7 is a make-up working day (调休).
- Labour Day: May 1-5 off; Sunday Apr 28 and Saturday May 11 are make-up working days.
- Dragon Boat: Jun 8-10 off (Jun 10 joined to the weekend); no make-up day.
- Also dated: 618 shopping festival (Tmall opened May 20, JD May 31, Jun 18 is JD's founding date), gaokao from Jun 7, Mother's Day May 12, Father's Day Jun 16, Shanghai plum-rain onset Jun 19.

## Data trap: holiday_flag and make-up working days
`holiday_flag` agrees with the official calendar on 95 of 97 days: it is 1 on every weekend and every public holiday, and all 18 cities share one flag. But it marks two make-up working days as days off: 2024-04-28 (Sun) and 2024-05-11 (Sat). Apr 7 is correctly 0, so the flag is inconsistent. Demand on make-up days is +14.2% vs normal weekdays (95% CI +10.4% to +18.4%): inside the normal-weekday range and below every normal Sunday. A model reading the flag sees those days as days off.

## Demand by day type (vs normal weekdays)
Normal Saturdays +23.8%, normal Sundays +32.2%, public-holiday days +19.2% (a holiday day lifts demand less than an ordinary weekend day, +28.1%), Qingming +14.2%, Labour Day +22.0%, Dragon Boat +20.0%, the 618 run-up weekdays -0.1% (no effect).

## Which city is city 0? Undetermined.
City 0's daily weather was matched against the Open-Meteo archive (CC BY 4.0) for 15 cited Dingdong cities plus 4 cities it left (controls). Daily scale: Shanghai scores best (0.276) but Nantong is at 0.275 and Shanghai stays first in only 26% of bootstraps. Weekly scale: Taizhou (Zhejiang) best (0.368), first in 25%. The region is likely Shanghai/Jiangsu/Zhejiang (first in 99% daily, 94% weekly; the bar is 95%). North, south-coast and southwest candidates all score 0.072 or lower at the daily scale.
Why it cannot go further: the dataset's weather is not raw daily weather. Day-to-day temperature anomalies have lag-1 autocorrelation 0.00 vs 0.39-0.71 in the real data, and rain is never zero. Shanghai is a plausible guess (most stores, Dingdong's headquarters), not a confirmed one. Never state the city as a fact.

## How to answer
readonly_sql on `local_days` (dt, weekday, official, events, holiday_flag, flag_agrees, demand_index), `city_match` (city, region, role, daily_rank, daily_score, daily_first_share, weekly_rank, weekly_score, weekly_first_share), run_metrics step 'local' for the class shifts. Navigate to tab `local`.
