"""
Demo 1: Messy Multi-Supplier CSV/Excel Cleaner & Master Report Builder
Generates 3 messy supplier CSVs, cleans/standardizes/deduplicates them,
and exports a styled multi-sheet Excel report with Summary, Clean Data, and Issues Log.
"""

from pathlib import Path
import re
import pandas as pd
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter

BASE_DIR = Path(__file__).parent
RAW_DIR = BASE_DIR / "sample_inputs" / "demo1_messy_csvs"
OUT_DIR = BASE_DIR / "outputs"


def create_messy_sample_csvs() -> None:
    RAW_DIR.mkdir(parents=True, exist_ok=True)

    supplier_a = """Order_ID, Order Date ,Customer Name,Email,Amount,Status
ORD-1001, 2026/11/02 ,  alice johnson ,ALICE@EXAMPLE.COM,"$1,250.50", paid
ORD-1002, 11-05-2026 ,Bob Smith,bob.smith@example.com,USD 890.00,Paid
ORD-1002, 11-05-2026 ,Bob Smith,bob.smith@example.com,USD 890.00,Paid
ORD-1003, Nov 8 2026 ,  charlie brown,,$420,PENDING
"""
    supplier_b = """Order_ID,Order Date,Customer Name,Email,Amount,Status
ORD-1004,2026-11-10,Diana Prince,diana@example.com, 2100.75 ,PAID
ORD-1005,11/12/2026,Evan Wright,evan.w@example.com,$310.00, refunded
ORD-1006,2026.11.15,Fiona Gallagher,fiona@example.com,1,540.20,paid
"""
    # Fix unquoted comma in supplier_b line 4 so CSV parses cleanly as a messy amount string
    supplier_b = supplier_b.replace(",1,540.20,", ',"1,540.20",')

    supplier_c = """Order_ID,Order Date,Customer Name,Email,Amount,Status
ORD-1007,2026-11-18,  George Miller ,george@example.com,$750.00,paid
ORD-1004,2026-11-10,Diana Prince,diana@example.com,2100.75,PAID
ORD-1008,Nov 21 2026,Hannah Abbott,hannah@example.com,USD 1299.99,Pending
"""

    (RAW_DIR / "supplier_north.csv").write_text(supplier_a, encoding="utf-8")
    (RAW_DIR / "supplier_west.csv").write_text(supplier_b, encoding="utf-8")
    (RAW_DIR / "supplier_east.csv").write_text(supplier_c, encoding="utf-8")


def parse_amount(val: object) -> float | None:
    if pd.isna(val):
        return None
    cleaned = re.sub(r"[^0-9.\-]", "", str(val))
    return round(float(cleaned), 2) if cleaned else None


def style_sheet(ws, header_fill_hex: str = "1F4E78") -> None:
    header_fill = PatternFill("solid", fgColor=header_fill_hex)
    header_font = Font(color="FFFFFF", bold=True)
    thin = Side(border_style="thin", color="D9D9D9")
    border = Border(left=thin, right=thin, top=thin, bottom=thin)

    for cell in ws[1]:
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = border

    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.border = border
            cell.alignment = Alignment(vertical="center")

    for col_idx, col_cells in enumerate(ws.columns, start=1):
        max_len = max(len(str(c.value or "")) for c in col_cells)
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max_len + 4, 38)
    ws.freeze_panes = "A2"


def run_demo() -> Path:
    create_messy_sample_csvs()
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    frames = []
    for csv_path in sorted(RAW_DIR.glob("*.csv")):
        df = pd.read_csv(csv_path)
        df.columns = [c.strip() for c in df.columns]
        df["Source_File"] = csv_path.name
        frames.append(df)

    raw_df = pd.concat(frames, ignore_index=True)
    total_raw_rows = len(raw_df)

    # Standardize fields
    df = raw_df.copy()
    df["Order_ID"] = df["Order_ID"].astype(str).str.strip().str.upper()
    df["Order Date"] = pd.to_datetime(
        df["Order Date"].astype(str).str.strip(), format="mixed"
    ).dt.strftime("%Y-%m-%d")
    df["Customer Name"] = df["Customer Name"].astype(str).str.strip().str.title()
    df["Email"] = df["Email"].fillna("").astype(str).str.strip().str.lower()
    df["Amount_USD"] = df["Amount"].apply(parse_amount)
    df["Status"] = df["Status"].astype(str).str.strip().str.title()

    # Track issues before deduplicating
    issues = []
    dup_mask = df.duplicated(subset=["Order_ID"], keep="first")
    for _, row in df[dup_mask].iterrows():
        issues.append(
            {
                "Order_ID": row["Order_ID"],
                "Source_File": row["Source_File"],
                "Issue": "Duplicate Order_ID removed",
            }
        )

    clean_df = df[~dup_mask].copy()
    for _, row in clean_df[clean_df["Email"] == ""].iterrows():
        issues.append(
            {
                "Order_ID": row["Order_ID"],
                "Source_File": row["Source_File"],
                "Issue": "Missing customer email (flagged for follow-up)",
            }
        )

    clean_df = clean_df[
        ["Order_ID", "Order Date", "Customer Name", "Email", "Amount_USD", "Status", "Source_File"]
    ].sort_values("Order Date")

    summary_df = (
        clean_df.groupby("Status", as_index=False)
        .agg(Orders=("Order_ID", "count"), Total_USD=("Amount_USD", "sum"))
        .sort_values("Total_USD", ascending=False)
    )
    meta_df = pd.DataFrame(
        [
            {"Metric": "Raw Input Rows", "Value": total_raw_rows},
            {"Metric": "Duplicates Removed", "Value": int(dup_mask.sum())},
            {"Metric": "Clean Unique Orders", "Value": len(clean_df)},
            {"Metric": "Total Clean Revenue (USD)", "Value": round(float(clean_df["Amount_USD"].sum()), 2)},
        ]
    )
    issues_df = pd.DataFrame(issues)

    out_path = OUT_DIR / "demo1_cleaned_master_report.xlsx"
    with pd.ExcelWriter(out_path, engine="openpyxl") as writer:
        meta_df.to_excel(writer, sheet_name="Summary", index=False, startrow=0)
        summary_df.to_excel(writer, sheet_name="Summary", index=False, startrow=len(meta_df) + 3)
        clean_df.to_excel(writer, sheet_name="Clean_Orders", index=False)
        issues_df.to_excel(writer, sheet_name="Audit_Log", index=False)

        wb = writer.book
        style_sheet(wb["Summary"], "1F4E78")
        style_sheet(wb["Clean_Orders"], "2E75B6")
        style_sheet(wb["Audit_Log"], "C55A11")

        # Format currency column in Clean_Orders
        ws_clean = wb["Clean_Orders"]
        for row in range(2, ws_clean.max_row + 1):
            ws_clean[f"E{row}"].number_format = "$#,##0.00"

    print(f"[Demo 1] Processed {total_raw_rows} raw rows -> {len(clean_df)} clean rows.")
    print(f"[Demo 1] Saved: {out_path}")
    return out_path


if __name__ == "__main__":
    run_demo()
