# How much fresh demand do these 4 stores never see, and what should they order tomorrow?

> [!NOTE]
> **Example document for mock mode.** The real client readout is `report.md`, exported to `webapp/data/report/` by `python -m freshops.site`. This page only shows how the Report tab renders headings, callouts, tables, Mermaid and equations. Its numbers are copied from `results/audit/metrics.json`.

> [!TIP]
> **Glossary.** *Fill rate*: share of demand served from stock. *Censoring*: a stockout hides the demand that arrived while the shelf was empty. *Critical ratio*: the service level the newsvendor aims for, set by the cost of a lost sale against the cost of waste.

## 📦 The data

Public data: FreshRetailNet-50K (CC BY 4.0), presented as the client's extract. Units are the dataset's normalised quantity ×10.

| What | Value |
|---|---:|
| Series-days with a stockout hour | 44.7% |
| Store hours (06–22) out of stock | 19.9% |
| Series with a fully out-of-stock day | 49.3% |

## ⚙️ Method

```mermaid
flowchart LR
  A["Hourly sales + stockout flags"] --> B["Recover demand"]
  B --> C["Quantile forecast"]
  C --> D["Shelf-life-aware newsvendor"]
  D --> E["FIFO replay"]
```

The order quantity $x$ balances the two costs:

$$C_u \, P(D_h > x) = C_o \, P(D_w < x)$$
